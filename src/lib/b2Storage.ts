import "@/lib/netFix";
import crypto from "crypto";

/**
 * Backblaze B2 Native Cloud Storage Engine (Zero external SDK dependencies).
 *
 * Designed specifically to work on Backblaze B2's $0 cardless Free Tier (`allPrivate` bucket):
 *  - Direct Browser Uploads: Server mints short-lived `b2_get_upload_url` tokens so up to 25 MB
 *    videos/photos/voice notes stream straight from the user's browser to Backblaze B2 with XHR
 *    progress (0 bytes proxied through Vercel Serverless).
 *  - Zero-Bandwidth Signed Streaming: Mints a 7-day prefix `b2_get_download_authorization` token
 *    for `birthday_wishes/` (cached 24h in server RAM -> 0ms & ~1 API call/day) and attaches
 *    `?Authorization=...` dynamically whenever a wish is read (including 1-year Memory Vault wishes!).
 *  - True Permanent Self-Destruct: `deleteB2FileByUrl` and `cleanupOrphanB2Media` delete every
 *    file version via `b2_delete_file_version` so 0 hidden bytes accumulate.
 */

const B2_AUTH_URL = "https://api.backblazeb2.com/b2api/v3/b2_authorize_account";
const B2_FOLDER = "birthday_wishes";
const B2_CACHE_CONTROL = "public, max-age=604800, immutable";
const AUTH_CACHE_MS = 20 * 3600 * 1000;      // B2 auth tokens last 24h; refresh at 20h
const DL_TOKEN_TTL_SEC = 7 * 24 * 3600;      // 7 days (B2 maximum)
const DL_TOKEN_CACHE_MS = 24 * 3600 * 1000;  // Rotate cached token every 24h so >=6 days remain
const USAGE_CACHE_MS = 5 * 60 * 1000;        // 5-min Admin dashboard cache
export const B2_FREE_STORAGE_LIMIT_MB = 10_240; // 10 GB Free Tier

interface B2Env {
    keyId: string;
    appKey: string;
    bucketId: string;
    bucketName: string;
    downloadUrlOverride: string;
}

interface B2AuthSession {
    apiUrl: string;
    downloadUrl: string;
    authorizationToken: string;
    bucketId: string;
    bucketName: string;
    expiresAt: number;
}

export interface B2UsageSummary {
    configured: boolean;
    bucketName: string;
    filesCount: number;
    storageMb: number;
    freeLimitMb: number;
    usedPct: number;
}

export interface B2RecentFileRow {
    maskedKey: string;
    fileName: string;
    kind: "photo" | "video" | "voice" | "other";
    contentType: string;
    sizeBytes: number;
    uploadedIso: string;
    uploadTs: number;
    status: "active_wish" | "draft_grace" | "orphan_queued";
}

export interface B2DetailedTelemetry extends B2UsageSummary {
    downloadHealthy: boolean;
    freeRemainingMb: number;
    dailyBandwidthFreeMb: number;
    todayFiles: number;
    todayMb: number;
    estCreditsSaved: number;
    byType: {
        photos: { count: number; mb: number };
        videos: { count: number; mb: number };
        voice: { count: number; mb: number };
        other: { count: number; mb: number };
    };
    recentFiles: B2RecentFileRow[];
}

interface RawB2ListedFile {
    fileName: string;
    contentType: string;
    contentLength: number;
    uploadTimestamp: number;
}

const gB2 = globalThis as unknown as {
    __bwB2Auth?: B2AuthSession | null;
    __bwB2AuthInflight?: Promise<B2AuthSession> | null;
    __bwB2DlToken?: { token: string; expiresAt: number } | null;
    __bwB2DlInflight?: Promise<string> | null;
    __bwB2Usage?: { val: B2UsageSummary; at: number } | null;
    __bwB2FilesCache?: { files: RawB2ListedFile[]; at: number } | null;
    __bwB2DlHealth?: { healthy: boolean; utcDay: string; expiresAt: number } | null;
};

function getB2Env(): B2Env | null {
    const keyId = (process.env.B2_KEY_ID || "").trim();
    const appKey = (process.env.B2_APPLICATION_KEY || "").trim();
    const bucketId = (process.env.B2_BUCKET_ID || "").trim();
    const bucketName = (process.env.B2_BUCKET_NAME || "birthdaywisher.fun").trim();
    const downloadUrlOverride = (process.env.B2_DOWNLOAD_URL || "").trim().replace(/\/+$/, "");
    if (!keyId || !appKey || !bucketId || !bucketName) return null;
    return { keyId, appKey, bucketId, bucketName, downloadUrlOverride };
}

export function isB2Configured(): boolean {
    return getB2Env() !== null;
}

export function getConfiguredB2BucketName(): string {
    return (process.env.B2_BUCKET_NAME || "birthdaywisher.fun").trim();
}

async function authorizeB2(forceRefresh = false): Promise<B2AuthSession> {
    const env = getB2Env();
    if (!env) throw new Error("Backblaze B2 environment variables are not configured");

    if (!forceRefresh && gB2.__bwB2Auth && gB2.__bwB2Auth.expiresAt > Date.now()) {
        return gB2.__bwB2Auth;
    }
    if (!forceRefresh && gB2.__bwB2AuthInflight) {
        return gB2.__bwB2AuthInflight;
    }

    gB2.__bwB2AuthInflight = (async () => {
        const basic = Buffer.from(`${env.keyId}:${env.appKey}`).toString("base64");
        const res = await fetch(B2_AUTH_URL, {
            headers: { Authorization: `Basic ${basic}` },
            cache: "no-store",
            signal: AbortSignal.timeout(8_000),
        });
        const data = (await res.json().catch(() => ({}))) as {
            authorizationToken?: string;
            apiInfo?: { storageApi?: { apiUrl?: string; downloadUrl?: string } };
            message?: string;
            code?: string;
        };
        const apiUrl = data.apiInfo?.storageApi?.apiUrl?.replace(/\/+$/, "");
        const downloadUrl = (env.downloadUrlOverride || data.apiInfo?.storageApi?.downloadUrl || "").replace(/\/+$/, "");
        if (!res.ok || !data.authorizationToken || !apiUrl || !downloadUrl) {
            throw new Error(`B2 auth failed (${res.status}): ${data.code || data.message || "unknown"}`);
        }
        const session: B2AuthSession = {
            apiUrl,
            downloadUrl,
            authorizationToken: data.authorizationToken,
            bucketId: env.bucketId,
            bucketName: env.bucketName,
            expiresAt: Date.now() + AUTH_CACHE_MS,
        };
        gB2.__bwB2Auth = session;
        return session;
    })().finally(() => {
        gB2.__bwB2AuthInflight = null;
    });

    return gB2.__bwB2AuthInflight;
}

async function b2Post<T>(endpoint: string, body: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
    let auth = await authorizeB2(false);
    for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(`${auth.apiUrl}/b2api/v3/${endpoint}`, {
            method: "POST",
            headers: {
                Authorization: auth.authorizationToken,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            cache: "no-store",
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 401 && attempt === 0) {
            gB2.__bwB2Auth = null;
            auth = await authorizeB2(true);
            continue;
        }
        const data = (await res.json().catch(() => ({}))) as T & { code?: string; message?: string };
        if (!res.ok) {
            throw new Error(`B2 ${endpoint} failed (${res.status}): ${data.code || data.message || "error"}`);
        }
        return data;
    }
    throw new Error(`B2 ${endpoint} failed after re-auth`);
}

/** Returns a 24h RAM-cached 7-day download token valid solely for `birthday_wishes/*`. */
export async function getB2DownloadToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && gB2.__bwB2DlToken && gB2.__bwB2DlToken.expiresAt > Date.now()) {
        return gB2.__bwB2DlToken.token;
    }
    if (!forceRefresh && gB2.__bwB2DlInflight) {
        return gB2.__bwB2DlInflight;
    }

    gB2.__bwB2DlInflight = (async () => {
        const auth = await authorizeB2(false);
        const data = await b2Post<{ authorizationToken?: string }>("b2_get_download_authorization", {
            bucketId: auth.bucketId,
            fileNamePrefix: `${B2_FOLDER}/`,
            validDurationInSeconds: DL_TOKEN_TTL_SEC,
            b2CacheControl: B2_CACHE_CONTROL,
        });
        if (!data.authorizationToken) {
            throw new Error("B2 download authorization returned empty token");
        }
        gB2.__bwB2DlToken = {
            token: data.authorizationToken,
            expiresAt: Date.now() + DL_TOKEN_CACHE_MS,
        };
        return data.authorizationToken;
    })().finally(() => {
        gB2.__bwB2DlInflight = null;
    });

    return gB2.__bwB2DlInflight;
}

function sanitizeExtension(extRaw: string, contentType: string): string {
    const clean = extRaw.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
    if (clean) return clean;
    if (contentType.startsWith("image/webp")) return "webp";
    if (contentType.startsWith("image/png")) return "png";
    if (contentType.startsWith("image/gif")) return "gif";
    if (contentType.startsWith("image/")) return "jpg";
    if (contentType.startsWith("video/webm")) return "webm";
    if (contentType.startsWith("video/quicktime")) return "mov";
    if (contentType.startsWith("video/")) return "mp4";
    if (contentType.startsWith("audio/mp4") || contentType.startsWith("audio/aac")) return "m4a";
    if (contentType.startsWith("audio/mpeg")) return "mp3";
    if (contentType.startsWith("audio/")) return "webm";
    return "bin";
}

export interface B2UploadTicket {
    provider: "b2";
    uploadUrl: string;
    authorizationToken: string;
    fileName: string;
    canonicalUrl: string;
    signedUrl: string;
}

export async function createB2UploadTicket(opts: {
    ext?: string;
    contentType?: string;
}): Promise<B2UploadTicket> {
    const auth = await authorizeB2(false);
    const [slot, dlToken] = await Promise.all([
        b2Post<{ uploadUrl?: string; authorizationToken?: string }>("b2_get_upload_url", {
            bucketId: auth.bucketId,
        }),
        getB2DownloadToken(false),
    ]);
    if (!slot.uploadUrl || !slot.authorizationToken) {
        throw new Error("B2 upload slot missing uploadUrl or token");
    }
    const safeExt = sanitizeExtension(opts.ext || "", opts.contentType || "");
    const rand = crypto.randomBytes(12).toString("hex");
    const fileName = `${B2_FOLDER}/${Date.now().toString(36)}-${rand}.${safeExt}`;
    const canonicalUrl = `${auth.downloadUrl}/file/${auth.bucketName}/${fileName}`;
    const signedUrl = `${canonicalUrl}?Authorization=${encodeURIComponent(dlToken)}&b2CacheControl=${encodeURIComponent(B2_CACHE_CONTROL)}`;

    // Invalidate short-lived admin listing cache so fresh uploads appear in /admin?tab=storage right away
    gB2.__bwB2Usage = null;
    gB2.__bwB2FilesCache = null;

    return {
        provider: "b2",
        uploadUrl: slot.uploadUrl,
        authorizationToken: slot.authorizationToken,
        fileName,
        canonicalUrl,
        signedUrl,
    };
}

/** Validates whether a URL points strictly to our Backblaze B2 `birthday_wishes/` prefix. */
export function isAllowedB2MediaUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return false;
        if (!/^f\d{3}\.backblazeb2\.com$/i.test(parsed.hostname)) return false;
        if (parsed.pathname.includes("..")) return false;
        const bucket = getConfiguredB2BucketName();
        const prefix = `/file/${bucket}/${B2_FOLDER}/`;
        if (!parsed.pathname.startsWith(prefix)) return false;
        const rest = parsed.pathname.slice(prefix.length);
        return /^[a-zA-Z0-9._-]{6,140}$/.test(rest);
    } catch {
        return false;
    }
}

export function extractB2FileName(url: string): string | null {
    if (!url || !url.includes(".backblazeb2.com/file/")) return null;
    try {
        const parsed = new URL(url);
        if (!/^f\d{3}\.backblazeb2\.com$/i.test(parsed.hostname)) return null;
        const bucket = getConfiguredB2BucketName();
        const bucketPrefix = `/file/${bucket}/`;
        if (!parsed.pathname.startsWith(bucketPrefix)) return null;
        const fileName = decodeURIComponent(parsed.pathname.slice(bucketPrefix.length));
        if (!fileName.startsWith(`${B2_FOLDER}/`) || fileName.includes("..")) return null;
        return fileName;
    } catch {
        return null;
    }
}

export function stripB2AuthFromUrl(url: string): string {
    if (!url || !url.includes(".backblazeb2.com/file/") || !url.includes("?")) return url;
    if (!isAllowedB2MediaUrl(url)) return url;
    try {
        const parsed = new URL(url);
        parsed.search = "";
        parsed.hash = "";
        return parsed.toString();
    } catch {
        return url;
    }
}

function mapStringsDeep<T>(val: T, fn: (s: string) => string): T {
    if (typeof val === "string") return fn(val) as unknown as T;
    if (Array.isArray(val)) return val.map((item) => mapStringsDeep(item, fn)) as unknown as T;
    if (val && typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            out[k] = mapStringsDeep(v, fn);
        }
        return out as T;
    }
    return val;
}

/** Strips temporary `?Authorization=...` query tokens before persisting wish JSON into Neon Postgres. */
export function stripWishB2AuthQueries<T>(wishData: T): T {
    const raw = JSON.stringify(wishData);
    if (!raw || !raw.includes(".backblazeb2.com/file/")) return wishData;
    return mapStringsDeep(wishData, stripB2AuthFromUrl);
}

/**
 * Attaches a fresh 7-day `?Authorization=...` download token to every Backblaze B2 URL in a wish.
 * Fast-exits in 0ms with 0 network calls if the wish contains only Cloudinary URLs or no media.
 */
export async function hydrateWishB2Urls<T>(wishData: T): Promise<T> {
    if (!wishData || !isB2Configured()) return wishData;
    const raw = JSON.stringify(wishData);
    if (!raw || !raw.includes(".backblazeb2.com/file/")) return wishData;
    try {
        const dlToken = await getB2DownloadToken(false);
        const encoded = encodeURIComponent(dlToken);
        const cacheEnc = encodeURIComponent(B2_CACHE_CONTROL);
        return mapStringsDeep(wishData, (s) => {
            if (!s.includes(".backblazeb2.com/file/") || !isAllowedB2MediaUrl(s)) return s;
            const clean = stripB2AuthFromUrl(s);
            return `${clean}?Authorization=${encoded}&b2CacheControl=${cacheEnc}`;
        });
    } catch (e) {
        console.error("[b2] Failed hydrating B2 download token:", e);
        return wishData;
    }
}

/** Permanently deletes all versions of a Backblaze B2 file referenced by URL. */
export async function deleteB2FileByUrl(url: string): Promise<boolean> {
    const fileName = extractB2FileName(url);
    if (!fileName || !isB2Configured()) return false;
    try {
        const auth = await authorizeB2(false);
        const list = await b2Post<{
            files?: Array<{ fileName?: string; fileId?: string }>;
        }>("b2_list_file_versions", {
            bucketId: auth.bucketId,
            startFileName: fileName,
            prefix: fileName,
            maxFileCount: 10,
        });
        let deleted = false;
        for (const f of list.files || []) {
            if (f.fileName === fileName && f.fileId) {
                await b2Post("b2_delete_file_version", {
                    fileName: f.fileName,
                    fileId: f.fileId,
                }).catch((err) => console.error("[b2] delete_file_version failed:", err));
                deleted = true;
            }
        }
        gB2.__bwB2Usage = null;
        gB2.__bwB2FilesCache = null;
        return deleted;
    } catch (e) {
        console.error("[b2] deleteB2FileByUrl error:", e);
        return false;
    }
}

/**
 * Daily Auto-Saver for Backblaze B2: cleans up orphan uploads >36h old in `birthday_wishes/`
 * that are not referenced anywhere in any active wish's JSON payload.
 */
export async function cleanupOrphanB2Media(
    allActiveWishJson: string,
    maxDelete = 400,
): Promise<{ deletedOrphans: number; freedMb: number }> {
    if (!isB2Configured()) return { deletedOrphans: 0, freedMb: 0 };

    const auth = await authorizeB2(false);
    const cutoffMs = Date.now() - 36 * 3600 * 1000;
    let startFileName: string | undefined;
    let startFileId: string | undefined;
    let scannedPages = 0;
    let deletedOrphans = 0;
    let freedBytes = 0;

    while (scannedPages < 4 && deletedOrphans < maxDelete) {
        scannedPages++;
        const page = await b2Post<{
            files?: Array<{
                fileName?: string;
                fileId?: string;
                contentLength?: number;
                uploadTimestamp?: number;
            }>;
            nextFileName?: string | null;
            nextFileId?: string | null;
        }>("b2_list_file_versions", {
            bucketId: auth.bucketId,
            prefix: `${B2_FOLDER}/`,
            maxFileCount: 500,
            ...(startFileName ? { startFileName } : {}),
            ...(startFileId ? { startFileId } : {}),
        });

        for (const item of page.files || []) {
            const fname = item.fileName || "";
            const fid = item.fileId || "";
            if (!fname.startsWith(`${B2_FOLDER}/`) || !fid) continue;
            const ts = Number(item.uploadTimestamp) || 0;
            if (!ts || ts >= cutoffMs) continue;

            const base = fname.slice(`${B2_FOLDER}/`.length);
            if (allActiveWishJson.includes(fname) || (base.length >= 8 && allActiveWishJson.includes(base))) {
                continue;
            }

            await b2Post("b2_delete_file_version", { fileName: fname, fileId: fid });
            deletedOrphans++;
            freedBytes += Number(item.contentLength) || 0;
            if (deletedOrphans >= maxDelete) break;
        }

        if (!page.nextFileName) break;
        startFileName = page.nextFileName;
        startFileId = page.nextFileId || undefined;
    }

    if (deletedOrphans > 0) {
        gB2.__bwB2Usage = null;
        gB2.__bwB2FilesCache = null;
    }

    return {
        deletedOrphans,
        freedMb: Math.round((freedBytes / 1048576) * 10) / 10,
    };
}

async function listCachedB2Files(maxAgeMs = 90_000): Promise<RawB2ListedFile[]> {
    if (gB2.__bwB2FilesCache && Date.now() - gB2.__bwB2FilesCache.at < maxAgeMs) {
        return gB2.__bwB2FilesCache.files;
    }
    const auth = await authorizeB2(false);
    const files: RawB2ListedFile[] = [];
    let startFileName: string | undefined;
    let pages = 0;

    while (pages < 4) {
        pages++;
        const res = await b2Post<{
            files?: Array<{
                fileName?: string;
                contentType?: string;
                contentLength?: number;
                uploadTimestamp?: number;
            }>;
            nextFileName?: string | null;
        }>("b2_list_file_names", {
            bucketId: auth.bucketId,
            prefix: `${B2_FOLDER}/`,
            maxFileCount: 1000,
            ...(startFileName ? { startFileName } : {}),
        });
        for (const f of res.files || []) {
            if (!f.fileName) continue;
            files.push({
                fileName: f.fileName,
                contentType: f.contentType || "application/octet-stream",
                contentLength: Number(f.contentLength) || 0,
                uploadTimestamp: Number(f.uploadTimestamp) || 0,
            });
        }
        if (!res.nextFileName) break;
        startFileName = res.nextFileName;
    }

    gB2.__bwB2FilesCache = { files, at: Date.now() };
    return files;
}

function classifyB2FileKind(fileName: string, contentType: string): "photo" | "video" | "voice" | "other" {
    const ct = contentType.toLowerCase();
    const fn = fileName.toLowerCase();
    if (ct.startsWith("audio/") || /\.(m4a|mp3|wav|ogg|oga|aac)$/.test(fn)) return "voice";
    if (ct.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|avif)$/.test(fn)) return "photo";
    if (ct.startsWith("video/") || /\.(mp4|mov|webm|m4v|3gp)$/.test(fn)) return "video";
    return "other";
}

/**
 * 1-Byte Live Download Bandwidth Cap Guard:
 * Probes 1 byte from Backblaze B2 every 2 minutes (automatically resetting at 00:00 UTC / 5:30 AM IST).
 * If B2's 1 GB daily free download cap reaches 100% (HTTP 403 / 509 `bandwidth_cap_exceeded`),
 * returns `false` so `/api/b2-sign` immediately fails over all new uploads to Cloudinary!
 */
export async function checkB2DownloadHealth(): Promise<boolean> {
    if (!isB2Configured()) return false;
    const now = Date.now();
    const utcDay = new Date(now).toISOString().slice(0, 10);
    const cached = gB2.__bwB2DlHealth;
    if (cached && cached.utcDay === utcDay && cached.expiresAt > now) {
        return cached.healthy;
    }

    try {
        const auth = await authorizeB2(false);
        const files = await listCachedB2Files(120_000);
        if (files.length === 0) {
            gB2.__bwB2DlHealth = { healthy: true, utcDay, expiresAt: now + 2 * 60_000 };
            return true;
        }
        const smallest = files.reduce((min, f) => (f.contentLength > 0 && f.contentLength < min.contentLength ? f : min), files[0]);
        const dlToken = await getB2DownloadToken(false);
        const probeUrl = `${auth.downloadUrl}/file/${auth.bucketName}/${smallest.fileName}?Authorization=${encodeURIComponent(dlToken)}&b2CacheControl=${encodeURIComponent(B2_CACHE_CONTROL)}`;
        const res = await fetch(probeUrl, {
            headers: { Range: "bytes=0-0" },
            cache: "no-store",
            signal: AbortSignal.timeout(3_500),
        });
        if (res.status === 403 || res.status === 509) {
            const bodyTxt = await res.text().catch(() => "");
            if (/cap_exceeded|bandwidth|transaction/i.test(bodyTxt) || res.status === 509) {
                gB2.__bwB2DlHealth = { healthy: false, utcDay, expiresAt: now + 8 * 60_000 };
                return false;
            }
        }
        const ok = res.status === 200 || res.status === 206 || res.status === 404;
        gB2.__bwB2DlHealth = { healthy: ok, utcDay, expiresAt: now + (ok ? 2 * 60_000 : 5 * 60_000) };
        return ok;
    } catch {
        // Network timeout on probe -> mark unhealthy briefly so uploads fail over safely to Cloudinary
        gB2.__bwB2DlHealth = { healthy: false, utcDay, expiresAt: now + 3 * 60_000 };
        return false;
    }
}

/** Full file-type, recent-uploads, and quota telemetry for Admin → Storage (/admin?tab=storage). */
export async function getB2DetailedTelemetry(allActiveWishJson = ""): Promise<B2DetailedTelemetry> {
    const bucketName = getConfiguredB2BucketName();
    const empty: B2DetailedTelemetry = {
        configured: isB2Configured(),
        downloadHealthy: false,
        bucketName,
        filesCount: 0,
        storageMb: 0,
        freeLimitMb: B2_FREE_STORAGE_LIMIT_MB,
        freeRemainingMb: B2_FREE_STORAGE_LIMIT_MB,
        dailyBandwidthFreeMb: 1024,
        usedPct: 0,
        todayFiles: 0,
        todayMb: 0,
        estCreditsSaved: 0,
        byType: {
            photos: { count: 0, mb: 0 },
            videos: { count: 0, mb: 0 },
            voice: { count: 0, mb: 0 },
            other: { count: 0, mb: 0 },
        },
        recentFiles: [],
    };
    if (!empty.configured) return empty;

    try {
        const [files, downloadHealthy] = await Promise.all([
            listCachedB2Files(90_000),
            checkB2DownloadHealth(),
        ]);
        const nowMs = Date.now();
        const istOffsetMs = 330 * 60 * 1000;
        const todayIstYmd = new Date(nowMs + istOffsetMs).toISOString().slice(0, 10);
        const graceCutoffMs = nowMs - 36 * 3600 * 1000;

        let totalBytes = 0;
        let todayFiles = 0;
        let todayBytes = 0;
        const acc = {
            photo: { count: 0, bytes: 0 },
            video: { count: 0, bytes: 0 },
            voice: { count: 0, bytes: 0 },
            other: { count: 0, bytes: 0 },
        };

        for (const f of files) {
            totalBytes += f.contentLength;
            const kind = classifyB2FileKind(f.fileName, f.contentType);
            acc[kind].count++;
            acc[kind].bytes += f.contentLength;

            if (f.uploadTimestamp > 0) {
                const fIstYmd = new Date(f.uploadTimestamp + istOffsetMs).toISOString().slice(0, 10);
                if (fIstYmd === todayIstYmd) {
                    todayFiles++;
                    todayBytes += f.contentLength;
                }
            }
        }

        const sorted = [...files].sort((a, b) => b.uploadTimestamp - a.uploadTimestamp).slice(0, 25);
        const recentFiles: B2RecentFileRow[] = sorted.map((f) => {
            const base = f.fileName.slice(`${B2_FOLDER}/`.length);
            const dotIdx = base.lastIndexOf(".");
            const ext = dotIdx >= 0 ? base.slice(dotIdx) : "";
            const stem = dotIdx >= 0 ? base.slice(0, dotIdx) : base;
            const maskedKey = stem.length > 10 ? `${stem.slice(0, 5)}…${stem.slice(-4)}${ext}` : base;
            const isLinked =
                Boolean(allActiveWishJson) &&
                (allActiveWishJson.includes(f.fileName) || (base.length >= 8 && allActiveWishJson.includes(base)));
            const status: B2RecentFileRow["status"] = isLinked
                ? "active_wish"
                : f.uploadTimestamp >= graceCutoffMs
                  ? "draft_grace"
                  : "orphan_queued";
            return {
                maskedKey,
                fileName: f.fileName,
                kind: classifyB2FileKind(f.fileName, f.contentType),
                contentType: f.contentType,
                sizeBytes: f.contentLength,
                uploadedIso: f.uploadTimestamp > 0 ? new Date(f.uploadTimestamp).toISOString() : "",
                uploadTs: f.uploadTimestamp,
                status,
            };
        });

        const roundMb = (b: number) => Math.round((b / 1048576) * 10) / 10;
        const storageMb = roundMb(totalBytes);
        const usedPct = Math.round((storageMb / B2_FREE_STORAGE_LIMIT_MB) * 1000) / 10;
        const estCreditsSaved =
            Math.round(
                (totalBytes / 1073741824 + (acc.video.count + acc.voice.count) * 0.04 + acc.photo.count * 0.003) * 100,
            ) / 100;

        return {
            configured: true,
            downloadHealthy,
            bucketName,
            filesCount: files.length,
            storageMb,
            freeLimitMb: B2_FREE_STORAGE_LIMIT_MB,
            freeRemainingMb: Math.max(0, Math.round((B2_FREE_STORAGE_LIMIT_MB - storageMb) * 10) / 10),
            dailyBandwidthFreeMb: 1024,
            usedPct,
            todayFiles,
            todayMb: roundMb(todayBytes),
            estCreditsSaved,
            byType: {
                photos: { count: acc.photo.count, mb: roundMb(acc.photo.bytes) },
                videos: { count: acc.video.count, mb: roundMb(acc.video.bytes) },
                voice: { count: acc.voice.count, mb: roundMb(acc.voice.bytes) },
                other: { count: acc.other.count, mb: roundMb(acc.other.bytes) },
            },
            recentFiles,
        };
    } catch (e) {
        console.error("[b2] getB2DetailedTelemetry failed:", e);
        return empty;
    }
}

/** Live Backblaze B2 usage summary for Admin → Wishes (cached 5 min in server RAM). */
export async function getB2UsageSummary(): Promise<B2UsageSummary> {
    const bucketName = getConfiguredB2BucketName();
    if (!isB2Configured()) {
        return {
            configured: false,
            bucketName,
            filesCount: 0,
            storageMb: 0,
            freeLimitMb: B2_FREE_STORAGE_LIMIT_MB,
            usedPct: 0,
        };
    }
    if (gB2.__bwB2Usage && Date.now() - gB2.__bwB2Usage.at < USAGE_CACHE_MS) {
        return gB2.__bwB2Usage.val;
    }

    try {
        const auth = await authorizeB2(false);
        let filesCount = 0;
        let totalBytes = 0;
        let startFileName: string | undefined;
        let pages = 0;

        while (pages < 4) {
            pages++;
            const res = await b2Post<{
                files?: Array<{ contentLength?: number }>;
                nextFileName?: string | null;
            }>("b2_list_file_names", {
                bucketId: auth.bucketId,
                prefix: `${B2_FOLDER}/`,
                maxFileCount: 1000,
                ...(startFileName ? { startFileName } : {}),
            });
            for (const f of res.files || []) {
                filesCount++;
                totalBytes += Number(f.contentLength) || 0;
            }
            if (!res.nextFileName) break;
            startFileName = res.nextFileName;
        }

        const storageMb = Math.round((totalBytes / 1048576) * 10) / 10;
        const usedPct = Math.round((storageMb / B2_FREE_STORAGE_LIMIT_MB) * 1000) / 10;
        const summary: B2UsageSummary = {
            configured: true,
            bucketName,
            filesCount,
            storageMb,
            freeLimitMb: B2_FREE_STORAGE_LIMIT_MB,
            usedPct,
        };
        gB2.__bwB2Usage = { val: summary, at: Date.now() };
        return summary;
    } catch (e) {
        console.error("[b2] getB2UsageSummary failed:", e);
        return {
            configured: true,
            bucketName,
            filesCount: 0,
            storageMb: 0,
            freeLimitMb: B2_FREE_STORAGE_LIMIT_MB,
            usedPct: 0,
        };
    }
}
