export type VaultRegion = "IN" | "GB" | "GLOBAL";
export type VaultPlanId = "30d" | "1y";
export type VaultSurface = "finish" | "game_finish" | "finale" | "dashboard";
export type VaultCurrency = "INR" | "GBP" | "USD";

export const VAULT_FREE_LIMIT = 200;
export const SELF_DESTRUCT_WINDOW_MS = 10 * 3600 * 1000;

export function formatVaultCountdown(remainingMs: number): {
    clock: string;
    pctLeft: number;
    isUrgent: boolean;
    isOverdue: boolean;
} {
    if (remainingMs <= 0) {
        return { clock: "00h : 00m : 00s", pctLeft: 2, isUrgent: true, isOverdue: true };
    }
    const totalSec = Math.floor(remainingMs / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    const pctLeft = Math.min(100, Math.max(3, Math.round((remainingMs / SELF_DESTRUCT_WINDOW_MS) * 100)));
    return {
        clock: `${pad(hrs)}h : ${pad(mins)}m : ${pad(secs)}s`,
        pctLeft,
        isUrgent: remainingMs <= 2 * 3600 * 1000,
        isOverdue: false,
    };
}

export function getMonthlyEquivalentHint(currency: string, price: number): string {
    if (currency === "INR") {
        return `≈ ₹${Math.max(1, Math.round(price / 12))}/mo`;
    }
    if (currency === "GBP") {
        return `≈ £${(price / 12).toFixed(2)}/mo`;
    }
    return `≈ $${(price / 12).toFixed(2)}/mo`;
}

export interface VaultPlanOffer {
    id: VaultPlanId;
    label: string;
    days: number;
    currency: VaultCurrency;
    price: number;
    /** Exact Razorpay subunit integer (paise / pence / cents) */
    amountSubunits: number;
    /** Fallback INR subunit amount if an account's international currency settlement is still pending review */
    fallbackInrSubunits: number;
    fallbackInrPrice: number;
    displayPrice: string;
    badge?: string;
}

export interface VaultRegionConfig {
    region: VaultRegion;
    currency: VaultCurrency;
    title: string;
    subtext: string;
    paidSuccessTitle: string;
    paidSuccessNote: string;
    freeGiftTitle: string;
    freeGiftNote: string;
    plans: [VaultPlanOffer, VaultPlanOffer];
}

export function resolveVaultRegion(countryHeader?: string | null, tzHint?: string | null): {
    region: VaultRegion;
    country: string;
} {
    const rawCountry = (countryHeader || "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(rawCountry) && rawCountry !== "XX") {
        if (rawCountry === "IN") return { region: "IN", country: "IN" };
        if (rawCountry === "GB" || rawCountry === "UK") return { region: "GB", country: "GB" };
        return { region: "GLOBAL", country: rawCountry };
    }

    // Fallback when running locally without Vercel geo headers
    const tz = (tzHint || "").trim();
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") {
        return { region: "IN", country: "IN" };
    }
    if (tz === "Europe/London") {
        return { region: "GB", country: "GB" };
    }
    return { region: "GLOBAL", country: "US" };
}

export function formatVaultPrice(currency: VaultCurrency | string, price: number): string {
    if (currency === "INR") return `₹${Math.round(price)}`;
    if (currency === "GBP") return `£${price.toFixed(2)}`;
    return `$${price.toFixed(2)}`;
}

export function getVaultRegionConfig(region: VaultRegion): VaultRegionConfig {
    if (region === "IN") {
        return {
            region: "IN",
            currency: "INR",
            title: "Keep This Wish Alive",
            subtext: "Save your photos, voice note & magic link so they don't disappear after 10 hours. Instant UPI & Card unlock.",
            paidSuccessTitle: "Memory Vault Unlocked!",
            paidSuccessNote: "Your photos, voice note & surprise link are safely locked in Memory Vault.",
            freeGiftTitle: "Surprise! Unlocked 100% FREE for You!",
            freeGiftNote: "You didn't have to pay ₹1 — our early supporters received Memory Vault free!",
            plans: [
                {
                    id: "30d",
                    label: "30 Days",
                    days: 30,
                    currency: "INR",
                    price: 49,
                    amountSubunits: 4900,
                    fallbackInrSubunits: 4900,
                    fallbackInrPrice: 49,
                    displayPrice: "₹49",
                },
                {
                    id: "1y",
                    label: "1 Full Year",
                    days: 365,
                    currency: "INR",
                    price: 149,
                    amountSubunits: 14900,
                    fallbackInrSubunits: 14900,
                    fallbackInrPrice: 149,
                    displayPrice: "₹149",
                    badge: "Best Value · Save 75%",
                },
            ],
        };
    }

    if (region === "GB") {
        return {
            region: "GB",
            currency: "GBP",
            title: "Keep This Wish Alive",
            subtext: "Save your photos, voice note & magic link so you can revisit anytime. Costs less than a paper card!",
            paidSuccessTitle: "Memory Vault Unlocked!",
            paidSuccessNote: "Your photos, voice note & surprise link are safely locked in Memory Vault.",
            freeGiftTitle: "Surprise! Unlocked 100% FREE for You!",
            freeGiftNote: "You paid £0 today — our early supporters received Memory Vault free!",
            plans: [
                {
                    id: "30d",
                    label: "30 Days",
                    days: 30,
                    currency: "GBP",
                    price: 1.99,
                    amountSubunits: 199,
                    fallbackInrSubunits: 21000,
                    fallbackInrPrice: 210,
                    displayPrice: "£1.99",
                },
                {
                    id: "1y",
                    label: "1 Full Year",
                    days: 365,
                    currency: "GBP",
                    price: 3.99,
                    amountSubunits: 399,
                    fallbackInrSubunits: 42000,
                    fallbackInrPrice: 420,
                    displayPrice: "£3.99",
                    badge: "Best Value",
                },
            ],
        };
    }

    return {
        region: "GLOBAL",
        currency: "USD",
        title: "Keep This Wish Alive",
        subtext: "Save your photos, voice note & magic link so you can revisit anytime. Costs less than a paper card!",
        paidSuccessTitle: "Memory Vault Unlocked!",
        paidSuccessNote: "Your photos, voice note & surprise link are safely locked in Memory Vault.",
        freeGiftTitle: "Surprise! Unlocked 100% FREE for You!",
        freeGiftNote: "You paid $0 today — our early supporters received Memory Vault free!",
        plans: [
            {
                id: "30d",
                label: "30 Days",
                days: 30,
                currency: "USD",
                price: 2.49,
                amountSubunits: 249,
                fallbackInrSubunits: 21000,
                fallbackInrPrice: 210,
                displayPrice: "$2.49",
            },
            {
                id: "1y",
                label: "1 Full Year",
                days: 365,
                currency: "USD",
                price: 4.99,
                amountSubunits: 499,
                fallbackInrSubunits: 42000,
                fallbackInrPrice: 420,
                displayPrice: "$4.99",
                badge: "Best Value",
            },
        ],
    };
}
