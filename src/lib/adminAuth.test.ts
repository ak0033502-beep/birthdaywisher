import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    ALLOWED_ADMIN_EMAIL,
    adminConfigured,
    checkAdminEmail,
    checkPassword,
    describeUserAgent,
    hashOtpChallenge,
    makeSessionToken,
    resolveAdminEmail,
    verifyOtpHash,
    verifySessionTokenSync,
} from "./adminAuth";

describe("6-Layer Hardened Admin Auth", () => {
    const origPw = process.env.ADMIN_PASSWORD;
    const origResend = process.env.RESEND_API_KEY;
    const origSecret = process.env.ADMIN_SECRET;

    const CHROME_WIN_131 =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const CHROME_WIN_132 =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36";
    const FIREFOX_WIN =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
    const CURL_LINUX = "curl/8.5.0 (x86_64-pc-linux-gnu)";

    beforeEach(() => {
        process.env.ADMIN_PASSWORD = "TestHardAdminPassword#2026";
        process.env.RESEND_API_KEY = "re_test_dummy_key_12345";
        process.env.ADMIN_SECRET = "unit_test_secret_v2";
    });

    afterEach(() => {
        if (origPw === undefined) delete process.env.ADMIN_PASSWORD;
        else process.env.ADMIN_PASSWORD = origPw;
        if (origResend === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = origResend;
        if (origSecret === undefined) delete process.env.ADMIN_SECRET;
        else process.env.ADMIN_SECRET = origSecret;
    });

    it("locks admin email strictly to akalloverservices@gmail.com and ak0033502@gmail.com", () => {
        expect(ALLOWED_ADMIN_EMAIL).toBe("akalloverservices@gmail.com");
        expect(checkAdminEmail("akalloverservices@gmail.com")).toBe(true);
        expect(checkAdminEmail("  AkalloverServices@GMAIL.com ")).toBe(true);
        expect(resolveAdminEmail("  AK0033502@gmail.com ")).toBe("ak0033502@gmail.com");
        expect(checkAdminEmail("ak0033502@gmail.com")).toBe(true);

        expect(checkAdminEmail("someoneelse@gmail.com")).toBe(false);
        expect(checkAdminEmail("akalloverservices@yahoo.com")).toBe(false);
        expect(checkAdminEmail("ak0033502+test@gmail.com")).toBe(false);
        expect(checkAdminEmail("akalloverservices+test@gmail.com")).toBe(false);
        expect(checkAdminEmail("")).toBe(false);
        expect(checkAdminEmail(null)).toBe(false);
        expect(checkAdminEmail(undefined)).toBe(false);
    });

    it("requires both a >=8 char ADMIN_PASSWORD and RESEND_API_KEY to be configured", () => {
        expect(adminConfigured()).toBe(true);

        process.env.RESEND_API_KEY = "";
        expect(adminConfigured()).toBe(false);

        process.env.RESEND_API_KEY = "re_test_dummy_key_12345";
        process.env.ADMIN_PASSWORD = "short";
        expect(adminConfigured()).toBe(false);
        expect(checkPassword("short")).toBe(false);
    });

    it("verifies ADMIN_PASSWORD in constant time", () => {
        expect(checkPassword("TestHardAdminPassword#2026")).toBe(true);
        expect(checkPassword("  TestHardAdminPassword#2026  ")).toBe(true);
        expect(checkPassword("WrongPassword#2026")).toBe(false);
        expect(checkPassword("")).toBe(false);
        expect(checkPassword(12345)).toBe(false);
    });

    it("binds 6-digit OTP HMAC to challengeId, owner email, and client ipHash", () => {
        const challengeId = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
        const ipHash = "iphash_owner_net";
        const otpHash = hashOtpChallenge(challengeId, "482915", ipHash, "ak0033502@gmail.com");

        expect(verifyOtpHash(otpHash, challengeId, "482915", ipHash, "ak0033502@gmail.com")).toBe(true);
        expect(verifyOtpHash(otpHash, challengeId, "482915", ipHash, "akalloverservices@gmail.com")).toBe(false);
        expect(verifyOtpHash(otpHash, challengeId, "482916", ipHash, "ak0033502@gmail.com")).toBe(false);
        expect(verifyOtpHash(otpHash, "00000000000000000000000000000000", "482915", ipHash, "ak0033502@gmail.com")).toBe(false);
        expect(verifyOtpHash(otpHash, challengeId, "482915", "different_ip_hash", "ak0033502@gmail.com")).toBe(false);
        expect(verifyOtpHash(otpHash, challengeId, "12ab56", ipHash, "ak0033502@gmail.com")).toBe(false);
    });

    it("binds v2 session cookies to OS+Browser fingerprint and revocation epoch, and rejects legacy v1 tokens", () => {
        const token = makeSessionToken(CHROME_WIN_131, 3);

        // Same OS + Browser family (including minor browser auto-updates) passes
        expect(verifySessionTokenSync(token, CHROME_WIN_131, 3)).toBe(true);
        expect(verifySessionTokenSync(token, CHROME_WIN_132, 3)).toBe(true);

        // Stolen cookie replayed on another browser or OS is rejected
        expect(verifySessionTokenSync(token, FIREFOX_WIN, 3)).toBe(false);
        expect(verifySessionTokenSync(token, CURL_LINUX, 3)).toBe(false);

        // Global Kill-Switch (bumped epoch) immediately invalidates existing tokens
        expect(verifySessionTokenSync(token, CHROME_WIN_131, 4)).toBe(false);

        // Tampered payload or legacy v1 `exp.sig` format is rejected
        const tampered = token.replace("v2.", "v1.");
        expect(verifySessionTokenSync(tampered, CHROME_WIN_131, 3)).toBe(false);
        expect(verifySessionTokenSync("1999999999.deadbeef", CHROME_WIN_131, 3)).toBe(false);
    });

    it("describes user-agent cleanly for security emails", () => {
        expect(describeUserAgent(CHROME_WIN_131)).toBe("Chrome on Windows");
        expect(describeUserAgent(FIREFOX_WIN)).toBe("Firefox on Windows");
    });
});
