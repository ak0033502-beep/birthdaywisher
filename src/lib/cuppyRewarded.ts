/**
 * Cuppy AI 6-Free-Clicks + Google Publisher Tag (GPT) Rewarded Video Ad Credit Manager.
 *
 * - Production Ad Unit: `/23404638416/cuppy_rewarded` (owner's Google Ad Manager unit).
 * - Localhost / LAN Dev Preview: `/22639388115/rewarded_web_example` (Google's official sample
 *   rewarded video ad unit so local testing plays a real interactive video ad).
 * - Lazy-loaded: `gpt.js` is NEVER loaded for normal users within their free quota — it loads
 *   only when the creator approaches/reaches the rewarded gate.
 * - Policy-Compliant: Ad is NEVER auto-shown; it triggers strictly after the user clicks the
 *   explicit opt-in button ("Watch 1 short video ad to unlock +5 Cuppy AI rewrites").
 * - Never-Trap Fallback: If Google returns no fill (`isEmpty`), times out, or an adblocker blocks
 *   `gpt.js`, we gracefully grant a fallback bonus so creators are never stuck mid-wish.
 */

export const PRODUCTION_REWARDED_UNIT = "/23404638416/cuppy_rewarded";
export const GOOGLE_TEST_REWARDED_UNIT = "/22639388115/rewarded_web_example";
export const CUPPY_CREDITS_EVENT = "bw-cuppy-credits-changed";

const STORAGE_KEY = "bw_cuppy_credits_v1";
const GPT_SCRIPT_ID = "bw-gpt-rewarded-js";
const GPT_SRC = "https://securepubads.g.doubleclick.net/tag/js/gpt.js";

export interface CuppyCreditRecord {
    day: string;   // YYYY-MM-DD local date
    used: number;
    bonus: number;
}

export type RewardedWatchResult =
    | { outcome: "granted"; grantedCredits: number }
    | { outcome: "nofill_fallback"; grantedCredits: number }
    | { outcome: "closed_early"; grantedCredits: 0 };

interface GptSlot {
    addService(service: unknown): GptSlot;
}

interface GptPubAds {
    enableSingleRequest(): void;
    addEventListener(name: string, cb: (event: Record<string, unknown>) => void): void;
    removeEventListener?(name: string, cb: (event: Record<string, unknown>) => void): void;
    refresh(slots?: GptSlot[]): void;
}

interface GoogleTag {
    cmd: Array<() => void>;
    apiReady?: boolean;
    enums?: { OutOfPageFormat?: { REWARDED?: unknown } };
    defineOutOfPageSlot?: (adUnitPath: string, format: unknown) => GptSlot | null;
    pubads?: () => GptPubAds;
    enableServices?: () => void;
    display?: (slot: GptSlot) => void;
    destroySlots?: (slots?: GptSlot[]) => boolean;
}

declare global {
    interface Window {
        googletag?: GoogleTag;
    }
}

function localDayKey(now = new Date()): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function readCuppyCreditRecord(now = new Date()): CuppyCreditRecord {
    const today = localDayKey(now);
    if (typeof window === "undefined") return { day: today, used: 0, bonus: 0 };
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return { day: today, used: 0, bonus: 0 };
        const parsed = JSON.parse(raw) as Partial<CuppyCreditRecord>;
        if (!parsed || parsed.day !== today) {
            return { day: today, used: 0, bonus: 0 };
        }
        return {
            day: today,
            used: Math.max(0, Math.floor(Number(parsed.used) || 0)),
            bonus: Math.max(0, Math.floor(Number(parsed.bonus) || 0)),
        };
    } catch {
        return { day: today, used: 0, bonus: 0 };
    }
}

function writeCuppyCreditRecord(rec: CuppyCreditRecord): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
        window.dispatchEvent(new Event(CUPPY_CREDITS_EVENT));
    } catch {
        // ignore private mode / quota errors
    }
}

export function getRemainingCuppyCredits(freeLimit = 6, now = new Date()): {
    used: number;
    bonus: number;
    totalAllowed: number;
    remaining: number;
} {
    const rec = readCuppyCreditRecord(now);
    const totalAllowed = Math.max(1, freeLimit) + rec.bonus;
    return {
        used: rec.used,
        bonus: rec.bonus,
        totalAllowed,
        remaining: Math.max(0, totalAllowed - rec.used),
    };
}

export function consumeCuppyCredit(now = new Date()): CuppyCreditRecord {
    const rec = readCuppyCreditRecord(now);
    const next: CuppyCreditRecord = { ...rec, used: rec.used + 1 };
    writeCuppyCreditRecord(next);
    return next;
}

export function grantCuppyBonusCredits(amount = 5, now = new Date()): CuppyCreditRecord {
    const rec = readCuppyCreditRecord(now);
    const next: CuppyCreditRecord = { ...rec, bonus: rec.bonus + Math.max(1, Math.floor(amount)) };
    writeCuppyCreditRecord(next);
    return next;
}

export function resolveEffectiveRewardedAdUnit(configuredUnit?: string): string {
    if (typeof window !== "undefined") {
        const host = window.location.hostname;
        if (host === "localhost" || host === "127.0.0.1" || host.startsWith("192.168.")) {
            return GOOGLE_TEST_REWARDED_UNIT;
        }
    }
    return configuredUnit && configuredUnit.startsWith("/") ? configuredUnit : PRODUCTION_REWARDED_UNIT;
}

let gptLoadPromise: Promise<boolean> | null = null;

/** Preloads `gpt.js` softly when the creator has <=1 free credit left so click #7 feels instant. */
export function ensureGptLoaded(): Promise<boolean> {
    if (typeof window === "undefined") return Promise.resolve(false);
    if (window.googletag?.apiReady) return Promise.resolve(true);
    if (gptLoadPromise) return gptLoadPromise;

    gptLoadPromise = new Promise<boolean>((resolve) => {
        window.googletag = window.googletag || { cmd: [] };
        let settled = false;
        const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            if (!ok) gptLoadPromise = null;
            resolve(ok);
        };

        const timer = window.setTimeout(() => finish(false), 6500);

        const existing = document.getElementById(GPT_SCRIPT_ID) as HTMLScriptElement | null;
        if (!existing) {
            const s = document.createElement("script");
            s.id = GPT_SCRIPT_ID;
            s.async = true;
            s.crossOrigin = "anonymous";
            s.src = GPT_SRC;
            s.onerror = () => {
                window.clearTimeout(timer);
                finish(false);
            };
            document.head.appendChild(s);
        }

        window.googletag.cmd.push(() => {
            window.clearTimeout(timer);
            finish(true);
        });
    });

    return gptLoadPromise;
}

/**
 * Plays 1 user-initiated Google Publisher Tag Rewarded Ad and grants `+bonusAmount` Cuppy AI credits
 * when `rewardedSlotGranted` fires (or via graceful no-fill fallback if Google has no ad available).
 */
export async function playCuppyRewardedAd(opts: {
    adUnit?: string;
    bonusAmount?: number;
}): Promise<RewardedWatchResult> {
    const bonus = Math.max(1, opts.bonusAmount ?? 5);
    const loaded = await ensureGptLoaded();
    if (!loaded || typeof window === "undefined" || !window.googletag) {
        grantCuppyBonusCredits(bonus);
        return { outcome: "nofill_fallback", grantedCredits: bonus };
    }

    const gt = window.googletag;
    const unitPath = resolveEffectiveRewardedAdUnit(opts.adUnit);

    return new Promise<RewardedWatchResult>((resolve) => {
        let done = false;
        let rewardEarned = false;
        let adBecameVisible = false;
        let activeSlot: GptSlot | null = null;

        const pubads = gt.pubads?.();
        if (!pubads || !gt.defineOutOfPageSlot || !gt.enums?.OutOfPageFormat?.REWARDED) {
            grantCuppyBonusCredits(bonus);
            resolve({ outcome: "nofill_fallback", grantedCredits: bonus });
            return;
        }

        let cleanedUp = false;
        const cleanupSlotAndListeners = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            pubads.removeEventListener?.("rewardedSlotReady", onReady);
            pubads.removeEventListener?.("rewardedSlotGranted", onGranted);
            pubads.removeEventListener?.("rewardedSlotClosed", onClosed);
            pubads.removeEventListener?.("slotRenderEnded", onRenderEnded);
            if (activeSlot) {
                try {
                    gt.destroySlots?.([activeSlot]);
                } catch {
                    // ignore
                }
            }
        };

        const resolveOnce = (res: RewardedWatchResult, destroyImmediately = true) => {
            if (done) return;
            done = true;
            window.clearTimeout(safetyTimer);
            if (destroyImmediately) {
                cleanupSlotAndListeners();
            }
            resolve(res);
        };

        // If GPT does not ready an ad within 7.5s (no demand / slow network), never trap the creator
        const safetyTimer = window.setTimeout(() => {
            if (!adBecameVisible) {
                grantCuppyBonusCredits(bonus);
                resolveOnce({ outcome: "nofill_fallback", grantedCredits: bonus }, true);
            }
        }, 7500);

        const onReady = (event: Record<string, unknown>) => {
            if (event.slot !== activeSlot) return;
            adBecameVisible = true;
            window.clearTimeout(safetyTimer);
            const makeVisible = event.makeRewardedVisible as (() => void) | undefined;
            if (typeof makeVisible === "function") {
                makeVisible();
            } else {
                grantCuppyBonusCredits(bonus);
                resolveOnce({ outcome: "nofill_fallback", grantedCredits: bonus }, true);
            }
        };

        const onGranted = (event: Record<string, unknown>) => {
            if (event.slot !== activeSlot || rewardEarned) return;
            rewardEarned = true;
            grantCuppyBonusCredits(bonus);
            // Resolve immediately WITHOUT destroying Google's end-card overlay yet:
            // Google's ad stays untouched until the user taps X, while Cuppy AI
            // generates their lines in the background so they are ready in 0s on close!
            resolveOnce({ outcome: "granted", grantedCredits: bonus }, false);
        };

        const onClosed = (event: Record<string, unknown>) => {
            if (event.slot !== activeSlot) return;
            if (!rewardEarned) {
                resolveOnce({ outcome: "closed_early", grantedCredits: 0 }, true);
            } else {
                cleanupSlotAndListeners();
            }
        };

        const onRenderEnded = (event: Record<string, unknown>) => {
            if (event.slot !== activeSlot) return;
            if (event.isEmpty === true && !adBecameVisible) {
                grantCuppyBonusCredits(bonus);
                resolveOnce({ outcome: "nofill_fallback", grantedCredits: bonus }, true);
            }
        };

        gt.cmd.push(() => {
            try {
                activeSlot = gt.defineOutOfPageSlot!(unitPath, gt.enums!.OutOfPageFormat!.REWARDED);
                if (!activeSlot) {
                    grantCuppyBonusCredits(bonus);
                    resolveOnce({ outcome: "nofill_fallback", grantedCredits: bonus }, true);
                    return;
                }
                activeSlot.addService(pubads);
                pubads.addEventListener("rewardedSlotReady", onReady);
                pubads.addEventListener("rewardedSlotGranted", onGranted);
                pubads.addEventListener("rewardedSlotClosed", onClosed);
                pubads.addEventListener("slotRenderEnded", onRenderEnded);
                gt.enableServices?.();
                gt.display?.(activeSlot);
            } catch {
                grantCuppyBonusCredits(bonus);
                resolveOnce({ outcome: "nofill_fallback", grantedCredits: bonus }, true);
            }
        });
    });
}
