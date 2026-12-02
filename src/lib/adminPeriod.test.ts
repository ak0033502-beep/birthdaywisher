import { describe, expect, it } from "vitest";
import { listAdminMonths, resolveAdminPeriod } from "./adminStats";

// Fixed reference point: 2026-12-02 15:00 IST (09:30 UTC)
const FIXED_NOW = new Date("2026-12-02T09:30:00.000Z");

describe("resolveAdminPeriod & listAdminMonths", () => {
    it("resolves Today and Yesterday in IST accurately", () => {
        const today = resolveAdminPeriod({ preset: "today" }, FIXED_NOW);
        expect(today.mode).toBe("today");
        expect(today.startDay).toBe("2026-12-02");
        expect(today.endDay).toBe("2026-12-02");
        expect(today.isSingleDay).toBe(true);
        expect(today.startIso).toBe("2026-12-02T00:00:00+05:30");
        expect(today.endIso).toBe("2026-12-03T00:00:00+05:30");
        expect(today.prevStartIso).toBe("2026-12-01T00:00:00+05:30");

        const yest = resolveAdminPeriod({ preset: "yesterday" }, FIXED_NOW);
        expect(yest.mode).toBe("yesterday");
        expect(yest.startDay).toBe("2026-12-01");
        expect(yest.endDay).toBe("2026-12-01");
        expect(yest.isSingleDay).toBe(true);
    });

    it("resolves full past calendar month and clamps ongoing month to today", () => {
        const nov = resolveAdminPeriod({ month: "2026-11" }, FIXED_NOW);
        expect(nov.mode).toBe("month");
        expect(nov.startDay).toBe("2026-11-01");
        expect(nov.endDay).toBe("2026-11-30");
        expect(nov.spanDays).toBe(30);
        expect(nov.label).toBe("Nov 2026");

        const dec = resolveAdminPeriod({ month: "2026-12" }, FIXED_NOW);
        expect(dec.mode).toBe("month");
        expect(dec.startDay).toBe("2026-12-01");
        expect(dec.endDay).toBe("2026-12-02");
        expect(dec.spanDays).toBe(2);
    });

    it("resolves exact single date and custom multi-day ranges (auto-swapping reversed bounds)", () => {
        const single = resolveAdminPeriod({ date: "2026-11-28" }, FIXED_NOW);
        expect(single.mode).toBe("date");
        expect(single.isSingleDay).toBe(true);
        expect(single.label).toBe("28 Nov 2026");

        const rng = resolveAdminPeriod({ from: "2026-11-25", to: "2026-11-18" }, FIXED_NOW);
        expect(rng.mode).toBe("range");
        expect(rng.startDay).toBe("2026-11-18");
        expect(rng.endDay).toBe("2026-11-25");
        expect(rng.spanDays).toBe(8);
    });

    it("lists months from Nov 2026 through current IST month newest first", () => {
        const months = listAdminMonths(FIXED_NOW);
        expect(months.map((m) => m.value)).toEqual(["2026-12", "2026-11"]);
    });
});
