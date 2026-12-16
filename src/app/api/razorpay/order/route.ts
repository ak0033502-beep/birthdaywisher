import { NextResponse } from "next/server";
import { getVaultStatus, peekWishPreview, recordVaultOrderCreated } from "@/lib/db";
import { isAdmin } from "@/lib/adminAuth";
import {
    createRazorpayGatewayOrder,
    getVaultCheckoutPolicy,
    isRazorpayConfigured,
    shouldUseRazorpayForRegion,
} from "@/lib/razorpay";
import {
    checkPersistentRateLimit,
    getTrustedIp,
    isSameOriginRequest,
} from "@/lib/security";
import {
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

    if (!isRazorpayConfigured()) {
        return NextResponse.json(
            { error: "Payment gateway is not configured right now." },
            { status: 503, headers: NO_STORE_HEADERS },
        );
    }

    const ip = getTrustedIp(req);
    const rl = await checkPersistentRateLimit("rzp_order", ip, 15, 10 * 60 * 1000);
    if (!rl.allowed) {
        return NextResponse.json(
            { error: "Too many checkout attempts. Please wait a couple of minutes." },
            { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSec) } },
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
        };

        const wishId = typeof body.wishId === "string" ? body.wishId.trim() : "";
        const plan = (typeof body.plan === "string" ? body.plan.trim() : "") as VaultPlanId;
        const surface = (typeof body.surface === "string" ? body.surface.trim() : "") as VaultSurface;
        const tz = typeof body.tz === "string" ? body.tz.trim().slice(0, 64) : "";

        if (!/^[a-f0-9]{6,10}$/.test(wishId) || !VALID_PLANS.has(plan) || !VALID_SURFACES.has(surface)) {
            return NextResponse.json({ error: "Invalid checkout parameters" }, { status: 400, headers: NO_STORE_HEADERS });
        }

        const [preview, currentStatus, allowPreview] = await Promise.all([
            peekWishPreview(wishId),
            getVaultStatus(wishId),
            canUsePreviewCountry(req),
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
        const policy = await getVaultCheckoutPolicy();

        if (!shouldUseRazorpayForRegion(region, policy.internationalPaidEnabled)) {
            return NextResponse.json(
                { error: "International wishes currently qualify for a free early-supporter claim! Please refresh and tap again." },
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
        });

        const safeName = preview.name ? ` for ${preview.name}` : "";
        const description = `Memory Vault (${planOffer.label}) — Keep Surprise${safeName} Alive`;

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
