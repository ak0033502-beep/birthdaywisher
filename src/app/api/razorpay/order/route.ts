import { NextResponse } from "next/server";
import {
    findReusableVaultOrder,
    getVaultStatus,
    markVaultOrderModalOpened,
    peekWishPreview,
    recordVaultOrderCreated,
} from "@/lib/db";
import { isAdmin } from "@/lib/adminAuth";
import {
    createRazorpayGatewayOrder,
    getRazorpayCredentials,
    getVaultCheckoutPolicy,
    isRazorpayConfigured,
    shouldUseRazorpayForRegion,
} from "@/lib/razorpay";
import {
    checkMemoryRateLimit,
    getTrustedIp,
    isSameOriginRequest,
} from "@/lib/security";
import {
    formatVaultPrice,
    getVaultRegionConfig,
    resolveVaultRegion,
    type VaultPlanId,
    type VaultSurface,
} from "@/lib/vaultPricing";

export const dynamic = "force-dynamic";

const VALID_PLANS = new Set<VaultPlanId>(["30d", "1y"]);
const VALID_SURFACES = new Set<VaultSurface>(["finish", "game_finish", "finale", "dashboard"]);

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
};

function isLocalHostRequest(req: Request): boolean {
    if (process.env.NODE_ENV !== "production") return true;
    const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
        .toLowerCase()
        .split(":")[0];
    return (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host.startsWith("192.168.") ||
        host.startsWith("10.")
    );
}

async function canUsePreviewCountry(req: Request): Promise<boolean> {
    if (isLocalHostRequest(req)) return true;
    if (req.headers.get("x-bw-owner") === "1") return true;
    try {
        if (await isAdmin()) return true;
    } catch {
        // ignore cookie parse errors
    }
    return false;
}

export async function POST(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE_HEADERS });
    }

    const creds = getRazorpayCredentials();
    if (!creds || !isRazorpayConfigured()) {
        return NextResponse.json(
            { error: "Payment gateway is not configured right now." },
            { status: 503, headers: NO_STORE_HEADERS },
        );
    }

    // Fast 0ms in-memory rate limit (avoids 2 extra Neon DB round-trips so mobile taps stay ultra-fast)
    const ip = getTrustedIp(req);
    if (!checkMemoryRateLimit(`rzp_order:${ip}`, 36, 10 * 60 * 1000)) {
        return NextResponse.json(
            { error: "Too many checkout attempts. Please wait a couple of minutes." },
            { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": "60" } },
        );
    }

    try {
        const raw = await req.text();
        if (raw.length > 1024) {
            return NextResponse.json({ error: "Payload too large" }, { status: 413, headers: NO_STORE_HEADERS });
        }

        const body = JSON.parse(raw) as {
            wishId?: unknown;
            plan?: unknown;
            surface?: unknown;
            tz?: unknown;
            previewCountry?: unknown;
            prewarm?: unknown;
        };

        const wishId = typeof body.wishId === "string" ? body.wishId.trim() : "";
        const plan = (typeof body.plan === "string" ? body.plan.trim() : "") as VaultPlanId;
        const surface = (typeof body.surface === "string" ? body.surface.trim() : "") as VaultSurface;
        const tz = typeof body.tz === "string" ? body.tz.trim().slice(0, 64) : "";
        const isPrewarm = body.prewarm === true;

        if (!/^[a-f0-9]{6,10}$/.test(wishId) || !VALID_PLANS.has(plan) || !VALID_SURFACES.has(surface)) {
            return NextResponse.json({ error: "Invalid checkout parameters" }, { status: 400, headers: NO_STORE_HEADERS });
        }

        const [preview, currentStatus, allowPreview, policy] = await Promise.all([
            peekWishPreview(wishId),
            getVaultStatus(wishId),
            canUsePreviewCountry(req),
            getVaultCheckoutPolicy(),
        ]);

        if (!preview) {
            return NextResponse.json(
                { error: "This wish link could not be found or has already expired." },
                { status: 404, headers: NO_STORE_HEADERS },
            );
        }

        const devCountry = allowPreview && typeof body.previewCountry === "string" ? body.previewCountry : null;
        const countryHeader = devCountry || req.headers.get("x-vercel-ip-country");
        const { region, country } = resolveVaultRegion(countryHeader, tz);
        const config = getVaultRegionConfig(region);

        if (!shouldUseRazorpayForRegion(region, policy)) {
            return NextResponse.json(
                { error: "This region currently qualifies for a free early-supporter claim! Please refresh and tap again." },
                { status: 409, headers: NO_STORE_HEADERS },
            );
        }

        // Prevent duplicate payment if this wish is already saved for the same or longer plan
        if (currentStatus.wishSaved && (currentStatus.savedPlan === "1y" || currentStatus.savedPlan === plan)) {
            return NextResponse.json(
                {
                    status: "already_saved",
                    ...currentStatus,
                    region,
                    country,
                    config,
                },
                { headers: NO_STORE_HEADERS },
            );
        }

        const planOffer = config.plans.find((p) => p.id === plan) ?? config.plans[1];
        const safeName = preview.name ? ` for ${preview.name}` : "";
        const description = `Memory Vault (${planOffer.label}) — Keep Surprise${safeName} Alive`;

        // Reuse an existing unpaid / prewarmed Razorpay order for this wish+plan from the last 20 min
        const reusable = await findReusableVaultOrder({
            wishId,
            plan: planOffer.id,
            currency: planOffer.currency,
            isTest: creds.mode === "test",
        });

        if (reusable) {
            if (!isPrewarm) {
                void markVaultOrderModalOpened(reusable.orderId).catch(() => {});
            }
            return NextResponse.json(
                {
                    status: "order_created",
                    orderId: reusable.orderId,
                    keyId: creds.keyId,
                    razorpayMode: creds.mode,
                    currency: reusable.currency,
                    amountSubunits: reusable.amountSubunits,
                    displayPrice: formatVaultPrice(reusable.currency, reusable.amountDisplay),
                    usedInrFallback: reusable.currency !== planOffer.currency,
                    plan: planOffer.id,
                    planLabel: planOffer.label,
                    description,
                    wishId,
                },
                { headers: NO_STORE_HEADERS },
            );
        }

        const gwOrder = await createRazorpayGatewayOrder({
            wishId,
            planOffer,
            region,
            country,
            surface,
        });

        await recordVaultOrderCreated({
            orderId: gwOrder.orderId,
            wishId,
            plan: planOffer.id,
            region,
            country,
            currency: gwOrder.currency,
            amountSubunits: gwOrder.amountSubunits,
            amountDisplay: gwOrder.amountDisplay,
            surface,
            isTest: gwOrder.mode === "test",
            initialStatus: isPrewarm ? "prewarmed" : "created",
        });

        return NextResponse.json(
            {
                status: "order_created",
                orderId: gwOrder.orderId,
                keyId: gwOrder.keyId,
                razorpayMode: gwOrder.mode,
                currency: gwOrder.currency,
                amountSubunits: gwOrder.amountSubunits,
                displayPrice: gwOrder.displayPrice,
                usedInrFallback: gwOrder.usedInrFallback,
                plan: planOffer.id,
                planLabel: planOffer.label,
                description,
                wishId,
            },
            { headers: NO_STORE_HEADERS },
        );
    } catch (error) {
        console.error("[razorpay/order] error:", error);
        return NextResponse.json(
            { error: "Could not start payment checkout right now. Please try again." },
            { status: 500, headers: NO_STORE_HEADERS },
        );
    }
}

/** Lightweight background ping fired when a user taps to open a pre-warmed Razorpay order modal. */
export async function PATCH(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE_HEADERS });
    }
    try {
        const body = (await req.json()) as { orderId?: unknown };
        const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
        if (/^order_[A-Za-z0-9]+$/.test(orderId)) {
            await markVaultOrderModalOpened(orderId);
        }
        return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    } catch {
        return NextResponse.json({ ok: false }, { status: 400, headers: NO_STORE_HEADERS });
    }
}
