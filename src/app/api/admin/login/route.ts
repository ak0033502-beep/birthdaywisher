import crypto from "crypto";
import { NextResponse } from "next/server";
import { sql } from "@vercel/postgres";
import { ensureAnalytics, kvGet, kvSet } from "@/lib/analytics";
import {
    ALLOWED_ADMIN_EMAIL,
    adminConfigured,
    bumpAdminSessionEpoch,
    checkPassword,
    describeUserAgent,
    getAdminSessionEpoch,
    hashOtpChallenge,
    isAdmin,
    makeSessionToken,
    resolveAdminEmail,
    sessionCookie,
    verifyOtpHash,
} from "@/lib/adminAuth";
import { sendResendEmail } from "@/lib/email";
import { getTrustedIp, hashIp, isSameOriginRequest } from "@/lib/security";

export const dynamic = "force-dynamic";

const NO_STORE = {
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
};

const IP_LOCK_WINDOW_MS = 30 * 60 * 1000;
const IP_MAX_FAILS = 5;

const GLOBAL_LOCK_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_MAX_FAILS = 12;

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 25 * 1000;
const OTP_MAX_ATTEMPTS = 3;
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;

interface LockRecord {
    n: number;
    until: number;
}

interface OtpChallengeRecord {
    challengeId: string;
    email?: string;
    otpHash: string;
    expiresAt: number;
    sentAt: number;
    attempts: number;
}

export interface SecurityAuditEntry {
    type: "login_ok" | "otp_sent" | "blocked_attempt" | "revoked_all";
    detail: string;
    device: string;
    country: string;
    at: string;
}

async function appendSecurityLog(entry: Omit<SecurityAuditEntry, "at">): Promise<void> {
    try {
        await ensureAnalytics();
        const existing = await kvGet<{ items?: SecurityAuditEntry[] }>("admin_security_log");
        const prev = Array.isArray(existing?.v?.items) ? existing.v.items : [];
        const items: SecurityAuditEntry[] = [
            { ...entry, at: new Date().toISOString() },
            ...prev,
        ].slice(0, 30);
        await kvSet("admin_security_log", { items });
    } catch {
        // non-fatal
    }
}

function nowIstLabel(): string {
    return `${new Date().toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "medium",
        timeZone: "Asia/Kolkata",
    })} IST`;
}

async function getLockRecord(key: string, defaultWindowMs: number): Promise<LockRecord> {
    try {
        await ensureAnalytics();
        const row = await kvGet<LockRecord>(key);
        const v = row?.v;
        if (v && typeof v.until === "number" && v.until > Date.now()) {
            return { n: Number(v.n) || 0, until: v.until };
        }
    } catch {
        // fallback if transient error
    }
    return { n: 0, until: Date.now() + defaultWindowMs };
}

async function saveLockRecord(key: string, n: number, until: number): Promise<void> {
    try {
        await ensureAnalytics();
        await kvSet(key, { n, until });
    } catch {
        // ignore
    }
}

async function deleteKvKey(key: string): Promise<void> {
    try {
        await ensureAnalytics();
        await sql`DELETE FROM admin_kv WHERE k = ${key}`;
    } catch {
        // ignore
    }
}

async function maybeSendIntrusionAlert(meta: {
    reason: string;
    country: string;
    device: string;
    ipFails: number;
    globalFails: number;
}): Promise<void> {
    try {
        const lastAlert = await kvGet<{ at?: number }>("admin_sec_alert");
        if (lastAlert?.v?.at && Date.now() - lastAlert.v.at < ALERT_COOLDOWN_MS) return;
        await kvSet("admin_sec_alert", { at: Date.now() });

        const timeStr = nowIstLabel();
        await sendResendEmail({
            to: ALLOWED_ADMIN_EMAIL,
            subject: `[Security Alert] Blocked Admin Login Attempts on BirthdayWisher.fun`,
            text: [
                `BirthdayWisher.fun Admin Security Shield blocked repeated failed login attempts.`,
                ``,
                `Reason: ${meta.reason}`,
                `Time: ${timeStr}`,
                `Country: ${meta.country}`,
                `Device: ${meta.device}`,
                `IP Attempts: ${meta.ipFails} | Global Attempts: ${meta.globalFails}`,
                ``,
                `No one entered your dashboard. Even with the password, login is impossible without a 6-digit OTP from ${ALLOWED_ADMIN_EMAIL}.`,
            ].join("\n"),
            html: `
                <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #fecdd3;border-radius:14px;background:#fff1f2;color:#1f2937">
                    <h2 style="margin:0 0 8px;color:#be123c;font-size:18px">Security Alert: Blocked Admin Attempts</h2>
                    <p style="margin:0 0 14px;font-size:14px;line-height:1.5">
                        Your Admin Security Shield blocked repeated failed attempts on <b>BirthdayWisher.fun</b>.
                    </p>
                    <div style="background:#ffffff;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.7;border:1px solid #fda4af">
                        <div><b>Reason:</b> ${meta.reason}</div>
                        <div><b>Time:</b> ${timeStr}</div>
                        <div><b>Country:</b> ${meta.country}</div>
                        <div><b>Device:</b> ${meta.device}</div>
                    </div>
                    <p style="margin:14px 0 0;font-size:12.5px;color:#4b5563">
                        Your admin panel remains locked — access requires both your password and a live 6-digit OTP from <b>${ALLOWED_ADMIN_EMAIL}</b>.
                    </p>
                </div>
            `,
        });
    } catch {
        // Never fail auth handler if alert email fails
    }
}

export async function POST(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE });
    }

    const ip = getTrustedIp(req);
    const ipHash = hashIp(ip, "admin_login_v2", true);
    const ua = req.headers.get("user-agent") || "";
    const deviceLabel = describeUserAgent(ua);
    const country = (req.headers.get("x-vercel-ip-country") || "LOCAL").slice(0, 6);

    const [ipState, globalState] = await Promise.all([
        getLockRecord(`login_fail_v2:${ipHash}`, IP_LOCK_WINDOW_MS),
        getLockRecord("login_fail_global_v2", GLOBAL_LOCK_WINDOW_MS),
    ]);

    if (ipState.n >= IP_MAX_FAILS && ipState.until > Date.now()) {
        const mins = Math.max(1, Math.ceil((ipState.until - Date.now()) / 60_000));
        return NextResponse.json(
            { error: `Too many failed attempts from this network. Locked for ${mins} min.` },
            { status: 429, headers: NO_STORE },
        );
    }

    if (globalState.n >= GLOBAL_MAX_FAILS && globalState.until > Date.now()) {
        const mins = Math.max(1, Math.ceil((globalState.until - Date.now()) / 60_000));
        return NextResponse.json(
            { error: `Security shield active due to repeated global login attempts. Try again in ${mins} min.` },
            { status: 429, headers: NO_STORE },
        );
    }

    if (!adminConfigured()) {
        return NextResponse.json(
            {
                error: "Admin 2FA is locked: ensure both ADMIN_PASSWORD (8+ chars) and RESEND_API_KEY are set in environment variables.",
            },
            { status: 503, headers: NO_STORE },
        );
    }

    let body: {
        step?: unknown;
        email?: unknown;
        password?: unknown;
        challengeId?: unknown;
        otp?: unknown;
    } = {};
    try {
        const raw = await req.text();
        if (raw.length <= 1500) body = JSON.parse(raw);
    } catch {
        return NextResponse.json({ error: "Invalid request payload" }, { status: 400, headers: NO_STORE });
    }

    const step = body.step === "verify_otp" ? "verify_otp" : "request_otp";

    const recordAuthFailure = async (reason: string) => {
        const nextIp = ipState.n + 1;
        const nextGlobal = globalState.n + 1;
        await Promise.all([
            saveLockRecord(`login_fail_v2:${ipHash}`, nextIp, ipState.until),
            saveLockRecord("login_fail_global_v2", nextGlobal, globalState.until),
            appendSecurityLog({
                type: "blocked_attempt",
                detail: `${reason} (IP #${nextIp})`,
                device: deviceLabel,
                country,
            }),
        ]);
        if (nextIp >= 3 || nextGlobal >= 8) {
            void maybeSendIntrusionAlert({
                reason,
                country,
                device: deviceLabel,
                ipFails: nextIp,
                globalFails: nextGlobal,
            });
        }
        await new Promise((r) => setTimeout(r, 750));
    };

    /* ==================== STEP 1: VERIFY OWNER GMAIL + PASSWORD -> SEND 6-DIGIT OTP ==================== */
    if (step === "request_otp") {
        // Always evaluate BOTH checks so timing never reveals whether email or password failed
        const matchedEmail = resolveAdminEmail(body.email);
        const pwOk = checkPassword(body.password);

        if (!matchedEmail || !pwOk) {
            await recordAuthFailure(!matchedEmail ? "Unauthorized email attempted" : "Wrong admin password");
            return NextResponse.json(
                { error: "Access denied. Only an authorized owner Gmail and valid password can request a code." },
                { status: 401, headers: NO_STORE },
            );
        }

        // Check resend cooldown so Resend API cannot be spammed
        const existingRow = await kvGet<OtpChallengeRecord>("admin_otp_challenge");
        if (
            existingRow?.v?.sentAt &&
            Date.now() - existingRow.v.sentAt < OTP_RESEND_COOLDOWN_MS &&
            existingRow.v.expiresAt > Date.now()
        ) {
            const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existingRow.v.sentAt)) / 1000);
            return NextResponse.json(
                { error: `Verification code already sent. Please check Gmail or wait ${waitSec}s to resend.` },
                { status: 429, headers: NO_STORE },
            );
        }

        const otp = String(crypto.randomInt(100000, 1000000));
        const challengeId = crypto.randomBytes(16).toString("hex");
        const otpHash = hashOtpChallenge(challengeId, otp, ipHash, matchedEmail);
        const expiresAt = Date.now() + OTP_TTL_MS;

        await kvSet("admin_otp_challenge", {
            challengeId,
            email: matchedEmail,
            otpHash,
            expiresAt,
            sentAt: Date.now(),
            attempts: 0,
        } satisfies OtpChallengeRecord);

        const timeStr = nowIstLabel();
        const mailRes = await sendResendEmail({
            to: matchedEmail,
            subject: `[${otp}] BirthdayWisher Admin 2FA Verification Code`,
            text: [
                `Your BirthdayWisher.fun Admin 6-digit verification code is: ${otp}`,
                ``,
                `Valid for: 5 minutes (single-use)`,
                `Requested at: ${timeStr}`,
                `Device: ${deviceLabel} (${country})`,
                ``,
                `If you did not initiate this login, someone may know your password — rotate ADMIN_PASSWORD immediately.`,
            ].join("\n"),
            html: `
                <div style="font-family:system-ui,-apple-system,sans-serif;max-width:500px;margin:0 auto;padding:26px;border:1px solid #e5e7eb;border-radius:16px;background:#ffffff;color:#111827">
                    <div style="font-size:12px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:#7c3aed;margin-bottom:6px">
                        BirthdayWisher.fun • Owner 2FA
                    </div>
                    <h2 style="margin:0 0 10px;font-size:20px;color:#111827">Admin Login Verification Code</h2>
                    <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.5">
                        Enter this single-use 6-digit code within <b>5 minutes</b> to unlock the Admin Dashboard:
                    </p>
                    <div style="text-align:center;padding:18px 16px;margin:0 0 18px;border-radius:12px;background:#f5f3ff;border:2px dashed #8b5cf6;font-size:32px;font-weight:900;letter-spacing:8px;color:#4c1d95;font-family:ui-monospace,monospace">
                        ${otp}
                    </div>
                    <div style="font-size:12.5px;color:#6b7280;line-height:1.6;border-top:1px solid #f3f4f6;padding-top:12px">
                        <div><b>Account:</b> ${matchedEmail}</div>
                        <div><b>Time:</b> ${timeStr}</div>
                        <div><b>Device:</b> ${deviceLabel} · ${country}</div>
                    </div>
                </div>
            `,
        });

        if (!mailRes.ok) {
            await deleteKvKey("admin_otp_challenge");
            return NextResponse.json(
                { error: "Could not deliver 2FA email right now. Check RESEND_API_KEY / sender domain." },
                { status: 502, headers: NO_STORE },
            );
        }

        void appendSecurityLog({
            type: "otp_sent",
            detail: `6-digit OTP sent to ${matchedEmail}`,
            device: deviceLabel,
            country,
        });

        return NextResponse.json(
            {
                ok: true,
                step: "verify_otp",
                challengeId,
                maskedEmail: matchedEmail,
                expiresInSec: 300,
            },
            { headers: NO_STORE },
        );
    }

    /* ==================== STEP 2: VERIFY 6-DIGIT GMAIL OTP -> ISSUE DEVICE-BOUND SESSION ==================== */
    const challengeId = typeof body.challengeId === "string" ? body.challengeId.trim() : "";
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";

    if (!/^[a-f0-9]{32}$/.test(challengeId) || !/^\d{6}$/.test(otp)) {
        await recordAuthFailure("Malformed 2FA OTP submission");
        return NextResponse.json({ error: "Enter a valid 6-digit verification code." }, { status: 400, headers: NO_STORE });
    }

    const chRow = await kvGet<OtpChallengeRecord>("admin_otp_challenge");
    const ch = chRow?.v;

    if (!ch || !ch.challengeId || ch.expiresAt < Date.now() || ch.attempts >= OTP_MAX_ATTEMPTS) {
        await deleteKvKey("admin_otp_challenge");
        await recordAuthFailure("Expired or exhausted 2FA challenge");
        return NextResponse.json(
            { error: "Verification code expired. Please sign in again to request a fresh code." },
            { status: 401, headers: NO_STORE },
        );
    }

    const verifiedEmail = ch.email || ALLOWED_ADMIN_EMAIL;
    const idMatches =
        ch.challengeId.length === challengeId.length &&
        crypto.timingSafeEqual(Buffer.from(ch.challengeId, "utf8"), Buffer.from(challengeId, "utf8"));

    if (!idMatches || !verifyOtpHash(ch.otpHash, challengeId, otp, ipHash, verifiedEmail)) {
        const nextAttempts = (Number(ch.attempts) || 0) + 1;
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            await deleteKvKey("admin_otp_challenge");
        } else {
            await kvSet("admin_otp_challenge", { ...ch, attempts: nextAttempts });
        }
        await recordAuthFailure(`Wrong 2FA OTP (${nextAttempts}/${OTP_MAX_ATTEMPTS})`);
        const left = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
        return NextResponse.json(
            {
                error:
                    left > 0
                        ? `Wrong verification code (${left} attempt${left === 1 ? "" : "s"} left).`
                        : "Code invalidated after 3 wrong attempts. Please sign in again.",
                expired: left === 0,
            },
            { status: 401, headers: NO_STORE },
        );
    }

    // Success: burn single-use OTP immediately + clear IP failures + issue device-bound v2 cookie
    await Promise.all([
        deleteKvKey("admin_otp_challenge"),
        deleteKvKey(`login_fail_v2:${ipHash}`),
        appendSecurityLog({
            type: "login_ok",
            detail: `Verified 2FA sign-in (${verifiedEmail})`,
            device: deviceLabel,
            country,
        }),
    ]);

    const epoch = await getAdminSessionEpoch(true);
    const token = makeSessionToken(ua, epoch);

    // Non-blocking login audit notification to the owner Gmail used for this login
    const loginTime = nowIstLabel();
    void sendResendEmail({
        to: verifiedEmail,
        subject: `New Admin Login Verified — BirthdayWisher.fun (${country})`,
        text: `Admin dashboard unlocked via 2FA at ${loginTime} from ${deviceLabel} (${country}). If this wasn't you, open /admin and click "Revoke All Devices" immediately.`,
        html: `
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #d1fae5;border-radius:14px;background:#ecfdf5;color:#064e3b">
                <b style="display:block;font-size:15px;margin-bottom:6px">Admin 2FA Login Confirmed</b>
                <div style="font-size:13px;line-height:1.6">
                    <div><b>Account:</b> ${verifiedEmail}</div>
                    <div><b>Time:</b> ${loginTime}</div>
                    <div><b>Device:</b> ${deviceLabel} · ${country}</div>
                </div>
            </div>
        `,
    }).catch(() => {});

    const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
    res.cookies.set(sessionCookie(token));
    return res;
}

export async function DELETE(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE });
    }
    const { searchParams } = new URL(req.url);
    if (searchParams.get("all") === "1") {
        if (!(await isAdmin())) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
        }
        const nextEpoch = await bumpAdminSessionEpoch();
        await appendSecurityLog({
            type: "revoked_all",
            detail: `Revoked all active sessions (epoch -> #${nextEpoch})`,
            device: describeUserAgent(req.headers.get("user-agent")),
            country: (req.headers.get("x-vercel-ip-country") || "LOCAL").slice(0, 6),
        });
    }
    const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
    res.cookies.set(sessionCookie("", 0));
    return res;
}
