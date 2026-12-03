import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizeCuppyConfig } from "./cuppyConfig";
import {
    GOOGLE_TEST_REWARDED_UNIT,
    PRODUCTION_REWARDED_UNIT,
    consumeCuppyCredit,
    getRemainingCuppyCredits,
    grantCuppyBonusCredits,
    resolveEffectiveRewardedAdUnit,
} from "./cuppyRewarded";

function makeMemoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
        get length() {
            return map.size;
        },
        clear() {
            map.clear();
        },
        getItem(key: string) {
            return map.has(key) ? map.get(key)! : null;
        },
        key(index: number) {
            return [...map.keys()][index] ?? null;
        },
        removeItem(key: string) {
            map.delete(key);
        },
        setItem(key: string, value: string) {
            map.set(key, String(value));
        },
    };
}

describe("Cuppy AI 6-Free +5-Rewarded Video Credit Manager", () => {
    const origWin = globalThis.window;

    beforeEach(() => {
        const storage = makeMemoryStorage();
        (globalThis as unknown as { window: unknown }).window = {
            localStorage: storage,
            location: { hostname: "www.birthdaywisher.fun" },
            dispatchEvent: () => true,
        };
    });

    afterEach(() => {
        if (origWin === undefined) {
            delete (globalThis as unknown as { window?: unknown }).window;
        } else {
            (globalThis as unknown as { window: unknown }).window = origWin;
        }
    });

    it("gives 6 free clicks per day, blocks at 0, and unlocks +5 on rewarded ad completion", () => {
        const d1 = new Date("2026-12-03T14:00:00Z");
        expect(getRemainingCuppyCredits(6, d1).remaining).toBe(6);

        for (let i = 0; i < 6; i++) {
            consumeCuppyCredit(d1);
        }
        expect(getRemainingCuppyCredits(6, d1)).toEqual({
            used: 6,
            bonus: 0,
            totalAllowed: 6,
            remaining: 0,
        });

        grantCuppyBonusCredits(5, d1);
        expect(getRemainingCuppyCredits(6, d1)).toEqual({
            used: 6,
            bonus: 5,
            totalAllowed: 11,
            remaining: 5,
        });
    });

    it("resets free credits automatically on a new calendar day", () => {
        const day1 = new Date(2026, 11, 3, 22, 0, 0);
        const day2 = new Date(2026, 11, 4, 9, 0, 0);
        for (let i = 0; i < 6; i++) consumeCuppyCredit(day1);
        expect(getRemainingCuppyCredits(6, day1).remaining).toBe(0);

        expect(getRemainingCuppyCredits(6, day2)).toEqual({
            used: 0,
            bonus: 0,
            totalAllowed: 6,
            remaining: 6,
        });
    });

    it("uses /23404638416/cuppy_rewarded on production and Google sample unit on localhost", () => {
        expect(resolveEffectiveRewardedAdUnit("/23404638416/cuppy_rewarded")).toBe(PRODUCTION_REWARDED_UNIT);

        (globalThis.window as unknown as { location: { hostname: string } }).location.hostname = "localhost";
        expect(resolveEffectiveRewardedAdUnit("/23404638416/cuppy_rewarded")).toBe(GOOGLE_TEST_REWARDED_UNIT);
    });

    it("normalizes CuppyAdminConfig rewarded settings cleanly", () => {
        const cfg = normalizeCuppyConfig({});
        expect(cfg.rewardedEnabled).toBe(true);
        expect(cfg.freeClicksLimit).toBe(6);
        expect(cfg.rewardedBonusClicks).toBe(5);
        expect(cfg.rewardedAdUnit).toBe("/23404638416/cuppy_rewarded");
    });
});
