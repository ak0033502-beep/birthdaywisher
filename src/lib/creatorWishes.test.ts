import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSavedCreatorWishes, removeSavedCreatorWish, saveCreatorWish } from "./creatorWishes";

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

describe("creatorWishes local tracker helper", () => {
    const origWin = globalThis.window;

    beforeEach(() => {
        const storage = makeMemoryStorage();
        const listeners = new Map<string, Set<() => void>>();
        (globalThis as unknown as { window: unknown }).window = {
            localStorage: storage,
            dispatchEvent(ev: Event) {
                listeners.get(ev.type)?.forEach((fn) => fn());
                return true;
            },
            addEventListener(type: string, fn: () => void) {
                if (!listeners.has(type)) listeners.set(type, new Set());
                listeners.get(type)!.add(fn);
            },
            removeEventListener(type: string, fn: () => void) {
                listeners.get(type)?.delete(fn);
            },
        };
    });

    afterEach(() => {
        if (origWin === undefined) {
            delete (globalThis as unknown as { window?: unknown }).window;
        } else {
            (globalThis as unknown as { window: unknown }).window = origWin;
        }
    });

    it("saves newly created wishes with recipient metadata and newest-first order", () => {
        saveCreatorWish({
            id: "a1b2c3d4",
            creatorToken: "tok_1",
            recipientName: "Aarav",
            wishType: "birthday",
        });
        saveCreatorWish({
            id: "e5f60718",
            creatorToken: "tok_2",
            slug: "priya-anniv",
            recipientName: "Priya",
            wishType: "anniversary",
        });

        const list = getSavedCreatorWishes();
        expect(list).toHaveLength(2);
        expect(list[0].id).toBe("e5f60718");
        expect(list[0].recipientName).toBe("Priya");
        expect(list[0].wishType).toBe("anniversary");
        expect(list[0].slug).toBe("priya-anniv");
        expect(list[1].id).toBe("a1b2c3d4");
    });

    it("retroactively discovers older creator_token_<id> keys already in localStorage", () => {
        window.localStorage.setItem("creator_token_99aabbcc", "legacy_secret_token");

        const list = getSavedCreatorWishes();
        expect(list).toHaveLength(1);
        expect(list[0].id).toBe("99aabbcc");
    });

    it("removes both history metadata and creator_token_<id> when dismissed", () => {
        saveCreatorWish({
            id: "11223344",
            creatorToken: "tok_rm",
            recipientName: "Riya",
        });
        expect(getSavedCreatorWishes()).toHaveLength(1);

        removeSavedCreatorWish("11223344");
        expect(getSavedCreatorWishes()).toHaveLength(0);
        expect(window.localStorage.getItem("creator_token_11223344")).toBeNull();
    });
});
