"use client";

import "@/app/dashboard/[id]/dashboard.css";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bunting } from "@/components/party/Decor";
import { PartyFooter } from "@/components/party/PartyFooter";
import { AdUnit } from "@/components/seo/AdUnit";
import { BLOCKS } from "@/blocks/registry";
import {
    CREATOR_WISHES_EVENT,
    getSavedCreatorWishes,
    removeSavedCreatorWish,
    type SavedCreatorWish,
} from "@/lib/creatorWishes";

interface LiveWishSnapshot {
    status: "loading" | "ready" | "expired";
    recipientName?: string;
    wishType?: "birthday" | "anniversary";
    viewCount?: number;
    openedAt?: string | null;
    keepUntil?: string | null;
    customSlug?: string | null;
    totalTimeSpent?: number;
    mostLovedSection?: string;
    reachedFinale?: boolean;
}

function fmtSecs(ms = 0): string {
    if (!ms || ms <= 0) return "0s";
    const s = Math.max(1, Math.round(ms / 1000));
    return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

function fmtBlock(key = ""): string {
    if (!key) return "";
    const b = (BLOCKS as Record<string, { label?: string; icon?: string } | undefined>)[key];
    return b?.label ? `${b.icon || "🎈"} ${b.label}` : key;
}

export default function MyWishesPage() {
    const [wishes, setWishes] = useState<SavedCreatorWish[]>([]);
    const [mounted, setMounted] = useState(false);
    const [live, setLive] = useState<Record<string, LiveWishSnapshot>>({});
    const [copiedId, setCopiedId] = useState("");
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    const syncLocal = useCallback(() => {
        const list = getSavedCreatorWishes();
        setWishes(list);
        return list;
    }, []);

    const fetchSnapshots = useCallback(async (list: SavedCreatorWish[]) => {
        const top = list.slice(0, 8);
        if (!top.length) return;
        setLive((prev) => {
            const next = { ...prev };
            for (const w of top) {
                if (!next[w.id]) next[w.id] = { status: "loading" };
            }
            return next;
        });

        await Promise.all(
            top.map(async (w) => {
                const token = window.localStorage.getItem(`creator_token_${w.id}`);
                if (!token) {
                    setLive((p) => ({ ...p, [w.id]: { status: "expired" } }));
                    return;
                }
                try {
                    const res = await fetch(`/api/analytics?wishId=${encodeURIComponent(w.id)}`, {
                        headers: { "x-creator-token": token },
                        cache: "no-store",
                    });
                    if (!res.ok) {
                        setLive((p) => ({ ...p, [w.id]: { status: "expired" } }));
                        return;
                    }
                    const d = await res.json();
                    setLive((p) => ({
                        ...p,
                        [w.id]: {
                            status: "ready",
                            recipientName: d.recipientName,
                            wishType: d.wishType,
                            viewCount: Number(d.viewCount || 0),
                            openedAt: d.openedAt || null,
                            keepUntil: d.keepUntil || null,
                            customSlug: d.customSlug || null,
                            totalTimeSpent: Number(d.totalTimeSpent || 0),
                            mostLovedSection: d.mostLovedSection || "",
                            reachedFinale: Boolean(d.reachedFinale),
                        },
                    }));
                } catch {
                    setLive((p) => ({ ...p, [w.id]: { status: "expired" } }));
                }
            }),
        );
    }, []);

    useEffect(() => {
        setMounted(true);
        const initial = syncLocal();
        void fetchSnapshots(initial);

        const onUpdate = () => {
            const updated = syncLocal();
            void fetchSnapshots(updated);
        };
        window.addEventListener(CREATOR_WISHES_EVENT, onUpdate);
        window.addEventListener("storage", onUpdate);
        const clockTimer = window.setInterval(() => setNowMs(Date.now()), 1000);
        return () => {
            window.removeEventListener(CREATOR_WISHES_EVENT, onUpdate);
            window.removeEventListener("storage", onUpdate);
            window.clearInterval(clockTimer);
        };
    }, [syncLocal, fetchSnapshots]);

    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.birthdaywisher.fun";

    return (
        <div className="party bw-page">
            <header className="bw-hero bw-page-hero">
                <Bunting />
                <div className="bw-container bw-page-hero-in">
                    <nav aria-label="Breadcrumb" className="bw-crumbs">
                        <Link href="/">Home</Link>
                        <span aria-hidden="true"> › </span>
                        <span aria-current="page">Track My Wishes</span>
                    </nav>
                    <span className="bw-eyebrow">📊 Live Reaction Tracker</span>
                    <h1>My Created Surprises 🎂</h1>
                    <p className="bw-sub">
                        Check if they opened your wish, how long they stayed, and which photo, game, or message they loved most — saved privately on this browser with zero login.
                    </p>
                </div>
            </header>

            <main className="db-main">
                <div className="bw-container">
                    {!mounted ? (
                        <div className="bw-card db-state-box">
                            <p style={{ margin: 0, fontWeight: 700, color: "var(--p-muted)" }}>Finding wishes created on this device…</p>
                        </div>
                    ) : wishes.length === 0 ? (
                        <div className="bw-card db-state-box">
                            <div style={{ fontSize: 44, marginBottom: 10 }} aria-hidden="true">🎁</div>
                            <h2 style={{ fontFamily: "var(--p-font-display)", fontSize: 26, margin: "0 0 8px" }}>
                                No wishes saved on this browser yet
                            </h2>
                            <p style={{ color: "var(--p-muted)", fontWeight: 600, maxWidth: 520, margin: "0 auto 20px", lineHeight: 1.55 }}>
                                Because BirthdayWisher needs no account or password, your secret Reaction Tracker key is stored automatically on the phone or laptop where you create a wish.
                            </p>
                            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                                <Link href="/create" className="bw-btn bw-btn-primary">
                                    🎂 Create a Birthday Wish
                                </Link>
                                <Link href="/anniversary" className="bw-btn bw-btn-ghost">
                                    💍 Create Anniversary Wish
                                </Link>
                            </div>
                        </div>
                    ) : (
                        <div style={{ display: "grid", gap: 16 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                                <span style={{ fontWeight: 800, fontSize: 14, color: "var(--p-muted)" }}>
                                    Found <b style={{ color: "var(--p-text)" }}>{wishes.length}</b> {wishes.length === 1 ? "surprise" : "surprises"} on this device
                                </span>
                                <div style={{ display: "flex", gap: 8 }}>
                                    <button
                                        type="button"
                                        className="bw-btn bw-btn-ghost bw-btn-sm"
                                        onClick={() => void fetchSnapshots(wishes)}
                                    >
                                        🔄 Refresh Live Status
                                    </button>
                                    <Link href="/create" className="bw-btn bw-btn-primary bw-btn-sm">
                                        ＋ New Surprise
                                    </Link>
                                </div>
                            </div>

                            {wishes.map((w) => {
                                const snap = live[w.id];
                                const rName = snap?.recipientName || w.recipientName || "Your Special Person";
                                const wType = snap?.wishType || w.wishType || "birthday";
                                const slug = snap?.customSlug || w.slug;
                                const shareLink = slug ? `${origin}/w/${slug}` : `${origin}/wish/${w.id}`;
                                const waText = `🎁 ${rName}, I made a surprise for you! Tap to open 👉 ${shareLink}`;
                                const inVault = Boolean(snap?.keepUntil && new Date(snap.keepUntil).getTime() > Date.now());
                                const isOpened = Boolean(snap?.openedAt || (snap?.viewCount && snap.viewCount > 0));
                                const isExpired = snap?.status === "expired";
                                const openedMs = snap?.openedAt ? Date.parse(snap.openedAt) : NaN;
                                const leftMs = Number.isFinite(openedMs) ? openedMs + 10 * 3600 * 1000 - nowMs : NaN;
                                let deleteCountdownLabel = "";
                                if (!inVault && !isExpired && Number.isFinite(leftMs)) {
                                    if (leftMs <= 0) {
                                        deleteCountdownLabel = "⚠️ Deleting any moment!";
                                    } else {
                                        const totSec = Math.floor(leftMs / 1000);
                                        const h = String(Math.floor(totSec / 3600)).padStart(2, "0");
                                        const m = String(Math.floor((totSec % 3600) / 60)).padStart(2, "0");
                                        const s = String(totSec % 60).padStart(2, "0");
                                        deleteCountdownLabel = `⏳ Auto-deletes in ${h}:${m}:${s}`;
                                    }
                                }

                                return (
                                    <article
                                        key={w.id}
                                        className="bw-card"
                                        style={{
                                            padding: "20px 22px",
                                            display: "grid",
                                            gap: 14,
                                            opacity: isExpired ? 0.72 : 1,
                                        }}
                                    >
                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                                            <div>
                                                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                                                    <span style={{ fontSize: 22 }} aria-hidden="true">
                                                        {wType === "anniversary" ? "💍" : "🎂"}
                                                    </span>
                                                    <h2 style={{ fontFamily: "var(--p-font-display)", fontSize: 21, fontWeight: 800, margin: 0 }}>
                                                        {rName}&apos;s {wType === "anniversary" ? "Anniversary" : "Birthday"} Surprise
                                                    </h2>
                                                </div>
                                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13, fontWeight: 700, color: "var(--p-muted)" }}>
                                                    <code>{shareLink.replace(/^https?:\/\//, "")}</code>
                                                    {w.createdAt && (
                                                        <span>
                                                            · Created{" "}
                                                            {new Date(w.createdAt).toLocaleDateString("en-IN", {
                                                                day: "numeric",
                                                                month: "short",
                                                            })}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                                {!snap || snap.status === "loading" ? (
                                                    <span className="db-link-pill" style={{ fontSize: 12.5 }}>Checking status…</span>
                                                ) : isExpired ? (
                                                    <span className="db-link-pill" style={{ fontSize: 12.5 }}>⏳ Expired / Auto-deleted</span>
                                                ) : isOpened ? (
                                                    <span
                                                        style={{
                                                            padding: "5px 12px",
                                                            borderRadius: 999,
                                                            background: "rgba(34, 197, 94, 0.15)",
                                                            color: "#16a34a",
                                                            fontWeight: 800,
                                                            fontSize: 12.5,
                                                        }}
                                                    >
                                                        🎉 Opened! · {snap.viewCount} {snap.viewCount === 1 ? "view" : "views"} · {fmtSecs(snap.totalTimeSpent)}
                                                    </span>
                                                ) : (
                                                    <span
                                                        style={{
                                                            padding: "5px 12px",
                                                            borderRadius: 999,
                                                            background: "rgba(245, 158, 11, 0.16)",
                                                            color: "#d97706",
                                                            fontWeight: 800,
                                                            fontSize: 12.5,
                                                        }}
                                                    >
                                                        🎁 Waiting for first open
                                                    </span>
                                                )}

                                                {inVault && (
                                                    <span
                                                        style={{
                                                            padding: "5px 11px",
                                                            borderRadius: 999,
                                                            background: "rgba(124, 92, 255, 0.15)",
                                                            color: "var(--p-grape)",
                                                            fontWeight: 800,
                                                            fontSize: 12,
                                                        }}
                                                    >
                                                        🛡️ Vault Saved
                                                    </span>
                                                )}

                                                {deleteCountdownLabel && (
                                                    <span
                                                        style={{
                                                            padding: "5px 11px",
                                                            borderRadius: 999,
                                                            background: "rgba(239, 68, 68, 0.14)",
                                                            border: "1px solid rgba(239, 68, 68, 0.32)",
                                                            color: "#dc2626",
                                                            fontWeight: 900,
                                                            fontSize: 12,
                                                            fontVariantNumeric: "tabular-nums",
                                                        }}
                                                    >
                                                        {deleteCountdownLabel}
                                                    </span>
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => removeSavedCreatorWish(w.id)}
                                                    title="Remove from this browser list"
                                                    aria-label="Remove wish from list"
                                                    style={{
                                                        border: "1px solid var(--p-line)",
                                                        background: "transparent",
                                                        color: "var(--p-muted)",
                                                        borderRadius: 999,
                                                        width: 28,
                                                        height: 28,
                                                        cursor: "pointer",
                                                        fontWeight: 800,
                                                    }}
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        </div>

                                        {snap?.status === "ready" && (snap.mostLovedSection || snap.reachedFinale) && (
                                            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 13, fontWeight: 700, color: "var(--p-muted)" }}>
                                                {snap.mostLovedSection && (
                                                    <span>
                                                        ❤️ Most loved slide: <b style={{ color: "var(--p-text)" }}>{fmtBlock(snap.mostLovedSection)}</b>
                                                    </span>
                                                )}
                                                {snap.reachedFinale && <span>🎆 Reached Grand Finale!</span>}
                                            </div>
                                        )}

                                        {!isExpired && (
                                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                                                <Link href={`/dashboard/${w.id}`} className="bw-btn bw-btn-primary bw-btn-sm">
                                                    📊 Open Live Reactions →
                                                </Link>
                                                {!inVault && (
                                                    <Link
                                                        href={`/dashboard/${w.id}#memory-vault`}
                                                        className="bw-btn bw-btn-ghost bw-btn-sm"
                                                        style={{
                                                            borderColor: "var(--p-pink)",
                                                            color: "var(--p-pink)",
                                                            fontWeight: 900,
                                                        }}
                                                    >
                                                        🔒 Save in Memory Vault
                                                    </Link>
                                                )}
                                                <a
                                                    href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="bw-btn bw-btn-primary bw-btn-sm"
                                                    style={{ background: "#25D366", boxShadow: "none" }}
                                                >
                                                    💬 Send on WhatsApp
                                                </a>
                                                <button
                                                    type="button"
                                                    className="bw-btn bw-btn-ghost bw-btn-sm"
                                                    onClick={async () => {
                                                        try {
                                                            await navigator.clipboard.writeText(shareLink);
                                                            setCopiedId(w.id);
                                                            setTimeout(() => setCopiedId(""), 1800);
                                                        } catch {
                                                            // ignore
                                                        }
                                                    }}
                                                >
                                                    {copiedId === w.id ? "✅ Link Copied!" : "📋 Copy Wish Link"}
                                                </button>
                                                <a
                                                    href={shareLink}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="bw-btn bw-btn-ghost bw-btn-sm"
                                                >
                                                    👀 Preview
                                                </a>
                                            </div>
                                        )}
                                    </article>
                                );
                            })}
                        </div>
                    )}

                    <AdUnit layout="in-article" />
                </div>
            </main>

            <PartyFooter />
        </div>
    );
}
