import { describe, expect, it } from "vitest";
import { VAULT_FREE_LIMIT, getVaultRegionConfig, resolveVaultRegion } from "./vaultPricing";

describe("vaultPricing", () => {
    it("enforces 200 free launch spots", () => {
        expect(VAULT_FREE_LIMIT).toBe(200);
    });

    it("resolves India (IN), UK (GB), and Global (USD) accurately", () => {
        expect(resolveVaultRegion("IN")).toEqual({ region: "IN", country: "IN" });
        expect(resolveVaultRegion("gb")).toEqual({ region: "GB", country: "GB" });
        expect(resolveVaultRegion("US")).toEqual({ region: "GLOBAL", country: "US" });
        expect(resolveVaultRegion("CA")).toEqual({ region: "GLOBAL", country: "CA" });
        expect(resolveVaultRegion(null, "Asia/Kolkata")).toEqual({ region: "IN", country: "IN" });
        expect(resolveVaultRegion(null, "Europe/London")).toEqual({ region: "GB", country: "GB" });
        expect(resolveVaultRegion(null, "America/New_York")).toEqual({ region: "GLOBAL", country: "US" });
    });

    it("returns ₹49 / ₹149 for India, £1.99 / £3.99 for UK, and $2.49 / $4.99 for Global", () => {
        const inCfg = getVaultRegionConfig("IN");
        expect(inCfg.plans[0]).toMatchObject({ id: "30d", price: 49, amountSubunits: 4900, displayPrice: "₹49", days: 30 });
        expect(inCfg.plans[1]).toMatchObject({ id: "1y", price: 149, amountSubunits: 14900, displayPrice: "₹149", days: 365 });

        const gbCfg = getVaultRegionConfig("GB");
        expect(gbCfg.plans[0]).toMatchObject({ id: "30d", price: 1.99, amountSubunits: 199, displayPrice: "£1.99", days: 30 });
        expect(gbCfg.plans[1]).toMatchObject({ id: "1y", price: 3.99, amountSubunits: 399, displayPrice: "£3.99", days: 365 });

        const usCfg = getVaultRegionConfig("GLOBAL");
        expect(usCfg.plans[0]).toMatchObject({ id: "30d", price: 2.49, amountSubunits: 249, displayPrice: "$2.49", days: 30 });
        expect(usCfg.plans[1]).toMatchObject({ id: "1y", price: 4.99, amountSubunits: 499, displayPrice: "$4.99", days: 365 });
    });
});
