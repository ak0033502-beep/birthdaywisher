/**
 * Admin dashboard queries. Read-only except: ensureAnalytics() (creates tables if missing) and
 * backfillLedger() (adds anonymous metadata rows for wishes that existed before the ledger).
 */
import "@/lib/netFix";
import { sql } from "@vercel/postgres";
import { v2 as cloudinary } from "cloudinary";
import { ensureAnalytics, kvGet, ledgerWishCreated } from "@/lib/analytics";
import { getB2DetailedTelemetry, getB2UsageSummary, type B2UsageSummary } from "@/lib/b2Storage";
import { ensureReviewsTable } from "@/lib/reviews";
import { ensureDb } from "@/lib/db";
import { getCuppyConfig } from "@/lib/cuppyConfig";
import { getRazorpayKeyMode, getVaultCheckoutPolicy } from "@/lib/razorpay";
import { VAULT_FREE_LIMIT } from "@/lib/vaultPricing";

cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });

type Row = Record<string, unknown>;
export type Count = { key: string; n: number };
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v) || 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/* ======================= IST Date / Month / Range Period Resolver ======================= */

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const YMD_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export type AdminPeriodMode = "today" | "yesterday" | "days" | "month" | "date" | "range";

export interface AdminPeriod {
    mode: AdminPeriodMode;
    startDay: string;       // Inclusive YYYY-MM-DD (IST)
    endDay: string;         // Inclusive YYYY-MM-DD (IST)
    startIso: string;       // Inclusive TIMESTAMPTZ (+05:30)
    endIso: string;         // Exclusive TIMESTAMPTZ (+05:30)
    prevStartIso: string;   // Previous equal-length window start
    prevEndIso: string;     // Previous equal-length window end
    spanDays: number;       // Number of days (>= 1)
    isSingleDay: boolean;   // True when startDay === endDay (renders 24h hourly trend!)
    daysParam?: number;     // 7 | 30 | 90 when mode === 'days'
    monthParam?: string;    // YYYY-MM when mode === 'month'
    label: string;          // Human display label (e.g. "Nov 2026", "28 Nov 2026", "Last 30 days")
    prevHint: string;       // KPI comparison hint (e.g. "vs yesterday", "vs prev 30d")
    queryString: string;    // Canonical URL query fragment without leading '&' (e.g. "month=2026-11")
}

export interface AdminPeriodSearchParams {
    preset?: string;
    days?: string | number;
    month?: string;
    date?: string;
    from?: string;
    to?: string;
}

export type AdminPeriodArg = number | AdminPeriod | AdminPeriodSearchParams;

export function getTodayIstYmd(now = new Date()): string {
    // Asia/Kolkata is fixed UTC+05:30 year-round (no DST)
    return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function isValidYmd(s: string): boolean {
    if (!YMD_RE.test(s)) return false;
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function addDaysYmd(ymd: string, delta: number): string {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function diffDaysInclusive(startYmd: string, endYmd: string): number {
    const [y1, m1, d1] = startYmd.split("-").map(Number);
    const [y2, m2, d2] = endYmd.split("-").map(Number);
    return Math.max(1, Math.floor((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000) + 1);
}

function lastDayOfMonthYmd(ym: string): string {
    const [y, m] = ym.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function fmtHumanDate(ymd: string, includeYear = true): string {
    const [y, m, d] = ymd.split("-").map(Number);
    return includeYear ? `${d} ${MONTH_SHORT[m - 1]} ${y}` : `${d} ${MONTH_SHORT[m - 1]}`;
}

function fmtHumanMonth(ym: string): string {
    const [y, m] = ym.split("-").map(Number);
    return `${MONTH_SHORT[m - 1]} ${y}`;
}

function finalizePeriod(opts: {
    mode: AdminPeriodMode;
    startDay: string;
    endDay: string;
    label: string;
    prevHint?: string;
    queryString: string;
    daysParam?: number;
    monthParam?: string;
}): AdminPeriod {
    const spanDays = diffDaysInclusive(opts.startDay, opts.endDay);
    const endExclusive = addDaysYmd(opts.endDay, 1);
    const prevStartDay = addDaysYmd(opts.startDay, -spanDays);
    const startIso = `${opts.startDay}T00:00:00+05:30`;
    const endIso = `${endExclusive}T00:00:00+05:30`;
    const prevStartIso = `${prevStartDay}T00:00:00+05:30`;
    const prevEndIso = startIso;
    const prevHint =
        opts.prevHint ??
        (spanDays === 1 ? `vs ${fmtHumanDate(prevStartDay, false)}` : `vs prev ${spanDays}d`);

    return {
        mode: opts.mode,
        startDay: opts.startDay,
        endDay: opts.endDay,
        startIso,
        endIso,
        prevStartIso,
        prevEndIso,
        spanDays,
        isSingleDay: spanDays === 1,
        daysParam: opts.daysParam,
        monthParam: opts.monthParam,
        label: opts.label,
        prevHint,
        queryString: opts.queryString,
    };
}

/** Lists selectable months from Nov 2026 (site launch) through the current IST month, newest first. */
export function listAdminMonths(now = new Date()): Array<{ value: string; label: string }> {
    const todayYm = getTodayIstYmd(now).slice(0, 7);
    const [endY, endM] = todayYm.split("-").map(Number);
    const out: Array<{ value: string; label: string }> = [];
    let y = 2026;
    let m = 11;
    while (y < endY || (y === endY && m <= endM)) {
        const ym = `${y}-${String(m).padStart(2, "0")}`;
        out.push({ value: ym, label: fmtHumanMonth(ym) });
        m++;
        if (m > 12) {
            m = 1;
            y++;
        }
    }
    return out.reverse();
}

export function resolveAdminPeriod(input?: AdminPeriodArg, now = new Date()): AdminPeriod {
    if (input && typeof input === "object" && "startIso" in input && "endIso" in input) {
        return input;
    }

    const today = getTodayIstYmd(now);

    if (typeof input === "number") {
        const d = Math.max(1, Math.min(366, Math.round(input)));
        if (d === 1) {
            return finalizePeriod({
                mode: "today",
                startDay: today,
                endDay: today,
                label: `Today (${fmtHumanDate(today, false)})`,
                prevHint: "vs yesterday",
                queryString: "preset=today",
            });
        }
        return finalizePeriod({
            mode: "days",
            startDay: addDaysYmd(today, -(d - 1)),
            endDay: today,
            label: `Last ${d} days`,
            prevHint: `vs previous ${d}d`,
            queryString: `days=${d}`,
            daysParam: d,
        });
    }

    const sp = input || {};

    // 1. Preset: today / yesterday
    if (sp.preset === "today") {
        return finalizePeriod({
            mode: "today",
            startDay: today,
            endDay: today,
            label: `Today (${fmtHumanDate(today, false)})`,
            prevHint: "vs yesterday",
            queryString: "preset=today",
        });
    }
    if (sp.preset === "yesterday") {
        const yest = addDaysYmd(today, -1);
        return finalizePeriod({
            mode: "yesterday",
            startDay: yest,
            endDay: yest,
            label: `Yesterday (${fmtHumanDate(yest, false)})`,
            prevHint: `vs ${fmtHumanDate(addDaysYmd(today, -2), false)}`,
            queryString: "preset=yesterday",
        });
    }

    // 2. Single exact date (?date=YYYY-MM-DD)
    const rawDate = typeof sp.date === "string" ? sp.date.trim() : "";
    if (rawDate && isValidYmd(rawDate)) {
        const clamped = rawDate > today ? today : rawDate;
        return finalizePeriod({
            mode: "date",
            startDay: clamped,
            endDay: clamped,
            label: fmtHumanDate(clamped, true),
            queryString: `date=${clamped}`,
        });
    }

    // 3. Custom From -> To range (?from=YYYY-MM-DD&to=YYYY-MM-DD)
    const rawFrom = typeof sp.from === "string" ? sp.from.trim() : "";
    const rawTo = typeof sp.to === "string" ? sp.to.trim() : "";
    if (rawFrom && isValidYmd(rawFrom)) {
        let sDay = rawFrom > today ? today : rawFrom;
        let eDay = rawTo && isValidYmd(rawTo) ? (rawTo > today ? today : rawTo) : sDay;
        if (sDay > eDay) [sDay, eDay] = [eDay, sDay];
        if (diffDaysInclusive(sDay, eDay) > 366) {
            sDay = addDaysYmd(eDay, -365);
        }
        if (sDay === eDay) {
            return finalizePeriod({
                mode: "date",
                startDay: sDay,
                endDay: eDay,
                label: fmtHumanDate(sDay, true),
                queryString: `date=${sDay}`,
            });
        }
        const sameYear = sDay.slice(0, 4) === eDay.slice(0, 4);
        return finalizePeriod({
            mode: "range",
            startDay: sDay,
            endDay: eDay,
            label: `${fmtHumanDate(sDay, !sameYear)} – ${fmtHumanDate(eDay, true)}`,
            queryString: `from=${sDay}&to=${eDay}`,
        });
    }

    // 4. Specific Calendar Month (?month=YYYY-MM)
    const rawMonth = typeof sp.month === "string" ? sp.month.trim() : "";
    if (rawMonth && YM_RE.test(rawMonth)) {
        const mStart = `${rawMonth}-01`;
        const mLast = lastDayOfMonthYmd(rawMonth);
        const startDay = mStart > today ? `${today.slice(0, 7)}-01` : mStart;
        const endDay = mLast > today ? today : mLast;
        const ym = startDay.slice(0, 7);
        return finalizePeriod({
            mode: "month",
            startDay,
            endDay,
            label: fmtHumanMonth(ym),
            queryString: `month=${ym}`,
            monthParam: ym,
        });
    }

    // 5. Rolling N days (?days=7 | 30 | 90, default 30)
    const parsedDays = Number(sp.days);
    const d = [7, 30, 90].includes(parsedDays) ? parsedDays : 30;
    return finalizePeriod({
        mode: "days",
        startDay: addDaysYmd(today, -(d - 1)),
        endDay: today,
        label: `Last ${d} days`,
        prevHint: `vs previous ${d}d`,
        queryString: `days=${d}`,
        daysParam: d,
    });
}

function fmtHourShort(h: number): string {
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12} ${ampm}`;
}

/* Run at most 6 queries at a time (the serverless driver times out with dozens of parallel requests)
   and retry once on a connection error. */
let active = 0;
const waiting: Array<() => void> = [];
let lastDbErrorMsg = "";
let lastDbErrorAt = 0;

export function getLastAdminDbError(): string | null {
    if (!lastDbErrorMsg || Date.now() - lastDbErrorAt > 60_000) return null;
    return lastDbErrorMsg;
}

async function limited<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= 6) await new Promise<void>((r) => waiting.push(r));
    active++;
    try { return await fn(); } finally { active--; waiting.shift()?.(); }
}
async function safe<T>(fn: () => Promise<T>, fallback: T, label: string): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await limited(fn);
            if (lastDbErrorMsg && Date.now() - lastDbErrorAt > 5_000) lastDbErrorMsg = "";
            return res;
        } catch (e) {
            const msg = String((e as Error)?.message || e);
            const conn = /fetch failed|connect|timeout/i.test(msg);
            if (attempt === 0 && conn) continue;
            lastDbErrorMsg = msg.slice(0, 260);
            lastDbErrorAt = Date.now();
            console.error(`[admin] ${label} failed:`, msg);
            return fallback;
        }
    }
    return fallback;
}
const counts = (rows: Row[], k = "key", n = "n"): Count[] => rows.map((r) => ({ key: str(r[k]) || "(none)", n: num(r[n]) }));

const gBackfill = globalThis as unknown as { __bwBackfillAt?: number };

/** Add ledger rows for wishes created before the ledger existed (max 500 per call, cached 10 min). */
export async function backfillLedger(): Promise<number> {
    if (gBackfill.__bwBackfillAt && Date.now() - gBackfill.__bwBackfillAt < 10 * 60 * 1000) return 0;
    await ensureAnalytics();
    const { rows } = await limited(() => sql`
        SELECT w.id, w.data, w.custom_slug, w.created_at, w.opened_at, w.view_count FROM wishes w
        LEFT JOIN wish_ledger l ON l.wish_id = w.id WHERE l.wish_id IS NULL LIMIT 500`);
    for (const r of rows) {
        await ledgerWishCreated(r.id, r.data, !!r.custom_slug);
        await limited(() => sql`UPDATE wish_ledger SET created_at = ${r.created_at}, opened_at = ${r.opened_at}, views = ${num(r.view_count)} WHERE wish_id = ${r.id}`);
    }
    gBackfill.__bwBackfillAt = Date.now();
    return rows.length;
}

/* ======================= 1. Overview ======================= */
export async function getOverview(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [cur, prev, visitors, prevVisitors, series, allTime, types, rewardRows] = await Promise.all([
        safe(
            () => sql`
                SELECT COUNT(*) n, COUNT(opened_at) opened, COALESCE(AVG(views),0) views,
                       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (opened_at - created_at))) FILTER (WHERE opened_at IS NOT NULL) open_secs
                FROM wish_ledger
                WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "overview.cur",
        ),
        safe(
            () => sql`
                SELECT COUNT(*) n, COUNT(opened_at) opened
                FROM wish_ledger
                WHERE created_at >= ${p.prevStartIso}::timestamptz AND created_at < ${p.prevEndIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "overview.prev",
        ),
        safe(
            () => sql`
                SELECT COUNT(DISTINCT sid) v, COUNT(*) pv
                FROM site_events
                WHERE name = 'page_view' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "overview.visitors",
        ),
        safe(
            () => sql`
                SELECT COUNT(DISTINCT sid) v
                FROM site_events
                WHERE name = 'page_view' AND ts >= ${p.prevStartIso}::timestamptz AND ts < ${p.prevEndIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "overview.prevVisitors",
        ),
        p.isSingleDay
            ? safe(
                  () => sql`
                      WITH hrs AS (SELECT generate_series(0, 23) AS hr),
                      wc AS (
                          SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr, COUNT(*)::int AS n
                          FROM wish_ledger
                          WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      wo AS (
                          SELECT EXTRACT(HOUR FROM (opened_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr, COUNT(*)::int AS n
                          FROM wish_ledger
                          WHERE opened_at >= ${p.startIso}::timestamptz AND opened_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      ev AS (
                          SELECT EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr, COUNT(DISTINCT sid)::int AS v
                          FROM site_events
                          WHERE name = 'page_view' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT hrs.hr AS bucket,
                             COALESCE(wc.n, 0) AS created,
                             COALESCE(wo.n, 0) AS opened,
                             COALESCE(ev.v, 0) AS visitors
                      FROM hrs
                      LEFT JOIN wc ON wc.hr = hrs.hr
                      LEFT JOIN wo ON wo.hr = hrs.hr
                      LEFT JOIN ev ON ev.hr = hrs.hr
                      ORDER BY hrs.hr
                  `,
                  { rows: [] as Row[] } as never,
                  "overview.seriesHourly",
              )
            : safe(
                  () => sql`
                      WITH d AS (
                          SELECT generate_series(${p.startDay}::date, ${p.endDay}::date, '1 day')::date AS day
                      ),
                      wc AS (
                          SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*)::int AS n
                          FROM wish_ledger
                          WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      wo AS (
                          SELECT (opened_at AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*)::int AS n
                          FROM wish_ledger
                          WHERE opened_at >= ${p.startIso}::timestamptz AND opened_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      ev AS (
                          SELECT (ts AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(DISTINCT sid)::int AS v
                          FROM site_events
                          WHERE name = 'page_view' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
                             COALESCE(wc.n, 0) AS created,
                             COALESCE(wo.n, 0) AS opened,
                             COALESCE(ev.v, 0) AS visitors
                      FROM d
                      LEFT JOIN wc ON wc.day = d.day
                      LEFT JOIN wo ON wo.day = d.day
                      LEFT JOIN ev ON ev.day = d.day
                      ORDER BY d.day
                  `,
                  { rows: [] as Row[] } as never,
                  "overview.series",
              ),
        safe(() => sql`SELECT COUNT(*) n, COUNT(opened_at) opened, MIN(created_at) since FROM wish_ledger`, { rows: [] as Row[] } as never, "overview.allTime"),
        safe(
            () => sql`
                SELECT COALESCE(wish_type,'birthday') key, COUNT(*) n
                FROM wish_ledger
                WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC
            `,
            { rows: [] as Row[] } as never,
            "overview.types",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_prompt')::int AS prompts,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_prompt')::int AS prompt_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_watch')::int AS taps,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_watch')::int AS tap_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_granted')::int AS watched,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_granted')::int AS watched_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_nofill')::int AS nofill,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_skip')::int AS skips
                FROM site_events
                WHERE name IN ('cuppy_reward_prompt','cuppy_reward_watch','cuppy_reward_granted','cuppy_reward_nofill','cuppy_reward_skip')
                  AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "overview.rewardAds",
        ),
    ]);
    const c = cur.rows[0] || {}, pr = prev.rows[0] || {}, v = visitors.rows[0] || {}, pv = prevVisitors.rows[0] || {}, a = allTime.rows[0] || {}, rw = rewardRows.rows[0] || {};
    return {
        period: p,
        created: num(c.n), createdPrev: num(pr.n),
        opened: num(c.opened), openRate: num(c.n) ? num(c.opened) / num(c.n) : 0,
        openRatePrev: num(pr.n) ? num(pr.opened) / num(pr.n) : 0,
        avgViews: num(c.views), medianOpenSecs: num(c.open_secs),
        visitors: num(v.v), visitorsPrev: num(pv.v), pageviews: num(v.pv),
        allTimeCreated: num(a.n), allTimeOpened: num(a.opened), trackingSince: a.since ? str(a.since) : "",
        types: counts(types.rows),
        rewardAds: {
            prompts: num(rw.prompts),
            promptUsers: num(rw.prompt_users),
            taps: num(rw.taps),
            tapUsers: num(rw.tap_users),
            watched: num(rw.watched),
            watchedUsers: num(rw.watched_users),
            nofill: num(rw.nofill),
            skips: num(rw.skips),
        },
        series: series.rows.map((r) => ({
            day: p.isSingleDay ? fmtHourShort(num(r.bucket)) : str(r.day).slice(0, 10),
            created: num(r.created),
            opened: num(r.opened),
            visitors: num(r.visitors),
        })),
    };
}

/* ======================= 2. Funnel ======================= */
export async function getFunnel(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const r = await safe(() => sql`
        WITH e AS (
            SELECT name, sid, src, props FROM site_events
            WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz AND sid IS NOT NULL
        )
        SELECT
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name = 'page_view') visitors,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name = 'cta_click') cta,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name = 'wizard_open') wizard_open,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name = 'wizard_step' AND props->>'step' = 'name') named,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name = 'wizard_step' AND props->>'step' = 'review') review,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name IN ('wizard_create_ok','game_maker_create')) created,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE name IN ('share_copy','share_whatsapp')) shared,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE src = 'wish' AND name = 'page_view') viral_visitors,
          (SELECT COUNT(DISTINCT sid) FROM e WHERE src = 'wish' AND name IN ('wizard_create_ok','game_maker_create')) viral_created
    `, { rows: [] as Row[] } as never, "funnel");
    const rec = await safe(() => sql`
        WITH e AS (
            SELECT name, sid, wish_id FROM site_events
            WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz AND wish_id IS NOT NULL
        )
        SELECT COUNT(DISTINCT wish_id) FILTER (WHERE name = 'wish_open') wishes_opened,
               COUNT(DISTINCT (sid, wish_id)) FILTER (WHERE name = 'wish_open') opens,
               COUNT(DISTINCT (sid, wish_id)) FILTER (WHERE name = 'wish_finale') finales,
               COUNT(*) FILTER (WHERE name = 'wish_make_own') make_own
        FROM e`, { rows: [] as Row[] } as never, "funnel.recipient");
    const created = await safe(
        () => sql`SELECT COUNT(*) n FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz`,
        { rows: [] as Row[] } as never,
        "funnel.created",
    );
    const x = r.rows[0] || {}, y = rec.rows[0] || {};
    return {
        steps: [
            { key: "Visited the site", n: num(x.visitors) },
            { key: "Clicked a Create button", n: num(x.cta) },
            { key: "Opened the wizard", n: num(x.wizard_open) },
            { key: "Typed a name", n: num(x.named) },
            { key: "Reached Review", n: num(x.review) },
            { key: "Created a wish", n: num(x.created) },
            { key: "Shared (copy / WhatsApp)", n: num(x.shared) },
        ],
        recipient: {
            wishesCreated: num(created.rows[0]?.n), wishesOpened: num(y.wishes_opened), opens: num(y.opens),
            finales: num(y.finales), makeOwn: num(y.make_own),
        },
        viral: { visitors: num(x.viral_visitors), created: num(x.viral_created) },
    };
}

/* ======================= 3. Wizard ======================= */
export async function getWizard(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [steps, modes, secs, fails, uploads, style, theme, lang, blocks, games, src, flags] = await Promise.all([
        safe(() => sql`SELECT props->>'step' key, COUNT(DISTINCT sid) n, AVG((props->>'idx')::int) pos FROM site_events
                 WHERE name = 'wizard_step' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY pos, n DESC`, { rows: [] as Row[] } as never, "wizard.steps"),
        safe(() => sql`SELECT props->>'mode' key, COUNT(DISTINCT sid) n FROM site_events WHERE name = 'wizard_mode' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "wizard.modes"),
        safe(() => sql`SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (props->>'secs')::float) med, COUNT(*) n FROM site_events
                 WHERE name = 'wizard_create_ok' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz`, { rows: [] as Row[] } as never, "wizard.secs"),
        safe(() => sql`SELECT props->>'reason' key, COUNT(*) n FROM site_events WHERE name = 'wizard_create_fail' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, { rows: [] as Row[] } as never, "wizard.fails"),
        safe(() => sql`SELECT props->>'reason' key, COUNT(*) n FROM site_events WHERE name = 'upload_fail' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, { rows: [] as Row[] } as never, "wizard.uploads"),
        safe(() => sql`SELECT style key, COUNT(*) n FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "wizard.style"),
        safe(() => sql`SELECT theme key, COUNT(*) n FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, { rows: [] as Row[] } as never, "wizard.theme"),
        safe(() => sql`SELECT language key, COUNT(*) n FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, { rows: [] as Row[] } as never, "wizard.lang"),
        safe(() => sql`SELECT b key, COUNT(*) n FROM wish_ledger, UNNEST(blocks) b WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "wizard.blocks"),
        safe(() => sql`SELECT g key, COUNT(*) n FROM wish_ledger, UNNEST(games) g WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "wizard.games"),
        safe(() => sql`SELECT source key, COUNT(*) n FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "wizard.source"),
        safe(() => sql`SELECT COUNT(*) n, COUNT(*) FILTER (WHERE has_slug) slug, COUNT(*) FILTER (WHERE unlock_scheduled) unlock,
                 COUNT(*) FILTER (WHERE media_count > 0) media, COUNT(*) FILTER (WHERE has_voice) voice, COALESCE(AVG(CARDINALITY(blocks)),0) avg_blocks
                 FROM wish_ledger WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz`, { rows: [] as Row[] } as never, "wizard.flags"),
    ]);
    const f = flags.rows[0] || {};
    const total = num(f.n) || 1;
    return {
        steps: steps.rows.map((r) => ({ key: str(r.key), n: num(r.n) })),
        modes: counts(modes.rows), medianSecs: num(secs.rows[0]?.med), creates: num(secs.rows[0]?.n),
        fails: counts(fails.rows), uploads: counts(uploads.rows),
        style: counts(style.rows), theme: counts(theme.rows), lang: counts(lang.rows),
        blocks: counts(blocks.rows), games: counts(games.rows), source: counts(src.rows),
        pct: { slug: num(f.slug) / total, unlock: num(f.unlock) / total, media: num(f.media) / total, voice: num(f.voice) / total },
        avgBlocks: num(f.avg_blocks), wishes: num(f.n),
    };
}

/* ======================= 4. Recipient engagement ======================= */
export async function getRecipient(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [slides, exits, gates, byStyle, candles, legacy] = await Promise.all([
        safe(() => sql`SELECT props->>'block' key, COUNT(*) n, PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (props->>'ms')::float) med
                 FROM site_events WHERE name = 'wish_slide' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "rec.slides"),
        safe(() => sql`WITH s AS (
                   SELECT sid, wish_id, MAX(ts) FILTER (WHERE name = 'wish_slide') last_ts, BOOL_OR(name = 'wish_finale') fin
                   FROM site_events WHERE wish_id IS NOT NULL AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1, 2)
                 SELECT e.props->>'block' key, COUNT(*) n FROM s JOIN site_events e ON e.sid = s.sid AND e.wish_id = s.wish_id AND e.ts = s.last_ts AND e.name = 'wish_slide'
                 WHERE NOT s.fin GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, { rows: [] as Row[] } as never, "rec.exits"),
        safe(() => sql`SELECT props->>'block' block, props->>'how' how, COUNT(*) n FROM site_events WHERE name = 'wish_gate' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1, 2`, { rows: [] as Row[] } as never, "rec.gates"),
        safe(() => sql`SELECT props->>'style' key, COUNT(*) FILTER (WHERE name = 'wish_open') opens, COUNT(*) FILTER (WHERE name = 'wish_finale') fins
                 FROM site_events WHERE name IN ('wish_open','wish_finale') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "rec.style"),
        safe(() => sql`SELECT props->>'method' key, COUNT(*) n FROM site_events WHERE name = 'game_candles' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "rec.candles"),
        safe(() => sql`SELECT section_name key, COUNT(*) n, AVG(time_spent_ms) ms FROM wish_analytics WHERE event_type = 'section_view' AND created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, { rows: [] as Row[] } as never, "rec.legacy"),
    ]);
    const gateMap = new Map<string, { solved: number; auto: number }>();
    for (const r of gates.rows) {
        const g = gateMap.get(str(r.block)) || { solved: 0, auto: 0 };
        if (str(r.how) === "auto") g.auto += num(r.n); else g.solved += num(r.n);
        gateMap.set(str(r.block), g);
    }
    return {
        slides: slides.rows.map((r) => ({ key: str(r.key), n: num(r.n), medMs: num(r.med) })),
        exits: counts(exits.rows),
        gates: [...gateMap.entries()].map(([key, v]) => ({ key, ...v })),
        byStyle: byStyle.rows.map((r) => ({ key: str(r.key) || "cinematic", opens: num(r.opens), finales: num(r.fins) })),
        candles: counts(candles.rows),
        legacy: legacy.rows.map((r) => ({ key: str(r.key), n: num(r.n), ms: num(r.ms) })),
    };
}

/* ======================= 5. Traffic & content ======================= */
export async function getTraffic(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [pages, sources, landing, ctas, gamesRows, blog, lastIndexNow] = await Promise.all([
        safe(() => sql`SELECT path key, COUNT(*) n, COUNT(DISTINCT sid) u FROM site_events WHERE name = 'page_view' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                 AND path NOT LIKE '/wish/%' AND path NOT LIKE '/w/%' GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, { rows: [] as Row[] } as never, "traffic.pages"),
        safe(() => sql`SELECT src key, COUNT(DISTINCT sid) n FROM site_events WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz AND src <> 'internal' GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, { rows: [] as Row[] } as never, "traffic.sources"),
        safe(() => sql`WITH f AS (SELECT DISTINCT ON (sid) sid, path FROM site_events WHERE name = 'page_view' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz ORDER BY sid, ts),
                 c AS (SELECT DISTINCT sid FROM site_events WHERE name IN ('wizard_create_ok','game_maker_create') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz)
                 SELECT CASE WHEN f.path LIKE '/wish/%' OR f.path LIKE '/w/%' THEN '(a wish link)' ELSE f.path END key, COUNT(*) n, COUNT(c.sid) conv
                 FROM f LEFT JOIN c ON c.sid = f.sid GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, { rows: [] as Row[] } as never, "traffic.landing"),
        safe(() => sql`SELECT path || '  →  ' || COALESCE(props->>'label', props->>'to', '') key, COUNT(*) n FROM site_events WHERE name = 'cta_click' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                 GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, { rows: [] as Row[] } as never, "traffic.cta"),
        safe(() => sql`SELECT props->>'game' game, COUNT(*) FILTER (WHERE name = 'game_demo_play') plays, COUNT(*) FILTER (WHERE name = 'game_maker_create') makes
                 FROM site_events WHERE name IN ('game_demo_play','game_maker_create') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1`, { rows: [] as Row[] } as never, "traffic.games"),
        safe(() => sql`WITH v AS (SELECT path, COUNT(*) n, COUNT(DISTINCT sid) u FROM site_events WHERE name = 'page_view' AND path LIKE '/blog%' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1),
                 k AS (SELECT path, COUNT(*) n FROM site_events WHERE name = 'cta_click' AND path LIKE '/blog%' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1)
                 SELECT v.path key, v.n, v.u, COALESCE(k.n, 0) clicks FROM v LEFT JOIN k ON k.path = v.path ORDER BY v.n DESC LIMIT 20`, { rows: [] as Row[] } as never, "traffic.blog"),
        safe(() => kvGet<{ ok?: boolean; status?: number; count?: number; msg?: string; at?: string }>("last_indexnow"), null, "traffic.indexnow"),
    ]);
    const landingRows = landing.rows.map((r) => ({ key: str(r.key), n: num(r.n), conv: num(r.conv) }));
    const sourceRows = counts(sources.rows);
    const AI_KEYS = new Set(["chatgpt", "perplexity", "gemini", "claude", "copilot"]);
    const aiReferrers = sourceRows.filter((s) => AI_KEYS.has(s.key.toLowerCase()));
    const topConverters = landingRows
        .filter((l) => l.conv > 0 && l.key !== "(a wish link)")
        .map((l) => ({ ...l, rate: l.n > 0 ? l.conv / l.n : 0 }))
        .sort((a, b) => b.conv - a.conv || b.rate - a.rate)
        .slice(0, 8);
    const needsCtaFix = landingRows
        .filter((l) => l.n >= 3 && l.key !== "(a wish link)" && (l.conv === 0 || l.conv / l.n < 0.025))
        .map((l) => ({ ...l, rate: l.n > 0 ? l.conv / l.n : 0 }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 8);

    return {
        pages: pages.rows.map((r) => ({ key: str(r.key), n: num(r.n), u: num(r.u) })),
        sources: sourceRows,
        landing: landingRows,
        ctas: counts(ctas.rows),
        games: gamesRows.rows.map((r) => ({ key: str(r.game), plays: num(r.plays), makes: num(r.makes) })),
        blog: blog.rows.map((r) => ({ key: str(r.key), n: num(r.n), u: num(r.u), clicks: num(r.clicks) })),
        lastIndexNow,
        aiReferrers,
        seoMatrix: { topConverters, needsCtaFix },
    };
}

/* ======================= 6. Devices & speed ======================= */
export async function getDevices(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [device, browser, country, vitals, slowPages] = await Promise.all([
        safe(() => sql`SELECT device key, COUNT(DISTINCT sid) n FROM site_events WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC`, { rows: [] as Row[] } as never, "dev.device"),
        safe(() => sql`SELECT browser key, COUNT(DISTINCT sid) n FROM site_events WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, { rows: [] as Row[] } as never, "dev.browser"),
        safe(() => sql`SELECT country key, COUNT(DISTINCT sid) n FROM site_events WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, { rows: [] as Row[] } as never, "dev.country"),
        safe(() => sql`SELECT props->>'metric' metric, device, PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (props->>'value')::float) p75, COUNT(*) n
                 FROM site_events WHERE name = 'vitals' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz GROUP BY 1, 2`, { rows: [] as Row[] } as never, "dev.vitals"),
        safe(() => sql`SELECT CASE WHEN path LIKE '/wish/%' OR path LIKE '/w/%' THEN '/wish/*' WHEN path LIKE '/blog/%' THEN path WHEN path LIKE '/dashboard/%' THEN '/dashboard/*' ELSE path END key,
                 PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (props->>'value')::float) p75, COUNT(*) n
                 FROM site_events WHERE name = 'vitals' AND props->>'metric' = 'LCP' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                 GROUP BY 1 HAVING COUNT(*) >= 3 ORDER BY p75 DESC LIMIT 12`, { rows: [] as Row[] } as never, "dev.slow"),
    ]);
    return {
        device: counts(device.rows), browser: counts(browser.rows), country: counts(country.rows),
        vitals: vitals.rows.map((r) => ({ metric: str(r.metric), device: str(r.device), p75: num(r.p75), n: num(r.n) })),
        slowPages: slowPages.rows.map((r) => ({ key: str(r.key), p75: num(r.p75), n: num(r.n) })),
    };
}

/* ======================= 7. Errors ======================= */
export async function getErrors(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    const [js, api] = await Promise.all([
        safe(() => sql`SELECT props->>'msg' msg, props->>'where' loc, COUNT(*) n, COUNT(DISTINCT sid) users, MAX(ts) last, MIN(path) path, MIN(browser) browser
                 FROM site_events
                 WHERE name = 'js_error'
                   AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                   AND COALESCE(props->>'where', '') NOT LIKE 'navigation_performance_logger%'
                   AND COALESCE(props->>'msg', '') NOT LIKE '%Java object is gone%'
                   AND COALESCE(props->>'msg', '') NOT LIKE '%WebViewJavascriptBridge%'
                   AND TRIM(COALESCE(props->>'msg', '')) NOT IN ('', 'Uncaught')
                 GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 25`, { rows: [] as Row[] } as never, "err.js"),
        safe(() => sql`SELECT name, COALESCE(props->>'route', props->>'reason', '') detail, COALESCE(props->>'status', '') status, COUNT(*) n, MAX(ts) last
                 FROM site_events
                 WHERE name IN ('api_error','upload_fail','wizard_create_fail')
                   AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                   AND COALESCE(props->>'status', '') <> '409'
                   AND COALESCE(props->>'reason', '') NOT LIKE 'This custom link was just taken%'
                   AND COALESCE(props->>'reason', '') NOT IN ('Network error during upload', 'Upload timed out on slow connection', 'Failed to fetch')
                   AND COALESCE(props->>'reason', '') NOT LIKE 'Too many uploads%'
                 GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 25`, { rows: [] as Row[] } as never, "err.api"),
    ]);
    return {
        js: js.rows.map((r) => ({ msg: str(r.msg), loc: str(r.loc), n: num(r.n), users: num(r.users), last: str(r.last), path: str(r.path), browser: str(r.browser) })),
        api: api.rows.map((r) => ({ name: str(r.name), detail: str(r.detail), status: str(r.status), n: num(r.n), last: str(r.last) })),
    };
}

/* ---------------- 8. Reviews ---------------- */
export async function getReviews() {
    await ensureReviewsTable().catch(() => {});
    const [list, agg] = await Promise.all([
        safe(() => sql`SELECT id, name, rating, message, relationship, approved, created_at, COALESCE(source, 'site') source FROM reviews WHERE COALESCE(source, 'site') <> 'cuppy' ORDER BY created_at DESC LIMIT 100`, { rows: [] as Row[] } as never, "reviews.list"),
        safe(() => sql`SELECT COUNT(*) n, COALESCE(AVG(rating),0) avg, COUNT(*) FILTER (WHERE approved) shown,
                 COUNT(*) FILTER (WHERE rating = 5) r5, COUNT(*) FILTER (WHERE rating = 4) r4, COUNT(*) FILTER (WHERE rating = 3) r3,
                 COUNT(*) FILTER (WHERE rating = 2) r2, COUNT(*) FILTER (WHERE rating = 1) r1 FROM reviews WHERE COALESCE(source, 'site') <> 'cuppy'`, { rows: [] as Row[] } as never, "reviews.agg"),
    ]);
    const a = agg.rows[0] || {};
    return {
        list: list.rows.map((r) => ({ id: num(r.id), name: str(r.name), rating: num(r.rating), message: str(r.message), relationship: str(r.relationship), source: str(r.source) || "site", approved: !!r.approved, created: str(r.created_at) })),
        total: num(a.n), avg: num(a.avg), shown: num(a.shown),
        dist: [5, 4, 3, 2, 1].map((s) => ({ key: `${s} / 5`, n: num(a[`r${s}`]) })),
    };
}

/* ======================= 9. Wish management ======================= */
export async function getWishOps(includeUsage = true) {
    await ensureDb().catch(() => {});
    const [active, ledger, lastCleanup, recentRows] = await Promise.all([
        safe(() => sql`SELECT COUNT(*) n, COUNT(*) FILTER (WHERE opened_at IS NULL) unopened, COUNT(*) FILTER (WHERE opened_at IS NOT NULL) opened,
                 COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW()) vault_saved,
                 COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND opened_at IS NOT NULL AND opened_at < NOW() - INTERVAL '8 hours') expiring2h,
                 COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND opened_at IS NULL AND created_at < NOW() - INTERVAL '6 days') expiring_unopened,
                 COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND ((opened_at IS NOT NULL AND opened_at < NOW() - INTERVAL '34 hours') OR (opened_at IS NULL AND created_at < NOW() - INTERVAL '8 days'))) overdue,
                 COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND opened_at IS NOT NULL AND opened_at < NOW() - INTERVAL '10 hours') waiting_cleanup,
                 MIN(created_at) FILTER (WHERE opened_at IS NULL) oldest_unopened,
                 COUNT(*) FILTER (WHERE custom_slug IS NOT NULL) slugs FROM wishes`, { rows: [] as Row[] } as never, "ops.active"),
        safe(() => sql`SELECT COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) deleted, COALESCE(SUM(media_count) FILTER (WHERE deleted_at IS NULL), 0) media FROM wish_ledger`, { rows: [] as Row[] } as never, "ops.ledger"),
        safe(() => kvGet<{ deleted?: number; orphanMedia?: number; freedMb?: number; prunedEvents?: number; at?: string; error?: string }>("last_cleanup"), null, "ops.kv"),
        includeUsage
            ? safe(() => sql`SELECT w.id, w.custom_slug, w.created_at, w.opened_at, w.view_count, w.keep_until, w.vault_plan, vc.spot_number,
                     COALESCE(w.data->'look'->>'presentationStyle', w.data->>'theme', 'classic') AS style,
                     COALESCE(w.data->'unlock'->>'date', w.data->>'unlockDate', '') AS unlock_date
                     FROM wishes w
                     LEFT JOIN vault_claims vc ON vc.wish_id = w.id
                     ORDER BY w.created_at DESC
                     LIMIT 50`, { rows: [] as Row[] } as never, "ops.recent")
            : Promise.resolve({ rows: [] as Row[] }),
    ]);
    type CloudUsage = { storageMb: number; bandwidthMb: number; creditsUsedPct: number; plan: string };
    let usage: CloudUsage | null = null;
    let b2Usage: B2UsageSummary | null = null;
    try {
        if (includeUsage) {
            b2Usage = await getB2UsageSummary();
        }
    } catch (e) { console.error("[admin] b2 usage failed", e); }
    try {
        if (includeUsage && process.env.CLOUDINARY_API_SECRET) {
            const gCloud = globalThis as unknown as {
                __bwCloudUsage?: { val: CloudUsage; at: number };
            };
            if (gCloud.__bwCloudUsage && Date.now() - gCloud.__bwCloudUsage.at < 5 * 60 * 1000) {
                usage = gCloud.__bwCloudUsage.val;
            } else {
                let cname = (process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "").trim();
                if (!cname) {
                    const sample = await safe(
                        () => sql`SELECT data::text AS txt FROM wishes WHERE data::text LIKE '%res.cloudinary.com/%' LIMIT 1`,
                        { rows: [] as Row[] } as never,
                        "ops.cloudName",
                    );
                    const m = str(sample.rows[0]?.txt).match(/res\.cloudinary\.com\/([a-z0-9_-]+)\//i);
                    if (m) cname = m[1];
                }
                if (cname && process.env.CLOUDINARY_API_KEY) {
                    cloudinary.config({
                        cloud_name: cname,
                        api_key: process.env.CLOUDINARY_API_KEY,
                        api_secret: process.env.CLOUDINARY_API_SECRET,
                    });
                    const u = await cloudinary.api.usage();
                    usage = {
                        storageMb: Math.round(num(u.storage?.usage) / 1048576),
                        bandwidthMb: Math.round(num(u.bandwidth?.usage) / 1048576),
                        creditsUsedPct: num(u.credits?.used_percent),
                        plan: str(u.plan),
                    };
                    gCloud.__bwCloudUsage = { val: usage, at: Date.now() };
                }
            }
        }
    } catch (e) { console.error("[admin] cloudinary usage failed", e); }
    const a = active.rows[0] || {}, l = ledger.rows[0] || {};
    const now = Date.now();
    const recent = recentRows.rows.map((r) => {
        const unlockStr = str(r.unlock_date);
        const unlockMs = unlockStr ? Date.parse(unlockStr) : NaN;
        const keepStr = r.keep_until ? str(r.keep_until) : "";
        const keepMs = keepStr ? Date.parse(keepStr) : NaN;
        return {
            id: str(r.id),
            slug: str(r.custom_slug),
            created: str(r.created_at),
            opened: r.opened_at ? str(r.opened_at) : "",
            views: num(r.view_count),
            style: str(r.style) || "cinematic",
            lockedUntil: Number.isFinite(unlockMs) && unlockMs > now ? unlockStr : "",
            keepUntil: Number.isFinite(keepMs) && keepMs > now ? keepStr : "",
            vaultPlan: str(r.vault_plan),
            vaultSpot: num(r.spot_number),
        };
    });
    return {
        active: num(a.n), unopened: num(a.unopened), opened: num(a.opened), vaultSaved: num(a.vault_saved), expiringSoon: num(a.expiring2h) + num(a.expiring_unopened),
        overdue: num(a.overdue), waitingCleanup: num(a.waiting_cleanup), oldestUnopened: str(a.oldest_unopened), slugs: num(a.slugs),
        deletedTotal: num(l.deleted), activeMedia: num(l.media), lastCleanup, usage, b2Usage, recent,
    };
}

/* ======================= 10. Memory Vault Revenue & Razorpay Telemetry ======================= */
export async function getVaultAdminStats(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureDb().catch(() => {});
    await ensureAnalytics().catch(() => {});

    const razorpayMode = getRazorpayKeyMode();
    const vaultPolicy = await getVaultCheckoutPolicy();

    const [
        totals,
        periodCount,
        paidTotals,
        paidPeriod,
        recentOrders,
        plans,
        regions,
        whoRows,
        evRows,
        recentClaims,
    ] = await Promise.all([
        safe(
            () => sql`
                SELECT
                    COUNT(*)::int AS claimed,
                    COALESCE(SUM(listed_price) FILTER (WHERE currency = 'INR'), 0) AS inr_val,
                    COALESCE(SUM(listed_price) FILTER (WHERE currency = 'USD'), 0) AS usd_val,
                    COALESCE(SUM(listed_price) FILTER (WHERE currency = 'GBP'), 0) AS gbp_val
                FROM vault_claims
                WHERE is_free_spot = TRUE
            `,
            { rows: [] as Row[] } as never,
            "vault.totals",
        ),
        safe(
            () => sql`
                SELECT COUNT(*)::int AS period_claimed
                FROM vault_claims
                WHERE is_free_spot = TRUE
                  AND created_at >= ${p.startIso}::timestamptz
                  AND created_at < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "vault.period",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS live_paid,
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = TRUE)::int AS test_paid,
                    COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS live_orders_created,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS live_inr,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'USD'), 0) AS live_usd,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'GBP'), 0) AS live_gbp,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND(amount_display * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_net_profit_inr,
                    COALESCE(SUM(COALESCE(gateway_fee_inr, ROUND(amount_display * 0.0236, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_fee_inr
                FROM vault_orders
            `,
            { rows: [] as Row[] } as never,
            "vault.paidTotals",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS period_paid,
                    COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS period_orders_created,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS period_inr,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'USD'), 0) AS period_usd,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'GBP'), 0) AS period_gbp,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND(amount_display * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS period_net_profit_inr
                FROM vault_orders
                WHERE COALESCE(paid_at, created_at) >= ${p.startIso}::timestamptz
                  AND COALESCE(paid_at, created_at) < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "vault.paidPeriod",
        ),
        safe(
            () => sql`
                SELECT vo.order_id, vo.payment_id, vo.wish_id, vo.plan, vo.region, vo.country,
                       vo.currency, vo.amount_display, vo.surface, vo.who, vo.status,
                       vo.is_test, vo.payment_method, vo.keep_until, vo.created_at, vo.paid_at,
                       (w.id IS NOT NULL) AS still_active
                FROM vault_orders vo
                LEFT JOIN wishes w ON w.id = vo.wish_id
                WHERE vo.status = 'paid'
                ORDER BY COALESCE(vo.paid_at, vo.created_at) DESC
                LIMIT 25
            `,
            { rows: [] as Row[] } as never,
            "vault.recentOrders",
        ),
        safe(
            () => sql`SELECT plan AS key, COUNT(*)::int AS n FROM vault_claims GROUP BY 1 ORDER BY 2 DESC`,
            { rows: [] as Row[] } as never,
            "vault.plans",
        ),
        safe(
            () => sql`SELECT region || ' (' || currency || ')' AS key, COUNT(*)::int AS n FROM vault_claims GROUP BY 1 ORDER BY 2 DESC`,
            { rows: [] as Row[] } as never,
            "vault.regions",
        ),
        safe(
            () => sql`SELECT who || ' (' || surface || ')' AS key, COUNT(*)::int AS n FROM vault_claims GROUP BY 1 ORDER BY 2 DESC`,
            { rows: [] as Row[] } as never,
            "vault.who",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'vault_view')::int AS views,
                    COUNT(*) FILTER (WHERE name = 'vault_checkout_open')::int AS checkouts,
                    COUNT(*) FILTER (WHERE name = 'vault_post200_click')::int AS post200
                FROM site_events
                WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                  AND name IN ('vault_view', 'vault_checkout_open', 'vault_post200_click')
            `,
            { rows: [] as Row[] } as never,
            "vault.events",
        ),
        safe(
            () => sql`
                SELECT vc.wish_id, vc.plan, vc.region, vc.country, vc.currency, vc.listed_price, vc.surface, vc.who,
                       vc.is_free_spot, vc.spot_number, vc.keep_until, vc.created_at, (w.id IS NOT NULL) AS still_active
                FROM vault_claims vc
                LEFT JOIN wishes w ON w.id = vc.wish_id
                ORDER BY vc.created_at DESC
                LIMIT 20
            `,
            { rows: [] as Row[] } as never,
            "vault.recent",
        ),
    ]);

    const t = totals.rows[0] || {};
    const pc = periodCount.rows[0] || {};
    const pt = paidTotals.rows[0] || {};
    const pp = paidPeriod.rows[0] || {};
    const e = evRows.rows[0] || {};
    const claimed = Math.min(VAULT_FREE_LIMIT, num(t.claimed));
    return {
        razorpayMode,
        indiaPaidEnabled: vaultPolicy.indiaPaidEnabled,
        internationalPaidEnabled: vaultPolicy.internationalPaidEnabled,
        totalSpots: VAULT_FREE_LIMIT,
        claimed,
        periodClaimed: num(pc.period_claimed),
        spotsLeft: Math.max(0, VAULT_FREE_LIMIT - claimed),
        cardViews: num(e.views),
        checkoutOpens: Math.max(num(e.checkouts), num(pp.period_orders_created)),
        post200Clicks: num(e.post200),
        livePaidTotal: num(pt.live_paid),
        testPaidTotal: num(pt.test_paid),
        periodPaid: num(pp.period_paid),
        liveInrRevenue: Number(pt.live_inr || 0),
        liveUsdRevenue: Number(pt.live_usd || 0),
        liveGbpRevenue: Number(pt.live_gbp || 0),
        liveNetProfitInr: Number(pt.live_net_profit_inr || 0),
        liveFeeInr: Number(pt.live_fee_inr || 0),
        periodInrRevenue: Number(pp.period_inr || 0),
        periodUsdRevenue: Number(pp.period_usd || 0),
        periodGbpRevenue: Number(pp.period_gbp || 0),
        periodNetProfitInr: Number(pp.period_net_profit_inr || 0),
        inrValue: Number(t.inr_val || 0),
        usdValue: Number(t.usd_val || 0),
        gbpValue: Number(t.gbp_val || 0),
        plans: counts(plans.rows),
        regions: counts(regions.rows),
        who: counts(whoRows.rows),
        recentOrders: recentOrders.rows.map((r) => ({
            orderId: str(r.order_id),
            paymentId: str(r.payment_id),
            wishId: str(r.wish_id),
            plan: str(r.plan),
            region: str(r.region),
            country: str(r.country),
            currency: str(r.currency),
            amount: Number(r.amount_display || 0),
            surface: str(r.surface),
            who: str(r.who),
            isTest: Boolean(r.is_test),
            method: str(r.payment_method || "razorpay"),
            keepUntil: str(r.keep_until),
            paidAt: str(r.paid_at || r.created_at),
            stillActive: Boolean(r.still_active),
        })),
        recentClaims: recentClaims.rows.map((r) => ({
            wishId: str(r.wish_id),
            plan: str(r.plan),
            region: str(r.region),
            country: str(r.country),
            currency: str(r.currency),
            price: Number(r.listed_price || 0),
            surface: str(r.surface),
            who: str(r.who),
            isFreeSpot: r.is_free_spot !== false,
            spot: num(r.spot_number),
            keepUntil: str(r.keep_until),
            createdAt: str(r.created_at),
            stillActive: Boolean(r.still_active),
        })),
    };
}

/* ======================= 10B. Dedicated Memory Vault Command Center ======================= */

export interface VaultSurfaceRoiRow {
    surface: string;
    label: string;
    who: "Creator" | "Recipient";
    views: number;
    checkouts: number;
    paidOrders: number;
    freeClaims: number;
    totalUnlocks: number;
    viewToUnlockRate: number;
    modalToPaidRate: number;
    inrRevenue: number;
    usdRevenue: number;
    gbpRevenue: number;
    netProfitInr: number;
    feeInr: number;
}

export interface VaultOrderLedgerRow {
    orderId: string;
    paymentId: string;
    wishId: string;
    plan: string;
    region: string;
    country: string;
    currency: string;
    amount: number;
    grossInr: number;
    feeInr: number;
    taxInr: number;
    netProfitInr: number;
    exactFromGateway: boolean;
    surface: string;
    who: string;
    status: "paid" | "created" | "failed";
    isTest: boolean;
    method: string;
    createdAt: string;
    paidAt: string;
    keepUntil: string;
    daysLeft: number;
    stillActive: boolean;
}

export interface VaultActiveKeepsakeRow {
    wishId: string;
    slug: string;
    source: "paid_live" | "paid_test" | "free_spot";
    spotNumber: number;
    plan: string;
    currency: string;
    amount: number;
    views: number;
    opened: boolean;
    createdAt: string;
    keepUntil: string;
    daysLeft: number;
}

export async function getVaultCommandCenterStats(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureDb().catch(() => {});
    await ensureAnalytics().catch(() => {});

    const razorpayMode = getRazorpayKeyMode();
    const policy = await getVaultCheckoutPolicy();

    // FX reference for combined INR revenue summary (Razorpay settles USD/GBP in INR minus ~2.36–3.5% fee)
    const USD_TO_INR = 85;
    const GBP_TO_INR = 108;
    const NET_PAYOUT_FACTOR = 0.9764; // ~2% Razorpay fee + 18% GST on fee => 97.64% net bank payout (₹49 -> ₹47.84)

    const [
        orderAgg,
        periodAgg,
        prevPeriodAgg,
        freeAgg,
        evAgg,
        seriesRows,
        surfaceViewsRows,
        surfaceOrdersRows,
        surfaceClaimsRows,
        methodRows,
        countryRows,
        hourRows,
        keepsakeStatsRow,
        allOrderRows,
        activeKeepsakeRows,
        freeClaimRows,
    ] = await Promise.all([
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS live_paid,
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = TRUE)::int AS test_paid,
                    COUNT(*) FILTER (WHERE status = 'created' AND is_test = FALSE)::int AS unpaid_modals,
                    COUNT(*) FILTER (WHERE status = 'created' AND is_test = FALSE AND created_at >= NOW() - INTERVAL '7 days')::int AS unpaid_recent_7d,
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE AND plan = '1y')::int AS live_1y,
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE AND plan = '30d')::int AS live_30d,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS live_inr,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'USD'), 0) AS live_usd,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'GBP'), 0) AS live_gbp,
                    COALESCE(SUM(COALESCE(gross_inr, CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END)) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_gross_inr,
                    COALESCE(SUM(COALESCE(gateway_fee_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.0236, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_fee_inr,
                    COALESCE(SUM(COALESCE(gateway_tax_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.0036, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_tax_inr,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS live_net_profit_inr,
                    COUNT(*) FILTER (
                        WHERE status = 'paid' AND is_test = FALSE
                          AND (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                    )::int AS today_paid,
                    COALESCE(SUM(amount_display) FILTER (
                        WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'
                          AND (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                    ), 0) AS today_inr,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.9764, 2))) FILTER (
                        WHERE status = 'paid' AND is_test = FALSE
                          AND (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                    ), 0) AS today_net_profit_inr
                FROM vault_orders
            `,
            { rows: [] as Row[] } as never,
            "vcc.orderAgg",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS paid,
                    COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS orders_created,
                    COUNT(*) FILTER (WHERE status = 'created' AND is_test = FALSE)::int AS unpaid,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS inr,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'USD'), 0) AS usd,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'GBP'), 0) AS gbp,
                    COALESCE(SUM(COALESCE(gross_inr, CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END)) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS gross_inr,
                    COALESCE(SUM(COALESCE(gateway_fee_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.0236, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS fee_inr,
                    COALESCE(SUM(COALESCE(gateway_tax_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.0036, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS tax_inr,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS net_profit_inr
                FROM vault_orders
                WHERE COALESCE(paid_at, created_at) >= ${p.startIso}::timestamptz
                  AND COALESCE(paid_at, created_at) < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "vcc.periodAgg",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS paid,
                    COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS inr,
                    COALESCE(SUM(COALESCE(net_profit_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS net_profit_inr
                FROM vault_orders
                WHERE COALESCE(paid_at, created_at) >= ${p.prevStartIso}::timestamptz
                  AND COALESCE(paid_at, created_at) < ${p.prevEndIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "vcc.prevPeriodAgg",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE is_free_spot = TRUE)::int AS free_claimed,
                    COUNT(*) FILTER (WHERE is_free_spot = TRUE AND created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz)::int AS period_free,
                    COUNT(*) FILTER (WHERE plan = '1y')::int AS total_1y,
                    COUNT(*) FILTER (WHERE plan = '30d')::int AS total_30d,
                    COALESCE(SUM(listed_price) FILTER (WHERE is_free_spot = TRUE AND currency = 'INR'), 0) AS free_inr_val,
                    COALESCE(SUM(listed_price) FILTER (WHERE is_free_spot = TRUE AND currency = 'USD'), 0) AS free_usd_val,
                    COALESCE(SUM(listed_price) FILTER (WHERE is_free_spot = TRUE AND currency = 'GBP'), 0) AS free_gbp_val
                FROM vault_claims
            `,
            { rows: [] as Row[] } as never,
            "vcc.freeAgg",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'vault_view')::int AS views,
                    COUNT(*) FILTER (WHERE name = 'vault_checkout_open')::int AS checkouts,
                    COUNT(*) FILTER (WHERE name = 'vault_checkout_dismiss')::int AS dismissals,
                    COUNT(*) FILTER (WHERE name = 'vault_post200_click')::int AS post200
                FROM site_events
                WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                  AND name IN ('vault_view', 'vault_checkout_open', 'vault_checkout_dismiss', 'vault_post200_click')
            `,
            { rows: [] as Row[] } as never,
            "vcc.evAgg",
        ),
        p.isSingleDay
            ? safe(
                  () => sql`
                      WITH hrs AS (SELECT generate_series(0, 23) AS hr),
                      ev AS (
                          SELECT EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                                 COUNT(DISTINCT sid) FILTER (WHERE name = 'vault_view')::int AS views,
                                 COUNT(*) FILTER (WHERE name = 'vault_checkout_open')::int AS checkouts
                          FROM site_events
                          WHERE name IN ('vault_view', 'vault_checkout_open')
                            AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      vo AS (
                          SELECT EXTRACT(HOUR FROM (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                                 COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS ord_created,
                                 COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS paid,
                                 COALESCE(SUM(COALESCE(net_profit_inr, ROUND(amount_display * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS net_inr,
                                 COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS inr
                          FROM vault_orders
                          WHERE COALESCE(paid_at, created_at) >= ${p.startIso}::timestamptz
                            AND COALESCE(paid_at, created_at) < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      vc AS (
                          SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                                 COUNT(*) FILTER (WHERE is_free_spot = TRUE)::int AS free_claims
                          FROM vault_claims
                          WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT hrs.hr AS bucket,
                             COALESCE(ev.views, 0) AS views,
                             GREATEST(COALESCE(ev.checkouts, 0), COALESCE(vo.ord_created, 0)) AS checkouts,
                             COALESCE(vo.paid, 0) + COALESCE(vc.free_claims, 0) AS unlocks,
                             COALESCE(vo.paid, 0) AS paid,
                             ROUND(COALESCE(vo.inr, 0), 2)::float AS inr,
                             ROUND(COALESCE(vo.net_inr, 0), 2)::float AS net_inr
                      FROM hrs
                      LEFT JOIN ev ON ev.hr = hrs.hr
                      LEFT JOIN vo ON vo.hr = hrs.hr
                      LEFT JOIN vc ON vc.hr = hrs.hr
                      ORDER BY hrs.hr
                  `,
                  { rows: [] as Row[] } as never,
                  "vcc.seriesHourly",
              )
            : safe(
                  () => sql`
                      WITH d AS (
                          SELECT generate_series(${p.startDay}::date, ${p.endDay}::date, '1 day')::date AS day
                      ),
                      ev AS (
                          SELECT (ts AT TIME ZONE 'Asia/Kolkata')::date AS day,
                                 COUNT(DISTINCT sid) FILTER (WHERE name = 'vault_view')::int AS views,
                                 COUNT(*) FILTER (WHERE name = 'vault_checkout_open')::int AS checkouts
                          FROM site_events
                          WHERE name IN ('vault_view', 'vault_checkout_open')
                            AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      vo AS (
                          SELECT (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date AS day,
                                 COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS ord_created,
                                 COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS paid,
                                 COALESCE(SUM(COALESCE(net_profit_inr, ROUND(amount_display * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS net_inr,
                                 COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS inr
                          FROM vault_orders
                          WHERE COALESCE(paid_at, created_at) >= ${p.startIso}::timestamptz
                            AND COALESCE(paid_at, created_at) < ${p.endIso}::timestamptz
                          GROUP BY 1
                      ),
                      vc AS (
                          SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                                 COUNT(*) FILTER (WHERE is_free_spot = TRUE)::int AS free_claims
                          FROM vault_claims
                          WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
                             COALESCE(ev.views, 0) AS views,
                             GREATEST(COALESCE(ev.checkouts, 0), COALESCE(vo.ord_created, 0)) AS checkouts,
                             COALESCE(vo.paid, 0) + COALESCE(vc.free_claims, 0) AS unlocks,
                             COALESCE(vo.paid, 0) AS paid,
                             ROUND(COALESCE(vo.inr, 0), 2)::float AS inr,
                             ROUND(COALESCE(vo.net_inr, 0), 2)::float AS net_inr
                      FROM d
                      LEFT JOIN ev ON ev.day = d.day
                      LEFT JOIN vo ON vo.day = d.day
                      LEFT JOIN vc ON vc.day = d.day
                      ORDER BY d.day
                  `,
                  { rows: [] as Row[] } as never,
                  "vcc.seriesDaily",
              ),
        safe(
            () => sql`
                SELECT COALESCE(props->>'surface', 'finish') AS surface,
                       COUNT(DISTINCT sid) FILTER (WHERE name = 'vault_view')::int AS views,
                       COUNT(*) FILTER (WHERE name = 'vault_checkout_open')::int AS checkouts
                FROM site_events
                WHERE name IN ('vault_view', 'vault_checkout_open')
                  AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1
            `,
            { rows: [] as Row[] } as never,
            "vcc.surfaceViews",
        ),
        safe(
            () => sql`
                SELECT surface,
                       COUNT(*) FILTER (WHERE is_test = FALSE AND status IN ('created', 'paid'))::int AS ord_created,
                       COUNT(*) FILTER (WHERE status = 'paid' AND is_test = FALSE)::int AS paid,
                       COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'INR'), 0) AS inr,
                       COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'USD'), 0) AS usd,
                       COALESCE(SUM(amount_display) FILTER (WHERE status = 'paid' AND is_test = FALSE AND currency = 'GBP'), 0) AS gbp,
                       COALESCE(SUM(COALESCE(net_profit_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.9764, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS net_inr,
                       COALESCE(SUM(COALESCE(gateway_fee_inr, ROUND((CASE WHEN currency = 'INR' THEN amount_display WHEN currency = 'GBP' THEN amount_display * 108 ELSE amount_display * 85 END) * 0.0236, 2))) FILTER (WHERE status = 'paid' AND is_test = FALSE), 0) AS fee_inr
                FROM vault_orders
                WHERE COALESCE(paid_at, created_at) >= ${p.startIso}::timestamptz
                  AND COALESCE(paid_at, created_at) < ${p.endIso}::timestamptz
                GROUP BY 1
            `,
            { rows: [] as Row[] } as never,
            "vcc.surfaceOrders",
        ),
        safe(
            () => sql`
                SELECT surface, COUNT(*)::int AS free_claims
                FROM vault_claims
                WHERE is_free_spot = TRUE
                  AND created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                GROUP BY 1
            `,
            { rows: [] as Row[] } as never,
            "vcc.surfaceClaims",
        ),
        safe(
            () => sql`
                SELECT UPPER(COALESCE(payment_method, 'razorpay')) AS key, COUNT(*)::int AS n
                FROM vault_orders
                WHERE status = 'paid' AND is_test = FALSE
                GROUP BY 1
                ORDER BY 2 DESC
            `,
            { rows: [] as Row[] } as never,
            "vcc.methods",
        ),
        safe(
            () => sql`
                WITH combined AS (
                    SELECT UPPER(COALESCE(NULLIF(country, ''), region)) AS c, currency
                    FROM vault_orders
                    WHERE status = 'paid' AND is_test = FALSE
                    UNION ALL
                    SELECT UPPER(COALESCE(NULLIF(country, ''), region)) AS c, currency
                    FROM vault_claims
                    WHERE is_free_spot = TRUE
                )
                SELECT c || ' (' || currency || ')' AS key, COUNT(*)::int AS n
                FROM combined
                WHERE c <> '' AND c <> 'PK'
                GROUP BY 1
                ORDER BY 2 DESC
                LIMIT 12
            `,
            { rows: [] as Row[] } as never,
            "vcc.countries",
        ),
        safe(
            () => sql`
                WITH unlocked AS (
                    SELECT COALESCE(paid_at, created_at) AS ts FROM vault_orders WHERE status = 'paid' AND is_test = FALSE
                    UNION ALL
                    SELECT created_at AS ts FROM vault_claims WHERE is_free_spot = TRUE
                )
                SELECT EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr, COUNT(*)::int AS n
                FROM unlocked
                GROUP BY 1
                ORDER BY 2 DESC
                LIMIT 8
            `,
            { rows: [] as Row[] } as never,
            "vcc.hours",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW())::int AS active_vault,
                    COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW() AND vault_plan = '1y')::int AS active_1y,
                    COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW() AND COALESCE(vault_plan, '30d') <> '1y')::int AS active_30d,
                    COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW() AND keep_until <= NOW() + INTERVAL '7 days')::int AS expiring_7d,
                    COALESCE(AVG(view_count) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW()), 0)::float AS vault_avg_views,
                    COALESCE(AVG(view_count) FILTER (WHERE opened_at IS NOT NULL AND (keep_until IS NULL OR keep_until <= NOW())), 0)::float AS normal_avg_views
                FROM wishes
            `,
            { rows: [] as Row[] } as never,
            "vcc.keepsakeStats",
        ),
        safe(
            () => sql`
                SELECT vo.order_id, vo.payment_id, vo.wish_id, vo.plan, vo.region,
                       CASE WHEN UPPER(COALESCE(vo.country, '')) = 'PK' THEN '' ELSE COALESCE(vo.country, '') END AS country,
                       vo.currency, vo.amount_display, vo.gross_inr, vo.gateway_fee_inr, vo.gateway_tax_inr, vo.net_profit_inr,
                       vo.surface, vo.who, vo.status,
                       vo.is_test, vo.payment_method, vo.keep_until, vo.created_at, vo.paid_at,
                       (w.id IS NOT NULL) AS still_active
                FROM vault_orders vo
                LEFT JOIN wishes w ON w.id = vo.wish_id
                WHERE vo.status <> 'prewarmed'
                ORDER BY vo.id DESC
                LIMIT 40
            `,
            { rows: [] as Row[] } as never,
            "vcc.allOrders",
        ),
        safe(
            () => sql`
                SELECT
                    w.id AS wish_id,
                    COALESCE(w.custom_slug, '') AS slug,
                    COALESCE(w.vault_plan, vc.plan, vo.plan, '30d') AS plan,
                    COALESCE(w.view_count, 0)::int AS views,
                    (w.opened_at IS NOT NULL) AS opened,
                    w.created_at,
                    w.keep_until,
                    vo.is_test AS vo_is_test,
                    vo.currency AS vo_currency,
                    vo.amount_display AS vo_amount,
                    vc.is_free_spot AS vc_free,
                    vc.spot_number AS vc_spot,
                    vc.currency AS vc_currency,
                    vc.listed_price AS vc_price
                FROM wishes w
                LEFT JOIN LATERAL (
                    SELECT is_test, currency, amount_display, plan
                    FROM vault_orders
                    WHERE wish_id = w.id AND status = 'paid'
                    ORDER BY paid_at DESC NULLS LAST, id DESC
                    LIMIT 1
                ) vo ON TRUE
                LEFT JOIN vault_claims vc ON vc.wish_id = w.id
                WHERE w.keep_until IS NOT NULL AND w.keep_until > NOW()
                ORDER BY COALESCE(vo.is_test = FALSE, FALSE) DESC, w.view_count DESC, w.keep_until ASC
                LIMIT 30
            `,
            { rows: [] as Row[] } as never,
            "vcc.activeKeepsakes",
        ),
        safe(
            () => sql`
                SELECT vc.wish_id, vc.plan, vc.region,
                       CASE WHEN UPPER(COALESCE(vc.country, '')) = 'PK' THEN '' ELSE COALESCE(vc.country, '') END AS country,
                       vc.currency, vc.listed_price, vc.surface, vc.who,
                       vc.spot_number, vc.keep_until, vc.created_at, (w.id IS NOT NULL) AS still_active
                FROM vault_claims vc
                LEFT JOIN wishes w ON w.id = vc.wish_id
                WHERE vc.is_free_spot = TRUE
                ORDER BY vc.created_at DESC
                LIMIT 20
            `,
            { rows: [] as Row[] } as never,
            "vcc.freeClaims",
        ),
    ]);

    const oa = orderAgg.rows[0] || {};
    const pa = periodAgg.rows[0] || {};
    const ppa = prevPeriodAgg.rows[0] || {};
    const fa = freeAgg.rows[0] || {};
    const ea = evAgg.rows[0] || {};
    const ks = keepsakeStatsRow.rows[0] || {};

    const liveInr = Number(oa.live_inr || 0);
    const liveUsd = Number(oa.live_usd || 0);
    const liveGbp = Number(oa.live_gbp || 0);
    const combinedGrossInr = Number(oa.live_gross_inr || (liveInr + liveUsd * USD_TO_INR + liveGbp * GBP_TO_INR));
    const totalFeeInr = Math.round(Number(oa.live_fee_inr || 0) * 100) / 100;
    const totalTaxInr = Math.round(Number(oa.live_tax_inr || 0) * 100) / 100;
    const totalPlatformFeeExclTaxInr = Math.max(0, Math.round((totalFeeInr - totalTaxInr) * 100) / 100);
    const exactNetProfitInr = Math.round(Number(oa.live_net_profit_inr || combinedGrossInr * NET_PAYOUT_FACTOR) * 100) / 100;
    const profitMarginPct = combinedGrossInr > 0 ? Math.round((exactNetProfitInr / combinedGrossInr) * 10000) / 100 : 0;

    const periodInr = Number(pa.inr || 0);
    const periodUsd = Number(pa.usd || 0);
    const periodGbp = Number(pa.gbp || 0);
    const periodCombinedInr = Number(pa.gross_inr || (periodInr + periodUsd * USD_TO_INR + periodGbp * GBP_TO_INR));
    const periodFeeInr = Math.round(Number(pa.fee_inr || 0) * 100) / 100;
    const periodTaxInr = Math.round(Number(pa.tax_inr || 0) * 100) / 100;
    const periodNetProfitInr = Math.round(Number(pa.net_profit_inr || periodCombinedInr * NET_PAYOUT_FACTOR) * 100) / 100;
    const prevPeriodInr = Number(ppa.inr || 0);
    const prevPeriodNetProfitInr = Math.round(Number(ppa.net_profit_inr || 0) * 100) / 100;
    const todayNetProfitInr = Math.round(Number(oa.today_net_profit_inr || 0) * 100) / 100;

    const livePaidTotal = num(oa.live_paid);
    const testPaidTotal = num(oa.test_paid);
    const freeClaimed = Math.min(VAULT_FREE_LIMIT, num(fa.free_claimed));
    const spotsLeft = Math.max(0, VAULT_FREE_LIMIT - freeClaimed);

    const cardViews = num(ea.views);
    const checkoutOpens = Math.max(num(ea.checkouts), num(pa.orders_created));
    const periodPaid = num(pa.paid);
    const periodFree = num(fa.period_free);
    const periodTotalUnlocks = periodPaid + periodFree;

    // Build Surface ROI Matrix
    const SURFACE_META: Array<{ key: string; label: string; who: "Creator" | "Recipient" }> = [
        { key: "finish", label: "🎁 Wizard Finish Screen", who: "Creator" },
        { key: "finale", label: "🎆 Recipient Grand Finale", who: "Recipient" },
        { key: "dashboard", label: "📊 Creator Reaction Tracker", who: "Creator" },
        { key: "game_finish", label: "🕯️ Quick Game Maker Finish", who: "Creator" },
    ];
    const svMap = new Map<string, { views: number; checkouts: number }>();
    for (const r of surfaceViewsRows.rows) {
        svMap.set(str(r.surface), { views: num(r.views), checkouts: num(r.checkouts) });
    }
    const soMap = new Map<string, { ordCreated: number; paid: number; inr: number; usd: number; gbp: number; netInr: number; feeInr: number }>();
    for (const r of surfaceOrdersRows.rows) {
        soMap.set(str(r.surface), {
            ordCreated: num(r.ord_created),
            paid: num(r.paid),
            inr: Number(r.inr || 0),
            usd: Number(r.usd || 0),
            gbp: Number(r.gbp || 0),
            netInr: Math.round(Number(r.net_inr || 0) * 100) / 100,
            feeInr: Math.round(Number(r.fee_inr || 0) * 100) / 100,
        });
    }
    const scMap = new Map<string, number>();
    for (const r of surfaceClaimsRows.rows) {
        scMap.set(str(r.surface), num(r.free_claims));
    }

    const surfaceMatrix: VaultSurfaceRoiRow[] = SURFACE_META.map((m) => {
        const sv = svMap.get(m.key) || { views: 0, checkouts: 0 };
        const so = soMap.get(m.key) || { ordCreated: 0, paid: 0, inr: 0, usd: 0, gbp: 0, netInr: 0, feeInr: 0 };
        const freeClaims = scMap.get(m.key) || 0;
        const checkouts = Math.max(sv.checkouts, so.ordCreated);
        const totalUnlocks = so.paid + freeClaims;
        return {
            surface: m.key,
            label: m.label,
            who: m.who,
            views: sv.views,
            checkouts,
            paidOrders: so.paid,
            freeClaims,
            totalUnlocks,
            viewToUnlockRate: sv.views > 0 ? Math.min(1, totalUnlocks / sv.views) : 0,
            modalToPaidRate: checkouts > 0 ? Math.min(1, so.paid / checkouts) : 0,
            inrRevenue: so.inr,
            usdRevenue: so.usd,
            gbpRevenue: so.gbp,
            netProfitInr: so.netInr,
            feeInr: so.feeInr,
        };
    }).sort((a, b) => b.netProfitInr - a.netProfitInr || b.totalUnlocks - a.totalUnlocks);

    const fmtHour = (h: number) => {
        const ampm = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${h12}:00 ${ampm} IST${h >= 23 || h <= 1 ? " 🕛 Midnight Rush" : ""}`;
    };

    const nowMs = Date.now();
    const calcDaysLeft = (iso: string) => {
        if (!iso) return 0;
        const msLeft = Date.parse(iso) - nowMs;
        return Number.isFinite(msLeft) && msLeft > 0 ? Math.max(1, Math.ceil(msLeft / 86_400_000)) : 0;
    };

    const allOrders: VaultOrderLedgerRow[] = allOrderRows.rows.map((r) => {
        const currency = str(r.currency || "INR");
        const amount = Number(r.amount_display || 0);
        const fallbackGrossInr =
            currency === "INR" ? amount : currency === "GBP" ? amount * GBP_TO_INR : amount * USD_TO_INR;
        const exactFromGateway = r.net_profit_inr !== null && r.net_profit_inr !== undefined;
        const grossInr = Math.round(Number(r.gross_inr ?? fallbackGrossInr) * 100) / 100;
        const feeInr =
            r.gateway_fee_inr !== null && r.gateway_fee_inr !== undefined
                ? Math.round(Number(r.gateway_fee_inr) * 100) / 100
                : Math.round(grossInr * 0.0236 * 100) / 100;
        const taxInr =
            r.gateway_tax_inr !== null && r.gateway_tax_inr !== undefined
                ? Math.round(Number(r.gateway_tax_inr) * 100) / 100
                : Math.round((feeInr - feeInr / 1.18) * 100) / 100;
        const netProfitInr = exactFromGateway
            ? Math.round(Number(r.net_profit_inr) * 100) / 100
            : Math.round((grossInr - feeInr) * 100) / 100;
        const keepUntil = r.keep_until ? str(r.keep_until) : "";
        return {
            orderId: str(r.order_id),
            paymentId: str(r.payment_id),
            wishId: str(r.wish_id),
            plan: str(r.plan),
            region: str(r.region),
            country: str(r.country),
            currency,
            amount,
            grossInr,
            feeInr,
            taxInr,
            netProfitInr,
            exactFromGateway,
            surface: str(r.surface),
            who: str(r.who),
            status: (r.status === "paid" || r.status === "failed" ? r.status : "created"),
            isTest: Boolean(r.is_test),
            method: str(r.payment_method || (r.status === "paid" ? "razorpay" : "pending")),
            createdAt: str(r.created_at),
            paidAt: str(r.paid_at || ""),
            keepUntil,
            daysLeft: calcDaysLeft(keepUntil),
            stillActive: Boolean(r.still_active),
        };
    });

    const activeKeepsakes: VaultActiveKeepsakeRow[] = activeKeepsakeRows.rows.map((r) => {
        const keepUntil = r.keep_until ? str(r.keep_until) : "";
        const hasPaidOrder = Boolean(r.vo_currency);
        const source: VaultActiveKeepsakeRow["source"] = hasPaidOrder
            ? r.vo_is_test
                ? "paid_test"
                : "paid_live"
            : r.vc_free === false
                ? "paid_live"
                : "free_spot";
        return {
            wishId: str(r.wish_id),
            slug: str(r.slug),
            source,
            spotNumber: num(r.vc_spot),
            plan: str(r.plan || "30d"),
            currency: str(r.vo_currency || r.vc_currency || "INR"),
            amount: Number(r.vo_amount ?? r.vc_price ?? 0),
            views: num(r.views),
            opened: Boolean(r.opened),
            createdAt: str(r.created_at),
            keepUntil,
            daysLeft: calcDaysLeft(keepUntil),
        };
    });

    const vaultAvgViews = Math.round(Number(ks.vault_avg_views || 0) * 10) / 10;
    const normalAvgViews = Math.round(Number(ks.normal_avg_views || 0) * 10) / 10;
    const viewLiftMultiplier =
        normalAvgViews > 0 && vaultAvgViews > 0 ? Math.round((vaultAvgViews / normalAvgViews) * 10) / 10 : 0;

    // Smart Data-Driven Founder Insights
    const insights: Array<{ icon: string; title: string; detail: string; tone: "good" | "warn" | "info" }> = [];

    const bestSurface = [...surfaceMatrix]
        .filter((s) => s.views >= 3 || s.totalUnlocks >= 1)
        .sort((a, b) => b.viewToUnlockRate - a.viewToUnlockRate)[0];
    if (bestSurface) {
        insights.push({
            icon: "🎯",
            title: `Highest Converting Screen: ${bestSurface.label}`,
            detail: `${bestSurface.totalUnlocks} unlocks from ${bestSurface.views} card views (${Math.round(bestSurface.viewToUnlockRate * 100)}% conversion · ${bestSurface.who} side).`,
            tone: "good",
        });
    }

    if (viewLiftMultiplier >= 1.4) {
        insights.push({
            icon: "🔁",
            title: `Saved Vault Wishes Get ${viewLiftMultiplier}× More Re-Opens`,
            detail: `Active Memory Vault wishes average ${vaultAvgViews} views/wish vs ${normalAvgViews} views on standard 10-hour wishes — recipients revisit keepsakes repeatedly.`,
            tone: "good",
        });
    }

    if (!policy.internationalPaidEnabled) {
        insights.push({
            icon: "🌍",
            title: `International Paid Checkout Standby (${spotsLeft} Free Global Spots Left)`,
            detail: `India (₹49 / ₹149) is collecting real Razorpay revenue right now while US/UK/Global users receive free early claims (${Number(fa.free_usd_val || 0).toFixed(2)} USD + £${Number(fa.free_gbp_val || 0).toFixed(2)} GBP intent validated). Flip the switch above as soon as Razorpay emails International approval!`,
            tone: "info",
        });
    } else {
        insights.push({
            icon: "🌍",
            title: "Global Multi-Currency Razorpay Active (INR + USD + GBP)",
            detail: "India (₹49/₹149), Global ($2.49/$4.99), and UK (£1.99/£3.99) are all routed through live Razorpay checkout.",
            tone: "good",
        });
    }

    const unpaidRecent = num(oa.unpaid_recent_7d);
    if (unpaidRecent > 0) {
        insights.push({
            icon: "⏳",
            title: `${unpaidRecent} Unpaid Checkout Modal Open${unpaidRecent > 1 ? "s" : ""} (Last 7 Days)`,
            detail: `Normal when a buyer compares ₹149 vs ₹49 before paying. Click "Reconcile Pending UPI Orders" anytime to auto-verify if any mobile UPI buyer closed their browser after paying.`,
            tone: "warn",
        });
    }

    const total1y = num(fa.total_1y) + num(oa.live_1y);
    const total30d = num(fa.total_30d) + num(oa.live_30d);
    if (total1y + total30d > 0) {
        const share1y = Math.round((total1y / (total1y + total30d)) * 100);
        insights.push({
            icon: "💎",
            title: `1-Year Plan Share: ${share1y}% (${total1y} of ${total1y + total30d} unlocks)`,
            detail: `At ₹149 vs ₹49 (3.04× higher ticket), every 1-Year buyer generates the revenue of three 30-Day buyers at virtually zero extra Neon/B2 storage cost.`,
            tone: "info",
        });
    }

    const paidMethods = counts(methodRows.rows);
    const methodDonut = [
        ...paidMethods.map((m) => ({ key: `💳 ${m.key}`, n: m.n })),
        ...(freeClaimed > 0 ? [{ key: "🎁 Early Free Gift", n: freeClaimed }] : []),
    ];

    return {
        period: p,
        razorpayMode,
        policy,
        revenue: {
            livePaidTotal,
            testPaidTotal,
            todayPaid: num(oa.today_paid),
            todayInr: Number(oa.today_inr || 0),
            todayNetProfitInr,
            liveInr,
            liveUsd,
            liveGbp,
            combinedGrossInr: Math.round(combinedGrossInr * 100) / 100,
            totalFeeInr,
            totalTaxInr,
            totalPlatformFeeExclTaxInr,
            exactNetProfitInr,
            profitMarginPct,
            arpuGrossInr: livePaidTotal > 0 ? Math.round((combinedGrossInr / livePaidTotal) * 100) / 100 : 0,
            arpuNetProfitInr: livePaidTotal > 0 ? Math.round((exactNetProfitInr / livePaidTotal) * 100) / 100 : 0,
            periodPaid,
            prevPeriodPaid: num(ppa.paid),
            periodInr,
            prevPeriodInr,
            periodUsd,
            periodGbp,
            periodCombinedInr: Math.round(periodCombinedInr * 100) / 100,
            periodFeeInr,
            periodTaxInr,
            periodNetProfitInr,
            prevPeriodNetProfitInr,
            live1y: num(oa.live_1y),
            live30d: num(oa.live_30d),
            unpaidModalsTotal: num(oa.unpaid_modals),
            unpaidRecent7d: unpaidRecent,
        },
        freeLaunch: {
            totalSpots: VAULT_FREE_LIMIT,
            claimed: freeClaimed,
            spotsLeft,
            periodClaimed: periodFree,
            inrIntent: Number(fa.free_inr_val || 0),
            usdIntent: Number(fa.free_usd_val || 0),
            gbpIntent: Number(fa.free_gbp_val || 0),
        },
        funnel: {
            cardViews,
            checkoutOpens,
            dismissals: num(ea.dismissals),
            periodPaid,
            periodFree,
            periodTotalUnlocks,
            unpaidPeriod: num(pa.unpaid),
            post200Clicks: num(ea.post200),
            viewToModalRate: cardViews > 0 ? Math.min(1, checkoutOpens / cardViews) : 0,
            modalToPaidRate: checkoutOpens > 0 ? Math.min(1, periodPaid / checkoutOpens) : 0,
            viewToUnlockRate: cardViews > 0 ? Math.min(1, periodTotalUnlocks / cardViews) : 0,
        },
        keepsakes: {
            activeTotal: num(ks.active_vault),
            active1y: num(ks.active_1y),
            active30d: num(ks.active_30d),
            expiring7d: num(ks.expiring_7d),
            vaultAvgViews,
            normalAvgViews,
            viewLiftMultiplier,
        },
        series: seriesRows.rows.map((r) => ({
            day: p.isSingleDay ? fmtHourShort(num(r.bucket)) : str(r.day).slice(0, 10),
            views: num(r.views),
            checkouts: num(r.checkouts),
            unlocks: num(r.unlocks),
            paid: num(r.paid),
            inr: Number(r.inr || 0),
            netProfitInr: Number(r.net_inr || 0),
        })),
        surfaceMatrix,
        planSplit: [
            { key: "1 Full Year (₹149 / $4.99)", n: total1y },
            { key: "30 Days (₹49 / $2.49)", n: total30d },
        ],
        methodSplit: methodDonut,
        countries: counts(countryRows.rows),
        peakHours: hourRows.rows.map((r) => ({ key: fmtHour(num(r.hr)), n: num(r.n) })),
        insights,
        allOrders,
        activeKeepsakes,
        freeClaims: freeClaimRows.rows.map((r) => ({
            wishId: str(r.wish_id),
            plan: str(r.plan),
            region: str(r.region),
            country: str(r.country),
            currency: str(r.currency),
            price: Number(r.listed_price || 0),
            surface: str(r.surface),
            who: str(r.who),
            spot: num(r.spot_number),
            keepUntil: str(r.keep_until),
            createdAt: str(r.created_at),
            stillActive: Boolean(r.still_active),
        })),
    };
}

export interface CuppyModelStatRow {
    engineId: string;
    apiProvider: "Groq Cloud API" | "Google Gemini API" | "Server RAM Cache" | "Local Fallback";
    modelName: string;
    roleHint: string;
    todayCalls: number;
    periodCalls: number;
    failoverCalls: number;
    medianMs: number;
    lastUsedIso: string;
}

export interface CuppyRecentCallRow {
    ts: string;
    apiProvider: "Groq Cloud API" | "Google Gemini API" | "Server RAM Cache" | "Local Fallback";
    engineId: string;
    modelName: string;
    task: string;
    tone: string;
    spice: string;
    ms: number;
    cached: boolean;
    failover: boolean;
}

function describeCuppyEngine(engineRaw: string, cached = false): {
    apiProvider: CuppyModelStatRow["apiProvider"];
    modelName: string;
    roleHint: string;
} {
    if (cached || engineRaw === "memory-cache") {
        return {
            apiProvider: "Server RAM Cache",
            modelName: "5-Min RAM Cache (0 API calls)",
            roleHint: "Instant repeat hit",
        };
    }
    switch (engineRaw) {
        case "gemini-3.5-flash-lite":
            return {
                apiProvider: "Google Gemini API",
                modelName: "gemini-3.5-flash-lite",
                roleHint: "Primary Deep Brain: Message, Memory, Ask AI, AutoBuild (~1,000+/d free)",
            };
        case "gemini-3.1-flash-lite":
            return {
                apiProvider: "Google Gemini API",
                modelName: "gemini-3.1-flash-lite",
                roleHint: "Primary Micro-Cards & Thinking Backup (~1,000+/d free)",
            };
        case "groq-gpt-oss-120b":
            return {
                apiProvider: "Groq Cloud API",
                modelName: "openai/gpt-oss-120b (120B)",
                roleHint: "Cross-Cloud Medium-Reasoning Failover",
            };
        case "groq-qwen3.8-27b":
            return {
                apiProvider: "Groq Cloud API",
                modelName: "qwen/qwen3.8-27b (27B)",
                roleHint: "Fast Failover #1 (1,000/d free)",
            };
        case "gemini-flash-lite-latest":
            return {
                apiProvider: "Google Gemini API",
                modelName: "gemini-flash-lite-latest",
                roleHint: "Gemini Tail Failover",
            };
        case "groq-gpt-oss-20b":
            return {
                apiProvider: "Groq Cloud API",
                modelName: "openai/gpt-oss-20b (20B)",
                roleHint: "Groq Tail Failover (1,000/d free)",
            };
        case "cuppy-local":
        case "cuppy-cozy-pause":
            return {
                apiProvider: "Local Fallback",
                modelName: engineRaw,
                roleHint: "Offline / Cozy Pause handpicked lines",
            };
        default:
            return {
                apiProvider: engineRaw.startsWith("groq") ? "Groq Cloud API" : "Google Gemini API",
                modelName: engineRaw || "gemini-3.5-flash-lite",
                roleHint: "Cloud AI model",
            };
    }
}

/* ======================= 11. Cuppy AI Command Center ======================= */
export async function getCuppyAdminStats(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureAnalytics().catch(() => {});
    await ensureReviewsTable().catch(() => {});

    const [
        config,
        kpis,
        prevKpis,
        todayQuota,
        convLift,
        roiRows,
        series,
        moods,
        tones,
        tasks,
        engines,
        modelRows,
        recentRows,
        hours,
        rvList,
        rvAgg,
    ] = await Promise.all([
        getCuppyConfig(),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask'))::int AS gens,
                    COUNT(*) FILTER (WHERE name = 'cuppy_ai_pick')::int AS picks,
                    COUNT(*) FILTER (WHERE (name = 'cuppy_ai_gen' AND props->>'task' = 'autobuild') OR name = 'cuppy_autobuild_ok')::int AS autobuilds,
                    COUNT(*) FILTER (WHERE name = 'cuppy_ai_gen' AND props->>'cached' = 'true')::int AS cached,
                    COUNT(*) FILTER (WHERE name = 'cuppy_ai_gen' AND props->>'failover' = 'true')::int AS failovers,
                    COUNT(*) FILTER (WHERE name = 'cuppy_ai_429')::int AS rate_limited,
                    COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND props->>'hasHint' = 'true')::int AS with_hint,
                    COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND props->>'hasMemory' = 'true')::int AS with_memory,
                    COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND props->>'tone' = 'polish')::int AS polish_uses,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_prompt')::int AS reward_prompts,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_prompt')::int AS reward_prompt_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_watch')::int AS reward_watches,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_watch')::int AS reward_watch_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_granted')::int AS reward_granted,
                    COUNT(DISTINCT sid) FILTER (WHERE name = 'cuppy_reward_granted')::int AS reward_granted_users,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_nofill')::int AS reward_nofill,
                    COUNT(*) FILTER (WHERE name = 'cuppy_reward_skip')::int AS reward_skips,
                    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (CASE WHEN (props->>'ms') ~ '^[0-9]+(\.[0-9]+)?$' THEN (props->>'ms')::float END))
                        FILTER (WHERE name = 'cuppy_ai_gen' AND (props->>'ms') ~ '^[0-9]+(\.[0-9]+)?$' AND (props->>'ms')::float > 0 AND COALESCE(props->>'cached','false') <> 'true') AS p50_ms,
                    PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (CASE WHEN (props->>'ms') ~ '^[0-9]+(\.[0-9]+)?$' THEN (props->>'ms')::float END))
                        FILTER (WHERE name = 'cuppy_ai_gen' AND (props->>'ms') ~ '^[0-9]+(\.[0-9]+)?$' AND (props->>'ms')::float > 0 AND COALESCE(props->>'cached','false') <> 'true') AS p75_ms
                FROM site_events
                WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                  AND name LIKE 'cuppy_%'
            `,
            { rows: [] as Row[] } as never,
            "cuppy.kpis",
        ),
        safe(
            () => sql`
                SELECT COUNT(*)::int AS gens
                FROM site_events
                WHERE ts >= ${p.prevStartIso}::timestamptz
                  AND ts < ${p.prevEndIso}::timestamptz
                  AND name IN ('cuppy_ai_gen','cuppy_ai_ask')
            `,
            { rows: [] as Row[] } as never,
            "cuppy.prev",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE COALESCE(props->>'cached','false') <> 'true')::int AS total_today,
                    COUNT(*) FILTER (WHERE COALESCE(props->>'cached','false') <> 'true' AND COALESCE(props->>'engine','') LIKE 'gemini%')::int AS gemini_today,
                    COUNT(*) FILTER (WHERE COALESCE(props->>'cached','false') <> 'true' AND COALESCE(props->>'engine','') LIKE 'groq%')::int AS groq_today,
                    COUNT(*) FILTER (WHERE props->>'failover' = 'true')::int AS failovers_today
                FROM site_events
                WHERE name = 'cuppy_ai_gen'
                  AND (ts AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
            `,
            { rows: [] as Row[] } as never,
            "cuppy.today",
        ),
        safe(
            () => sql`
                WITH w_sids AS (
                    SELECT DISTINCT sid FROM site_events
                    WHERE name = 'wizard_open' AND sid IS NOT NULL AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                ),
                ai_sids AS (
                    SELECT DISTINCT sid FROM site_events
                    WHERE name LIKE 'cuppy_%' AND sid IS NOT NULL AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                ),
                done_sids AS (
                    SELECT DISTINCT sid FROM site_events
                    WHERE name = 'wizard_create_ok' AND sid IS NOT NULL AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                )
                SELECT
                    COUNT(*) FILTER (WHERE a.sid IS NOT NULL)::int AS ai_sessions,
                    COUNT(*) FILTER (WHERE a.sid IS NOT NULL AND d.sid IS NOT NULL)::int AS ai_created,
                    COUNT(*) FILTER (WHERE a.sid IS NULL)::int AS non_ai_sessions,
                    COUNT(*) FILTER (WHERE a.sid IS NULL AND d.sid IS NOT NULL)::int AS non_ai_created
                FROM w_sids w
                LEFT JOIN ai_sids a ON a.sid = w.sid
                LEFT JOIN done_sids d ON d.sid = w.sid
            `,
            { rows: [] as Row[] } as never,
            "cuppy.conv",
        ),
        safe(
            () => sql`
                WITH created AS (
                    SELECT DISTINCT ON (wish_id)
                        wish_id,
                        CASE WHEN COALESCE(props->>'ai', 'none') IN ('assist','autobuild') THEN 'with_ai' ELSE 'without_ai' END AS bucket
                    FROM site_events
                    WHERE name = 'wizard_create_ok'
                      AND wish_id IS NOT NULL
                      AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                ),
                rec AS (
                    SELECT
                        wish_id,
                        BOOL_OR(name = 'wish_open') AS opened,
                        BOOL_OR(name = 'wish_finale') AS finale,
                        COUNT(*) FILTER (WHERE name = 'wish_make_own')::int AS make_own
                    FROM site_events
                    WHERE wish_id IS NOT NULL
                      AND ts >= ${p.startIso}::timestamptz
                    GROUP BY wish_id
                )
                SELECT
                    c.bucket,
                    COUNT(*)::int AS wishes,
                    COUNT(*) FILTER (WHERE r.opened)::int AS opened,
                    COUNT(*) FILTER (WHERE r.finale)::int AS finales,
                    COALESCE(SUM(r.make_own), 0)::int AS make_own,
                    COUNT(vc.wish_id)::int AS vault_claims
                FROM created c
                LEFT JOIN rec r ON r.wish_id = c.wish_id
                LEFT JOIN vault_claims vc ON vc.wish_id = c.wish_id
                GROUP BY c.bucket
            `,
            { rows: [] as Row[] } as never,
            "cuppy.roi",
        ),
        p.isSingleDay
            ? safe(
                  () => sql`
                      WITH hrs AS (SELECT generate_series(0, 23) AS hr),
                      ev AS (
                          SELECT EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                                 COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask'))::int AS gens,
                                 COUNT(*) FILTER (WHERE name = 'cuppy_ai_pick')::int AS picks,
                                 COUNT(*) FILTER (WHERE (name = 'cuppy_ai_gen' AND props->>'task' = 'autobuild') OR name = 'cuppy_autobuild_ok')::int AS autobuilds
                          FROM site_events
                          WHERE name LIKE 'cuppy_%'
                            AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT hrs.hr AS bucket,
                             COALESCE(ev.gens, 0) AS gens,
                             COALESCE(ev.picks, 0) AS picks,
                             COALESCE(ev.autobuilds, 0) AS autobuilds
                      FROM hrs
                      LEFT JOIN ev ON ev.hr = hrs.hr
                      ORDER BY hrs.hr
                  `,
                  { rows: [] as Row[] } as never,
                  "cuppy.seriesHourly",
              )
            : safe(
                  () => sql`
                      WITH d AS (
                          SELECT generate_series(${p.startDay}::date, ${p.endDay}::date, '1 day')::date AS day
                      ),
                      ev AS (
                          SELECT (ts AT TIME ZONE 'Asia/Kolkata')::date AS day,
                                 COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask'))::int AS gens,
                                 COUNT(*) FILTER (WHERE name = 'cuppy_ai_pick')::int AS picks,
                                 COUNT(*) FILTER (WHERE (name = 'cuppy_ai_gen' AND props->>'task' = 'autobuild') OR name = 'cuppy_autobuild_ok')::int AS autobuilds
                          FROM site_events
                          WHERE name LIKE 'cuppy_%'
                            AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                          GROUP BY 1
                      )
                      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
                             COALESCE(ev.gens, 0) AS gens,
                             COALESCE(ev.picks, 0) AS picks,
                             COALESCE(ev.autobuilds, 0) AS autobuilds
                      FROM d
                      LEFT JOIN ev ON ev.day = d.day
                      ORDER BY d.day
                  `,
                  { rows: [] as Row[] } as never,
                  "cuppy.series",
              ),
        safe(
            () => sql`
                SELECT COALESCE(props->>'spice', 'mild') AS key, COUNT(*)::int AS n
                FROM site_events
                WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC
            `,
            { rows: [] as Row[] } as never,
            "cuppy.moods",
        ),
        safe(
            () => sql`
                SELECT COALESCE(props->>'tone', 'auto') AS key, COUNT(*)::int AS n
                FROM site_events
                WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC LIMIT 14
            `,
            { rows: [] as Row[] } as never,
            "cuppy.tones",
        ),
        safe(
            () => sql`
                SELECT
                    COALESCE(props->>'task', 'message') AS key,
                    COUNT(*) FILTER (WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask'))::int AS gens,
                    COUNT(*) FILTER (WHERE name = 'cuppy_ai_pick')::int AS picks
                FROM site_events
                WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask','cuppy_ai_pick')
                  AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC
            `,
            { rows: [] as Row[] } as never,
            "cuppy.tasks",
        ),
        safe(
            () => sql`
                SELECT
                    CASE WHEN props->>'cached' = 'true' THEN 'memory-cache (0ms)' ELSE COALESCE(props->>'engine', 'gemini-3.5-flash-lite') END AS key,
                    COUNT(*)::int AS n
                FROM site_events
                WHERE name = 'cuppy_ai_gen' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC
            `,
            { rows: [] as Row[] } as never,
            "cuppy.engines",
        ),
        safe(
            () => sql`
                SELECT
                    CASE WHEN COALESCE(props->>'cached','false') = 'true' THEN 'memory-cache' ELSE COALESCE(props->>'engine', 'gemini-3.5-flash-lite') END AS engine_id,
                    COUNT(*) FILTER (WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz)::int AS period_calls,
                    COUNT(*) FILTER (WHERE (ts AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS today_calls,
                    COUNT(*) FILTER (WHERE props->>'failover' = 'true' AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz)::int AS failovers,
                    COALESCE(
                        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY NULLIF((props->>'ms')::float, 0))
                        FILTER (WHERE (props->>'ms') ~ '^[0-9]+(\\.[0-9]+)?$' AND (props->>'ms')::float > 0 AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz),
                        0
                    )::int AS p50_ms,
                    MAX(ts) AS last_used
                FROM site_events
                WHERE name = 'cuppy_ai_gen'
                  AND (
                      (ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz)
                      OR (ts AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                  )
                GROUP BY 1
                ORDER BY 2 DESC, 3 DESC
            `,
            { rows: [] as Row[] } as never,
            "cuppy.modelRows",
        ),
        safe(
            () => sql`
                SELECT
                    ts,
                    COALESCE(props->>'engine', 'gemini-3.5-flash-lite') AS engine_id,
                    COALESCE(props->>'task', 'message') AS task,
                    COALESCE(props->>'tone', 'auto') AS tone,
                    COALESCE(props->>'spice', 'medium') AS spice,
                    CASE WHEN (props->>'ms') ~ '^[0-9]+(\\.[0-9]+)?$' THEN ROUND((props->>'ms')::numeric)::int ELSE 0 END AS ms,
                    COALESCE(props->>'cached', 'false') = 'true' AS cached,
                    COALESCE(props->>'failover', 'false') = 'true' AS failover
                FROM site_events
                WHERE name = 'cuppy_ai_gen'
                ORDER BY ts DESC
                LIMIT 35
            `,
            { rows: [] as Row[] } as never,
            "cuppy.recentRows",
        ),
        safe(
            () => sql`
                SELECT EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr, COUNT(*)::int AS n
                FROM site_events
                WHERE name IN ('cuppy_ai_gen','cuppy_ai_ask') AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC LIMIT 8
            `,
            { rows: [] as Row[] } as never,
            "cuppy.hours",
        ),
        safe(
            () => sql`
                SELECT id, name, rating, message, relationship, approved, created_at
                FROM reviews
                WHERE source = 'cuppy'
                ORDER BY created_at DESC
                LIMIT 60
            `,
            { rows: [] as Row[] } as never,
            "cuppy.rvList",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*)::int AS n,
                    COALESCE(AVG(rating), 0) AS avg,
                    COUNT(*) FILTER (WHERE rating = 5)::int AS r5,
                    COUNT(*) FILTER (WHERE rating = 4)::int AS r4,
                    COUNT(*) FILTER (WHERE rating = 3)::int AS r3,
                    COUNT(*) FILTER (WHERE rating = 2)::int AS r2,
                    COUNT(*) FILTER (WHERE rating = 1)::int AS r1
                FROM reviews
                WHERE source = 'cuppy'
            `,
            { rows: [] as Row[] } as never,
            "cuppy.rvAgg",
        ),
    ]);

    const k = kpis.rows[0] || {};
    const pk = prevKpis.rows[0] || {};
    const tq = todayQuota.rows[0] || {};
    const cl = convLift.rows[0] || {};
    const ra = rvAgg.rows[0] || {};

    const roiMap = new Map<string, { wishes: number; opened: number; finales: number; makeOwn: number; vaultClaims: number }>();
    for (const r of roiRows.rows) {
        roiMap.set(str(r.bucket), {
            wishes: num(r.wishes),
            opened: num(r.opened),
            finales: num(r.finales),
            makeOwn: num(r.make_own),
            vaultClaims: num(r.vault_claims),
        });
    }

    const fmtHour = (h: number) => {
        const ampm = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${h12}:00 ${ampm} IST${h >= 23 || h <= 1 ? " 🕛 Midnight Rush" : ""}`;
    };

    return {
        period: p,
        config,
        envStatus: {
            geminiReady: Boolean((process.env.GEMINI_API_KEY || "").trim()),
            groqReady: Boolean((process.env.GROQ_API_KEY || "").trim()),
        },
        kpis: {
            gens: num(k.gens),
            gensPrev: num(pk.gens),
            picks: num(k.picks),
            pickRate: num(k.gens) > 0 ? Math.min(1, num(k.picks) / num(k.gens)) : 0,
            autobuilds: num(k.autobuilds),
            cached: num(k.cached),
            failovers: num(k.failovers),
            rateLimited: num(k.rate_limited),
            withHint: num(k.with_hint),
            withMemory: num(k.with_memory),
            polishUses: num(k.polish_uses),
            rewardPrompts: num(k.reward_prompts),
            rewardPromptUsers: num(k.reward_prompt_users),
            rewardWatches: num(k.reward_watches),
            rewardWatchUsers: num(k.reward_watch_users),
            rewardGranted: num(k.reward_granted),
            rewardGrantedUsers: num(k.reward_granted_users),
            rewardNofill: num(k.reward_nofill),
            rewardSkips: num(k.reward_skips),
            p50Ms: num(k.p50_ms),
            p75Ms: num(k.p75_ms),
        },
        todayQuota: {
            totalToday: num(tq.total_today),
            geminiToday: num(tq.gemini_today),
            groqToday: num(tq.groq_today),
            failoversToday: num(tq.failovers_today),
            combinedDailyLimit: 4000,
        },
        conversion: {
            aiSessions: num(cl.ai_sessions),
            aiCreated: num(cl.ai_created),
            aiRate: num(cl.ai_sessions) > 0 ? num(cl.ai_created) / num(cl.ai_sessions) : 0,
            nonAiSessions: num(cl.non_ai_sessions),
            nonAiCreated: num(cl.non_ai_created),
            nonAiRate: num(cl.non_ai_sessions) > 0 ? num(cl.non_ai_created) / num(cl.non_ai_sessions) : 0,
        },
        roi: {
            withAi: roiMap.get("with_ai") || { wishes: 0, opened: 0, finales: 0, makeOwn: 0, vaultClaims: 0 },
            withoutAi: roiMap.get("without_ai") || { wishes: 0, opened: 0, finales: 0, makeOwn: 0, vaultClaims: 0 },
        },
        series: series.rows.map((r) => ({
            day: p.isSingleDay ? fmtHourShort(num(r.bucket)) : str(r.day).slice(0, 10),
            gens: num(r.gens),
            picks: num(r.picks),
            autobuilds: num(r.autobuilds),
        })),
        moods: counts(moods.rows),
        tones: counts(tones.rows),
        tasks: tasks.rows.map((r) => ({
            key: str(r.key),
            gens: num(r.gens),
            picks: num(r.picks),
        })),
        engines: counts(engines.rows),
        modelStats: (() => {
            const byId = new Map<string, CuppyModelStatRow>();
            const knownOrder = [
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
                "groq-gpt-oss-120b",
                "groq-qwen3.8-27b",
                "gemini-flash-lite-latest",
                "groq-gpt-oss-20b",
            ];
            for (const id of knownOrder) {
                const meta = describeCuppyEngine(id, false);
                byId.set(id, {
                    engineId: id,
                    apiProvider: meta.apiProvider,
                    modelName: meta.modelName,
                    roleHint: meta.roleHint,
                    todayCalls: 0,
                    periodCalls: 0,
                    failoverCalls: 0,
                    medianMs: 0,
                    lastUsedIso: "",
                });
            }
            for (const r of modelRows.rows) {
                const engineId = str(r.engine_id);
                const meta = describeCuppyEngine(engineId, engineId === "memory-cache");
                byId.set(engineId, {
                    engineId,
                    apiProvider: meta.apiProvider,
                    modelName: meta.modelName,
                    roleHint: meta.roleHint,
                    todayCalls: num(r.today_calls),
                    periodCalls: num(r.period_calls),
                    failoverCalls: num(r.failovers),
                    medianMs: num(r.p50_ms),
                    lastUsedIso: r.last_used ? new Date(String(r.last_used)).toISOString() : "",
                });
            }
            return [...byId.values()].sort((a, b) => b.periodCalls - a.periodCalls || b.todayCalls - a.todayCalls);
        })(),
        recentCalls: recentRows.rows.map((r): CuppyRecentCallRow => {
            const cached = Boolean(r.cached);
            const engineId = str(r.engine_id);
            const meta = describeCuppyEngine(engineId, cached);
            return {
                ts: r.ts ? new Date(String(r.ts)).toISOString() : "",
                apiProvider: meta.apiProvider,
                engineId,
                modelName: meta.modelName,
                task: str(r.task || "message"),
                tone: str(r.tone || "auto"),
                spice: str(r.spice || "medium"),
                ms: num(r.ms),
                cached,
                failover: Boolean(r.failover),
            };
        }),
        peakHours: hours.rows.map((r) => ({ key: fmtHour(num(r.hr)), n: num(r.n) })),
        reviews: {
            total: num(ra.n),
            avg: num(ra.avg),
            dist: [5, 4, 3, 2, 1].map((s) => ({ key: `${s} / 5`, n: num(ra[`r${s}`]) })),
            list: rvList.rows.map((r) => ({
                id: num(r.id),
                name: str(r.name),
                rating: num(r.rating),
                message: str(r.message),
                context: str(r.relationship),
                approved: Boolean(r.approved),
                created: str(r.created_at),
            })),
        },
    };
}

/* ======================= 12. Live Pulse, DB Quota & Security Log ======================= */

export interface AdminSecurityAuditItem {
    type: "login_ok" | "otp_sent" | "blocked_attempt" | "revoked_all";
    detail: string;
    device: string;
    country: string;
    at: string;
}

function humanLiveEvent(name: string, path: string, props: Record<string, unknown> | null): { icon: string; text: string } {
    switch (name) {
        case "wizard_create_ok":
            return { icon: "🎉", text: "Created a new wish surprise" };
        case "share_whatsapp":
            return { icon: "📲", text: "Shared wish link on WhatsApp" };
        case "share_copy":
            return { icon: "🔗", text: "Copied wish link to share" };
        case "wish_open":
            return { icon: "🎂", text: "Recipient opened a wish" };
        case "wish_finale":
            return { icon: "🎆", text: "Recipient reached Grand Finale" };
        case "wish_make_own":
            return { icon: "🔁", text: "Recipient clicked Make Your Own" };
        case "wizard_open":
            return { icon: "🪄", text: "Opened Create Wizard" };
        case "cuppy_ai_gen":
            return { icon: "🧁", text: `Used Cuppy AI (${str(props?.task || "message")})` };
        case "cuppy_reward_watch":
            return { icon: "🎬", text: "Tapped Watch Short Video Ad" };
        case "cuppy_reward_granted":
            return { icon: "✅", text: "Watched Full Video Ad (+5 AI)" };
        case "vault_paid":
            return { icon: "💰", text: `Paid Memory Vault (${str(props?.plan || "1y")})` };
        case "vault_test_paid":
            return { icon: "🧪", text: `Razorpay Test Vault Verified (${str(props?.plan || "1y")})` };
        case "vault_claim":
            return { icon: "🛡️", text: "Claimed Memory Vault spot" };
        case "cta_click":
            return { icon: "👆", text: `Clicked CTA on ${path || "/"}` };
        default:
            return { icon: "👀", text: `Viewed ${path.startsWith("/wish/") ? "a wish link" : path || "/"}` };
    }
}

export async function getLivePulseAndHealth() {
    await ensureAnalytics().catch(() => {});
    const [combined, feedRows, secLog, epochRow] = await Promise.all([
        safe(
            () => sql`
                SELECT
                    (SELECT COUNT(DISTINCT sid)::int FROM site_events WHERE ts >= NOW() - INTERVAL '15 minutes') AS active_15m,
                    (SELECT COUNT(DISTINCT sid)::int FROM site_events WHERE ts >= NOW() - INTERVAL '15 minutes' AND name IN ('wizard_open','wizard_step','cuppy_ai_gen','cuppy_autobuild_start')) AS wizard_15m,
                    (SELECT COUNT(DISTINCT sid)::int FROM site_events WHERE ts >= NOW() - INTERVAL '60 minutes') AS active_1h,
                    (SELECT COUNT(*)::int FROM wish_ledger WHERE created_at >= NOW() - INTERVAL '60 minutes') AS created_1h,
                    (SELECT COUNT(*)::int FROM wish_ledger WHERE opened_at >= NOW() - INTERVAL '60 minutes') AS opened_1h,
                    ROUND(pg_database_size(current_database()) / 1048576.0, 1)::float AS db_mb,
                    (SELECT GREATEST(0, COALESCE(reltuples, 0))::bigint FROM pg_class WHERE relname = 'site_events' LIMIT 1) AS est_events,
                    (SELECT COUNT(*)::int FROM wish_ledger) AS total_ledger
            `,
            { rows: [] as Row[] } as never,
            "live.combined",
        ),
        safe(
            () => sql`
                SELECT ts, name, COALESCE(path, '/') AS path, COALESCE(device, 'mobile') AS device,
                       COALESCE(country, 'IN') AS country, COALESCE(src, 'direct') AS src, props
                FROM site_events
                WHERE name IN ('page_view','cta_click','wizard_open','wizard_create_ok','share_whatsapp','share_copy','wish_open','wish_finale','wish_make_own','cuppy_ai_gen','cuppy_reward_watch','cuppy_reward_granted','vault_claim')
                ORDER BY ts DESC
                LIMIT 10
            `,
            { rows: [] as Row[] } as never,
            "live.feed",
        ),
        safe(() => kvGet<{ items?: AdminSecurityAuditItem[] }>("admin_security_log"), null, "live.secLog"),
        safe(() => kvGet<{ epoch?: number; revokedAt?: string }>("admin_session_epoch"), null, "live.epoch"),
    ]);

    const c = combined.rows[0] || {};
    const items = Array.isArray(secLog?.v?.items) ? secLog.v.items : [];

    return {
        active15m: num(c.active_15m),
        inWizard15m: num(c.wizard_15m),
        active1h: num(c.active_1h),
        created1h: num(c.created_1h),
        opened1h: num(c.opened_1h),
        feed: feedRows.rows.map((r) => {
            const props = (r.props && typeof r.props === "object" ? (r.props as Record<string, unknown>) : null);
            const h = humanLiveEvent(str(r.name), str(r.path), props);
            return {
                ts: str(r.ts),
                icon: h.icon,
                text: h.text,
                device: str(r.device),
                country: str(r.country),
                src: str(r.src),
            };
        }),
        neonQuota: {
            usedMb: Number(c.db_mb || 0),
            limitMb: 1024, // Neon Free Tier 1 GB storage limit
            estEvents: num(c.est_events),
            totalLedger: num(c.total_ledger),
        },
        security: {
            epoch: Math.max(1, num(epochRow?.v?.epoch) || 1),
            revokedAt: str(epochRow?.v?.revokedAt),
            blockedCount: items.filter((i) => i.type === "blocked_attempt").length,
            loginsCount: items.filter((i) => i.type === "login_ok").length,
            recent: items.slice(0, 8),
        },
    };
}

/* ======================= 13. Viral Loop & K-Factor Stats ======================= */

export async function getViralStats(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureAnalytics().catch(() => {});

    const [mRows, topRows] = await Promise.all([
        safe(
            () => sql`
                SELECT
                    (SELECT COUNT(*)::int FROM wish_ledger WHERE opened_at >= ${p.startIso}::timestamptz AND opened_at < ${p.endIso}::timestamptz) AS wishes_opened,
                    COUNT(DISTINCT (sid, wish_id)) FILTER (WHERE name = 'wish_open')::int AS open_sessions,
                    COUNT(DISTINCT (sid, wish_id)) FILTER (WHERE name = 'wish_finale')::int AS finale_sessions,
                    COUNT(*) FILTER (WHERE name = 'wish_make_own')::int AS make_own_clicks,
                    COUNT(DISTINCT sid) FILTER (WHERE src = 'wish' AND name = 'page_view')::int AS viral_visitors,
                    COUNT(DISTINCT sid) FILTER (WHERE src = 'wish' AND name IN ('wizard_create_ok','game_maker_create'))::int AS viral_creators
                FROM site_events
                WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
            `,
            { rows: [] as Row[] } as never,
            "viral.metrics",
        ),
        safe(
            () => sql`
                WITH rec AS (
                    SELECT
                        wish_id,
                        COUNT(*) FILTER (WHERE name = 'wish_make_own')::int AS make_own,
                        COUNT(DISTINCT sid) FILTER (WHERE name = 'wish_finale')::int AS finales
                    FROM site_events
                    WHERE wish_id IS NOT NULL AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                    GROUP BY wish_id
                )
                SELECT
                    l.wish_id,
                    l.views,
                    COALESCE(l.style, 'cinematic') AS style,
                    COALESCE(l.wish_type, 'birthday') AS wish_type,
                    l.created_at,
                    COALESCE(rec.make_own, 0)::int AS make_own,
                    COALESCE(rec.finales, 0)::int AS finales,
                    (w.id IS NOT NULL) AS still_active
                FROM wish_ledger l
                LEFT JOIN rec ON rec.wish_id = l.wish_id
                LEFT JOIN wishes w ON w.id = l.wish_id
                WHERE ((l.created_at >= ${p.startIso}::timestamptz AND l.created_at < ${p.endIso}::timestamptz) OR COALESCE(rec.make_own, 0) > 0)
                  AND (l.views > 0 OR COALESCE(rec.make_own, 0) > 0)
                ORDER BY COALESCE(rec.make_own, 0) DESC, l.views DESC
                LIMIT 8
            `,
            { rows: [] as Row[] } as never,
            "viral.top",
        ),
    ]);

    const m = mRows.rows[0] || {};
    const denom = Math.max(num(m.wishes_opened), num(m.open_sessions));
    const viralCreators = num(m.viral_creators);
    const kFactor = denom > 0 ? viralCreators / denom : 0;

    return {
        wishesOpened: num(m.wishes_opened),
        openSessions: num(m.open_sessions),
        finaleSessions: num(m.finale_sessions),
        makeOwnClicks: num(m.make_own_clicks),
        viralVisitors: num(m.viral_visitors),
        viralCreators,
        kFactor,
        per100Opened: kFactor * 100,
        topWishes: topRows.rows.map((r) => ({
            wishId: str(r.wish_id),
            views: num(r.views),
            style: str(r.style),
            wishType: str(r.wish_type),
            createdAt: str(r.created_at),
            makeOwn: num(r.make_own),
            finales: num(r.finales),
            stillActive: Boolean(r.still_active),
        })),
    };
}

/* ======================= 14. Behavior Explorer (Heatmap, Flow, Session Stories, Waterfall) ======================= */

export interface SessionStoryEvent {
    offsetSec: number;
    timeIst: string;
    name: string;
    icon: string;
    label: string;
    detail: string;
    tone: "entry" | "cta" | "wizard" | "ai" | "success" | "share" | "wish" | "error";
}

export interface SessionStory {
    sid: string;
    startedAt: string;
    startedIst: string;
    durationSecs: number;
    device: string;
    browser: string;
    country: string;
    src: string;
    entryPath: string;
    outcome: "shared_wish" | "created_wish" | "abandoned_wizard" | "opened_wish" | "browsed";
    lastWizardStep: string;
    eventCount: number;
    events: SessionStoryEvent[];
}

function describeStoryEvent(
    name: string,
    path: string,
    props: Record<string, unknown> | null,
): { icon: string; label: string; detail: string; tone: SessionStoryEvent["tone"] } {
    const cleanPath = path.startsWith("/wish/") || path.startsWith("/w/") ? "/wish/[link]" : path || "/";
    switch (name) {
        case "page_view":
            return { icon: "🚪", label: `Viewed ${cleanPath}`, detail: "", tone: "entry" };
        case "cta_click":
            return {
                icon: "👆",
                label: `Clicked "${str(props?.label || "Create")}"`,
                detail: str(props?.to) ? `→ ${str(props?.to)}` : `on ${cleanPath}`,
                tone: "cta",
            };
        case "wizard_open":
            return { icon: "🪄", label: "Opened Create Wizard", detail: cleanPath, tone: "wizard" };
        case "wizard_mode":
            return { icon: "🎛️", label: `Chose mode: ${str(props?.mode || "standard")}`, detail: "", tone: "wizard" };
        case "wizard_step":
            return {
                icon: "👣",
                label: `Wizard step: ${str(props?.step || "step")}`,
                detail: props?.idx !== undefined ? `Step #${num(props.idx) + 1}` : "",
                tone: "wizard",
            };
        case "cuppy_ai_gen":
        case "cuppy_ai_ask":
            return {
                icon: "🧁",
                label: `Asked Cuppy AI (${str(props?.task || "message")})`,
                detail: str(props?.tone || ""),
                tone: "ai",
            };
        case "cuppy_ai_pick":
            return { icon: "🧁", label: "Applied Cuppy AI text", detail: str(props?.task || ""), tone: "ai" };
        case "cuppy_autobuild_start":
            return { icon: "⚡", label: "Started 1-Line Auto-Build", detail: "", tone: "ai" };
        case "cuppy_autobuild_ok":
            return { icon: "⚡", label: "Completed 1-Line Auto-Build", detail: "", tone: "success" };
        case "cuppy_reward_prompt":
            return { icon: "🎬", label: "Saw +5 Cuppy AI Video Ad Popup", detail: str(props?.surface || ""), tone: "ai" };
        case "cuppy_reward_watch":
            return { icon: "👆", label: "Tapped Watch Short Video Ad", detail: str(props?.surface || ""), tone: "cta" };
        case "cuppy_reward_granted":
            return { icon: "✅", label: "Watched Full Video Ad (+5 AI Unlocked!)", detail: str(props?.surface || ""), tone: "success" };
        case "cuppy_reward_nofill":
            return { icon: "🎁", label: "Ad No-Fill Fallback (+5 AI Given)", detail: str(props?.surface || ""), tone: "ai" };
        case "cuppy_reward_skip":
            return { icon: "⏭️", label: "Closed Video Ad Early", detail: str(props?.surface || ""), tone: "error" };
        case "wizard_create_ok":
            return {
                icon: "🎉",
                label: "Created Birthday/Anniversary Wish!",
                detail: props?.secs ? `Took ${Math.round(num(props.secs))}s` : "",
                tone: "success",
            };
        case "game_maker_create":
            return { icon: "🎮", label: `Created standalone game (${str(props?.game || "game")})`, detail: "", tone: "success" };
        case "share_whatsapp":
            return { icon: "📲", label: "Shared wish on WhatsApp", detail: "", tone: "share" };
        case "share_copy":
            return { icon: "🔗", label: "Copied wish link", detail: "", tone: "share" };
        case "share_preview":
            return { icon: "👀", label: "Previewed own wish", detail: "", tone: "wizard" };
        case "wish_open":
            return { icon: "🎂", label: "Opened a wish surprise", detail: str(props?.style || ""), tone: "wish" };
        case "wish_slide":
            return {
                icon: "🎞️",
                label: `Viewed slide: ${str(props?.block || "slide")}`,
                detail: props?.ms ? `${(num(props.ms) / 1000).toFixed(1)}s` : "",
                tone: "wish",
            };
        case "wish_gate":
            return {
                icon: "🧩",
                label: `Gate ${str(props?.how) === "auto" ? "auto-skipped" : "solved"}`,
                detail: str(props?.block || ""),
                tone: "wish",
            };
        case "game_candles":
            return { icon: "🕯️", label: "Blew birthday candles", detail: str(props?.method || ""), tone: "wish" };
        case "wish_finale":
            return { icon: "🎆", label: "Reached Grand Finale!", detail: "", tone: "success" };
        case "wish_make_own":
            return { icon: "🔁", label: "Clicked Make Your Own Wish", detail: "", tone: "cta" };
        case "vault_view":
            return { icon: "🛡️", label: "Saw Memory Vault card", detail: "", tone: "wish" };
        case "vault_claim":
            return { icon: "🛡️", label: "Claimed Memory Vault!", detail: str(props?.plan || ""), tone: "success" };
        case "upload_fail":
        case "wizard_create_fail":
        case "js_error":
        case "api_error":
            return {
                icon: "⚠️",
                label: `Issue: ${name}`,
                detail: str(props?.reason || props?.msg || "").slice(0, 70),
                tone: "error",
            };
        default:
            return { icon: "•", label: name, detail: cleanPath, tone: "entry" };
    }
}

export async function getBehaviorExplorer(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureAnalytics().catch(() => {});

    const [heatVisitors, heatLedger, flowSrcRows, flowSurfaceRows, flowStageRow, sessionRows, recipientData] =
        await Promise.all([
            safe(
                () => sql`
                    SELECT
                        EXTRACT(ISODOW FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS dow,
                        EXTRACT(HOUR FROM (ts AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                        COUNT(DISTINCT sid)::int AS n
                    FROM site_events
                    WHERE name = 'page_view'
                      AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                    GROUP BY 1, 2
                `,
                { rows: [] as Row[] } as never,
                "beh.heatVisitors",
            ),
            safe(
                () => sql`
                    SELECT
                        dow, hr,
                        SUM(created)::int AS created,
                        SUM(opened)::int AS opened
                    FROM (
                        SELECT
                            EXTRACT(ISODOW FROM (created_at AT TIME ZONE 'Asia/Kolkata'))::int AS dow,
                            EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                            COUNT(*)::int AS created,
                            0::int AS opened
                        FROM wish_ledger
                        WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz
                        GROUP BY 1, 2
                        UNION ALL
                        SELECT
                            EXTRACT(ISODOW FROM (opened_at AT TIME ZONE 'Asia/Kolkata'))::int AS dow,
                            EXTRACT(HOUR FROM (opened_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
                            0::int AS created,
                            COUNT(*)::int AS opened
                        FROM wish_ledger
                        WHERE opened_at >= ${p.startIso}::timestamptz AND opened_at < ${p.endIso}::timestamptz
                        GROUP BY 1, 2
                    ) u
                    GROUP BY 1, 2
                `,
                { rows: [] as Row[] } as never,
                "beh.heatLedger",
            ),
            safe(
                () => sql`
                    WITH first_ev AS (
                        SELECT DISTINCT ON (sid) sid, COALESCE(src, 'direct') AS src
                        FROM site_events
                        WHERE sid IS NOT NULL
                          AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                        ORDER BY sid, ts ASC
                    )
                    SELECT
                        CASE
                            WHEN src = 'google' OR src = 'search-other' THEN 'Google / Search'
                            WHEN src = 'instagram' OR src = 'facebook' THEN 'Instagram / Social'
                            WHEN src = 'whatsapp' THEN 'WhatsApp'
                            WHEN src = 'wish' THEN 'Viral Wish (?ref=wish)'
                            WHEN src IN ('chatgpt','perplexity','gemini','claude','copilot') THEN 'AI Search (ChatGPT+)'
                            WHEN src = 'direct' OR src = 'internal' THEN 'Direct / Typed'
                            ELSE 'Other Referrals'
                        END AS key,
                        COUNT(*)::int AS n
                    FROM first_ev
                    GROUP BY 1
                    ORDER BY 2 DESC
                `,
                { rows: [] as Row[] } as never,
                "beh.flowSrc",
            ),
            safe(
                () => sql`
                    WITH first_pv AS (
                        SELECT DISTINCT ON (sid) sid, COALESCE(path, '/') AS path
                        FROM site_events
                        WHERE sid IS NOT NULL AND name = 'page_view'
                          AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                        ORDER BY sid, ts ASC
                    )
                    SELECT
                        CASE
                            WHEN path = '/' THEN 'Homepage (/)'
                            WHEN path LIKE '/create%' OR path LIKE '/anniversary%' THEN 'Create Wizard'
                            WHEN path LIKE '/wish/%' OR path LIKE '/w/%' THEN 'Opened a Wish Link'
                            WHEN path LIKE '/blog%' THEN 'Blog Articles'
                            WHEN path LIKE '/games%' OR path LIKE '/birthday-wishes-game%' THEN 'Games'
                            ELSE 'Other Pages'
                        END AS key,
                        COUNT(*)::int AS n
                    FROM first_pv
                    GROUP BY 1
                    ORDER BY 2 DESC
                `,
                { rows: [] as Row[] } as never,
                "beh.flowSurface",
            ),
            safe(
                () => sql`
                    WITH s AS (
                        SELECT
                            sid,
                            BOOL_OR(name = 'page_view') AS visited,
                            BOOL_OR(name IN ('wizard_open','wizard_step')) AS opened_wizard,
                            BOOL_OR(name = 'wizard_step' AND COALESCE(props->>'step','') IN ('name','message','photos','blocks','games')) AS filled_content,
                            BOOL_OR(name = 'wizard_step' AND props->>'step' = 'review') AS reached_review,
                            BOOL_OR(name IN ('wizard_create_ok','game_maker_create')) AS created_wish,
                            BOOL_OR(name IN ('share_whatsapp','share_copy')) AS shared_wish
                        FROM site_events
                        WHERE sid IS NOT NULL
                          AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                        GROUP BY sid
                    )
                    SELECT
                        COUNT(*) FILTER (WHERE visited)::int AS visited,
                        COUNT(*) FILTER (WHERE opened_wizard)::int AS opened_wizard,
                        COUNT(*) FILTER (WHERE filled_content)::int AS filled_content,
                        COUNT(*) FILTER (WHERE reached_review)::int AS reached_review,
                        COUNT(*) FILTER (WHERE created_wish)::int AS created_wish,
                        COUNT(*) FILTER (WHERE shared_wish)::int AS shared_wish,
                        COUNT(*) FILTER (WHERE opened_wizard AND NOT created_wish)::int AS abandoned_wizard
                    FROM s
                `,
                { rows: [] as Row[] } as never,
                "beh.flowStages",
            ),
            safe(
                () => sql`
                    WITH recent_sids AS (
                        SELECT
                            sid,
                            MIN(ts) AS started_at,
                            MAX(ts) AS ended_at,
                            COUNT(*)::int AS ev_count,
                            BOOL_OR(name IN ('wizard_open','wizard_step','wizard_create_ok','wish_open')) AS interesting
                        FROM site_events
                        WHERE sid IS NOT NULL
                          AND name <> 'vitals'
                          AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                        GROUP BY sid
                        HAVING COUNT(*) >= 2 OR BOOL_OR(name IN ('wizard_open','wizard_create_ok','wish_open'))
                        ORDER BY MAX(ts) DESC
                        LIMIT 45
                    )
                    SELECT
                        rs.sid,
                        rs.started_at,
                        EXTRACT(EPOCH FROM (rs.ended_at - rs.started_at))::int AS dur_secs,
                        rs.ev_count,
                        (
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'ts', sub.ts,
                                    'name', sub.name,
                                    'path', COALESCE(sub.path, '/'),
                                    'src', COALESCE(sub.src, 'direct'),
                                    'device', COALESCE(sub.device, 'mobile'),
                                    'browser', COALESCE(sub.browser, 'Chrome'),
                                    'country', COALESCE(sub.country, 'IN'),
                                    'props', sub.props
                                ) ORDER BY sub.ts ASC
                            )
                            FROM (
                                SELECT ts, name, path, src, device, browser, country, props
                                FROM site_events e
                                WHERE e.sid = rs.sid
                                  AND e.name <> 'vitals'
                                  AND e.ts >= ${p.startIso}::timestamptz AND e.ts < ${p.endIso}::timestamptz
                                ORDER BY e.ts ASC
                                LIMIT 25
                            ) sub
                        ) AS timeline
                    FROM recent_sids rs
                    ORDER BY rs.started_at DESC
                `,
                { rows: [] as Row[] } as never,
                "beh.sessions",
            ),
            getRecipient(p),
        ]);

    // Build 7x24 matrices (index 0 = Mon .. 6 = Sun, hour 0..23)
    const makeGrid = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    const visGrid = makeGrid();
    const creGrid = makeGrid();
    const opnGrid = makeGrid();

    for (const r of heatVisitors.rows) {
        const d = num(r.dow) - 1;
        const h = num(r.hr);
        if (d >= 0 && d < 7 && h >= 0 && h < 24) visGrid[d][h] = num(r.n);
    }
    for (const r of heatLedger.rows) {
        const d = num(r.dow) - 1;
        const h = num(r.hr);
        if (d >= 0 && d < 7 && h >= 0 && h < 24) {
            creGrid[d][h] = num(r.created);
            opnGrid[d][h] = num(r.opened);
        }
    }

    // Parse session stories
    const sessions: SessionStory[] = sessionRows.rows.map((r) => {
        const rawList = Array.isArray(r.timeline) ? (r.timeline as Array<Record<string, unknown>>) : [];
        const startMs = Date.parse(str(r.started_at)) || Date.now();
        const first = rawList[0] || {};
        let hasWizard = false;
        let hasCreate = false;
        let hasShare = false;
        let hasWishOpen = false;
        let lastWizardStep = "";

        const events: SessionStoryEvent[] = rawList.map((ev) => {
            const evName = str(ev.name);
            const evPath = str(ev.path || "/");
            const evProps = ev.props && typeof ev.props === "object" ? (ev.props as Record<string, unknown>) : null;
            if (evName === "wizard_open" || evName === "wizard_step") hasWizard = true;
            if (evName === "wizard_step" && evProps?.step) lastWizardStep = str(evProps.step);
            if (evName === "wizard_create_ok" || evName === "game_maker_create") hasCreate = true;
            if (evName === "share_whatsapp" || evName === "share_copy") hasShare = true;
            if (evName === "wish_open") hasWishOpen = true;

            const evMs = Date.parse(str(ev.ts)) || startMs;
            const d = describeStoryEvent(evName, evPath, evProps);
            return {
                offsetSec: Math.max(0, Math.round((evMs - startMs) / 1000)),
                timeIst: new Date(evMs).toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    timeZone: "Asia/Kolkata",
                }),
                name: evName,
                icon: d.icon,
                label: d.label,
                detail: d.detail,
                tone: d.tone,
            };
        });

        const outcome: SessionStory["outcome"] = hasShare
            ? "shared_wish"
            : hasCreate
              ? "created_wish"
              : hasWizard
                ? "abandoned_wizard"
                : hasWishOpen
                  ? "opened_wish"
                  : "browsed";

        const rawEntry = str(first.path || "/");
        return {
            sid: str(r.sid).slice(0, 8),
            startedAt: str(r.started_at),
            startedIst: new Date(startMs).toLocaleString("en-IN", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Kolkata",
            }),
            durationSecs: Math.max(0, num(r.dur_secs)),
            device: str(first.device || "mobile"),
            browser: str(first.browser || "Chrome"),
            country: str(first.country || "IN"),
            src: str(first.src || "direct"),
            entryPath: rawEntry.startsWith("/wish/") || rawEntry.startsWith("/w/") ? "/wish/[link]" : rawEntry,
            outcome,
            lastWizardStep,
            eventCount: num(r.ev_count),
            events,
        };
    });

    const st = flowStageRow.rows[0] || {};
    const exitMap = new Map(recipientData.exits.map((e) => [e.key, e.n]));

    return {
        period: p,
        heatmap: {
            visitors: visGrid,
            created: creGrid,
            opened: opnGrid,
        },
        journey: {
            sources: counts(flowSrcRows.rows),
            surfaces: counts(flowSurfaceRows.rows),
            stages: {
                visited: num(st.visited),
                openedWizard: num(st.opened_wizard),
                filledContent: num(st.filled_content),
                reachedReview: num(st.reached_review),
                createdWish: num(st.created_wish),
                sharedWish: num(st.shared_wish),
                abandonedWizard: num(st.abandoned_wizard),
            },
        },
        sessions,
        waterfall: recipientData.slides.slice(0, 12).map((s) => ({
            key: s.key,
            views: s.n,
            medSecs: Number((s.medMs / 1000).toFixed(1)),
            exits: exitMap.get(s.key) || 0,
        })),
    };
}

/* ======================= 13. Storage & Dual-Cloud Command Center ======================= */
export interface CloudinaryDetailedUsage {
    configured: boolean;
    cloudName: string;
    plan: string;
    lastUpdated: string;
    creditsUsed: number;
    creditsLimit: number;
    creditsRemaining: number;
    creditsUsedPct: number;
    storageMb: number;
    storageCredits: number;
    bandwidthMb: number;
    bandwidthCredits: number;
    transformUnits: number;
    transformCredits: number;
    objectsCount: number;
    requestsCount: number;
}

export async function getStorageAdminStats(periodArg: AdminPeriodArg) {
    const p = resolveAdminPeriod(periodArg);
    await ensureDb().catch(() => {});
    await ensureAnalytics().catch(() => {});

    const [
        activeWishSplit,
        activePayloadRows,
        ledgerMedia,
        uploadHealth,
        uploadFailReasons,
        neonDbSize,
        neonTables,
        lastCleanup,
    ] = await Promise.all([
        safe(
            () => sql`
                SELECT
                    COUNT(*)::int AS active_wishes,
                    COUNT(*) FILTER (WHERE data::text LIKE '%backblazeb2.com/file/%')::int AS b2_wishes,
                    COUNT(*) FILTER (WHERE data::text LIKE '%res.cloudinary.com/%')::int AS cloudinary_wishes,
                    COUNT(*) FILTER (WHERE keep_until IS NOT NULL AND keep_until > NOW())::int AS vault_wishes,
                    COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND opened_at IS NOT NULL AND opened_at < NOW() - INTERVAL '8 hours')::int AS expiring_2h,
                    COUNT(*) FILTER (WHERE (keep_until IS NULL OR keep_until < NOW()) AND ((opened_at IS NOT NULL AND opened_at < NOW() - INTERVAL '10 hours') OR (opened_at IS NULL AND created_at < NOW() - INTERVAL '7 days')))::int AS waiting_cleanup
                FROM wishes
            `,
            { rows: [] as Row[] } as never,
            "storage.wishSplit",
        ),
        safe(
            () => sql`SELECT data::text AS txt FROM wishes`,
            { rows: [] as Row[] } as never,
            "storage.activePayloads",
        ),
        safe(
            () => sql`
                SELECT
                    COALESCE(SUM(media_count) FILTER (WHERE deleted_at IS NULL), 0)::int AS active_media_items,
                    COALESCE(SUM(media_count) FILTER (WHERE created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz), 0)::int AS period_media_items,
                    COUNT(*) FILTER (WHERE media_count > 0 AND created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz)::int AS period_media_wishes,
                    COUNT(*) FILTER (WHERE has_voice = TRUE AND created_at >= ${p.startIso}::timestamptz AND created_at < ${p.endIso}::timestamptz)::int AS period_voice_wishes,
                    COALESCE(SUM(media_count) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date), 0)::int AS today_media_items,
                    COUNT(*) FILTER (WHERE has_voice = TRUE AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS today_voice_wishes,
                    COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS all_time_deleted_wishes
                FROM wish_ledger
            `,
            { rows: [] as Row[] } as never,
            "storage.ledgerMedia",
        ),
        safe(
            () => sql`
                SELECT
                    COUNT(*) FILTER (WHERE name = 'upload_fail')::int AS upload_fails,
                    COUNT(*) FILTER (WHERE name = 'wizard_create_ok')::int AS wishes_created
                FROM site_events
                WHERE ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                  AND name IN ('upload_fail', 'wizard_create_ok')
            `,
            { rows: [] as Row[] } as never,
            "storage.uploadHealth",
        ),
        safe(
            () => sql`
                SELECT COALESCE(props->>'reason', 'Network error') AS key, COUNT(*)::int AS n
                FROM site_events
                WHERE name = 'upload_fail'
                  AND ts >= ${p.startIso}::timestamptz AND ts < ${p.endIso}::timestamptz
                GROUP BY 1 ORDER BY 2 DESC LIMIT 6
            `,
            { rows: [] as Row[] } as never,
            "storage.failReasons",
        ),
        safe(
            () => sql`SELECT pg_database_size(current_database())::bigint AS bytes`,
            { rows: [] as Row[] } as never,
            "storage.neonSize",
        ),
        safe(
            () => sql`
                SELECT relname AS name,
                       pg_total_relation_size(relid)::bigint AS bytes,
                       n_live_tup::bigint AS rows
                FROM pg_stat_user_tables
                ORDER BY pg_total_relation_size(relid) DESC
                LIMIT 6
            `,
            { rows: [] as Row[] } as never,
            "storage.neonTables",
        ),
        safe(
            () => kvGet<{ deleted?: number; orphanMedia?: number; freedMb?: number; prunedEvents?: number; at?: string; error?: string }>("last_cleanup"),
            null,
            "storage.lastCleanup",
        ),
    ]);

    const allActiveJson = activePayloadRows.rows.map((r) => str(r.txt)).join("\n");
    const b2 = await getB2DetailedTelemetry(allActiveJson);

    let cloudName = (process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "").trim();
    if (!cloudName) {
        const m = allActiveJson.match(/res\.cloudinary\.com\/([a-z0-9_-]+)\//i);
        if (m) cloudName = m[1];
    }

    let cloud: CloudinaryDetailedUsage = {
        configured: Boolean(cloudName && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET),
        cloudName: cloudName || "—",
        plan: "Free",
        lastUpdated: "",
        creditsUsed: 0,
        creditsLimit: 25,
        creditsRemaining: 25,
        creditsUsedPct: 0,
        storageMb: 0,
        storageCredits: 0,
        bandwidthMb: 0,
        bandwidthCredits: 0,
        transformUnits: 0,
        transformCredits: 0,
        objectsCount: 0,
        requestsCount: 0,
    };

    if (cloud.configured) {
        const gDet = globalThis as unknown as {
            __bwCloudDetailed?: { val: CloudinaryDetailedUsage; at: number };
        };
        if (gDet.__bwCloudDetailed && Date.now() - gDet.__bwCloudDetailed.at < 3 * 60 * 1000) {
            cloud = gDet.__bwCloudDetailed.val;
        } else {
            try {
                cloudinary.config({
                    cloud_name: cloudName,
                    api_key: process.env.CLOUDINARY_API_KEY,
                    api_secret: process.env.CLOUDINARY_API_SECRET,
                });
                const u = await cloudinary.api.usage();
                const storageBytes = num(u.storage?.usage);
                const bandwidthBytes = num(u.bandwidth?.usage);
                const creditsUsed = Number(u.credits?.usage ?? 0);
                const creditsLimit = Math.max(1, Number(u.credits?.limit ?? 25));
                cloud = {
                    configured: true,
                    cloudName,
                    plan: str(u.plan) || "Free",
                    lastUpdated: str(u.last_updated),
                    creditsUsed: Math.round(creditsUsed * 100) / 100,
                    creditsLimit,
                    creditsRemaining: Math.max(0, Math.round((creditsLimit - creditsUsed) * 100) / 100),
                    creditsUsedPct: Math.round(num(u.credits?.used_percent) * 100) / 100,
                    storageMb: Math.round((storageBytes / 1048576) * 10) / 10,
                    storageCredits: Math.round((storageBytes / 1073741824) * 100) / 100,
                    bandwidthMb: Math.round((bandwidthBytes / 1048576) * 10) / 10,
                    bandwidthCredits: Math.round((bandwidthBytes / 1073741824) * 100) / 100,
                    transformUnits: num(u.transformations?.usage),
                    transformCredits: Math.round(Number(u.transformations?.credits_usage ?? 0) * 100) / 100,
                    objectsCount: num(u.objects?.usage),
                    requestsCount: num(u.requests),
                };
                gDet.__bwCloudDetailed = { val: cloud, at: Date.now() };
            } catch (e) {
                console.error("[admin] detailed cloudinary usage failed:", e);
            }
        }
    }

    const ws = activeWishSplit.rows[0] || {};
    const lm = ledgerMedia.rows[0] || {};
    const uh = uploadHealth.rows[0] || {};
    const neonBytes = Number(neonDbSize.rows[0]?.bytes ?? 0);
    const neonUsedMb = Math.round((neonBytes / 1048576) * 10) / 10;
    const neonLimitMb = 512;

    return {
        period: p,
        b2,
        cloudinary: cloud,
        wishes: {
            activeTotal: num(ws.active_wishes),
            b2Wishes: num(ws.b2_wishes),
            cloudinaryWishes: num(ws.cloudinary_wishes),
            vaultWishes: num(ws.vault_wishes),
            expiring2h: num(ws.expiring_2h),
            waitingCleanup: num(ws.waiting_cleanup),
            activeMediaItems: num(lm.active_media_items),
            periodMediaItems: num(lm.period_media_items),
            periodMediaWishes: num(lm.period_media_wishes),
            periodVoiceWishes: num(lm.period_voice_wishes),
            todayMediaItems: num(lm.today_media_items),
            todayVoiceWishes: num(lm.today_voice_wishes),
            allTimeDeletedWishes: num(lm.all_time_deleted_wishes),
        },
        uploads: {
            fails: num(uh.upload_fails),
            wishesCreated: num(uh.wishes_created),
            failReasons: counts(uploadFailReasons.rows),
        },
        neon: {
            usedMb: neonUsedMb,
            limitMb: neonLimitMb,
            usedPct: Math.round((neonUsedMb / neonLimitMb) * 1000) / 10,
            tables: neonTables.rows.map((r) => ({
                name: str(r.name),
                mb: Math.round((Number(r.bytes || 0) / 1048576) * 100) / 100,
                rows: num(r.rows),
            })),
        },
        lastCleanup,
    };
}
