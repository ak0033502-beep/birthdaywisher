import { describe, expect, it } from "vitest";
import { isApprovedAdHost, NO_ADS_PREFIX } from "./AdSenseLoader";
import { isValidAdSlot } from "./AdUnit";

describe("AdSense route guards & slot validation", () => {
    it("allows only verified birthdaywisher.fun hosts (plus ?ads=1 debug override)", () => {
        expect(isApprovedAdHost("www.birthdaywisher.fun")).toBe(true);
        expect(isApprovedAdHost("birthdaywisher.fun")).toBe(true);
        expect(isApprovedAdHost("birthdaywisher-dsezft.vercel.app")).toBe(false);
        expect(isApprovedAdHost("localhost")).toBe(false);
        expect(isApprovedAdHost("localhost", "?ads=1")).toBe(true);
    });
    it("blocks all ads on wish, wizard, admin, dev, and private partner media kit routes", () => {
        const blocked = [
            "/create",
            "/create?type=anniversary",
            "/wish/721f021723",
            "/w/721f021723",
            "/admin",
            "/admin/login",
            "/partner",
            "/partner/",
            "/dev",
        ];
        for (const path of blocked) {
            const pathname = path.split("?")[0];
            expect(NO_ADS_PREFIX.test(pathname), `expected ${pathname} to be ad-free`).toBe(true);
        }
    });

    it("allows high-viewability ads on content, game, and creator tracker routes", () => {
        const allowed = [
            "/",
            "/use-cases/interactive-birthday-wish",
            "/use-cases/boyfriend-birthday-surprise",
            "/blog/happy-birthday-wishes",
            "/games/blow-the-candles",
            "/birthday-wishes-game",
            "/anniversary",
            "/my-wishes",
            "/dashboard/721f021723",
        ];
        for (const pathname of allowed) {
            expect(NO_ADS_PREFIX.test(pathname), `expected ${pathname} to allow ads`).toBe(false);
        }
    });

    it("validates numeric AdSense slot IDs cleanly", () => {
        expect(isValidAdSlot("3728622203")).toBe(true);
        expect(isValidAdSlot(" 3728622203 ")).toBe(true);
        expect(isValidAdSlot("")).toBe(false);
        expect(isValidAdSlot("abc")).toBe(false);
        expect(isValidAdSlot(undefined)).toBe(false);
    });
});
