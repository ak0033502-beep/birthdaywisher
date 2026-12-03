/**
 * Privacy-first local wish history for creators (100% browser localStorage, zero login or DB polling).
 * Automatically discovers both newly saved wishes AND older `creator_token_<id>` keys already on the device.
 */

export interface SavedCreatorWish {
    id: string;
    slug?: string;
    recipientName: string;
    wishType: "birthday" | "anniversary";
    createdAt: string; // ISO timestamp
}

const HISTORY_KEY = "bw_creator_wishes_v1";
const TOKEN_PREFIX = "creator_token_";
const MAX_SAVED = 25;
export const CREATOR_WISHES_EVENT = "bw-creator-wishes-changed";

function isValidWishId(id: string): boolean {
    return /^[a-f0-9]{6,12}$/i.test(id);
}

function readRawHistory(): SavedCreatorWish[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(HISTORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (x): x is SavedCreatorWish =>
                Boolean(x && typeof x.id === "string" && isValidWishId(x.id)),
        );
    } catch {
        return [];
    }
}

/**
 * Returns all wishes created on this browser that still have a valid `creator_token_<id>`,
 * including retroactive discovery of older `creator_token_<id>` keys created before `HISTORY_KEY`.
 */
export function getSavedCreatorWishes(): SavedCreatorWish[] {
    if (typeof window === "undefined") return [];
    try {
        const history = readRawHistory();
        const byId = new Map<string, SavedCreatorWish>();

        for (const item of history) {
            if (window.localStorage.getItem(`${TOKEN_PREFIX}${item.id}`)) {
                byId.set(item.id, item);
            }
        }

        // Retroactively surface any older creator_token_<id> keys on this phone/browser
        for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (!k || !k.startsWith(TOKEN_PREFIX)) continue;
            const id = k.slice(TOKEN_PREFIX.length).trim();
            if (!isValidWishId(id) || byId.has(id)) continue;
            if (!window.localStorage.getItem(k)) continue;
            byId.set(id, {
                id,
                recipientName: "",
                wishType: "birthday",
                createdAt: "",
            });
        }

        return [...byId.values()].slice(0, MAX_SAVED);
    } catch {
        return [];
    }
}

export function saveCreatorWish(input: {
    id: string;
    creatorToken?: string;
    slug?: string;
    recipientName?: string;
    wishType?: "birthday" | "anniversary";
}): void {
    if (typeof window === "undefined" || !isValidWishId(input.id)) return;
    try {
        if (input.creatorToken) {
            window.localStorage.setItem(`${TOKEN_PREFIX}${input.id}`, input.creatorToken);
        }
        const prev = readRawHistory().filter((x) => x.id !== input.id);
        const entry: SavedCreatorWish = {
            id: input.id,
            slug: input.slug?.trim() || undefined,
            recipientName: (input.recipientName || "").trim().slice(0, 50),
            wishType: input.wishType === "anniversary" ? "anniversary" : "birthday",
            createdAt: new Date().toISOString(),
        };
        const next = [entry, ...prev].slice(0, MAX_SAVED);
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        window.dispatchEvent(new Event(CREATOR_WISHES_EVENT));
    } catch {
        // Ignore storage quota / private mode errors
    }
}

export function removeSavedCreatorWish(id: string): void {
    if (typeof window === "undefined") return;
    try {
        const next = readRawHistory().filter((x) => x.id !== id);
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        window.localStorage.removeItem(`${TOKEN_PREFIX}${id}`);
        window.dispatchEvent(new Event(CREATOR_WISHES_EVENT));
    } catch {
        // ignore
    }
}
