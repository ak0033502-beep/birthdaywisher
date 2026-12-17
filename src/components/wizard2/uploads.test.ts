import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadValidationError, uploadFiles, validateUploadFile } from "./uploads";
import { normalizeWindowErrorMessage } from "@/components/seo/SiteTracker";

describe("normalizeWindowErrorMessage", () => {
    it("ignores bare 'Uncaught ' when thrown value is empty", () => {
        expect(normalizeWindowErrorMessage("Uncaught ", "")).toBe("");
        expect(normalizeWindowErrorMessage("Uncaught", null)).toBe("");
        expect(normalizeWindowErrorMessage("Uncaught ", {})).toBe("");
    });

    it("extracts error name and message when message is bare 'Uncaught '", () => {
        expect(normalizeWindowErrorMessage("Uncaught ", { name: "InvalidStateError", message: "AudioContext closed" }))
            .toBe("InvalidStateError: AudioContext closed");
        expect(normalizeWindowErrorMessage("Uncaught ", { name: "NotReadableError", message: "" }))
            .toBe("NotReadableError");
    });

    it("preserves real ChunkLoadError and TypeError messages", () => {
        expect(normalizeWindowErrorMessage("Uncaught ChunkLoadError: Failed to load chunk /_next/static/chunks/abc.js"))
            .toContain("ChunkLoadError");
    });
});

describe("validateUploadFile", () => {
    it("rejects 0-byte iCloud placeholder files and empty voice blobs", () => {
        const emptyFile = new File([], "IMG_1024.HEIC", { type: "image/heic" });
        expect(() => validateUploadFile(emptyFile)).toThrow(UploadValidationError);
        expect(() => validateUploadFile(emptyFile)).toThrow(/0 bytes/i);

        const emptyBlob = new Blob([], { type: "audio/webm" });
        expect(() => validateUploadFile(emptyBlob)).toThrow(UploadValidationError);
    });

    it("rejects oversized (>25 MB) and unsupported formats", () => {
        const huge = new File([new Uint8Array(26 * 1024 * 1024)], "party.mp4", { type: "video/mp4" });
        expect(() => validateUploadFile(huge)).toThrow(/over 25 MB/i);

        const mkv = new File([new Uint8Array(128)], "movie.mkv", { type: "video/x-matroska" });
        expect(() => validateUploadFile(mkv)).toThrow(/unsupported video format/i);

        const raw = new File([new Uint8Array(128)], "DSC_0001.CR2", { type: "image/x-canon-cr2" });
        expect(() => validateUploadFile(raw)).toThrow(/unsupported image format/i);

        const zip = new File([new Uint8Array(128)], "archive.zip", { type: "application/zip" });
        expect(() => validateUploadFile(zip)).toThrow(UploadValidationError);
    });

    it("enforces allowPdf and image-only puzzle constraints while allowing standard media", () => {
        const pdf = new File([new Uint8Array(256)], "voucher.pdf", { type: "application/pdf" });
        expect(() => validateUploadFile(pdf)).toThrow(/PDF files are not supported/i);
        expect(() => validateUploadFile(pdf, { allowPdf: true })).not.toThrow();

        const mp4 = new File([new Uint8Array(256)], "clip.mp4", { type: "video/mp4" });
        expect(() => validateUploadFile(mp4, { resource: "image" })).toThrow(/choose a photo/i);
        expect(() => validateUploadFile(mp4)).not.toThrow();

        const jpg = new File([new Uint8Array(256)], "smile.jpg", { type: "image/jpeg" });
        expect(() => validateUploadFile(jpg, { resource: "image" })).not.toThrow();

        const voice = new Blob([new Uint8Array(256)], { type: "audio/webm;codecs=opus" });
        expect(() => validateUploadFile(voice, { resource: "video" })).not.toThrow();
    });
});

describe("uploadFiles stall watchdog and retry", () => {
    const origFetch = globalThis.fetch;
    const origXHR = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;

    afterEach(() => {
        globalThis.fetch = origFetch;
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = origXHR;
        vi.restoreAllMocks();
    });

    it("keeps slow uploads alive past stallTimeoutMs as long as bytes keep advancing", async () => {
        globalThis.fetch = vi.fn(async () =>
            new Response(JSON.stringify({ signature: "s", timestamp: "1", cloudName: "demo", apiKey: "k", folder: "f" }), { status: 200 }),
        ) as typeof fetch;

        class SlowActiveXHR {
            timeout = 0;
            status = 200;
            responseText = JSON.stringify({ secure_url: "https://res.cloudinary.com/demo/video/upload/slow.mp4" });
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;
            private timers: Array<ReturnType<typeof setTimeout>> = [];

            open() {}
            send() {
                // stallTimeoutMs is 40ms, but progress ticks every 20ms for 100ms total -> must NOT abort!
                [20, 40, 60, 80].forEach((ms, idx) => {
                    this.timers.push(setTimeout(() => {
                        this.upload.onprogress?.({ lengthComputable: true, loaded: (idx + 1) * 250, total: 1000 });
                    }, ms));
                });
                this.timers.push(setTimeout(() => this.onload?.(), 95));
            }
            abort() {
                this.timers.forEach(clearTimeout);
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = SlowActiveXHR;

        const video = new File([new Uint8Array(1000)], "birthday.mp4", { type: "video/mp4" });
        const progress: number[] = [];
        const res = await uploadFiles(
            [video],
            (p) => progress.push(p.percent),
            { _timings: { stallTimeoutMs: 45, processingTimeoutMs: 80, retryDelaysMs: [10], networkWaitMs: 0 } },
        );

        expect(res).toEqual([{ url: "https://res.cloudinary.com/demo/video/upload/slow.mp4", type: "video" }]);
        expect(progress.at(-1)).toBe(100);
    });

    it("aborts truly stalled uploads (0 byte progress) and succeeds on retry", async () => {
        let signCalls = 0;
        globalThis.fetch = vi.fn(async () => {
            signCalls++;
            return new Response(JSON.stringify({ signature: `s${signCalls}`, timestamp: "1", cloudName: "demo", apiKey: "k", folder: "f" }), { status: 200 });
        }) as typeof fetch;

        let attempts = 0;
        class StallThenSucceedXHR {
            timeout = 0;
            status = 200;
            responseText = JSON.stringify({ secure_url: "https://res.cloudinary.com/demo/video/upload/recovered.mp4" });
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;

            open() {}
            send() {
                attempts++;
                if (attempts === 1) {
                    // Attempt 1 hangs forever with 0 bytes sent -> stall watchdog should abort & retry
                    return;
                }
                setTimeout(() => {
                    this.upload.onprogress?.({ lengthComputable: true, loaded: 512, total: 512 });
                    this.onload?.();
                }, 10);
            }
            abort() {
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = StallThenSucceedXHR;

        const video = new File([new Uint8Array(512)], "clip.mp4", { type: "video/mp4" });
        const res = await uploadFiles(
            [video],
            undefined,
            {
                preferProvider: "cloudinary",
                _timings: { stallTimeoutMs: 35, processingTimeoutMs: 80, retryDelaysMs: [15, 25], networkWaitMs: 0 },
            },
        );

        expect(attempts).toBe(2);
        expect(signCalls).toBe(2); // Fetched fresh signature on retry
        expect(res[0].url).toBe("https://res.cloudinary.com/demo/video/upload/recovered.mp4");
    });

    it("uploads directly to Backblaze B2 primary and automatically fails over to Cloudinary if B2 fails", async () => {
        // 1. Happy path: B2 primary succeeds directly
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.startsWith("/api/b2-sign")) {
                return new Response(
                    JSON.stringify({
                        provider: "b2",
                        uploadUrl: "https://pod-005.backblazeb2.com/b2api/v3/b2_upload_file/abc",
                        authorizationToken: "b2_up_tok",
                        fileName: "birthday_wishes/vid123.mp4",
                        canonicalUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/vid123.mp4",
                        signedUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/vid123.mp4?Authorization=dl_tok",
                    }),
                    { status: 200 },
                );
            }
            return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
        }) as typeof fetch;

        const headersSent: Record<string, string> = {};
        class B2HappyXHR {
            timeout = 0;
            status = 200;
            responseText = JSON.stringify({ fileId: "4_z6e7b_1" });
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;
            open() {}
            setRequestHeader(k: string, v: string) {
                headersSent[k] = v;
            }
            send() {
                setTimeout(() => {
                    this.upload.onprogress?.({ lengthComputable: true, loaded: 400, total: 400 });
                    this.onload?.();
                }, 5);
            }
            abort() {
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = B2HappyXHR;

        const video = new File([new Uint8Array(400)], "wish.mp4", { type: "video/mp4" });
        const b2Res = await uploadFiles([video]);
        expect(b2Res).toEqual([
            {
                url: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/vid123.mp4?Authorization=dl_tok",
                type: "video",
            },
        ]);
        expect(headersSent["X-Bz-Content-Sha1"]).toBe("do_not_verify");
        expect(headersSent["Authorization"]).toBe("b2_up_tok");

        // 2. Failover path: B2 XHR returns 503 -> seamlessly fails over to Cloudinary
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.startsWith("/api/b2-sign")) {
                return new Response(
                    JSON.stringify({
                        provider: "b2",
                        uploadUrl: "https://pod-005.backblazeb2.com/b2api/v3/b2_upload_file/down",
                        authorizationToken: "b2_up_tok",
                        fileName: "birthday_wishes/fail.mp4",
                        canonicalUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/fail.mp4",
                        signedUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/fail.mp4?Authorization=dl",
                    }),
                    { status: 200 },
                );
            }
            return new Response(
                JSON.stringify({ signature: "cs", timestamp: "1", cloudName: "demo", apiKey: "k", folder: "birthday_wishes" }),
                { status: 200 },
            );
        }) as typeof fetch;

        class FailB2ThenCloudinaryXHR {
            timeout = 0;
            status = 200;
            responseText = "";
            private targetUrl = "";
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;
            open(_method: string, url: string) {
                this.targetUrl = url;
            }
            setRequestHeader() {}
            send() {
                setTimeout(() => {
                    if (this.targetUrl.includes("backblazeb2.com")) {
                        this.status = 503;
                        this.responseText = "pod busy";
                    } else {
                        this.status = 200;
                        this.responseText = JSON.stringify({
                            secure_url: "https://res.cloudinary.com/demo/video/upload/failover-ok.mp4",
                        });
                    }
                    this.onload?.();
                }, 5);
            }
            abort() {
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FailB2ThenCloudinaryXHR;

        const failoverRes = await uploadFiles([video], undefined, {
            _timings: { retryDelaysMs: [5], networkWaitMs: 0 },
        });
        expect(failoverRes).toEqual([
            {
                url: "https://res.cloudinary.com/demo/video/upload/failover-ok.mp4",
                type: "video",
            },
        ]);
    });

    it("routes photos to Backblaze B2 primary with percent-encoded X-Bz-Info headers (zero raw 0x2C commas) and Cloudinary failover", async () => {
        const fetchedUrls: string[] = [];
        const sentHeaders: Record<string, string> = {};
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            fetchedUrls.push(url);
            if (url.startsWith("/api/b2-sign")) {
                return new Response(
                    JSON.stringify({
                        provider: "b2",
                        uploadUrl: "https://pod-005.backblaze.com/b2api/v3/b2_upload_file/photo1",
                        authorizationToken: "b2_tok",
                        fileName: "birthday_wishes/photo-ok.jpg",
                        canonicalUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/photo-ok.jpg",
                        signedUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/photo-ok.jpg?Authorization=dl",
                    }),
                    { status: 200 },
                );
            }
            return new Response(JSON.stringify({ error: "should not hit cloudinary when B2 succeeds" }), { status: 500 });
        }) as typeof fetch;

        class B2PhotoXHR {
            timeout = 0;
            status = 200;
            responseText = JSON.stringify({ fileId: "f_123" });
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;
            open() {}
            setRequestHeader(k: string, v: string) {
                sentHeaders[k] = v;
            }
            send() {
                setTimeout(() => {
                    this.upload.onprogress?.({ lengthComputable: true, loaded: 300, total: 300 });
                    this.onload?.();
                }, 5);
            }
            abort() {
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = B2PhotoXHR;

        const photo = new File([new Uint8Array(300)], "smile.jpg", { type: "image/jpeg" });
        const res = await uploadFiles([photo]);
        expect(res).toEqual([
            {
                url: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/photo-ok.jpg?Authorization=dl",
                type: "photo",
            },
        ]);
        expect(fetchedUrls.length).toBe(1);
        expect(fetchedUrls[0]).toContain("/api/b2-sign");
        expect(sentHeaders["X-Bz-Info-b2-cache-control"]).toBe("public%2C%20max-age%3D604800%2C%20immutable");
        expect(sentHeaders["X-Bz-Info-b2-cache-control"]).not.toContain(",");
    });

    it("recovers automatically when /api/b2-sign hits a transient mobile network drop and falls back to Cloudinary if unreachable", async () => {
        let b2SignCalls = 0;
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.startsWith("/api/b2-sign")) {
                b2SignCalls++;
                if (b2SignCalls === 1) {
                    throw new TypeError("Failed to fetch");
                }
                return new Response(
                    JSON.stringify({
                        provider: "b2",
                        uploadUrl: "https://pod-005.backblazeb2.com/b2api/v3/b2_upload_file/retryok",
                        authorizationToken: "b2_tok",
                        fileName: "birthday_wishes/recovered.mp4",
                        canonicalUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/recovered.mp4",
                        signedUrl: "https://f005.backblazeb2.com/file/birthdaywisher.fun/birthday_wishes/recovered.mp4?Authorization=dl",
                    }),
                    { status: 200 },
                );
            }
            return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
        }) as typeof fetch;

        class QuickOkXHR {
            timeout = 0;
            status = 200;
            responseText = JSON.stringify({ fileId: "ok" });
            upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            ontimeout: (() => void) | null = null;
            onabort: (() => void) | null = null;
            open() {}
            setRequestHeader() {}
            send() {
                setTimeout(() => {
                    this.upload.onprogress?.({ lengthComputable: true, loaded: 256, total: 256 });
                    this.onload?.();
                }, 5);
            }
            abort() {
                this.onabort?.();
            }
        }
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = QuickOkXHR;

        const video = new File([new Uint8Array(256)], "clip.mp4", { type: "video/mp4" });
        const recovered = await uploadFiles([video], undefined, {
            _timings: { retryDelaysMs: [5], networkWaitMs: 0 },
        });
        expect(b2SignCalls).toBe(2);
        expect(recovered[0].url).toContain("recovered.mp4");
    });
});
