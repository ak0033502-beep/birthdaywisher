import "@/lib/netFix";
import crypto from "crypto";
import { kvGet, kvSet } from "@/lib/analytics";
import {
    formatVaultPrice,
    type VaultCurrency,
    type VaultPlanOffer,
    type VaultRegion,
    type VaultSurface,
} from "@/lib/vaultPricing";

export type RazorpayKeyMode = "live" | "test" | "unconfigured";

export interface VaultCheckoutPolicy {
    /**
     * When false (default while Razorpay International KYC is under review),
     * India (`IN`) uses paid Razorpay checkout (`₹49` / `₹149`), while International
     * (`GLOBAL` / `GB`) continues receiving 100% Free Early-Supporter Vault claims!
     * Once Razorpay approves International payments, toggle ON in `/admin` (or set
     * `RAZORPAY_INTERNATIONAL_ENABLED=true`).
     */
    internationalPaidEnabled: boolean;
    updatedAt?: string;
}

const gVaultPolicy = globalThis as unknown as {
    __bwVaultPolicy?: { val: VaultCheckoutPolicy; expiresAt: number } | null;
};

export async function getVaultCheckoutPolicy(): Promise<VaultCheckoutPolicy> {
    if (gVaultPolicy.__bwVaultPolicy && gVaultPolicy.__bwVaultPolicy.expiresAt > Date.now()) {
        return gVaultPolicy.__bwVaultPolicy.val;
    }
    const envDefault = (process.env.RAZORPAY_INTERNATIONAL_ENABLED || "").trim().toLowerCase() === "true";
    let val: VaultCheckoutPolicy = { internationalPaidEnabled: envDefault };
    try {
        const stored = await kvGet<VaultCheckoutPolicy>("vault_checkout_policy");
        if (stored?.v && typeof stored.v.internationalPaidEnabled === "boolean") {
            val = {
                internationalPaidEnabled: stored.v.internationalPaidEnabled,
                updatedAt: stored.v.updatedAt || stored.updated_at,
            };
        }
    } catch {
        // fallback to env default
    }
    gVaultPolicy.__bwVaultPolicy = { val, expiresAt: Date.now() + 60_000 };
    return val;
}

export async function setInternationalPaidEnabled(enabled: boolean): Promise<VaultCheckoutPolicy> {
    const val: VaultCheckoutPolicy = {
        internationalPaidEnabled: Boolean(enabled),
        updatedAt: new Date().toISOString(),
    };
    await kvSet("vault_checkout_policy", val);
    gVaultPolicy.__bwVaultPolicy = { val, expiresAt: Date.now() + 60_000 };
    return val;
}

export function shouldUseRazorpayForRegion(
    region: VaultRegion,
    internationalPaidEnabled: boolean,
): boolean {
    if (!isRazorpayConfigured()) return false;
    if (region === "IN") return true;
    return Boolean(internationalPaidEnabled);
}

export interface RazorpayCredentials {
    keyId: string;
    keySecret: string;
    mode: "live" | "test";
}

export function getRazorpayCredentials(): RazorpayCredentials | null {
    const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
    if (!keyId || !keySecret) return null;
    const mode: "live" | "test" = keyId.startsWith("rzp_live_") ? "live" : "test";
    return { keyId, keySecret, mode };
}

export function isRazorpayConfigured(): boolean {
    return getRazorpayCredentials() !== null;
}

export function getRazorpayKeyMode(): RazorpayKeyMode {
    const creds = getRazorpayCredentials();
    return creds ? creds.mode : "unconfigured";
}

function basicAuthHeader(creds: RazorpayCredentials): string {
    return `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64")}`;
}

/**
 * Constant-time HMAC-SHA256 verification for Razorpay Checkout responses:
 * signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret)
 */
export function verifyRazorpayPaymentSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
    keySecret?: string;
}): boolean {
    const secret = (input.keySecret ?? getRazorpayCredentials()?.keySecret ?? "").trim();
    const orderId = (input.orderId || "").trim();
    const paymentId = (input.paymentId || "").trim();
    const sig = (input.signature || "").trim().toLowerCase();

    if (!secret || !orderId || !paymentId || !/^[a-f0-9]{64}$/.test(sig)) {
        return false;
    }

    const expectedHex = crypto
        .createHmac("sha256", secret)
        .update(`${orderId}|${paymentId}`)
        .digest("hex")
        .toLowerCase();

    const a = Buffer.from(expectedHex, "hex");
    const b = Buffer.from(sig, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * Constant-time HMAC-SHA256 verification for Razorpay Webhooks (`x-razorpay-signature`).
 */
export function verifyRazorpayWebhookSignature(input: {
    rawBody: string;
    signature: string;
    webhookSecret?: string;
}): boolean {
    const secret = (input.webhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
    const sig = (input.signature || "").trim().toLowerCase();
    if (!secret || !input.rawBody || !/^[a-f0-9]{64}$/.test(sig)) {
        return false;
    }

    const expectedHex = crypto
        .createHmac("sha256", secret)
        .update(input.rawBody)
        .digest("hex")
        .toLowerCase();

    const a = Buffer.from(expectedHex, "hex");
    const b = Buffer.from(sig, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

export interface CreatedGatewayOrder {
    orderId: string;
    keyId: string;
    mode: "live" | "test";
    currency: VaultCurrency;
    amountSubunits: number;
    amountDisplay: number;
    displayPrice: string;
    usedInrFallback: boolean;
}

async function postRazorpayOrder(
    creds: RazorpayCredentials,
    payload: {
        amount: number;
        currency: VaultCurrency;
        receipt: string;
        notes: Record<string, string>;
    },
): Promise<{ ok: true; id: string } | { ok: false; status: number; description: string }> {
    const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
            Authorization: basicAuthHeader(creds),
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            amount: payload.amount,
            currency: payload.currency,
            receipt: payload.receipt,
            payment_capture: 1,
            notes: payload.notes,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        error?: { code?: string; description?: string };
    };

    if (res.ok && typeof data.id === "string" && data.id.startsWith("order_")) {
        return { ok: true, id: data.id };
    }

    return {
        ok: false,
        status: res.status,
        description: data.error?.description || `Razorpay order error (${res.status})`,
    };
}

/**
 * Creates a server-locked Razorpay Order.
 * Automatically falls back to INR equivalent ONLY if a non-INR currency is temporarily rejected
 * while international currency activation is under bank review.
 */
export async function createRazorpayGatewayOrder(input: {
    wishId: string;
    planOffer: VaultPlanOffer;
    region: VaultRegion;
    country: string;
    surface: VaultSurface;
}): Promise<CreatedGatewayOrder> {
    const creds = getRazorpayCredentials();
    if (!creds) {
        throw new Error("Razorpay API credentials are not configured");
    }

    // Razorpay enforces receipt <= 40 chars
    const receipt = `bw_${input.wishId}_${Date.now().toString(36)}`.slice(0, 40);
    const notes: Record<string, string> = {
        site: "birthdaywisher.fun",
        wishId: input.wishId,
        plan: input.planOffer.id,
        days: String(input.planOffer.days),
        region: input.region,
        country: input.country.slice(0, 8),
        surface: input.surface,
    };

    const primary = await postRazorpayOrder(creds, {
        amount: input.planOffer.amountSubunits,
        currency: input.planOffer.currency,
        receipt,
        notes,
    });

    if (primary.ok) {
        return {
            orderId: primary.id,
            keyId: creds.keyId,
            mode: creds.mode,
            currency: input.planOffer.currency,
            amountSubunits: input.planOffer.amountSubunits,
            amountDisplay: input.planOffer.price,
            displayPrice: input.planOffer.displayPrice,
            usedInrFallback: false,
        };
    }

    // Smart fallback if USD/GBP is not yet activated on Live Mode during bank review
    if (
        input.planOffer.currency !== "INR" &&
        primary.status >= 400 &&
        primary.status < 500 &&
        /currency|international/i.test(primary.description)
    ) {
        const fallback = await postRazorpayOrder(creds, {
            amount: input.planOffer.fallbackInrSubunits,
            currency: "INR",
            receipt: `${receipt}_inr`.slice(0, 40),
            notes: { ...notes, fallbackFrom: input.planOffer.currency },
        });
        if (fallback.ok) {
            return {
                orderId: fallback.id,
                keyId: creds.keyId,
                mode: creds.mode,
                currency: "INR",
                amountSubunits: input.planOffer.fallbackInrSubunits,
                amountDisplay: input.planOffer.fallbackInrPrice,
                displayPrice: formatVaultPrice("INR", input.planOffer.fallbackInrPrice),
                usedInrFallback: true,
            };
        }
    }

    throw new Error(primary.description);
}

/**
 * Fetches payment method details for a verified payment ID (best-effort, non-blocking).
 */
export async function fetchRazorpayPaymentMethod(paymentId: string): Promise<string | null> {
    const creds = getRazorpayCredentials();
    if (!creds || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) return null;
    try {
        const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
            headers: { Authorization: basicAuthHeader(creds) },
            cache: "no-store",
            signal: AbortSignal.timeout(3_500),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { method?: string };
        return typeof data.method === "string" && data.method ? data.method.slice(0, 32) : null;
    } catch {
        return null;
    }
}

/**
 * Checks Razorpay directly to see if a pending order was already paid (e.g. mobile UPI app switch
 * where the browser tab reloaded before the JS callback fired). Auto-captures authorized payments.
 */
export async function reconcileRazorpayOrderPayment(
    orderId: string,
    expectedSubunits: number,
): Promise<{ paid: true; paymentId: string; method: string | null } | { paid: false }> {
    const creds = getRazorpayCredentials();
    if (!creds || !/^order_[A-Za-z0-9]+$/.test(orderId)) return { paid: false };

    try {
        const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`, {
            headers: { Authorization: basicAuthHeader(creds) },
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) return { paid: false };
        const data = (await res.json()) as {
            items?: Array<{
                id?: string;
                status?: string;
                amount?: number;
                currency?: string;
                method?: string;
            }>;
        };
        const items = Array.isArray(data.items) ? data.items : [];
        const captured = items.find(
            (p) => p.status === "captured" && typeof p.id === "string" && Number(p.amount) >= expectedSubunits,
        );
        if (captured && captured.id) {
            return {
                paid: true,
                paymentId: captured.id,
                method: typeof captured.method === "string" ? captured.method.slice(0, 32) : null,
            };
        }

        const authorized = items.find(
            (p) => p.status === "authorized" && typeof p.id === "string" && Number(p.amount) >= expectedSubunits,
        );
        if (authorized && authorized.id) {
            // Auto-capture authorized payment so it never auto-refunds after 5 days
            const capRes = await fetch(
                `https://api.razorpay.com/v1/payments/${encodeURIComponent(authorized.id)}/capture`,
                {
                    method: "POST",
                    headers: {
                        Authorization: basicAuthHeader(creds),
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        amount: authorized.amount,
                        currency: authorized.currency || "INR",
                    }),
                    cache: "no-store",
                    signal: AbortSignal.timeout(5_000),
                },
            );
            if (capRes.ok) {
                return {
                    paid: true,
                    paymentId: authorized.id,
                    method: typeof authorized.method === "string" ? authorized.method.slice(0, 32) : null,
                };
            }
        }
        return { paid: false };
    } catch {
        return { paid: false };
    }
}
