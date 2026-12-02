"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { optOutOfTracking } from "@/lib/track";
import { deleteWishAction, pingIndexNowAction, runCleanupAction, type ActionResult } from "@/app/admin/actions";

export function LoginForm({ configured }: { configured: boolean }) {
    const [step, setStep] = useState<"credentials" | "otp">("credentials");
    const [email, setEmail] = useState("");
    const [pw, setPw] = useState("");
    const [otp, setOtp] = useState("");
    const [challengeId, setChallengeId] = useState("");
    const [targetEmail, setTargetEmail] = useState("");
    const [ttlSec, setTtlSec] = useState(0);
    const [resendSec, setResendSec] = useState(0);
    const [err, setErr] = useState("");
    const [info, setInfo] = useState("");
    const [phase, setPhase] = useState<"idle" | "sending_otp" | "verifying_otp" | "opening">("idle");

    useEffect(() => {
        if (step !== "otp") return;
        const id = window.setInterval(() => {
            setTtlSec((s) => (s > 0 ? s - 1 : 0));
            setResendSec((s) => (s > 0 ? s - 1 : 0));
        }, 1000);
        return () => window.clearInterval(id);
    }, [step]);

    const requestOtp = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (phase !== "idle") return;
        setPhase("sending_otp");
        setErr("");
        setInfo("");
        try {
            const res = await fetch("/api/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    step: "request_otp",
                    email: email.trim(),
                    password: pw.trim(),
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Verification failed");
            setChallengeId(String(data.challengeId || ""));
            setTargetEmail(String(data.maskedEmail || email.trim().toLowerCase()));
            setTtlSec(Number(data.expiresInSec) || 300);
            setResendSec(25);
            setOtp("");
            setStep("otp");
            setInfo("6-digit verification code sent to owner Gmail.");
            setPhase("idle");
        } catch (e2) {
            setErr((e2 as Error).message);
            setPhase("idle");
        }
    };

    const verifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (phase !== "idle") return;
        setPhase("verifying_otp");
        setErr("");
        setInfo("");
        try {
            const res = await fetch("/api/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    step: "verify_otp",
                    challengeId,
                    otp: otp.trim(),
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (data.expired) {
                    setStep("credentials");
                    setChallengeId("");
                    setOtp("");
                }
                throw new Error(data.error || "Invalid verification code");
            }
            optOutOfTracking(); // the owner's own visits are not counted
            setPhase("opening");
            window.location.assign("/admin");
        } catch (e2) {
            setErr((e2 as Error).message);
            setPhase("idle");
        }
    };

    const busy = phase !== "idle";
    const fmtTimer = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

    return (
        <form className="adm-card adm-login" onSubmit={step === "credentials" ? requestOtp : verifyOtp}>
            <div style={{ fontSize: 40 }} aria-hidden="true">🛡️</div>
            <span className="adm-sec-badge">Owner Gmail + 2FA Locked</span>
            <h1>BirthdayWisher Admin</h1>
            {!configured && (
                <p className="adm-warn">
                    Admin 2FA is locked: set both <code>ADMIN_PASSWORD</code> (8+ chars) and <code>RESEND_API_KEY</code> in environment variables, then redeploy.
                </p>
            )}

            {step === "credentials" ? (
                <>
                    <p className="adm-login-meta">
                        Sign in with the authorized owner Gmail and password to receive a single-use 6-digit code.
                    </p>
                    <input
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        placeholder="Owner Gmail address"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        aria-label="Owner Gmail address"
                        autoFocus
                        disabled={busy || !configured}
                    />
                    <input
                        type="password"
                        autoComplete="current-password"
                        placeholder="Admin password"
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                        aria-label="Admin password"
                        disabled={busy || !configured}
                    />
                    {err && <p className="adm-err" role="alert">{err}</p>}
                    <button
                        type="submit"
                        className="adm-btn"
                        disabled={busy || !configured || !email.trim() || !pw.trim()}
                    >
                        {phase === "sending_otp" ? "Verifying & sending Gmail OTP…" : "Send 6-Digit Gmail Code"}
                    </button>
                </>
            ) : (
                <>
                    <p className="adm-login-meta">
                        Enter the 6-digit code sent to <b>{targetEmail}</b>{" "}
                        {ttlSec > 0 ? `(expires in ${fmtTimer(ttlSec)})` : "(code expired — request a new one)"}
                    </p>
                    <input
                        className="adm-otp-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        autoComplete="one-time-code"
                        placeholder="000000"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        aria-label="6-digit Gmail verification code"
                        autoFocus
                        disabled={busy}
                    />
                    {info && !err && <p className="adm-ok">{info}</p>}
                    {err && <p className="adm-err" role="alert">{err}</p>}
                    <button
                        type="submit"
                        className="adm-btn"
                        disabled={busy || otp.length !== 6 || ttlSec === 0}
                    >
                        {phase === "verifying_otp"
                            ? "Verifying 2FA code…"
                            : phase === "opening"
                              ? "Unlocking dashboard…"
                              : "Verify & Unlock Admin"}
                    </button>
                    <div className="adm-login-actions">
                        <button
                            type="button"
                            className="adm-btn ghost sm"
                            disabled={busy || resendSec > 0}
                            onClick={() => void requestOtp()}
                        >
                            {resendSec > 0 ? `Resend code (${resendSec}s)` : "Resend code"}
                        </button>
                        <button
                            type="button"
                            className="adm-btn ghost sm"
                            disabled={busy}
                            onClick={() => {
                                setStep("credentials");
                                setOtp("");
                                setErr("");
                                setInfo("");
                            }}
                        >
                            ← Back
                        </button>
                    </div>
                </>
            )}
        </form>
    );
}

export function RevokeAllButton() {
    const [busy, setBusy] = useState(false);
    return (
        <button
            type="button"
            className="adm-btn ghost"
            title="Immediately sign out of Admin on ALL browsers and devices"
            disabled={busy}
            onClick={async () => {
                if (!window.confirm("Sign out of Admin on ALL devices and browsers immediately?")) return;
                setBusy(true);
                await fetch("/api/admin/login?all=1", { method: "DELETE", credentials: "same-origin" });
                window.location.assign("/admin/login");
            }}
        >
            {busy ? "Revoking…" : "🔒 Revoke All"}
        </button>
    );
}

export function LogoutButton() {
    return (
        <button
            type="button"
            className="adm-btn ghost"
            onClick={async () => {
                await fetch("/api/admin/login", { method: "DELETE", credentials: "same-origin" });
                window.location.assign("/admin/login");
            }}
        >
            Log out
        </button>
    );
}

export function DeleteWishForm() {
    const [state, action, pending] = useActionState<ActionResult | null, FormData>(deleteWishAction, null);
    return (
        <form action={action} className="adm-form">
            <input name="key" placeholder="Wish link, id or custom slug" aria-label="Wish link, id or custom slug" />
            <input name="confirm" placeholder='Type DELETE' aria-label="Type DELETE to confirm" style={{ maxWidth: 140 }} />
            <button type="submit" className="adm-btn danger" disabled={pending}>{pending ? "Deleting…" : "Delete now"}</button>
            {state && <p className={state.ok ? "adm-ok" : "adm-err"}>{state.msg}</p>}
        </form>
    );
}

export function CleanupButton() {
    const [state, action, pending] = useActionState<ActionResult | null>(runCleanupAction, null);
    return (
        <form action={action} className="adm-form">
            <button type="submit" className="adm-btn ghost" disabled={pending}>{pending ? "Running…" : "Run cleanup now"}</button>
            {state && <p className={state.ok ? "adm-ok" : "adm-err"}>{state.msg}</p>}
        </form>
    );
}

export function IndexNowButton() {
    const [state, action, pending] = useActionState<ActionResult | null>(pingIndexNowAction, null);
    return (
        <form action={action} className="adm-form">
            <button type="submit" className="adm-btn" disabled={pending}>
                {pending ? "Submitting to IndexNow…" : "🚀 Ping AI & IndexNow (All Pages)"}
            </button>
            {state && <p className={state.ok ? "adm-ok" : "adm-err"}>{state.msg}</p>}
        </form>
    );
}

type Health = { url: string; status: number; ms: number; title: string; titleLen: number; descLen: number; canonical: string; canonicalOk: boolean; h1: number; ogImage: boolean; noindex: boolean; issues: string[] };

export function HealthCheck() {
    const [rows, setRows] = useState<Health[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const run = async () => {
        setBusy(true); setErr("");
        try {
            const res = await fetch("/api/admin/health");
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed");
            setRows(data.results);
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    };
    const bad = rows?.filter((r) => r.issues.length) ?? [];
    return (
        <div>
            <button type="button" className="adm-btn" onClick={run} disabled={busy}>{busy ? "Checking all sitemap pages…" : rows ? "Run again" : "Run site health check"}</button>
            {err && <p className="adm-err">{err}</p>}
            {rows && (
                <>
                    <p className="adm-sub" style={{ marginTop: 10 }}>{rows.length} pages checked · <b>{bad.length}</b> with issues · avg {Math.round(rows.reduce((s, r) => s + r.ms, 0) / Math.max(1, rows.length))} ms server response</p>
                    <div className="adm-table-wrap">
                        <table className="adm-table">
                            <thead><tr><th>Page</th><th>Status</th><th>Time</th><th>Title</th><th>Issues</th></tr></thead>
                            <tbody>
                                {[...rows].sort((a, b) => b.issues.length - a.issues.length).map((r) => (
                                    <tr key={r.url}>
                                        <td><a href={r.url} target="_blank" rel="noopener noreferrer">{new URL(r.url).pathname}</a></td>
                                        <td className={r.status === 200 ? "" : "bad"}>{r.status}</td>
                                        <td className={r.ms > 1500 ? "warn" : ""}>{r.ms} ms</td>
                                        <td title={r.title}>{r.titleLen} ch</td>
                                        <td>{r.issues.length ? r.issues.map((i) => <span key={i} className="adm-tag bad">{i}</span>) : <span className="adm-tag good">OK</span>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
}

export function AdminPeriodBar({
    tab,
    mode,
    daysParam,
    monthParam,
    startDay,
    endDay,
    todayIst,
    label,
    months,
}: {
    tab: string;
    mode: "today" | "yesterday" | "days" | "month" | "date" | "range";
    daysParam?: number;
    monthParam?: string;
    startDay: string;
    endDay: string;
    todayIst: string;
    label: string;
    months: Array<{ value: string; label: string }>;
}) {
    const router = useRouter();
    const [rangeOpen, setRangeOpen] = useState(mode === "range");
    const [fromVal, setFromVal] = useState(startDay);
    const [toVal, setToVal] = useState(endDay);

    const applyCustomRange = (e: React.FormEvent) => {
        e.preventDefault();
        if (!fromVal) return;
        const end = toVal || fromVal;
        if (fromVal === end) {
            router.push(`/admin?tab=${encodeURIComponent(tab)}&date=${encodeURIComponent(fromVal)}`);
        } else {
            router.push(
                `/admin?tab=${encodeURIComponent(tab)}&from=${encodeURIComponent(fromVal)}&to=${encodeURIComponent(end)}`,
            );
        }
    };

    return (
        <div className="adm-filter-bar" role="region" aria-label="Date and month filter">
            <div className="adm-range" role="group" aria-label="Quick presets">
                <Link href={`/admin?tab=${tab}&preset=today`} className={mode === "today" ? "on" : ""}>
                    Today
                </Link>
                <Link href={`/admin?tab=${tab}&preset=yesterday`} className={mode === "yesterday" ? "on" : ""}>
                    Yesterday
                </Link>
                {[7, 30, 90].map((d) => (
                    <Link
                        key={d}
                        href={`/admin?tab=${tab}&days=${d}`}
                        className={mode === "days" && daysParam === d ? "on" : ""}
                    >
                        {d}d
                    </Link>
                ))}
            </div>

            <label className={`adm-ctl ${mode === "month" ? "on" : ""}`} title="View a full calendar month">
                <span>Month</span>
                <select
                    aria-label="Select month"
                    value={mode === "month" && monthParam ? monthParam : ""}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (v) router.push(`/admin?tab=${encodeURIComponent(tab)}&month=${encodeURIComponent(v)}`);
                    }}
                >
                    <option value="">Choose…</option>
                    {months.map((m) => (
                        <option key={m.value} value={m.value}>
                            {m.label}
                        </option>
                    ))}
                </select>
            </label>

            <label className={`adm-ctl ${mode === "date" ? "on" : ""}`} title="View any single date (24h IST)">
                <span>Date</span>
                <input
                    type="date"
                    aria-label="Select exact date"
                    min="2026-11-01"
                    max={todayIst}
                    value={mode === "date" ? startDay : ""}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (v) router.push(`/admin?tab=${encodeURIComponent(tab)}&date=${encodeURIComponent(v)}`);
                    }}
                />
            </label>

            <button
                type="button"
                className={`adm-ctl adm-ctl-btn ${mode === "range" || rangeOpen ? "on" : ""}`}
                onClick={() => {
                    setFromVal(startDay);
                    setToVal(endDay);
                    setRangeOpen((prev) => !prev);
                }}
            >
                {mode === "range" ? label : "Custom Range"}
            </button>

            {rangeOpen && (
                <form className="adm-range-pop" onSubmit={applyCustomRange}>
                    <label>
                        From
                        <input
                            type="date"
                            min="2026-11-01"
                            max={todayIst}
                            value={fromVal}
                            onChange={(e) => {
                                const v = e.target.value;
                                setFromVal(v);
                                if (v && toVal && v > toVal) setToVal(v);
                            }}
                        />
                    </label>
                    <label>
                        To
                        <input
                            type="date"
                            min="2026-11-01"
                            max={todayIst}
                            value={toVal}
                            onChange={(e) => setToVal(e.target.value)}
                        />
                    </label>
                    <button type="submit" className="adm-btn sm">
                        Apply
                    </button>
                </form>
            )}
        </div>
    );
}
