import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { ensureAnalytics, kvGet, kvSet } from "@/lib/analytics";

/**
 * 6-Layer Hardened Admin Authentication:
 * 1. Owner Email Lock: Strictly restricted to ALLOWED_ADMIN_EMAILS
 *    (akalloverservices@gmail.com & ak0033502@gmail.com).
 * 2. Mandatory 2FA Email OTP: Password alone NEVER issues a session; requires a single-use
 *    5-minute 6-digit OTP delivered to the matched owner Gmail (stored only as HMAC-SHA256).
 * 3. Device-Bound v2 Session Cookie: HttpOnly + Secure + SameSite=Strict, 24h max-age,
 *    cryptographically bound to OS + Browser family fingerprint + server revocation epoch.
 * 4. Instant Global Kill-Switch: Bumping `admin_session_epoch` revokes all active sessions everywhere.
 */

export const ADMIN_COOKIE = "bw_admin";
const DEFAULT_OWNER_EMAILS = [
    "akalloverservices@gmail.com",
    "ak0033502@gmail.com",
] as const;

export const ALLOWED_ADMIN_EMAIL = "akalloverservices@gmail.com";

export function getAllowedAdminEmails(): string[] {
    const envRaw = (process.env.ADMIN_ALLOWED_EMAIL || "").trim().toLowerCase();
    const fromEnv = envRaw
        ? envRaw.split(",").map((e) => e.trim()).filter(Boolean)
        : [];
    return Array.from(new Set([...DEFAULT_OWNER_EMAILS, ...fromEnv]));
}

// 24-hour session lifetime (forces fresh 2FA after 24h while keeping daily workflow smooth)
const SESSION_MAX_AGE_SEC = 24 * 3600;
const EPOCH_CACHE_TTL_MS = 60 * 1000;

const gEpoch = globalThis as unknown as {
    __bwAdminEpoch?: { val: number; at: number };
};

const adminPw = () => (process.env.ADMIN_PASSWORD || "").trim();

export const adminConfigured = () =>
    adminPw().length >= 8 && Boolean((process.env.RESEND_API_KEY || "").trim());

export function getAdminSigningKey(): Buffer {
    return crypto
        .createHash("sha256")
        .update(
            `v2|${ALLOWED_ADMIN_EMAIL}|${adminPw()}|${process.env.ADMIN_SECRET || process.env.POSTGRES_PASSWORD || "bw_hard_v2"}`,
        )
        .digest();
}

/**
 * Constant-time verification against authorized owner Gmails
 * (akalloverservices@gmail.com and ak0033502@gmail.com).
 * Returns the canonical matched lowercase email, or null if unauthorized.
 */
export function resolveAdminEmail(input: unknown): string | null {
    if (typeof input !== "string") return null;
    const normalized = input.trim().toLowerCase();
    if (!normalized || normalized.length > 120) return null;
    const a = crypto.createHash("sha256").update(normalized).digest();
    let matched: string | null = null;
    for (const candidate of getAllowedAdminEmails()) {
        const b = crypto.createHash("sha256").update(candidate).digest();
        if (crypto.timingSafeEqual(a, b)) {
            matched = candidate;
        }
    }
    return matched;
}

export function checkAdminEmail(input: unknown): boolean {
    return resolveAdminEmail(input) !== null;
}

/** Constant-time password check */
export function checkPassword(input: unknown): boolean {
    if (adminPw().length < 8 || typeof input !== "string") return false;
    const a = crypto.createHash("sha256").update(input.trim()).digest();
    const b = crypto.createHash("sha256").update(adminPw()).digest();
    return crypto.timingSafeEqual(a, b);
}

/**
 * Stable OS + Browser family fingerprint (survives minor browser point-releases
 * while blocking cookie theft across different OSes, browsers, curl, or scripts).
 */
export function computeDeviceFingerprint(uaRaw: string | null | undefined): string {
    const ua = (uaRaw || "").toLowerCase();
    const os = /windows/.test(ua)
        ? "win"
        : /android/.test(ua)
          ? "and"
          : /iphone|ipad|ipod/.test(ua)
            ? "ios"
            : /mac os x|macintosh/.test(ua)
              ? "mac"
              : /linux/.test(ua)
                ? "lin"
                : "oth";
    const br = /edg\//.test(ua)
        ? "edge"
        : /opr\/|opera/.test(ua)
          ? "opera"
          : /firefox|fxios/.test(ua)
            ? "ff"
            : /chrome|crios/.test(ua)
              ? "chr"
              : /safari/.test(ua)
                ? "saf"
                : "oth";
    return crypto
        .createHmac("sha256", getAdminSigningKey())
        .update(`dev:${os}:${br}`)
        .digest("hex")
        .slice(0, 16);
}

export function describeUserAgent(uaRaw: string | null | undefined): string {
    const ua = uaRaw || "";
    const os = /Windows/i.test(ua)
        ? "Windows"
        : /Android/i.test(ua)
          ? "Android"
          : /iPhone|iPad/i.test(ua)
            ? "iOS"
            : /Mac OS X/i.test(ua)
              ? "macOS"
              : /Linux/i.test(ua)
                ? "Linux"
                : "Unknown OS";
    const br = /Edg\//i.test(ua)
        ? "Edge"
        : /OPR\/|Opera/i.test(ua)
          ? "Opera"
          : /Firefox/i.test(ua)
            ? "Firefox"
            : /Chrome/i.test(ua)
              ? "Chrome"
              : /Safari/i.test(ua)
                ? "Safari"
                : "Browser";
    return `${br} on ${os}`;
}

export async function getAdminSessionEpoch(forceFresh = false): Promise<number> {
    if (!forceFresh && gEpoch.__bwAdminEpoch && Date.now() - gEpoch.__bwAdminEpoch.at < EPOCH_CACHE_TTL_MS) {
        return gEpoch.__bwAdminEpoch.val;
    }
    try {
        await ensureAnalytics();
        const row = await kvGet<{ epoch?: number }>("admin_session_epoch");
        const val = Math.max(1, Number(row?.v?.epoch) || 1);
        gEpoch.__bwAdminEpoch = { val, at: Date.now() };
        return val;
    } catch {
        return gEpoch.__bwAdminEpoch?.val || 1;
    }
}

export async function bumpAdminSessionEpoch(): Promise<number> {
    const cur = await getAdminSessionEpoch(true);
    const next = cur + 1;
    await kvSet("admin_session_epoch", { epoch: next, revokedAt: new Date().toISOString() });
    gEpoch.__bwAdminEpoch = { val: next, at: Date.now() };
    return next;
}

/** Creates HMAC-SHA256 hash of a 6-digit OTP bound to challengeId + owner email + client IP hash */
export function hashOtpChallenge(
    challengeId: string,
    otp: string,
    ipHash: string,
    email: string = ALLOWED_ADMIN_EMAIL,
): string {
    return crypto
        .createHmac("sha256", getAdminSigningKey())
        .update(`otp:${email.trim().toLowerCase()}:${challengeId}:${otp.trim()}:${ipHash}`)
        .digest("hex");
}

export function verifyOtpHash(
    expectedHex: string,
    challengeId: string,
    otp: string,
    ipHash: string,
    email: string = ALLOWED_ADMIN_EMAIL,
): boolean {
    if (!/^\d{6}$/.test(otp.trim()) || !expectedHex) return false;
    const actualHex = hashOtpChallenge(challengeId, otp.trim(), ipHash, email);
    if (actualHex.length !== expectedHex.length) return false;
    return crypto.timingSafeEqual(Buffer.from(actualHex, "utf8"), Buffer.from(expectedHex, "utf8"));
}

/**
 * Token format: `v2.<expUnix>.<epoch>.<devFp>.<hmacHex>`
 */
export function makeSessionToken(userAgent: string | null | undefined, epoch: number): string {
    const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
    const devFp = computeDeviceFingerprint(userAgent);
    const payload = `v2.${exp}.${epoch}.${devFp}`;
    const sig = crypto
        .createHmac("sha256", getAdminSigningKey())
        .update(`${payload}.${ALLOWED_ADMIN_EMAIL}`)
        .digest("hex");
    return `${payload}.${sig}`;
}

export function verifySessionTokenSync(
    token: string | undefined,
    userAgent: string | null | undefined,
    expectedEpoch: number,
): boolean {
    if (adminPw().length < 8 || !token) return false;
    const parts = token.split(".");
    if (parts.length !== 5) return false;
    const [ver, expStr, epochStr, devFp, sig] = parts;
    if (ver !== "v2" || !/^\d+$/.test(expStr) || !/^\d+$/.test(epochStr)) return false;
    if (Number(expStr) < Math.floor(Date.now() / 1000)) return false;
    if (Number(epochStr) !== expectedEpoch) return false;

    const currentDevFp = computeDeviceFingerprint(userAgent);
    if (devFp.length !== currentDevFp.length) return false;
    if (!crypto.timingSafeEqual(Buffer.from(devFp, "utf8"), Buffer.from(currentDevFp, "utf8"))) {
        return false;
    }

    const payload = `v2.${expStr}.${epochStr}.${devFp}`;
    const want = crypto
        .createHmac("sha256", getAdminSigningKey())
        .update(`${payload}.${ALLOWED_ADMIN_EMAIL}`)
        .digest("hex");
    if (want.length !== sig.length) return false;
    return crypto.timingSafeEqual(Buffer.from(want, "utf8"), Buffer.from(sig, "utf8"));
}

export const sessionCookie = (value: string, maxAge = SESSION_MAX_AGE_SEC) => ({
    name: ADMIN_COOKIE,
    value,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
});

/**
 * Fast-exits in 0ms with ZERO DB calls when no `bw_admin` cookie is present
 * (so public wish opens / uploads never touch Neon for admin checks).
 */
export async function isAdmin(): Promise<boolean> {
    const jar = await cookies();
    const raw = jar.get(ADMIN_COOKIE)?.value;
    if (!raw || !raw.startsWith("v2.")) return false;
    const h = await headers();
    const ua = h.get("user-agent");
    // Pre-check signature & device fingerprint before reading epoch
    const parts = raw.split(".");
    if (parts.length !== 5) return false;
    const claimedEpoch = Number(parts[2]);
    if (!Number.isInteger(claimedEpoch) || claimedEpoch < 1) return false;
    if (!verifySessionTokenSync(raw, ua, claimedEpoch)) return false;

    const liveEpoch = await getAdminSessionEpoch();
    return claimedEpoch === liveEpoch;
}

/** For mutating Server Actions & Admin APIs: verifies 2FA Admin session + strict same-origin Origin/Host. */
export async function isSameOriginAdmin(): Promise<boolean> {
    if (!(await isAdmin())) return false;
    if (process.env.NODE_ENV === "development") return true;
    const h = await headers();
    const host = (h.get("x-forwarded-host") || h.get("host") || "").toLowerCase().replace(/^www\./, "");
    const origin = h.get("origin");
    if (!host || !origin) return false;
    try {
        const oh = new URL(origin).host.toLowerCase().replace(/^www\./, "");
        return oh === host;
    } catch {
        return false;
    }
}
