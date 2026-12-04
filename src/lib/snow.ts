import { useSyncExternalStore } from "react";

/** Homepage snow on/off preference (localStorage + same-tab event so navbar toggle and canvas stay in sync). */
export const SNOW_KEY = "bw_snow";
export const SNOW_EVENT = "bw-snow-change";
/** 3D scene → snow canvas: "snow fell off a balloon/gift here" (client coords). */
export const SNOW_SPILL_EVENT = "bw-snow-spill";
/** 3D scene → snow canvas: "frames are slow, use fewer flakes" (sent before the 3D scene would give up). */
export const SNOW_LITE_EVENT = "bw-snow-lite";
export type SnowSpill = { x: number; y: number; halfW: number; n: number; soft?: boolean };
/** Elements that collect a snow cap (keep in sync with party.css). */
export const SNOW_CAP_SELECTOR = ".bw-btn, .bw-icon-btn, .gw-promo-pill, .bw-eyebrow, .bw-pill, .bw-pop-hint, .bw-chip";

export function getSnowEnabled(): boolean {
    if (typeof window === "undefined") return false;
    try {
        const v = window.localStorage.getItem(SNOW_KEY);
        if (v === "1") return true;
        if (v === "0") return false;
    } catch { /* storage blocked */ }
    // Default ON, except for users who asked the OS for reduced motion
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribe(cb: () => void) {
    const onStorage = (e: StorageEvent) => { if (e.key === SNOW_KEY) cb(); };
    window.addEventListener(SNOW_EVENT, cb);
    window.addEventListener("storage", onStorage);
    return () => {
        window.removeEventListener(SNOW_EVENT, cb);
        window.removeEventListener("storage", onStorage);
    };
}

/** Live snow preference (false during SSR so markup matches, real value right after hydration). */
export function useSnowEnabled(): boolean {
    return useSyncExternalStore(subscribe, getSnowEnabled, () => false);
}

export function setSnowEnabled(on: boolean) {
    try { window.localStorage.setItem(SNOW_KEY, on ? "1" : "0"); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent(SNOW_EVENT, { detail: on }));
}
