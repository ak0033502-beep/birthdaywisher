import crypto from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    computeRazorpaySettlementFromEntity,
    getRazorpayCredentials,
    getRazorpayKeyMode,
    isRazorpayConfigured,
    shouldUseRazorpayForRegion,
    verifyRazorpayPaymentSignature,
    verifyRazorpayWebhookSignature,
} from "@/lib/razorpay";
import {
    formatVaultPrice,
    getVaultRegionConfig,
    resolveVaultRegion,
} from "@/lib/vaultPricing";

describe("Memory Vault Locked Regional Pricing", () => {
    it("locks India pricing to ₹49 (4900 paise) for 30d and ₹149 (14900 paise) for 1y", () => {
        const cfg = getVaultRegionConfig("IN");
        expect(cfg.currency).toBe("INR");
        expect(cfg.plans[0]).toMatchObject({
            id: "30d",
            days: 30,
            currency: "INR",
            price: 49,
            amountSubunits: 4900,
            displayPrice: "₹49",
        });
        expect(cfg.plans[1]).toMatchObject({
            id: "1y",
            days: 365,
            currency: "INR",
            price: 149,
            amountSubunits: 14900,
            displayPrice: "₹149",
        });
    });

    it("locks Global USD pricing to $2.49 (249 cents) for 30d and $4.99 (499 cents) for 1y", () => {
        const cfg = getVaultRegionConfig("GLOBAL");
        expect(cfg.currency).toBe("USD");
        expect(cfg.plans[0]).toMatchObject({
            id: "30d",
            days: 30,
            currency: "USD",
            price: 2.49,
            amountSubunits: 249,
            displayPrice: "$2.49",
        });
        expect(cfg.plans[1]).toMatchObject({
            id: "1y",
            days: 365,
            currency: "USD",
            price: 4.99,
            amountSubunits: 499,
            displayPrice: "$4.99",
        });
    });

    it("locks UK GBP pricing to £1.99 (199 pence) for 30d and £3.99 (399 pence) for 1y", () => {
        const cfg = getVaultRegionConfig("GB");
        expect(cfg.currency).toBe("GBP");
        expect(cfg.plans[0]).toMatchObject({
            id: "30d",
            days: 30,
            currency: "GBP",
            price: 1.99,
            amountSubunits: 199,
            displayPrice: "£1.99",
        });
        expect(cfg.plans[1]).toMatchObject({
            id: "1y",
            days: 365,
            currency: "GBP",
            price: 3.99,
            amountSubunits: 399,
            displayPrice: "£3.99",
        });
    });

    it("resolves country headers and timezone fallbacks accurately", () => {
        expect(resolveVaultRegion("IN", "")).toEqual({ region: "IN", country: "IN" });
        expect(resolveVaultRegion("GB", "")).toEqual({ region: "GB", country: "GB" });
        expect(resolveVaultRegion("US", "Asia/Kolkata")).toEqual({ region: "GLOBAL", country: "US" });
        expect(resolveVaultRegion(null, "Asia/Kolkata")).toEqual({ region: "IN", country: "IN" });
        expect(resolveVaultRegion(null, "Europe/London")).toEqual({ region: "GB", country: "GB" });
        expect(resolveVaultRegion(null, "America/Chicago")).toEqual({ region: "GLOBAL", country: "US" });
        expect(formatVaultPrice("INR", 149)).toBe("₹149");
        expect(formatVaultPrice("USD", 4.99)).toBe("$4.99");
        expect(formatVaultPrice("GBP", 3.99)).toBe("£3.99");
    });
});

describe("Razorpay HMAC-SHA256 Security & Key Mode Detection", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("detects test, live, and unconfigured key modes cleanly", () => {
        vi.stubEnv("RAZORPAY_KEY_ID", "");
        vi.stubEnv("RAZORPAY_KEY_SECRET", "");
        expect(isRazorpayConfigured()).toBe(false);
        expect(getRazorpayKeyMode()).toBe("unconfigured");

        vi.stubEnv("RAZORPAY_KEY_ID", `${"rzp"}_test_Sample123`);
        vi.stubEnv("RAZORPAY_KEY_SECRET", "testSecretXYZ");
        expect(isRazorpayConfigured()).toBe(true);
        expect(getRazorpayKeyMode()).toBe("test");
        expect(getRazorpayCredentials()?.mode).toBe("test");

        vi.stubEnv("RAZORPAY_KEY_ID", `${"rzp"}_live_Sample999`);
        vi.stubEnv("RAZORPAY_KEY_SECRET", "liveSecretXYZ");
        expect(getRazorpayKeyMode()).toBe("live");
        // India gets paid Razorpay while International stays on Free Early Claim until approved
        expect(shouldUseRazorpayForRegion("IN", false)).toBe(true);
        expect(shouldUseRazorpayForRegion("GLOBAL", false)).toBe(false);
        expect(shouldUseRazorpayForRegion("GB", false)).toBe(false);
        // Once International is toggled ON after bank approval, all regions use Razorpay
        expect(shouldUseRazorpayForRegion("GLOBAL", true)).toBe(true);
        expect(shouldUseRazorpayForRegion("GB", true)).toBe(true);
    });

    it("verifies valid Razorpay payment HMAC-SHA256 signatures and rejects tampering", () => {
        const secret = "unit_test_razorpay_secret_key";
        const orderId = "order_UCdVQDY6zSX8Pm";
        const paymentId = "pay_UCdVTest998877";
        const validSig = crypto
            .createHmac("sha256", secret)
            .update(`${orderId}|${paymentId}`)
            .digest("hex");

        expect(
            verifyRazorpayPaymentSignature({
                orderId,
                paymentId,
                signature: validSig,
                keySecret: secret,
            }),
        ).toBe(true);

        // Tampered orderId
        expect(
            verifyRazorpayPaymentSignature({
                orderId: "order_TamperedOther",
                paymentId,
                signature: validSig,
                keySecret: secret,
            }),
        ).toBe(false);

        // Tampered signature character
        const flipped = (validSig[0] === "a" ? "b" : "a") + validSig.slice(1);
        expect(
            verifyRazorpayPaymentSignature({
                orderId,
                paymentId,
                signature: flipped,
                keySecret: secret,
            }),
        ).toBe(false);

        // Malformed non-hex signature
        expect(
            verifyRazorpayPaymentSignature({
                orderId,
                paymentId,
                signature: "not-a-valid-64-char-hex",
                keySecret: secret,
            }),
        ).toBe(false);
    });

    it("verifies valid Razorpay webhook signatures and rejects altered payloads", () => {
        const whSecret = "webhook_secret_key_2026";
        const rawBody = JSON.stringify({
            event: "order.paid",
            payload: { payment: { entity: { id: "pay_123", order_id: "order_456" } } },
        });
        const validSig = crypto.createHmac("sha256", whSecret).update(rawBody).digest("hex");

        expect(
            verifyRazorpayWebhookSignature({
                rawBody,
                signature: validSig,
                webhookSecret: whSecret,
            }),
        ).toBe(true);

        expect(
            verifyRazorpayWebhookSignature({
                rawBody: rawBody.replace("order_456", "order_999"),
                signature: validSig,
                webhookSecret: whSecret,
            }),
        ).toBe(false);
    });

    it("computes exact bank settlement profit (₹49.00 - ₹1.16 fee/GST = ₹47.84 net profit)", () => {
        const res = computeRazorpaySettlementFromEntity({
            amount: 4900,
            currency: "INR",
            fee: 116,
            tax: 18,
            method: "upi",
        });
        expect(res).toEqual({
            method: "upi",
            grossInr: 49,
            totalFeeInr: 1.16,
            gstTaxInr: 0.18,
            netProfitInr: 47.84,
        });
    });
});
