import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/adminAuth";
import {
    backfillLedger,
    getBehaviorExplorer,
    getCuppyAdminStats,
    getDevices,
    getErrors,
    getFunnel,
    getLastAdminDbError,
    getLivePulseAndHealth,
    getOverview,
    getRecipient,
    getReviews,
    getStorageAdminStats,
    getTodayIstYmd,
    getTraffic,
    getVaultAdminStats,
    getVaultCommandCenterStats,
    getViralStats,
    getWishOps,
    getWizard,
    listAdminMonths,
    resolveAdminPeriod,
    type AdminPeriod,
} from "@/lib/adminStats";
import { buildInsights, stepLabel } from "@/lib/adminInsights";
import {
    AttentionWaterfall,
    Bars,
    Card,
    DonutChart,
    Funnel,
    GaugeMeter,
    JourneyFlow,
    Kpi,
    Table,
    fmt,
    pct,
} from "@/components/admin/charts";
import { HeatmapExplorer, InteractiveLineChart, SessionStoryExplorer } from "@/components/admin/BehaviorClient";
import { AdminPeriodBar, CleanupButton, DeleteWishForm, HealthCheck, IndexNowButton, LogoutButton, RevokeAllButton } from "@/components/admin/AdminClient";
import { CuppyEngineMonitor, CuppyPlayground, CuppySwitchboard } from "@/components/admin/CuppyAdminClient";
import {
    reconcilePendingVaultOrdersAction,
    toggleIndiaVaultAction,
    toggleInternationalVaultAction,
    toggleReviewAction,
    toggleVaultOrderModeAction,
} from "./actions";
import { BLOCKS } from "@/blocks/registry";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TABS = [
    { id: "overview", t: "📊 Overview" },
    { id: "vault", t: "💰 Memory Vault" },
    { id: "behavior", t: "🧭 Behavior & Live" },
    { id: "ai", t: "🧁 Cuppy AI" },
    { id: "storage", t: "💾 Storage" },
    { id: "funnel", t: "🔁 Funnel" },
    { id: "wizard", t: "🧙 Wizard" },
    { id: "recipients", t: "💌 Recipients" },
    { id: "traffic", t: "🔎 Traffic & SEO" },
    { id: "devices", t: "📱 Devices & speed" },
    { id: "errors", t: "🐞 Errors" },
    { id: "reviews", t: "💬 Reviews" },
    { id: "wishes", t: "🗂️ Wishes" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const RANGES = [7, 30, 90];

const blockName = (k: string) => (BLOCKS as Record<string, { label: string; icon: string }>)[k] ? `${(BLOCKS as Record<string, { label: string; icon: string }>)[k].icon} ${(BLOCKS as Record<string, { label: string }>)[k].label}` : k;
const secs = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const when = (iso: string) =>
    iso
        ? `${new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })} IST`
        : "—";
const VITAL: Record<string, { good: number; poor: number; unit: "ms" | "" }> = { LCP: { good: 2500, poor: 4000, unit: "ms" }, INP: { good: 200, poor: 500, unit: "ms" }, CLS: { good: 0.1, poor: 0.25, unit: "" }, FCP: { good: 1800, poor: 3000, unit: "ms" }, TTFB: { good: 800, poor: 1800, unit: "ms" } };

function AdminSkeleton() {
    return (
        <div className="adm-loading" role="status" aria-live="polite">
            <div className="adm-kpis">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="adm-card adm-skel" style={{ height: 92 }} />)}
            </div>
            <div className="adm-card adm-skel" style={{ height: 180 }} />
            <div className="adm-grid">
                <div className="adm-card adm-skel" style={{ height: 190 }} />
                <div className="adm-card adm-skel" style={{ height: 190 }} />
            </div>
        </div>
    );
}

export default async function AdminPage({
    searchParams,
}: {
    searchParams: Promise<{
        tab?: string;
        preset?: string;
        days?: string;
        month?: string;
        date?: string;
        from?: string;
        to?: string;
    }>;
}) {
    if (!(await isAdmin())) redirect("/admin/login");
    const sp = await searchParams;
    const tab: TabId = (TABS.find((t) => t.id === sp.tab)?.id ?? "overview") as TabId;
    const period = resolveAdminPeriod(sp);
    const months = listAdminMonths();
    const todayIst = getTodayIstYmd();
    const tabHref = (t: string) => `/admin?tab=${t}&${period.queryString}`;

    return (
        <main className="adm-wrap">
            <header className="adm-top">
                <Link href="/" className="adm-logo">
                    🎂 BirthdayWisher<b>.fun</b> <span>Admin</span>
                </Link>
                <span className="adm-period-pill" title={`${period.startDay} → ${period.endDay} (IST)`}>
                    📅 {period.label}
                </span>
                <AdminPeriodBar
                    tab={tab}
                    mode={period.mode}
                    daysParam={period.daysParam}
                    monthParam={period.monthParam}
                    startDay={period.startDay}
                    endDay={period.endDay}
                    todayIst={todayIst}
                    label={period.label}
                    months={months}
                />
                <RevokeAllButton />
                <LogoutButton />
            </header>
            <nav className="adm-tabs" aria-label="Sections">
                {TABS.map((t) => (
                    <Link key={t.id} href={tabHref(t.id)} className={t.id === tab ? "on" : ""}>
                        {t.t}
                    </Link>
                ))}
            </nav>
            <div className="adm-body">
                <Suspense key={`${tab}-${period.queryString}`} fallback={<AdminSkeleton />}>
                    {tab === "overview" && <OverviewTab period={period} />}
                    {tab === "vault" && <VaultTab period={period} />}
                    {tab === "behavior" && <BehaviorTab period={period} />}
                    {tab === "ai" && <CuppyAiTab period={period} />}
                    {tab === "storage" && <StorageTab period={period} />}
                    {tab === "funnel" && <FunnelTab period={period} />}
                    {tab === "wizard" && <WizardTab period={period} />}
                    {tab === "recipients" && <RecipientsTab period={period} />}
                    {tab === "traffic" && <TrafficTab period={period} />}
                    {tab === "devices" && <DevicesTab period={period} />}
                    {tab === "errors" && <ErrorsTab period={period} />}
                    {tab === "reviews" && <ReviewsTab />}
                    {tab === "wishes" && <WishesTab />}
                </Suspense>
            </div>
            <footer className="adm-foot">Privacy: no cookies for visitors, no IP addresses, no names or wish content are stored for analytics. Your own visits are excluded after you log in on this browser.</footer>
        </main>
    );
}

/* ---------------- 1. Overview + Live Pulse + Founder Gauges ---------------- */
async function OverviewTab({ period }: { period: AdminPeriod }) {
    void backfillLedger().catch((e) => console.error("[admin] backfill", e));
    const [overview, reviews, ops, vault, pulse, viral, dev] = await Promise.all([
        getOverview(period),
        getReviews(),
        getWishOps(true),
        getVaultAdminStats(period),
        getLivePulseAndHealth(),
        getViralStats(period),
        getDevices(period),
    ]);
    const o = overview;
    const neonRatio = pulse.neonQuota.usedMb / Math.max(1, pulse.neonQuota.limitMb);
    const cloudRatio = (ops.usage?.creditsUsedPct || 0) / 100;

    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}

            {/* 🏆 All-Time Milestone Ledger (Pinned at Top) */}
            <Card title="🏆 All-Time Milestone Ledger" sub={o.trackingSince ? `Wish stats tracked since ${when(o.trackingSince)}` : undefined} wide>
                <div className="adm-kpis adm-kpis-4">
                    <Kpi label="All-time wishes created" value={o.allTimeCreated} />
                    <Kpi label="All-time wishes opened" value={o.allTimeOpened} hint={o.allTimeCreated ? `${pct(o.allTimeOpened / o.allTimeCreated)} open rate` : undefined} />
                    <Kpi label="Active wishes right now" value={ops.active} />
                    <Kpi label="Site review score" value={reviews.total ? `${reviews.avg.toFixed(1)} / 5` : "—"} hint={`${fmt(reviews.total)} reviews`} />
                </div>
            </Card>

            {/* 🟢 Live Site Pulse Banner (Zero background polling — computed only on Admin load) */}
            <div className="adm-card adm-pulse-card">
                <div className="adm-pulse-head">
                    <div className="adm-pulse-title">
                        <span className="adm-live-dot" aria-hidden="true" />
                        <b>Live Site Pulse</b>
                        <small>Snapshot on page load · ₹0 background DB load</small>
                    </div>
                    <div className="adm-pulse-stats">
                        <span>
                            <b>{fmt(pulse.active15m)}</b> active (15m)
                        </span>
                        <span>
                            <b>{fmt(pulse.inWizard15m)}</b> in Wizard now
                        </span>
                        <span>
                            <b>{fmt(pulse.created1h)}</b> created (1h)
                        </span>
                        <span>
                            <b>{fmt(pulse.opened1h)}</b> opened (1h)
                        </span>
                        <Link href={`/admin?tab=behavior&${period.queryString}`} className="adm-btn sm ghost">
                            🧭 Open Behavior Replay →
                        </Link>
                    </div>
                </div>
                {pulse.feed.length > 0 && (
                    <div className="adm-feed-strip" aria-label="Recent anonymous site activity">
                        {pulse.feed.slice(0, 6).map((f, idx) => (
                            <span key={idx} className="adm-feed-chip">
                                {f.icon} {f.text} <small>· {f.country}</small>
                            </span>
                        ))}
                    </div>
                )}
            </div>

            {/* Top 6 KPIs with Mini Trend Sparklines */}
            <div className="adm-kpis">
                <Kpi
                    label="Wishes created"
                    value={o.created}
                    prev={o.createdPrev}
                    hint={period.prevHint}
                    sparkline={o.series.map((s) => s.created)}
                    sparkColor="#FF5C8A"
                />
                <Kpi
                    label="Opened by recipient"
                    value={pct(o.openRate)}
                    hint={`${fmt(o.opened)} of ${fmt(o.created)}`}
                    sparkline={o.series.map((s) => s.opened)}
                    sparkColor="#2ED8B6"
                />
                <Kpi
                    label="Visitors"
                    value={o.visitors}
                    prev={o.visitorsPrev}
                    hint={`${fmt(o.pageviews)} page views`}
                    sparkline={o.series.map((s) => s.visitors)}
                    sparkColor="#7C5CFF"
                />
                <Kpi
                    label="Visitor → wish"
                    value={o.visitors ? pct(o.created / o.visitors) : "—"}
                    hint="creator conversion"
                    sparkline={o.series.map((s) => (s.visitors > 0 ? Math.round((s.created / s.visitors) * 100) : 0))}
                    sparkColor="#FF9F43"
                />
                <Kpi
                    label="Viral per 100 opened"
                    value={viral.wishesOpened || viral.openSessions ? viral.per100Opened.toFixed(1) : "0.0"}
                    hint={`${fmt(viral.viralCreators)} wishes from ?ref=wish`}
                    sparkColor="#22C55E"
                />
                <Kpi label="Time until opened" value={o.medianOpenSecs ? secs(o.medianOpenSecs) : "—"} hint="median speed" />
            </div>

            {/* Interactive Hover & Series-Toggle Trend Chart */}
            <Card title={period.isSingleDay ? `📈 Hourly Trend (${period.label} · IST)` : `📈 Daily Trend (${period.label})`} wide>
                <InteractiveLineChart
                    labels={o.series.map((s) => s.day)}
                    series={[
                        { name: "Visitors", color: "#7C5CFF", values: o.series.map((s) => s.visitors) },
                        { name: "Wishes created", color: "#FF5C8A", values: o.series.map((s) => s.created) },
                        { name: "Wishes opened", color: "#2ED8B6", values: o.series.map((s) => s.opened) },
                    ]}
                />
            </Card>

            {/* Visual Founder Health & Free-Tier Quota Gauges */}
            <Card
                title="💾 Free-Tier Quota & Growth Health Gauges"
                sub="Instant visual check on Neon Postgres, Backblaze B2 + Cloudinary Dual-Cloud media quotas, Memory Vault spots, and Viral K-Factor."
                wide
            >
                <div className="adm-gauge-grid">
                    <GaugeMeter
                        title="Neon Postgres Storage"
                        valueLabel={`${pulse.neonQuota.usedMb.toFixed(1)} MB`}
                        subLabel={`of 1,024 MB Free Tier (${pct(neonRatio)}) · ~${fmt(pulse.neonQuota.estEvents)} events`}
                        ratio={neonRatio}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Backblaze B2 Primary"
                        valueLabel={ops.b2Usage?.configured ? `${ops.b2Usage.storageMb.toFixed(1)} MB` : "Standby"}
                        subLabel={
                            ops.b2Usage?.configured
                                ? `of 10,240 MB Free (${ops.b2Usage.usedPct.toFixed(1)}%) · ${fmt(ops.b2Usage.filesCount)} files · 0 video credits`
                                : "Add B2_* env vars on Vercel to activate"
                        }
                        ratio={ops.b2Usage?.configured ? Math.min(1, ops.b2Usage.storageMb / 10240) : 0}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Cloudinary Failover"
                        valueLabel={ops.usage ? `${ops.usage.creditsUsedPct.toFixed(1)}%` : "—"}
                        subLabel={
                            ops.usage
                                ? `${fmt(ops.usage.storageMb)} MB stored · ${fmt(ops.usage.bandwidthMb)} MB bandwidth`
                                : "Check Cloudinary API keys"
                        }
                        ratio={cloudRatio}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Memory Vault Profit"
                        valueLabel={
                            vault.livePaidTotal > 0
                                ? `₹${vault.liveNetProfitInr.toFixed(2)}`
                                : `${vault.claimed} early + ${vault.testPaidTotal} test`
                        }
                        subLabel={
                            vault.razorpayMode === "live"
                                ? `🟢 Bank Net Profit (Gross ₹${vault.liveInrRevenue.toFixed(0)} − ₹${vault.liveFeeInr.toFixed(2)} fee)`
                                : vault.razorpayMode === "test"
                                    ? `🧪 TEST Razorpay Active · ${fmt(vault.cardViews)} card views`
                                    : `⏸️ Free-Spot Fallback (${vault.spotsLeft} left)`
                        }
                        ratio={Math.min(1, (vault.livePaidTotal + vault.claimed) / Math.max(1, vault.totalSpots))}
                        tone="growth"
                    />
                    <GaugeMeter
                        title="Viral Loop K-Factor"
                        valueLabel={`${viral.per100Opened.toFixed(1)}%`}
                        subLabel={`${fmt(viral.makeOwnClicks)} Make-Own clicks → ${fmt(viral.viralCreators)} new wishes`}
                        ratio={Math.min(1, viral.kFactor * 4)}
                        tone="growth"
                    />
                </div>
            </Card>

            {/* Visual Donut Rings Row */}
            <div className="adm-grid">
                <Card title="🎂 Wish Occasion Split" sub={`Breakdown across ${period.label}`}>
                    <DonutChart items={o.types} centerLabel="Wishes" />
                </Card>
                <Card title="📱 Visitor Device Split" sub={`Devices across ${period.label}`}>
                    <DonutChart items={dev.device} centerLabel="Visitors" />
                </Card>
            </div>

            {/* Viral Loop & Top Viral Wishes + Security Audit Log */}
            <div className="adm-grid">
                <Card
                    title="🔁 Viral Loop & Top Shared Wishes"
                    sub="How recipients turn into new wish creators after opening a surprise."
                >
                    <ul className="adm-facts">
                        <li>
                            <span>Wishes opened ({period.label})</span>
                            <b>{fmt(Math.max(viral.wishesOpened, viral.openSessions))}</b>
                        </li>
                        <li>
                            <span>Reached Grand Finale</span>
                            <b>{fmt(viral.finaleSessions)}</b>
                        </li>
                        <li>
                            <span>Clicked &quot;Make Your Own&quot;</span>
                            <b>{fmt(viral.makeOwnClicks)}</b>
                        </li>
                        <li>
                            <span>Visitors from wishes → Created own</span>
                            <b>
                                {fmt(viral.viralVisitors)} → {fmt(viral.viralCreators)}
                            </b>
                        </li>
                    </ul>
                    {viral.topWishes.length > 0 && (
                        <Table
                            head={["Wish ID", "Style", "Views", "Make-Own", "Preview"]}
                            rows={viral.topWishes.slice(0, 5).map((w) => [
                                <code key="id">{w.wishId}</code>,
                                w.style,
                                fmt(w.views),
                                fmt(w.makeOwn),
                                w.stillActive ? (
                                    <a
                                        key="p"
                                        href={`/wish/${w.wishId}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="adm-btn sm ghost"
                                    >
                                        View
                                    </a>
                                ) : (
                                    <small key="e">Expired</small>
                                ),
                            ])}
                        />
                    )}
                </Card>

                <Card
                    title="🛡️ Admin 2FA Security Audit Log"
                    sub="Owner Gmail lock (akalloverservices@gmail.com) + 6-digit OTP + device-bound session."
                >
                    <ul className="adm-facts">
                        <li>
                            <span>Active Session Epoch</span>
                            <b>
                                #{pulse.security.epoch}
                                {pulse.security.revokedAt ? ` (last revoke: ${when(pulse.security.revokedAt)})` : ""}
                            </b>
                        </li>
                        <li>
                            <span>Recent 2FA Logins · Blocked Tries</span>
                            <b>
                                {fmt(pulse.security.loginsCount)} verified ·{" "}
                                <span className={pulse.security.blockedCount > 0 ? "warn" : ""}>
                                    {fmt(pulse.security.blockedCount)} blocked
                                </span>
                            </b>
                        </li>
                    </ul>
                    <Table
                        head={["When", "Event", "Device · Country"]}
                        rows={pulse.security.recent.map((ev, idx) => [
                            when(ev.at),
                            <span
                                key={idx}
                                className={`adm-tag ${
                                    ev.type === "login_ok"
                                        ? "good"
                                        : ev.type === "blocked_attempt"
                                          ? "bad"
                                          : "warn"
                                }`}
                            >
                                {ev.detail}
                            </span>,
                            `${ev.device} · ${ev.country}`,
                        ])}
                        empty="Security log starts recording on your next 2FA sign-in or blocked attempt."
                    />
                </Card>
            </div>

            <Card
                title={`🎬 Cuppy AI Rewarded Video Ads (${period.label}) — ${fmt(o.rewardAds.watched)} Full Ads Watched`}
                sub="Triggered only after 6 free Cuppy AI clicks: shows how many people saw the popup, tapped Watch Ad, and completed the full video ad."
                wide
            >
                <div className="adm-kpis adm-kpis-4">
                    <Kpi
                        label="👀 Popup Shown (7th Click)"
                        value={o.rewardAds.prompts}
                        hint={`${fmt(o.rewardAds.promptUsers)} unique creators`}
                    />
                    <Kpi
                        label="👆 Tapped Watch Ad"
                        value={o.rewardAds.taps}
                        hint={
                            o.rewardAds.prompts > 0
                                ? `${pct(Math.min(1, o.rewardAds.taps / o.rewardAds.prompts))} tap rate · ${fmt(o.rewardAds.tapUsers)} users`
                                : "waiting for first tap"
                        }
                    />
                    <Kpi
                        label="✅ Full Video Ad Watched"
                        value={o.rewardAds.watched}
                        hint={
                            o.rewardAds.taps > 0
                                ? `${pct(Math.min(1, o.rewardAds.watched / o.rewardAds.taps))} completed · ${fmt(o.rewardAds.watchedUsers)} users`
                                : "earned +5 AI rewrites"
                        }
                    />
                    <Kpi
                        label="📡 Ad Fill · Early Skips"
                        value={
                            o.rewardAds.watched + o.rewardAds.nofill > 0
                                ? pct(o.rewardAds.watched / (o.rewardAds.watched + o.rewardAds.nofill))
                                : "—"
                        }
                        hint={`${fmt(o.rewardAds.nofill)} no-fill · ${fmt(o.rewardAds.skips)} closed early`}
                    />
                </div>
            </Card>

            <Card
                title={`💰 Memory Vault Revenue & Razorpay Checkout (${
                    vault.razorpayMode === "live"
                        ? "🟢 LIVE MODE"
                        : vault.razorpayMode === "test"
                            ? "🧪 TEST MODE"
                            : "⏸️ FREE-GIFT STANDBY"
                }) — ${fmt(vault.livePaidTotal)} Live Paid · ${fmt(vault.claimed)} Early Free`}
                sub="Locked Pricing: India ₹49 (30d) / ₹149 (1y) · Global $2.49 (30d) / $4.99 (1y) · UK £1.99 (30d) / £3.99 (1y). Test-mode verifications are separated from live revenue."
                wide
            >
                <div className="adm-kpis adm-kpis-4" style={{ marginBottom: 14 }}>
                    <Kpi
                        label="✅ Asli Net Profit (Bank)"
                        value={`₹${vault.liveNetProfitInr.toFixed(2)}`}
                        hint={`Gross ₹${vault.liveInrRevenue.toFixed(2)} − ₹${vault.liveFeeInr.toFixed(2)} Razorpay fee & GST`}
                    />
                    <Kpi
                        label={`Net Profit (${period.label})`}
                        value={`₹${vault.periodNetProfitInr.toFixed(2)}`}
                        hint={`${fmt(vault.periodPaid)} paid · Gross ₹${vault.periodInrRevenue.toFixed(2)}`}
                    />
                    <Kpi
                        label={`Checkout Funnel (${period.label})`}
                        value={`${fmt(vault.cardViews)} → ${fmt(vault.checkoutOpens)} → ${fmt(vault.periodPaid)}`}
                        hint="Views → Modal Opened → Paid"
                    />
                    <Kpi
                        label="Gateway Status"
                        value={
                            vault.razorpayMode === "live"
                                ? "🟢 Live Keys"
                                : vault.razorpayMode === "test"
                                    ? "🧪 Test Keys"
                                    : "⏸️ Unset"
                        }
                        hint={`${fmt(vault.testPaidTotal)} test payments verified`}
                    />
                </div>
                <div style={{ marginBottom: 14 }}>
                    <Link href={`/admin?tab=vault&${period.queryString}`} className="adm-btn sm">
                        💰 Open Full Memory Vault &amp; Profit Command Center →
                    </Link>
                </div>

                <div className="adm-grid">
                    <ul className="adm-facts">
                        <li>
                            <span>🇮🇳 India Checkout (INR)</span>
                            <b>
                                {vault.razorpayMode === "live"
                                    ? "🟢 Live Razorpay Paid (₹49 / ₹149)"
                                    : vault.razorpayMode === "test"
                                        ? "🧪 Razorpay Test Paid (₹49 / ₹149)"
                                        : `⏸️ Free-Spot Fallback (${vault.spotsLeft}/${vault.totalSpots} left)`}
                            </b>
                        </li>
                        <li>
                            <span>🌍 International (USD / GBP)</span>
                            <b style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <span>
                                    {vault.internationalPaidEnabled && vault.razorpayMode !== "unconfigured"
                                        ? "💳 Paid Razorpay ($2.49/$4.99 · £1.99/£3.99)"
                                        : `🎁 Free Early Claim (${vault.spotsLeft}/${vault.totalSpots} spots left)`}
                                </span>
                                <form action={toggleInternationalVaultAction} style={{ display: "inline" }}>
                                    <input
                                        type="hidden"
                                        name="enable"
                                        value={vault.internationalPaidEnabled ? "0" : "1"}
                                    />
                                    <button type="submit" className="adm-btn sm ghost">
                                        {vault.internationalPaidEnabled
                                            ? "Switch to Free Claim"
                                            : "Switch to Paid Razorpay"}
                                    </button>
                                </form>
                            </b>
                        </li>
                        <li>
                            <span>Live Paid Orders (All-Time)</span>
                            <b>{fmt(vault.livePaidTotal)} orders</b>
                        </li>
                        <li>
                            <span>Early Free Supporters</span>
                            <b>
                                {vault.claimed} / {vault.totalSpots} free spots claimed (₹{vault.inrValue.toFixed(0)} · ${vault.usdValue.toFixed(2)} · £{vault.gbpValue.toFixed(2)})
                            </b>
                        </li>
                        <li>
                            <span>Test Mode Verifications</span>
                            <b>{fmt(vault.testPaidTotal)} simulated test checkouts</b>
                        </li>
                    </ul>
                    <div>
                        {vault.plans.length > 0 ? (
                            <>
                                <p style={{ margin: "0 0 6px", fontSize: 12, opacity: 0.7 }}>Vault Plan, Region &amp; Screen Split</p>
                                <Bars items={[...vault.plans, ...vault.regions, ...vault.who]} />
                            </>
                        ) : (
                            <p className="adm-empty">Waiting for Memory Vault orders.</p>
                        )}
                    </div>
                </div>

                {vault.recentOrders.length > 0 && (
                    <div style={{ marginTop: 18 }}>
                        <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
                            Razorpay Verified Orders (Latest {vault.recentOrders.length} — Live &amp; Test)
                        </p>
                        <Table
                            head={["Mode", "Order / Payment ID", "Wish ID", "Plan & Paid", "Method · Screen", "Paid At", "Saved Until", "Preview"]}
                            rows={vault.recentOrders.map((o2) => [
                                <span key="m" className={`adm-tag ${o2.isTest ? "warn" : "good"}`}>
                                    {o2.isTest ? "🧪 TEST" : "🟢 LIVE"}
                                </span>,
                                <span key="ord">
                                    <code>{o2.orderId}</code>
                                    {o2.paymentId ? <small style={{ display: "block", opacity: 0.7 }}>{o2.paymentId}</small> : null}
                                </span>,
                                <code key="w">{o2.wishId}</code>,
                                `${o2.plan === "1y" ? "1 Year" : "30 Days"} · ${
                                    o2.currency === "INR"
                                        ? `₹${o2.amount.toFixed(0)}`
                                        : o2.currency === "GBP"
                                            ? `£${o2.amount.toFixed(2)}`
                                            : `$${o2.amount.toFixed(2)}`
                                } (${o2.country || o2.region})`,
                                `${o2.method.toUpperCase()} · ${o2.who} (${o2.surface})`,
                                when(o2.paidAt),
                                when(o2.keepUntil),
                                o2.stillActive ? (
                                    <a key="p" href={`/wish/${o2.wishId}`} target="_blank" rel="noopener noreferrer" className="adm-btn sm ghost">
                                        Open (Read-Only)
                                    </a>
                                ) : (
                                    <span key="exp" style={{ opacity: 0.55 }}>Expired</span>
                                ),
                            ])}
                            empty="No Razorpay orders verified yet."
                        />
                    </div>
                )}

                {vault.recentClaims.length > 0 && (
                    <div style={{ marginTop: 18 }}>
                        <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 700, opacity: 0.75 }}>
                            Memory Vault Wishes Ledger (Latest {vault.recentClaims.length})
                        </p>
                        <Table
                            head={["Type", "Wish ID", "Plan & Price", "Who · Screen", "Unlocked At", "Saved Until", "Preview"]}
                            rows={vault.recentClaims.map((c) => [
                                <b key="sp">{c.isFreeSpot && c.spot ? `🎁 #${c.spot}` : "💳 PAID"}</b>,
                                <code key="id">{c.wishId}</code>,
                                `${c.plan === "1y" ? "1 Year" : "30 Days"} · ${c.currency === "INR" ? `₹${c.price}` : c.currency === "GBP" ? `£${c.price.toFixed(2)}` : `$${c.price.toFixed(2)}`} (${c.country || c.region})`,
                                `${c.who} · ${c.surface}`,
                                when(c.createdAt),
                                when(c.keepUntil),
                                c.stillActive ? (
                                    <a key="p" href={`/wish/${c.wishId}`} target="_blank" rel="noopener noreferrer" className="adm-btn sm ghost">
                                        Open (Read-Only)
                                    </a>
                                ) : (
                                    <span key="exp" style={{ opacity: 0.55 }}>Expired</span>
                                ),
                            ])}
                            empty="No claims yet"
                        />
                    </div>
                )}
            </Card>

            <Suspense fallback={<Card title="💡 Suggestions" sub="Analysing funnel, wizard, speed & SEO…" wide><p className="adm-empty">Loading recommendations…</p></Card>}>
                <InsightsCard period={period} overview={overview} reviews={reviews} devices={dev} ops={ops} />
            </Suspense>
        </>
    );
}

/* ---------------- 1B. Behavior & Live Visual Explorer ---------------- */
async function BehaviorTab({ period }: { period: AdminPeriod }) {
    const [beh, pulse] = await Promise.all([
        getBehaviorExplorer(period),
        getLivePulseAndHealth(),
    ]);

    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}

            <div className="adm-kpis">
                <Kpi label="Active now (15m)" value={pulse.active15m} hint={`${fmt(pulse.active1h)} in last 1h`} />
                <Kpi label="In Wizard now (15m)" value={pulse.inWizard15m} hint="building a wish" />
                <Kpi label="Opened Wizard" value={beh.journey.stages.openedWizard} hint={`in ${period.label}`} />
                <Kpi
                    label="Abandoned Wizard"
                    value={beh.journey.stages.abandonedWizard}
                    hint={
                        beh.journey.stages.openedWizard
                            ? `${pct(beh.journey.stages.abandonedWizard / beh.journey.stages.openedWizard)} left early`
                            : "none"
                    }
                    invert
                />
                <Kpi label="Created a Wish" value={beh.journey.stages.createdWish} hint="finished wizard" />
                <Kpi label="Shared on WA / Copy" value={beh.journey.stages.sharedWish} hint="sent link" />
            </div>

            <Card
                title={`🧭 Visual User Journey Flow (${period.label})`}
                sub="Follow how visitors arrive, which surface they land on first, and how far they progress through the Wizard."
                wide
            >
                <JourneyFlow
                    sources={beh.journey.sources}
                    surfaces={beh.journey.surfaces}
                    stages={beh.journey.stages}
                />
            </Card>

            <Card
                title={`👣 Session Story Explorer — Step-by-Step Visitor Replay (${period.label})`}
                sub="Click any anonymous visitor session on the left (especially ⚠️ Abandoned Wizard) to see every page, button, step, and exact second where they stopped — zero cookies or personal text stored."
                wide
            >
                <SessionStoryExplorer sessions={beh.sessions} />
            </Card>

            <Card
                title={`🔥 24×7 Peak-Hour Activity Heatmap (${period.label} · IST)`}
                sub="Switch between Wishes Created, Wishes Opened, and Visitors to spot your exact peak days and midnight birthday rush."
                wide
            >
                <HeatmapExplorer
                    visitors={beh.heatmap.visitors}
                    created={beh.heatmap.created}
                    opened={beh.heatmap.opened}
                />
            </Card>

            <Card
                title={`🎞️ Recipient Slide Attention & Drop-Off Waterfall (${period.label})`}
                sub="How long recipients stay on each surprise block and which slides cause people to close the wish early."
                wide
            >
                <AttentionWaterfall items={beh.waterfall} label={blockName} />
            </Card>
        </>
    );
}

async function InsightsCard({ period, overview, reviews, devices, ops }: {
    period: AdminPeriod;
    overview: Awaited<ReturnType<typeof getOverview>>;
    reviews: Awaited<ReturnType<typeof getReviews>>;
    devices: Awaited<ReturnType<typeof getDevices>>;
    ops: Awaited<ReturnType<typeof getWishOps>>;
}) {
    const [funnel, wizard, recipient, traffic, errors] = await Promise.all([
        getFunnel(period), getWizard(period), getRecipient(period), getTraffic(period), getErrors(period),
    ]);
    const insights = buildInsights({ overview, funnel, wizard, recipient, traffic, devices, errors, reviews, ops });
    return (
        <Card title="💡 Suggestions" sub="Automatic, based on your data. Fix the red ones first." wide>
            {insights.length ? (
                <ul className="adm-insights">
                    {insights.map((i, n) => (
                        <li key={n} className={i.level}>
                            <span className="lvl">{i.level === "high" ? "🔴 Important" : i.level === "medium" ? "🟠 Improve" : i.level === "good" ? "🟢 Good" : "🔵 Info"} · {i.area}</span>
                            <b>{i.title}</b>
                            <p>{i.detail}</p>
                            <p className="do">👉 {i.action}</p>
                        </li>
                    ))}
                </ul>
            ) : <p className="adm-empty">No suggestions yet. They appear once there is enough data.</p>}
        </Card>
    );
}

/* ---------------- 2. Funnel ---------------- */
async function FunnelTab({ period }: { period: AdminPeriod }) {
    const f = await getFunnel(period);
    const r = f.recipient;
    return (
        <>
            <Card title="Creator funnel" sub="Unique visitor sessions at each stage. The red line shows where most people give up." wide><Funnel steps={f.steps} /></Card>
            <div className="adm-grid">
                <Card title="Recipient side">
                    <ul className="adm-facts">
                        <li><span>Wishes created</span><b>{fmt(r.wishesCreated)}</b></li>
                        <li><span>Wishes opened (tracked)</span><b>{fmt(r.wishesOpened)}</b></li>
                        <li><span>Opening sessions</span><b>{fmt(r.opens)}</b></li>
                        <li><span>Reached the finale</span><b>{fmt(r.finales)} {r.opens ? <small>({pct(r.finales / r.opens)})</small> : null}</b></li>
                        <li><span>&quot;Make your own&quot; clicks</span><b>{fmt(r.makeOwn)}</b></li>
                    </ul>
                </Card>
                <Card title="Viral loop" sub="People who came from a wish's finale link (?ref=wish).">
                    <ul className="adm-facts">
                        <li><span>Visitors from wishes</span><b>{fmt(f.viral.visitors)}</b></li>
                        <li><span>…who created their own</span><b>{fmt(f.viral.created)}</b></li>
                        <li><span>New wishes per 100 opened</span><b>{r.opens ? ((f.viral.created / r.opens) * 100).toFixed(1) : "—"}</b></li>
                    </ul>
                </Card>
            </div>
        </>
    );
}

/* ---------------- 3. Wizard ---------------- */
async function WizardTab({ period }: { period: AdminPeriod }) {
    const w = await getWizard(period);
    const first = w.steps[0]?.n || 0;
    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}
            <div className="adm-kpis">
                <Kpi label="Wishes (ledger)" value={w.wishes} />
                <Kpi label="Time to create" value={w.medianSecs ? secs(w.medianSecs) : "—"} hint="median" />
                <Kpi label="Avg blocks per wish" value={w.avgBlocks ? w.avgBlocks.toFixed(1) : "—"} />
                <Kpi label="With photos" value={pct(w.pct.media)} />
                <Kpi label="With voice note" value={pct(w.pct.voice)} />
                <Kpi label="Custom link / scheduled" value={`${pct(w.pct.slug)} / ${pct(w.pct.unlock)}`} />
            </div>
            <Card title="Step drop-off (Wizard 2.0)" sub="Sessions that reached each step, in wizard order. Big drops = steps to simplify." wide>
                <Bars items={w.steps.map((s) => ({ key: s.key, n: s.n, extra: first ? <small> · {pct(s.n / first)}</small> : null }))} label={stepLabel} limit={30} />
            </Card>
            <div className="adm-grid">
                <Card title="Mode chosen"><Bars items={w.modes} /></Card>
                <Card title="Where wishes are made"><Bars items={w.source} /></Card>
                <Card title="Most used blocks"><Bars items={w.blocks} label={blockName} limit={20} /></Card>
                <Card title="Mini-games"><Bars items={w.games} label={blockName} empty="No games used yet" /></Card>
                <Card title="Presentation styles"><Bars items={w.style} /></Card>
                <Card title="Colour skins"><Bars items={w.theme} /></Card>
                <Card title="Wish language"><Bars items={w.lang} /></Card>
                <Card title="Create failures"><Bars items={w.fails} empty="No failures 🎉" color="#f43f5e" /></Card>
                <Card title="Upload failures"><Bars items={w.uploads} empty="No failures 🎉" color="#f43f5e" /></Card>
            </div>
        </>
    );
}

/* ---------------- 4. Recipients ---------------- */
async function RecipientsTab({ period }: { period: AdminPeriod }) {
    const r = await getRecipient(period);
    const exitMap = new Map(r.exits.map((e) => [e.key, e.n]));
    const wf = r.slides.slice(0, 14).map((s) => ({
        key: s.key,
        views: s.n,
        medSecs: Number((s.medMs / 1000).toFixed(1)),
        exits: exitMap.get(s.key) || 0,
    }));
    return (
        <div className="adm-grid">
            <Card title="🎞️ Recipient Slide Attention & Drop-Off Waterfall" sub="Visual dwell time + exit drop-off across Wizard 2.0 surprise slides." wide>
                <AttentionWaterfall items={wf} label={blockName} />
            </Card>
            <Card title="Slides: views & time spent" sub="Median seconds on each slide (Wizard 2.0 wishes)." wide>
                <Table head={["Slide", "Views", "Median time"]} rows={r.slides.map((s) => [blockName(s.key), fmt(s.n), ms(s.medMs)])} empty="No wish openings tracked yet" />
            </Card>
            <Card title="Where recipients stop" sub="Last slide seen by people who never reached the finale."><Bars items={r.exits} label={blockName} color="#f59e0b" empty="Nobody dropped off yet" /></Card>
            <Card title="Puzzles & quizzes" sub="Solved by the recipient vs auto-skipped after 60 s.">
                <Table head={["Gate", "Solved", "Auto-skipped"]} rows={r.gates.map((g) => [blockName(g.key), fmt(g.solved), <span key="a" className={g.auto > g.solved ? "warn" : ""}>{fmt(g.auto)}</span>])} empty="No gates tracked yet" />
            </Card>
            <Card title="By presentation style">
                <Table head={["Style", "Opened", "Finale reached"]} rows={r.byStyle.map((s) => [s.key, fmt(s.opens), s.opens ? pct(s.finales / s.opens) : "—"])} />
            </Card>
            <Card title="Blow the Candles: how"><Bars items={r.candles} empty="No candles played yet" /></Card>
            <Card title="Classic wishes (v1 viewer)" sub="Section views from wishes made with the classic wizard.">
                <Table head={["Section", "Views", "Avg time"]} rows={r.legacy.map((s) => [s.key, fmt(s.n), ms(s.ms)])} />
            </Card>
        </div>
    );
}

/* ---------------- 5. Traffic & SEO ---------------- */
async function TrafficTab({ period }: { period: AdminPeriod }) {
    const t = await getTraffic(period);
    const aiTotal = t.aiReferrers.reduce((s, x) => s + x.n, 0);
    return (
        <div className="adm-grid">
            <Card title="Traffic sources (Visual Mix)" sub="Unique sessions by channel.">
                <DonutChart items={t.sources} centerLabel="Sessions" />
            </Card>
            <Card title="🤖 AI Search Referrals" sub="Visitors arriving directly from ChatGPT, Perplexity, Gemini, Claude, or Copilot.">
                <ul className="adm-facts">
                    <li>
                        <span>Total AI-referred sessions ({period.label})</span>
                        <b>{fmt(aiTotal)}</b>
                    </li>
                </ul>
                <Bars items={t.aiReferrers} empty="No AI assistant clicks recorded in this period yet — click Ping AI & IndexNow below to keep crawlers fresh." />
            </Card>

            {/* 🎯 SEO Conversion Action Matrix */}
            <Card
                title="🟢 Best Converting Entry Pages"
                sub="Pages whose visitors actually go on to create a wish — double down on SEO/internal links to these."
            >
                <Table
                    head={["Entry Page", "Sessions", "Wishes", "Conv %"]}
                    rows={t.seoMatrix.topConverters.map((l) => [
                        l.key,
                        fmt(l.n),
                        fmt(l.conv),
                        <span key="c" className="adm-tag good">{pct(l.rate)}</span>,
                    ])}
                    empty="Waiting for converting sessions in this period"
                />
            </Card>
            <Card
                title="🟠 High Traffic, Low/Zero Wish Pages (Improve CTA)"
                sub="Pages getting visitors (3+ sessions) but <2.5% wish creation — make the Create button more prominent here."
            >
                <Table
                    head={["Entry Page", "Sessions", "Wishes", "Conv %"]}
                    rows={t.seoMatrix.needsCtaFix.map((l) => [
                        l.key,
                        fmt(l.n),
                        fmt(l.conv),
                        <span key="c" className="adm-tag warn">{pct(l.rate)}</span>,
                    ])}
                    empty="Every high-traffic landing page is converting above 2.5% 🎉"
                />
            </Card>

            <Card title="Top pages"><Table head={["Page", "Views", "Visitors"]} rows={t.pages.map((p) => [p.key, fmt(p.n), fmt(p.u)])} /></Card>
            <Card title="Create-button clicks" sub="Page → button text."><Bars items={t.ctas} limit={15} /></Card>
            <Card title="Landing pages → wishes" sub="First page of a session and how many of those sessions created a wish." wide>
                <Table head={["Landing page", "Sessions", "Created a wish", "Conversion"]} rows={t.landing.map((l) => [l.key, fmt(l.n), fmt(l.conv), l.n ? pct(l.conv / l.n) : "—"])} />
            </Card>
            <Card title="Game pages">
                <Table head={["Game", "Demo plays", "Links made"]} rows={t.games.map((g) => [blockName(g.key), fmt(g.plays), fmt(g.makes)])} empty="No game page activity yet" />
            </Card>
            <Card title="Blog performance" sub="Readers and how many clicked a Create button." wide>
                <Table head={["Post", "Views", "Readers", "Create clicks"]} rows={t.blog.map((b) => [b.key, fmt(b.n), fmt(b.u), fmt(b.clicks)])} empty="No blog visits tracked yet" />
            </Card>
            <Card
                title="🤖 AI Bots &amp; IndexNow Instant Ping"
                sub="Submits all public pages + /llms.txt + /llms-full.txt directly to IndexNow (Bing → ChatGPT Search, Microsoft Copilot, DuckDuckGo AI). Also auto-refreshes weekly."
                wide
            >
                <ul className="adm-facts" style={{ marginBottom: 12 }}>
                    <li><span>Last IndexNow ping</span><b>{t.lastIndexNow ? when(t.lastIndexNow.v?.at || t.lastIndexNow.updated_at) : "not sent yet"}</b></li>
                    <li><span>Last status</span><b>{t.lastIndexNow?.v?.msg || "Click below once live to notify Bing & AI search engines"}</b></li>
                    <li><span>AI reference endpoints</span><b><a href="/llms.txt" target="_blank" rel="noopener noreferrer">/llms.txt</a> · <a href="/llms-full.txt" target="_blank" rel="noopener noreferrer">/llms-full.txt</a></b></li>
                </ul>
                <IndexNowButton />
            </Card>
            <Card title="🩺 Site health check" sub="Checks every page in the sitemap: status, speed, title, description, canonical, H1, og:image, noindex." wide>
                <HealthCheck />
            </Card>
        </div>
    );
}

/* ---------------- 6. Devices & speed ---------------- */
async function DevicesTab({ period }: { period: AdminPeriod }) {
    const d = await getDevices(period);
    const metrics = ["LCP", "INP", "CLS", "FCP", "TTFB"];
    const devices = ["mobile", "desktop", "tablet"];
    const cell = (m: string, dev: string) => {
        const v = d.vitals.find((x) => x.metric === m && x.device === dev);
        if (!v) return "—";
        const th = VITAL[m];
        const cls = v.p75 <= th.good ? "good" : v.p75 <= th.poor ? "warn" : "bad";
        return <span className={`adm-tag ${cls}`}>{th.unit === "ms" ? ms(v.p75) : v.p75.toFixed(3)} <small>({v.n})</small></span>;
    };
    return (
        <div className="adm-grid">
            <Card title="Core Web Vitals (p75)" sub="Real visitors. Green = good for Google (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1)." wide>
                <Table head={["Metric", ...devices]} rows={metrics.map((m) => [m, ...devices.map((dev) => cell(m, dev))])} />
            </Card>
            <Card title="Devices"><DonutChart items={d.device} centerLabel="Visitors" /></Card>
            <Card title="Browsers"><DonutChart items={d.browser} centerLabel="Browsers" /></Card>
            <Card title="Slowest pages (LCP p75)"><Table head={["Page", "LCP p75", "Samples"]} rows={d.slowPages.map((p) => [p.key, <span key="v" className={p.p75 > 4000 ? "bad" : p.p75 > 2500 ? "warn" : ""}>{ms(p.p75)}</span>, fmt(p.n)])} empty="Needs at least 3 samples per page" /></Card>
            <Card title="Countries"><Bars items={d.country} /></Card>
        </div>
    );
}

/* ---------------- 7. Errors ---------------- */
async function ErrorsTab({ period }: { period: AdminPeriod }) {
    const e = await getErrors(period);
    return (
        <>
            <Card title="JavaScript errors in visitors' browsers" sub="Grouped by message. Fix the ones that hit the most visitors." wide>
                <Table head={["Error", "Where", "Times", "Visitors", "Page", "Browser", "Last seen"]} rows={e.js.map((x) => [<code key="m" className="adm-code">{x.msg}</code>, x.loc, fmt(x.n), fmt(x.users), x.path, x.browser, when(x.last)])} empty="No JavaScript errors 🎉" />
            </Card>
            <Card title="Failed requests" sub="Create-wish failures, API errors and upload failures." wide>
                <Table head={["Type", "Detail", "Status", "Times", "Last seen"]} rows={e.api.map((x) => [x.name, x.detail, x.status, fmt(x.n), when(x.last)])} empty="No failed requests 🎉" />
            </Card>
        </>
    );
}

/* ---------------- 8. Reviews ---------------- */
async function ReviewsTab() {
    const r = await getReviews();
    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}
            <div className="adm-kpis">
                <Kpi label="Reviews" value={r.total} />
                <Kpi label="Average rating" value={r.total ? `${r.avg.toFixed(1)} / 5` : "—"} />
                <Kpi label="Shown on site" value={r.shown} />
            </div>
            <div className="adm-grid">
                <Card title="Rating distribution"><Bars items={r.dist} max={Math.max(1, ...r.dist.map((d) => d.n))} color="#f59e0b" /></Card>
            </div>
            <Card title="All reviews" sub="Hide spam or abusive reviews from the homepage." wide>
                <Table head={["Date", "From", "Name", "Rating", "Message", "Status"]} rows={r.list.map((x) => [
                    when(x.created), x.source === "creator" ? "🎁 Creator" : x.source === "recipient" ? "🎂 Recipient" : "🌐 Website",
                    `${x.name} (${x.relationship})`, `${x.rating} / 5`, <span key="m" className="adm-msg">{x.message || "—"}</span>,
                    <form key="f" action={toggleReviewAction}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="show" value={x.approved ? "0" : "1"} />
                        <button type="submit" className={`adm-btn sm ${x.approved ? "ghost" : ""}`}>{x.approved ? "Hide" : "Show"}</button>
                    </form>,
                ])} empty="No reviews yet" />
            </Card>
        </>
    );
}

/* ---------------- 9. Wishes (privacy-safe) ---------------- */
async function WishesTab() {
    const w = await getWishOps();
    const lc = w.lastCleanup?.v;
    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}
            <div className="adm-kpis">
                <Kpi label="Active wishes" value={w.active} />
                <Kpi label="Not opened yet" value={w.unopened} />
                <Kpi label="Opened (self-destruct running)" value={w.opened} />
                <Kpi label="Deleting within ~2 h / 1 day" value={w.expiringSoon} />
                <Kpi label="Waiting for cleanup" value={w.waitingCleanup} hint={w.overdue ? `${w.overdue} overdue (cron missed!)` : "normal: cleanup runs daily"} />
                <Kpi label="Deleted so far" value={w.deletedTotal} />
            </div>
            <div className="adm-grid">
                <Card title="Cleanup & Dual-Cloud Auto-Saver" sub="Runs daily (/api/cleanup, 00:00 UTC): deletes expired wishes (>10 h opened or >7 d unopened) AND cleans abandoned wizard uploads in birthday_wishes/ older than 36 h across Backblaze B2 + Cloudinary.">
                    <ul className="adm-facts">
                        <li><span>Last run</span><b>{w.lastCleanup ? when(lc?.at || w.lastCleanup.updated_at) : "never recorded"}</b></li>
                        <li><span>Expired wishes deleted</span><b>{lc?.error ? <span className="bad">error</span> : fmt(lc?.deleted ?? 0)}</b></li>
                        <li><span>Orphan uploads cleaned</span><b>{lc?.orphanMedia !== undefined ? `${fmt(lc.orphanMedia)} (${lc.freedMb ?? 0} MB freed)` : "—"}</b></li>
                        <li><span>Oldest unopened wish</span><b>{w.oldestUnopened ? when(w.oldestUnopened) : "—"}</b></li>
                        <li><span>Saved in Memory Vault</span><b>{fmt(w.vaultSaved)}</b></li>
                        <li><span>Custom links in use</span><b>{fmt(w.slugs)}</b></li>
                    </ul>
                    <CleanupButton />
                </Card>
                <Card title="Backblaze B2 + Cloudinary Dual-Cloud" sub="Primary Backblaze B2 (10 GB free, 0 video transform cost) with automatic instant failover to Cloudinary.">
                    <ul className="adm-facts">
                        <li>
                            <span>Backblaze B2 (Primary)</span>
                            <b>
                                {w.b2Usage?.configured
                                    ? `✅ Active (${w.b2Usage.bucketName})`
                                    : "⚠️ Standby (add B2_* env vars)"}
                            </b>
                        </li>
                        {w.b2Usage?.configured && (
                            <>
                                <li>
                                    <span>B2 Storage used</span>
                                    <b>{w.b2Usage.storageMb.toFixed(1)} / {fmt(w.b2Usage.freeLimitMb)} MB ({w.b2Usage.usedPct.toFixed(1)}%)</b>
                                </li>
                                <li><span>B2 Active files</span><b>{fmt(w.b2Usage.filesCount)}</b></li>
                                <li><span>B2 Video/Voice credit cost</span><b>0 credits (₹0)</b></li>
                            </>
                        )}
                        {w.usage ? (
                            <>
                                <li><span>Cloudinary Failover Plan</span><b>{w.usage.plan || "Free"}</b></li>
                                <li><span>Cloudinary Credits used</span><b className={w.usage.creditsUsedPct >= 80 ? "bad" : ""}>{w.usage.creditsUsedPct.toFixed(1)}%</b></li>
                                <li><span>Cloudinary Storage · Bandwidth</span><b>{fmt(w.usage.storageMb)} MB · {fmt(w.usage.bandwidthMb)} MB</b></li>
                            </>
                        ) : (
                            <li><span>Cloudinary Failover</span><b>Check Cloudinary keys</b></li>
                        )}
                        <li><span>Media files in active wishes</span><b>{fmt(w.activeMedia)}</b></li>
                    </ul>
                </Card>
            </div>
            <Card
                title="Active wish links (Admin Read-Only Preview)"
                sub="Opening any link while logged in as Admin will NOT start the 10-hour timer, will NOT bump views, and automatically bypasses countdown/gate locks (visitors still see their lock)."
                wide
            >
                <Table
                    head={["ID / Custom link", "Status", "Style", "Created", "Opened", "Views", "Preview"]}
                    rows={w.recent.map((r) => [
                        <span key="id">
                            <code>{r.id}</code>
                            {r.slug ? <small> · /w/{r.slug}</small> : null}
                        </span>,
                        <span key="st" style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span className={`adm-tag ${r.opened ? "good" : "warn"}`}>{r.opened ? "Opened" : "Unopened"}</span>
                            {r.keepUntil ? (
                                <span className="adm-tag good" title={`Memory Vault until ${when(r.keepUntil)}`}>
                                    🛡️ Vault {r.vaultSpot ? `#${r.vaultSpot} · ` : ""}{r.vaultPlan === "1y" ? "1y" : "30d"} (until {when(r.keepUntil)})
                                </span>
                            ) : null}
                            {r.lockedUntil ? <span className="adm-tag warn" title={`Locked until ${when(r.lockedUntil)}`}>⏳ Locked ({when(r.lockedUntil)})</span> : null}
                        </span>,
                        r.style,
                        when(r.created),
                        r.opened ? when(r.opened) : "—",
                        fmt(r.views),
                        <a key="p" href={`/wish/${r.id}`} target="_blank" rel="noopener noreferrer" className="adm-btn sm ghost">
                            Open (Read-Only)
                        </a>,
                    ])}
                    empty="No active wishes right now"
                />
            </Card>
            <Card title="Delete a wish now" sub="For privacy or DMCA requests. Deletes the wish and its photos / voice notes immediately. Wish content is never shown here." wide>
                <DeleteWishForm />
            </Card>
        </>
    );
}

/* ---------------- 10. Cuppy AI Command Center ---------------- */
const MOOD_LABEL: Record<string, string> = {
    mild: "😇 Sweet",
    medium: "😏 Witty",
    brutal: "💀 No-Filter",
};

const TONE_LABEL: Record<string, string> = {
    auto: "🪄 Custom Write (Auto)",
    romantic: "❤️ Romantic",
    heartfelt: "🥹 Heartfelt",
    sweet: "🥰 Sweet & Warm",
    funny: "😂 Friendly Roast",
    hype: "🎉 Party Hype",
    unfiltered: "🔥 Unfiltered Dost",
    flirty: "🌶️ Spicy Flirty",
    raw3am: "🌙 3 AM Raw",
    hinglish: "🗣️ Hinglish",
    hindi: "🙏 Pure Hindi",
    polish: "🪄 Polish Draft",
};

const TASK_LABEL: Record<string, string> = {
    message: "💌 Main Message",
    autobuild: "⚡ 1-Line Auto-Build",
    memory: "📖 Memory",
    quirks: "💗 Quirks Bubbles",
    quiz: "🧠 Quiz Q&A",
    award: "🏆 Award Title",
    promise: "🤞 Scratch Promise",
    gratitude: "🙏 Gratitude",
    whatsapp: "💬 WhatsApp Teaser",
    chat: "🧁 Top Mascot Ask AI",
};

async function CuppyAiTab({ period }: { period: AdminPeriod }) {
    const c = await getCuppyAdminStats(period);
    const k = c.kpis;
    const tq = c.todayQuota;
    const quotaPct = Math.min(100, (tq.totalToday / tq.combinedDailyLimit) * 100);
    const moodTotal = Math.max(1, c.moods.reduce((s, m) => s + m.n, 0));
    const liftTxt =
        c.conversion.aiSessions > 0
            ? `${pct(c.conversion.aiRate)} vs ${pct(c.conversion.nonAiRate)}`
            : "Waiting for sessions";

    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}

            {/* 1. Top 6 Main KPIs */}
            <div className="adm-kpis">
                <Kpi label="Total AI generations" value={k.gens} prev={k.gensPrev} hint={period.prevHint} />
                <Kpi label="Suggestions applied" value={k.gens ? pct(k.pickRate) : "—"} hint={`${fmt(k.picks)} picked into wishes`} />
                <Kpi label="Groq vs Gemini (Today IST)" value={`${fmt(tq.groqToday)} · ${fmt(tq.geminiToday)}`} hint={`${fmt(tq.totalToday)} total live calls today`} />
                <Kpi label="Conversion (AI vs No AI)" value={liftTxt} hint={`${fmt(c.conversion.aiCreated)}/${fmt(c.conversion.aiSessions)} AI sessions`} />
                <Kpi label="Median AI speed" value={k.p50Ms ? ms(k.p50Ms) : "—"} hint={k.p75Ms ? `p75: ${ms(k.p75Ms)}` : "real user calls"} />
                <Kpi label="Cache hits · DB cost" value={`${fmt(k.cached)} · ₹0`} hint="0 DB queries on /api/cuppy" />
            </div>

            {/* 1B. Live API Provider & Exact Model Telemetry Breakdown */}
            <Card
                title={`🔌 Live API Provider & Exact Model Usage (${period.label} + Today IST)`}
                sub={`Active Routing Mode: ${
                    c.config.primaryEngine === "gemini"
                        ? "Google Gemini First"
                        : c.config.primaryEngine === "groq"
                            ? "Groq Cloud First (GPT-OSS 120B → Qwen 27B)"
                            : "Smart Split Auto — Groq openai/gpt-oss-120b (Message, Memory, Ask AI, AutoBuild) + Google gemini-3.5-flash-lite (Quirks, Award, Quiz, Promise, WhatsApp)"
                }`}
                wide
            >
                <Table
                    head={[
                        "API Provider",
                        "Exact Model ID",
                        "Assigned Routing Role",
                        "Today (IST)",
                        `Calls (${period.label})`,
                        "Median Speed",
                        "Failover Saves",
                        "Last Used (IST)",
                    ]}
                    rows={c.modelStats.map((m) => {
                        const provColor =
                            m.apiProvider === "Groq Cloud API"
                                ? "#7C5CFF"
                                : m.apiProvider === "Google Gemini API"
                                    ? "#0284c7"
                                    : "#10b981";
                        const share = k.gens > 0 ? ` (${pct(Math.min(1, m.periodCalls / k.gens))})` : "";
                        return [
                            <span
                                key="p"
                                style={{
                                    display: "inline-block",
                                    padding: "3px 9px",
                                    borderRadius: 999,
                                    fontSize: 11.5,
                                    fontWeight: 800,
                                    background: `${provColor}18`,
                                    color: provColor,
                                    border: `1px solid ${provColor}44`,
                                    whiteSpace: "nowrap",
                                }}
                            >
                                {m.apiProvider}
                            </span>,
                            <code key="m" style={{ fontWeight: 800 }}>{m.modelName}</code>,
                            <span key="r" style={{ fontSize: 12, opacity: 0.85 }}>{m.roleHint}</span>,
                            <b key="t">{fmt(m.todayCalls)}</b>,
                            <span key="c"><b>{fmt(m.periodCalls)}</b>{share}</span>,
                            m.medianMs ? ms(m.medianMs) : "0 ms",
                            fmt(m.failoverCalls),
                            when(m.lastUsedIso),
                        ];
                    })}
                    empty="No Cuppy AI model calls recorded yet in this period."
                />
            </Card>

            {/* 1C. Chronological Live API Call Log ("Konsi API, Konsa Model, Kis Step Par & Kab") */}
            <Card
                title="🕒 Recent Cuppy AI API Calls Log (Last 35 Live Requests — Exact Time, API & Model)"
                sub="Every live Cuppy AI generation with exact IST timestamp, cloud API provider, model ID, wizard step, mood, and latency (zero private wish text stored)."
                wide
            >
                <Table
                    head={["Exact Time (IST)", "API Provider", "Model Used", "Feature / Step", "Tone · Mood", "Latency & Route"]}
                    rows={c.recentCalls.map((rc) => {
                        const provColor =
                            rc.apiProvider === "Groq Cloud API"
                                ? "#7C5CFF"
                                : rc.apiProvider === "Google Gemini API"
                                    ? "#0284c7"
                                    : "#10b981";
                        const diffSec = rc.ts ? Math.max(0, Math.round((Date.now() - new Date(rc.ts).getTime()) / 1000)) : 0;
                        const ago =
                            diffSec < 60
                                ? `${diffSec}s ago`
                                : diffSec < 3600
                                    ? `${Math.floor(diffSec / 60)}m ago`
                                    : diffSec < 86400
                                        ? `${Math.floor(diffSec / 3600)}h ago`
                                        : `${Math.floor(diffSec / 86400)}d ago`;
                        const routeBadge = rc.cached
                            ? "⚡ RAM Cache"
                            : rc.failover
                                ? "🛡️ Failover Rescue"
                                : "✓ Primary";
                        return [
                            <span key="ts" style={{ whiteSpace: "nowrap" }}>
                                <b>{when(rc.ts)}</b>{" "}
                                <small style={{ opacity: 0.7 }}>({ago})</small>
                            </span>,
                            <span
                                key="pv"
                                style={{
                                    display: "inline-block",
                                    padding: "2px 8px",
                                    borderRadius: 999,
                                    fontSize: 11,
                                    fontWeight: 800,
                                    background: `${provColor}18`,
                                    color: provColor,
                                    border: `1px solid ${provColor}44`,
                                    whiteSpace: "nowrap",
                                }}
                            >
                                {rc.apiProvider}
                            </span>,
                            <code key="md" style={{ fontWeight: 800 }}>{rc.modelName}</code>,
                            TASK_LABEL[rc.task] || rc.task,
                            <code key="tn">{`${rc.tone} · ${rc.spice}`}</code>,
                            <span key="ms" style={{ whiteSpace: "nowrap" }}>
                                <b>{rc.cached ? "0 ms" : ms(rc.ms)}</b> · <small>{routeBadge}</small>
                            </span>,
                        ];
                    })}
                    empty="No recent Cuppy AI calls logged yet."
                />
            </Card>

            {/* 🎬 Dedicated Rewarded Video Ad Funnel Card */}
            <Card
                title={`🎬 Rewarded Video Ad Funnel (${period.label}) — ${fmt(k.rewardWatches)} Tapped · ${fmt(k.rewardGranted)} Full Ads Watched`}
                sub={`GAM Unit: ${c.config.rewardedAdUnit || "/23404638416/cuppy_rewarded"} · Shows exact user progression from seeing the 7th-click popup → tapping Watch Ad → finishing the video timer.`}
                wide
            >
                <div className="adm-kpis" style={{ marginBottom: 14 }}>
                    <Kpi
                        label="👀 Popup Shown"
                        value={k.rewardPrompts}
                        hint={`${fmt(k.rewardPromptUsers)} creators hit limit`}
                    />
                    <Kpi
                        label="👆 Tapped Watch Ad"
                        value={k.rewardWatches}
                        hint={
                            k.rewardPrompts > 0
                                ? `${pct(Math.min(1, k.rewardWatches / k.rewardPrompts))} tap rate (${fmt(k.rewardWatchUsers)} users)`
                                : "waiting for taps"
                        }
                    />
                    <Kpi
                        label="✅ Full Ad Watched"
                        value={k.rewardGranted}
                        hint={
                            k.rewardWatches > 0
                                ? `${pct(Math.min(1, k.rewardGranted / k.rewardWatches))} finished (${fmt(k.rewardGrantedUsers)} users)`
                                : "reward granted"
                        }
                    />
                    <Kpi
                        label="📡 Google Ad Fill %"
                        value={
                            k.rewardGranted + k.rewardNofill > 0
                                ? pct(k.rewardGranted / (k.rewardGranted + k.rewardNofill))
                                : "—"
                        }
                        hint={`${fmt(k.rewardNofill)} no-fill fallbacks`}
                    />
                    <Kpi
                        label="⏭️ Closed Early"
                        value={k.rewardSkips}
                        hint="closed before timer"
                    />
                    <Kpi
                        label="🧁 Bonus AI Unlocked"
                        value={(k.rewardGranted + k.rewardNofill) * (c.config.rewardedBonusClicks ?? 5)}
                        hint={`+${c.config.rewardedBonusClicks ?? 5} rewrites each`}
                    />
                </div>
                {k.rewardPrompts > 0 && (
                    <Funnel
                        steps={[
                            { key: `Saw "+${c.config.rewardedBonusClicks ?? 5} Cuppy AI" Popup (after ${c.config.freeClicksLimit ?? 6} free clicks)`, n: k.rewardPrompts },
                            { key: 'Tapped "🎬 Watch 1 Short Ad" Button', n: k.rewardWatches },
                            { key: "Watched Full Video Ad (Reward Granted)", n: k.rewardGranted },
                        ]}
                    />
                )}
            </Card>

            {/* 3. Daily Free-Tier Quota Meter (IST Today) */}
            <Card
                title={`🚨 Today's Free-Tier Quota Meter (IST) — ${fmt(tq.totalToday)} / ~${fmt(tq.combinedDailyLimit)} Combined Free Daily Calls (${quotaPct.toFixed(1)}% used)`}
                sub={
                    quotaPct >= 80
                        ? "⚠️ High viral traffic today! Dual-engine failover (Google Gemini ↔ Groq Open-Source) is actively protecting uptime."
                        : "Healthy headroom across Google AI Studio + Groq Cloud free tiers. Resets daily at midnight."
                }
                wide
            >
                <div style={{ marginBottom: 12 }}>
                    <div style={{ height: 11, borderRadius: 999, background: "rgba(124,92,255,0.12)", overflow: "hidden" }}>
                        <div
                            style={{
                                width: `${Math.max(quotaPct > 0 ? 2 : 0, quotaPct)}%`,
                                height: "100%",
                                borderRadius: 999,
                                background: quotaPct >= 80 ? "#e11d48" : "linear-gradient(90deg, #2ED8B6, #7C5CFF, #FF5C8A)",
                            }}
                        />
                    </div>
                </div>
                <ul className="adm-facts" style={{ marginBottom: 0 }}>
                    <li><span>Google Gemini calls today (IST)</span><b>{fmt(tq.geminiToday)}</b></li>
                    <li><span>Groq Open-Source calls today (IST)</span><b>{fmt(tq.groqToday)}</b></li>
                    <li><span>Engine 1 → Engine 2 auto-failover saves</span><b>{fmt(tq.failoversToday)} today · {fmt(k.failovers)} ({period.label})</b></li>
                    <li><span>429 burst blocks ({period.label})</span><b>{fmt(k.rateLimited)}</b></li>
                    <li>
                        <span>🎬 Rewarded Video Gate ({period.label})</span>
                        <b>
                            {fmt(k.rewardPrompts)} prompts → {fmt(k.rewardWatches)} clicked Watch → {fmt(k.rewardGranted)} completed ads
                            {k.rewardNofill > 0 ? ` (${fmt(k.rewardNofill)} no-fill fallbacks)` : ""}
                        </b>
                    </li>
                </ul>
            </Card>

            {/* Control Switchboard */}
            <Card
                title="🎛️ Live AI Control Switchboard & Cozy Pause Message"
                sub="Control Cuppy AI live without redeploying (cached 5 min in server RAM so user requests add 0 Neon DB load)."
                wide
            >
                <CuppySwitchboard initial={c.config} />
            </Card>

            {/* 2. Live 5-Engine Ping + Playground */}
            <div className="adm-grid">
                <Card
                    title="🩺 Live Dual-Engine Status & Free Quota Ping"
                    sub="Verify keys (never exposed) and ping all 5 cloud/open-source models for live speed & Groq remaining quota headers."
                    wide
                >
                    <CuppyEngineMonitor geminiReady={c.envStatus.geminiReady} groqReady={c.envStatus.groqReady} />
                </Card>

                <Card
                    title="🧪 Admin AI Live Playground & Model Comparator"
                    sub="Test and compare Gemini 3.5, Qwen 3.8 27B, and GPT-OSS 120B side-by-side across any mood or task."
                    wide
                >
                    <CuppyPlayground />
                </Card>
            </div>

            {/* 3. Daily / Hourly Trend Graph */}
            <Card title={period.isSingleDay ? `📈 Hourly Cuppy AI Trend (${period.label} · IST)` : `📈 Daily Cuppy AI Trend (${period.label})`} wide>
                <InteractiveLineChart
                    labels={c.series.map((s) => s.day)}
                    series={[
                        { name: "AI Generations", color: "#7C5CFF", values: c.series.map((s) => s.gens) },
                        { name: "Applied to Wish", color: "#FF5C8A", values: c.series.map((s) => s.picks) },
                        { name: "1-Line Auto-Builds", color: "#2ED8B6", values: c.series.map((s) => s.autobuilds) },
                    ]}
                />
            </Card>

            {/* 4. Mood, Tones, Steps & Engines */}
            <div className="adm-grid">
                <Card title="Mood filter split (😇 Sweet · 😏 Witty · 💀 No-Filter)">
                    <Bars
                        items={c.moods.map((m) => ({
                            key: m.key,
                            n: m.n,
                            extra: <small> · {pct(m.n / moodTotal)}</small>,
                        }))}
                        label={(k2) => MOOD_LABEL[k2] || k2}
                        empty="No mood clicks tracked yet"
                    />
                </Card>

                <Card title="Top tones ranking">
                    <Bars
                        items={c.tones}
                        label={(k2) => TONE_LABEL[k2] || k2}
                        empty="No tone clicks tracked yet"
                    />
                </Card>

                <Card title="Where Cuppy helps most (by step)" wide>
                    <Table
                        head={["Step / Feature", "AI Generations", "Applied by User", "Pick Rate"]}
                        rows={c.tasks.map((t) => [
                            TASK_LABEL[t.key] || t.key,
                            fmt(t.gens),
                            fmt(t.picks),
                            t.gens ? pct(Math.min(1, t.picks / t.gens)) : "—",
                        ])}
                        empty="No step usage tracked yet"
                    />
                </Card>

                <Card title="Engine distribution & cache hits">
                    <Bars items={c.engines} empty="No engine telemetry yet" />
                </Card>

                <Card title="🕛 Midnight rush & creator behavior">
                    <ul className="adm-facts">
                        <li>
                            <span>Typed personal hint vs 1-tap chip</span>
                            <b>{k.gens ? `${pct(k.withHint / k.gens)} typed · ${pct(1 - k.withHint / k.gens)} 1-tap` : "—"}</b>
                        </li>
                        <li>
                            <span>Cross-step memory active</span>
                            <b>{k.gens ? `${fmt(k.withMemory)} (${pct(k.withMemory / k.gens)})` : "—"}</b>
                        </li>
                        <li>
                            <span>🪄 Polish draft uses</span>
                            <b>{fmt(k.polishUses)}</b>
                        </li>
                    </ul>
                    <p style={{ margin: "10px 0 6px", fontSize: 12, fontWeight: 800, opacity: 0.75 }}>Peak Hours (IST)</p>
                    <Bars items={c.peakHours} empty="No hourly data yet" />
                </Card>
            </div>

            {/* Recipient Impact & ROI */}
            <Card
                title="🏆 Recipient Impact & ROI (Cuppy AI Wishes vs Non-AI Wishes)"
                sub="How recipients react when opening wishes made with Cuppy AI vs wishes made without AI."
                wide
            >
                <Table
                    head={["Wish Group", "Wishes Created", "Opened", "Reached Grand Finale", "Memory Vault Claims", "\"Make Your Own\" Viral Clicks"]}
                    rows={[
                        [
                            <b key="ai">🧁 Made with Cuppy AI</b>,
                            fmt(c.roi.withAi.wishes),
                            fmt(c.roi.withAi.opened),
                            c.roi.withAi.opened ? `${fmt(c.roi.withAi.finales)} (${pct(c.roi.withAi.finales / c.roi.withAi.opened)})` : "—",
                            fmt(c.roi.withAi.vaultClaims),
                            fmt(c.roi.withAi.makeOwn),
                        ],
                        [
                            <span key="no">✍️ Made without AI</span>,
                            fmt(c.roi.withoutAi.wishes),
                            fmt(c.roi.withoutAi.opened),
                            c.roi.withoutAi.opened ? `${fmt(c.roi.withoutAi.finales)} (${pct(c.roi.withoutAi.finales / c.roi.withoutAi.opened)})` : "—",
                            fmt(c.roi.withoutAi.vaultClaims),
                            fmt(c.roi.withoutAi.makeOwn),
                        ],
                    ]}
                />
            </Card>

            {/* Cuppy AI User Reviews */}
            <Card
                title={`💬 Cuppy AI User Reviews — ${c.reviews.total ? `${c.reviews.avg.toFixed(1)} / 5 (${c.reviews.total} ratings)` : "Waiting for first rating"}`}
                sub="Dedicated feedback collected right inside Cuppy AI after creators apply a generated suggestion or Auto-Build (kept separate from homepage site reviews)."
                wide
            >
                <div className="adm-grid" style={{ marginBottom: 14 }}>
                    <div>
                        <Bars items={c.reviews.dist} max={Math.max(1, ...c.reviews.dist.map((d) => d.n))} color="#FF5C8A" />
                    </div>
                    <ul className="adm-facts">
                        <li><span>Total Cuppy AI ratings</span><b>{fmt(c.reviews.total)}</b></li>
                        <li><span>Average Cuppy score</span><b>{c.reviews.total ? `${c.reviews.avg.toFixed(2)} / 5` : "—"}</b></li>
                        <li><span>Privacy guarantee</span><b>Zero wish text / names stored</b></li>
                    </ul>
                </div>
                <Table
                    head={["Date", "Step · Tone", "Rating", "Creator Feedback", "Action"]}
                    rows={c.reviews.list.map((r) => [
                        when(r.created),
                        <code>{r.context || "cuppy"}</code>,
                        `${r.rating} / 5`,
                        <span key="m" className="adm-msg">{r.message || "(1-tap rating)"}</span>,
                        <form key="f" action={toggleReviewAction}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="show" value={r.approved ? "0" : "1"} />
                            <button type="submit" className="adm-btn sm ghost">{r.approved ? "Archive" : "Restore"}</button>
                        </form>,
                    ])}
                    empty="No Cuppy AI reviews submitted yet—ratings appear here as creators rate Cuppy inside /create."
                />
            </Card>
        </>
    );
}

/* ---------------- 12. Dedicated Storage & Dual-Cloud Command Center ---------------- */
async function StorageTab({ period }: { period: AdminPeriod }) {
    const s = await getStorageAdminStats(period);
    const b2 = s.b2;
    const cl = s.cloudinary;
    const lc = s.lastCleanup?.v;

    const fmtSize = (bytes: number) => {
        if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
        if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
        return `${bytes} B`;
    };

    const agoStr = (ts: number) => {
        if (!ts) return "—";
        const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
        if (sec < 60) return `${sec}s ago`;
        if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
        if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
        return `${Math.floor(sec / 86400)}d ago`;
    };

    const kindBadge = (k: "photo" | "video" | "voice" | "other") => {
        const map = {
            photo: { label: "🖼️ Photo", color: "#0284c7" },
            video: { label: "🎬 Video", color: "#7C5CFF" },
            voice: { label: "🎙️ Voice Note", color: "#FF5C8A" },
            other: { label: "📄 File", color: "#64748b" },
        }[k];
        return (
            <span
                style={{
                    display: "inline-block",
                    padding: "2px 9px",
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 800,
                    background: `${map.color}18`,
                    color: map.color,
                    border: `1px solid ${map.color}44`,
                    whiteSpace: "nowrap",
                }}
            >
                {map.label}
            </span>
        );
    };

    const statusBadge = (st: "active_wish" | "draft_grace" | "orphan_queued") => {
        if (st === "active_wish") {
            return <span style={{ color: "#10b981", fontWeight: 800, fontSize: 12 }}>✅ Linked to Active Wish</span>;
        }
        if (st === "draft_grace") {
            return <span style={{ color: "#f59e0b", fontWeight: 700, fontSize: 12 }}>📝 Draft Grace (&lt;36h)</span>;
        }
        return <span style={{ color: "#ef4444", fontWeight: 700, fontSize: 12 }}>🧹 Queued for Auto-Cleanup</span>;
    };

    const cloudPct = cl.configured ? Math.min(100, cl.creditsUsedPct) : 0;

    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}

            {/* 1. Top 6 Storage & Cloud KPIs */}
            <div className="adm-kpis">
                <Kpi
                    label="Backblaze B2 (Primary)"
                    value={b2.configured ? `${b2.storageMb.toFixed(1)} MB` : "Standby"}
                    hint={b2.configured ? `${fmt(b2.freeRemainingMb)} MB free of 10 GB` : "add B2_* env vars"}
                />
                <Kpi
                    label="B2 Files Stored"
                    value={b2.filesCount}
                    hint={`+${fmt(b2.todayFiles)} uploaded today (${b2.todayMb.toFixed(1)} MB)`}
                />
                <Kpi
                    label="Cloudinary Credits"
                    value={cl.configured ? `${cl.creditsUsed.toFixed(2)} / ${cl.creditsLimit}` : "—"}
                    hint={cl.configured ? `${cl.creditsRemaining.toFixed(2)} credits left (${(100 - cl.creditsUsedPct).toFixed(1)}%)` : "check Cloudinary keys"}
                />
                <Kpi
                    label="Active Media Wishes"
                    value={`${fmt(s.wishes.b2Wishes)} B2 · ${fmt(s.wishes.cloudinaryWishes)} CL`}
                    hint={`${fmt(s.wishes.activeMediaItems)} live files across ${fmt(s.wishes.activeTotal)} wishes`}
                />
                <Kpi
                    label="Neon Postgres DB"
                    value={`${s.neon.usedMb.toFixed(1)} MB`}
                    hint={`of ${s.neon.limitMb} MB free (${s.neon.usedPct.toFixed(1)}%)`}
                />
                <Kpi
                    label={`Upload Fails (${period.label})`}
                    value={s.uploads.fails}
                    hint={`${fmt(s.wishes.periodMediaItems)} media items saved in period`}
                />
            </div>

            {/* 2. Three Visual Quota Health Gauges */}
            <Card
                title="🛡️ Smart Split Dual-Cloud Media + Database Quota Gauges"
                sub="Smart Split Active: Videos & Voice Notes → Backblaze B2 (7-day browser cached, 0 transform credits) · Photos → Cloudinary (0-transform pre-compressed JPEG) · Mutual instant failover + live 1 GB B2 cap auto-switch."
                wide
            >
                <div className="adm-gauge-grid">
                    <GaugeMeter
                        title="Backblaze B2 Storage (10 GB Free)"
                        valueLabel={b2.configured ? `${b2.storageMb.toFixed(1)} MB` : "Standby"}
                        subLabel={
                            b2.configured
                                ? `${b2.usedPct.toFixed(1)}% of 10,240 MB · 1,024 MB/day free download · 0 transform credits`
                                : "Paste B2_* env vars in Vercel to activate"
                        }
                        ratio={b2.configured ? Math.min(1, b2.storageMb / Math.max(1, b2.freeLimitMb)) : 0}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Cloudinary Credits (25 Rolling 30d)"
                        valueLabel={cl.configured ? `${cl.creditsUsedPct.toFixed(1)}%` : "—"}
                        subLabel={
                            cl.configured
                                ? `${cl.creditsUsed.toFixed(2)} / ${cl.creditsLimit} credits · Standby failover & legacy wishes`
                                : "Check Cloudinary API keys"
                        }
                        ratio={cl.configured ? Math.min(1, cl.creditsUsedPct / 100) : 0}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Neon Postgres Storage (512 MB Free)"
                        valueLabel={`${s.neon.usedMb.toFixed(1)} MB`}
                        subLabel={`${s.neon.usedPct.toFixed(1)}% of ${s.neon.limitMb} MB · ${fmt(s.wishes.allTimeDeletedWishes)} expired wishes cleaned`}
                        ratio={Math.min(1, s.neon.usedMb / Math.max(1, s.neon.limitMb))}
                        tone="quota"
                    />
                    <GaugeMeter
                        title="Cloudinary Credits Saved by B2"
                        valueLabel={`+${b2.estCreditsSaved.toFixed(2)} cr`}
                        subLabel={`${fmt(b2.byType.videos.count + b2.byType.voice.count)} videos/voices stored at ₹0 processing tax`}
                        ratio={Math.min(1, b2.estCreditsSaved / 10)}
                        tone="growth"
                    />
                </div>
            </Card>

            {/* 3. Deep Side-by-Side Breakdown: Backblaze B2 vs Cloudinary 3-Bucket Math */}
            <div className="adm-grid">
                <Card
                    title={`🟦 Backblaze B2 Live Breakdown (${b2.bucketName})`}
                    sub="Primary cloud for all new photos, videos & voice notes — cardless $0 Free Tier with 7-day auto-refreshed signed streaming."
                >
                    {b2.configured ? (
                        <>
                            <ul className="adm-facts" style={{ marginBottom: 14 }}>
                                <li>
                                    <span>Routing &amp; Stream Health</span>
                                    <b>
                                        {b2.downloadHealthy
                                            ? "✅ Healthy (Videos/Voice Primary · 7d Cache)"
                                            : "🛡️ 1 GB Cap Reached → Auto-Routed to Cloudinary (Resets 5:30 AM IST)"}
                                    </b>
                                </li>
                                <li><span>Storage Used</span><b>{b2.storageMb.toFixed(1)} MB / {fmt(b2.freeLimitMb)} MB ({b2.usedPct.toFixed(1)}%)</b></li>
                                <li><span>Free Space Remaining</span><b>{fmt(b2.freeRemainingMb)} MB</b></li>
                                <li><span>Uploaded Today (IST)</span><b>{fmt(b2.todayFiles)} files ({b2.todayMb.toFixed(1)} MB)</b></li>
                                <li><span>Free Download Cap</span><b>1,024 MB / day (~30 GB / month)</b></li>
                                <li><span>Video / Voice Transform Cost</span><b>0 credits (₹0 forever)</b></li>
                            </ul>
                            <Table
                                head={["Media Type in B2", "Live Files", "Stored Size", "Transform Tax"]}
                                rows={[
                                    ["🖼️ Photos (JPG/PNG/WebP)", fmt(b2.byType.photos.count), `${b2.byType.photos.mb.toFixed(1)} MB`, "0 cr"],
                                    ["🎬 Videos (MP4/MOV/WebM)", fmt(b2.byType.videos.count), `${b2.byType.videos.mb.toFixed(1)} MB`, "0 cr"],
                                    ["🎙️ Voice Notes (Audio)", fmt(b2.byType.voice.count), `${b2.byType.voice.mb.toFixed(1)} MB`, "0 cr"],
                                    ...(b2.byType.other.count > 0
                                        ? [["📄 Other Files", fmt(b2.byType.other.count), `${b2.byType.other.mb.toFixed(1)} MB`, "0 cr"]]
                                        : []),
                                ]}
                            />
                        </>
                    ) : (
                        <p className="adm-empty">
                            Backblaze B2 is in standby. Paste the 5 <code>B2_*</code> environment variables into Vercel Settings → Environment Variables and redeploy to activate.
                        </p>
                    )}
                </Card>

                <Card
                    title={`☁️ Cloudinary Exact 25-Credit Breakdown (${cl.plan} Plan)`}
                    sub="Instant failover cloud + hosts earlier active wishes. Storage drops immediately on delete; Bandwidth & Transforms roll off after 30 days."
                >
                    {cl.configured ? (
                        <>
                            <div style={{ marginBottom: 12 }}>
                                <div style={{ height: 10, borderRadius: 999, background: "rgba(124,92,255,0.13)", overflow: "hidden" }}>
                                    <div
                                        style={{
                                            width: `${Math.max(cloudPct > 0 ? 2 : 0, cloudPct)}%`,
                                            height: "100%",
                                            borderRadius: 999,
                                            background: cloudPct >= 85 ? "#e11d48" : "linear-gradient(90deg, #2ED8B6, #7C5CFF, #FF5C8A)",
                                        }}
                                    />
                                </div>
                            </div>
                            <Table
                                head={["Credit Bucket", "Raw Usage", "Credits Used", "How It Decreases"]}
                                rows={[
                                    [
                                        <b key="s">1. Managed Storage</b>,
                                        `${fmt(cl.storageMb)} MB`,
                                        <b>{cl.storageCredits.toFixed(2)} cr</b>,
                                        "Drops instantly on delete",
                                    ],
                                    [
                                        <b key="b">2. Viewing Bandwidth (30d)</b>,
                                        `${fmt(cl.bandwidthMb)} MB`,
                                        <b>{cl.bandwidthCredits.toFixed(2)} cr</b>,
                                        "30-day rolling window",
                                    ],
                                    [
                                        <b key="t">3. Video/Image Transforms (30d)</b>,
                                        `${fmt(cl.transformUnits)} units`,
                                        <b>{cl.transformCredits.toFixed(2)} cr</b>,
                                        "30-day rolling (0 on B2!)",
                                    ],
                                ]}
                            />
                            <ul className="adm-facts" style={{ marginTop: 12, marginBottom: 0 }}>
                                <li>
                                    <span>Total Credits Used</span>
                                    <b className={cl.creditsUsedPct >= 85 ? "bad" : ""}>
                                        {cl.creditsUsed.toFixed(2)} / {cl.creditsLimit} ({cl.creditsUsedPct.toFixed(1)}%)
                                    </b>
                                </li>
                                <li><span>Credits Remaining</span><b>{cl.creditsRemaining.toFixed(2)} credits free</b></li>
                                <li><span>Stored Objects · CDN Requests</span><b>{fmt(cl.objectsCount)} files · {fmt(cl.requestsCount)} reqs</b></li>
                                <li><span>Last Meter Sync</span><b>{cl.lastUpdated || "Live"}</b></li>
                            </ul>
                        </>
                    ) : (
                        <p className="adm-empty">Cloudinary usage unavailable (check CLOUDINARY_API_KEY / SECRET).</p>
                    )}
                </Card>
            </div>

            {/* 4. Recent Backblaze B2 Uploads Log (Privacy-Safe) */}
            <Card
                title="🕒 Recent Backblaze B2 Uploads Log (Last 25 Live Files — Privacy-Safe)"
                sub="Every photo, video, and voice note uploaded to Backblaze B2 with exact IST time, media type, size, and self-destruct lifecycle state (masked keys, zero private content shown)."
                wide
            >
                <Table
                    head={["Uploaded (IST)", "Media Type", "MIME Format", "File Size", "Masked B2 Key", "Lifecycle Status"]}
                    rows={b2.recentFiles.map((f) => [
                        <span key="t" style={{ whiteSpace: "nowrap" }}>
                            <b>{when(f.uploadedIso)}</b>{" "}
                            <small style={{ opacity: 0.7 }}>({agoStr(f.uploadTs)})</small>
                        </span>,
                        kindBadge(f.kind),
                        <code key="m">{f.contentType}</code>,
                        <b key="sz">{fmtSize(f.sizeBytes)}</b>,
                        <code key="k">{f.maskedKey}</code>,
                        statusBadge(f.status),
                    ])}
                    empty="No files stored in Backblaze B2 yet — upload a photo, video, or voice note in /create to see it appear here instantly!"
                />
            </Card>

            {/* 5. Auto-Cleanup Space Saver + Neon DB Table Sizes & Upload Errors */}
            <div className="adm-grid">
                <Card
                    title="🧹 10-Hour Self-Destruct & Daily Dual-Cloud Cleanup"
                    sub="Runs automatically at 5:30 AM IST (/api/cleanup) + hourly background sweep: permanently purges expired wishes (>10h opened or >7d unopened) and >36h abandoned wizard uploads across BOTH Backblaze B2 & Cloudinary."
                >
                    <ul className="adm-facts">
                        <li><span>Last automatic cleanup</span><b>{s.lastCleanup ? when(lc?.at || s.lastCleanup.updated_at) : "never recorded"}</b></li>
                        <li><span>Expired wishes destroyed (last run)</span><b>{lc?.error ? <span className="bad">error</span> : fmt(lc?.deleted ?? 0)}</b></li>
                        <li><span>Orphan files purged (last run)</span><b>{lc?.orphanMedia !== undefined ? `${fmt(lc.orphanMedia)} files (${lc.freedMb ?? 0} MB freed)` : "—"}</b></li>
                        <li><span>Expiring within ~2 hours</span><b>{fmt(s.wishes.expiring2h)} wishes</b></li>
                        <li><span>Waiting for next sweep</span><b>{fmt(s.wishes.waitingCleanup)} wishes</b></li>
                        <li><span>Protected in Memory Vault</span><b>{fmt(s.wishes.vaultWishes)} wishes</b></li>
                        <li><span>Media uploaded ({period.label})</span><b>{fmt(s.wishes.periodMediaItems)} files ({fmt(s.wishes.periodVoiceWishes)} voice notes)</b></li>
                    </ul>
                    <CleanupButton />
                </Card>

                <Card
                    title={`🗄️ Neon Postgres Table Sizes & Upload Network Errors (${period.label})`}
                    sub={`Total Database Size: ${s.neon.usedMb.toFixed(1)} MB / ${s.neon.limitMb} MB (${s.neon.usedPct.toFixed(1)}% used)`}
                >
                    <Table
                        head={["Postgres Table", "Est. Rows", "Disk Size"]}
                        rows={s.neon.tables.map((t) => [
                            <code key="n">{t.name}</code>,
                            fmt(t.rows),
                            <b>{t.mb.toFixed(2)} MB</b>,
                        ])}
                        empty="No table stats available."
                    />
                    {s.uploads.failReasons.length > 0 && (
                        <div style={{ marginTop: 14 }}>
                            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6, opacity: 0.8 }}>
                                Client Network Upload Drops ({period.label}):
                            </div>
                            <Bars
                                items={s.uploads.failReasons}
                                max={Math.max(1, ...s.uploads.failReasons.map((x) => x.n))}
                                color="#f59e0b"
                            />
                        </div>
                    )}
                </Card>
            </div>
        </>
    );
}

/* ---------------- 13. Dedicated Memory Vault & Net Profit Command Center ---------------- */
async function VaultTab({ period }: { period: AdminPeriod }) {
    const v = await getVaultCommandCenterStats(period);
    const rev = v.revenue;
    const fl = v.freeLaunch;
    const fn = v.funnel;
    const ks = v.keepsakes;

    const fmtMoney = (currency: string, amount: number) => {
        if (currency === "INR") return `₹${amount.toFixed(2).replace(/\.00$/, "")}`;
        if (currency === "GBP") return `£${amount.toFixed(2)}`;
        return `$${amount.toFixed(2)}`;
    };

    const indiaActive = v.razorpayMode !== "unconfigured" && v.policy.indiaPaidEnabled !== false;
    const intlActive = v.razorpayMode !== "unconfigured" && v.policy.internationalPaidEnabled;
    const periodPlatformFee = Math.max(0, rev.periodFeeInr - rev.periodTaxInr);

    return (
        <>
            {getLastAdminDbError() && (
                <Card
                    title="⚠️ Database Connection / Quota Paused (Your Data Is 100% Safe)"
                    sub="Neon returned a quota or connection error, so metrics temporarily display 0 until Neon compute resumes."
                    wide
                >
                    <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "#fca5a5", fontWeight: 700 }}>
                        {getLastAdminDbError()}
                    </p>
                </Card>
            )}

            {/* 1. Top 6 Executive Profit, Gross, Fee & Vault KPIs */}
            <div className="adm-kpis">
                <Kpi
                    label="✅ Asli Net Profit (All-Time)"
                    value={`₹${rev.exactNetProfitInr.toFixed(2)}`}
                    hint={`Final bank settlement · ₹0 cloud cost (${fmt(rev.livePaidTotal)} paid)`}
                    sparkline={v.series.map((s) => s.netProfitInr)}
                    sparkColor="#22C55E"
                />
                <Kpi
                    label={`💵 Asli Profit (${period.label})`}
                    value={`₹${rev.periodNetProfitInr.toFixed(2)}`}
                    hint={`Today IST: ₹${rev.todayNetProfitInr.toFixed(2)} (${rev.todayPaid} paid)`}
                    sparkline={v.series.map((s) => s.netProfitInr)}
                    sparkColor="#10B981"
                />
                <Kpi
                    label="🧾 Customer Paid (Gross)"
                    value={`₹${rev.combinedGrossInr.toFixed(2)}`}
                    hint={`Razorpay deducted: -₹${rev.totalFeeInr.toFixed(2)} (₹${rev.totalPlatformFeeExclTaxInr.toFixed(2)} fee + ₹${rev.totalTaxInr.toFixed(2)} GST)`}
                    sparkline={v.series.map((s) => s.inr)}
                    sparkColor="#38BDF8"
                />
                <Kpi
                    label="📈 Pure Profit Margin"
                    value={rev.combinedGrossInr > 0 ? `${rev.profitMarginPct.toFixed(2)}%` : "—"}
                    hint={
                        rev.livePaidTotal > 0
                            ? `Avg Profit/Sale: ₹${rev.arpuNetProfitInr.toFixed(2)} (on ₹${rev.arpuGrossInr.toFixed(0)} gross)`
                            : "waiting for paid orders"
                    }
                    sparkColor="#7C5CFF"
                />
                <Kpi
                    label="🎯 Modal → Paid Conversion"
                    value={fn.checkoutOpens > 0 ? pct(fn.modalToPaidRate) : "—"}
                    hint={`${fmt(fn.checkoutOpens)} modals → ${fmt(fn.periodPaid)} paid (${fmt(fn.cardViews)} views)`}
                    sparkline={v.series.map((s) => s.checkouts)}
                    sparkColor="#FF9F43"
                />
                <Kpi
                    label="🛡️ Active Protected Wishes"
                    value={ks.activeTotal}
                    hint={`${fmt(ks.active1y)} × 1-Year · ${fmt(ks.active30d)} × 30-Day (${ks.expiring7d} expiring <7d)`}
                    sparkline={v.series.map((s) => s.unlocks)}
                    sparkColor="#FF5C8A"
                />
            </div>

            {/* 1B. Exact Profit & Razorpay Fee / GST Accounting Statement */}
            <Card
                title={`💵 Asli Profit & Razorpay Deduction Statement — Exact Bank Settlement: ₹${rev.exactNetProfitInr.toFixed(2)}`}
                sub="Pulled directly from Razorpay's /v1/payments API (exact paise fee & 18% GST). Neon Postgres + Backblaze B2 / Cloudinary run on $0 Free Tiers, so 100% of Bank Settlement = Pure Profit."
                wide
            >
                <Table
                    head={[
                        "Accounting Line Item",
                        "Today (IST)",
                        `Selected Period (${period.label})`,
                        "All-Time Total",
                        "Per ₹49 Plan",
                        "Per ₹149 Plan",
                    ]}
                    rows={[
                        [
                            <b key="g">1. Customer Paid (Gross Collected)</b>,
                            `₹${rev.todayInr.toFixed(2)}`,
                            `₹${rev.periodCombinedInr.toFixed(2)}`,
                            <b>₹{rev.combinedGrossInr.toFixed(2)}</b>,
                            "₹49.00",
                            "₹149.00",
                        ],
                        [
                            <span key="f" style={{ opacity: 0.88 }}>2. Razorpay Platform Fee (2.00%)</span>,
                            rev.todayInr > 0 ? `-₹${Math.max(0, rev.todayInr - rev.todayNetProfitInr - (rev.todayInr - rev.todayNetProfitInr) * (0.18 / 1.18)).toFixed(2)}` : "₹0.00",
                            rev.periodFeeInr > 0 ? `-₹${periodPlatformFee.toFixed(2)}` : "₹0.00",
                            <span key="af" style={{ color: "#f59e0b", fontWeight: 700 }}>-₹{rev.totalPlatformFeeExclTaxInr.toFixed(2)}</span>,
                            "-₹0.98",
                            "-₹2.98",
                        ],
                        [
                            <span key="t" style={{ opacity: 0.88 }}>3. 18% GST on Razorpay Fee</span>,
                            rev.todayInr > 0 ? `-₹${((rev.todayInr - rev.todayNetProfitInr) * (0.18 / 1.18)).toFixed(2)}` : "₹0.00",
                            rev.periodTaxInr > 0 ? `-₹${rev.periodTaxInr.toFixed(2)}` : "₹0.00",
                            <span key="at" style={{ color: "#f59e0b", fontWeight: 700 }}>-₹{rev.totalTaxInr.toFixed(2)}</span>,
                            "-₹0.18",
                            "-₹0.54",
                        ],
                        [
                            <span key="c" style={{ opacity: 0.88 }}>4. Cloud Hosting Cost (Neon DB + Backblaze B2)</span>,
                            "₹0.00",
                            "₹0.00",
                            <span key="ac" style={{ color: "#22c55e", fontWeight: 700 }}>₹0.00 (Free Tier)</span>,
                            "₹0.00",
                            "₹0.00",
                        ],
                        [
                            <b key="n" style={{ color: "#22c55e", fontSize: 14 }}>= ASLI FINAL PROFIT (In Your Bank Account)</b>,
                            <b key="tn" style={{ color: "#22c55e", fontSize: 14 }}>₹{rev.todayNetProfitInr.toFixed(2)}</b>,
                            <b key="pn" style={{ color: "#22c55e", fontSize: 14 }}>₹{rev.periodNetProfitInr.toFixed(2)}</b>,
                            <b key="an" style={{ color: "#22c55e", fontSize: 14.5 }}>₹{rev.exactNetProfitInr.toFixed(2)}</b>,
                            <b key="p49" style={{ color: "#22c55e" }}>₹47.84 (97.63%)</b>,
                            <b key="p149" style={{ color: "#22c55e" }}>₹145.48 (97.64%)</b>,
                        ],
                    ]}
                />
            </Card>

            {/* 2. Live Razorpay Control Switchboard & Pending UPI Reconciler */}
            <Card
                title={`🎛️ Live Razorpay & Regional Routing Switchboard (${
                    v.razorpayMode === "live"
                        ? "🟢 LIVE GATEWAY ACTIVE"
                        : v.razorpayMode === "test"
                            ? "🧪 TEST GATEWAY ACTIVE"
                            : "⏸️ KEYS NOT SET ON THIS HOST"
                })`}
                sub="Control India (INR) and International (USD / GBP) checkout modes live in 1 click without redeploying, and sync exact Razorpay settlements."
                wide
            >
                <div className="adm-ai-ctrl">
                    <div className="adm-ai-switches">
                        <div className="adm-ai-sw-card">
                            <div>
                                <b>
                                    🇮🇳 India Checkout (INR):{" "}
                                    {indiaActive
                                        ? v.razorpayMode === "live"
                                            ? "🟢 Live Razorpay Paid (₹49 → ₹47.84 net / ₹149 → ₹145.48 net)"
                                            : "🧪 Test Razorpay Paid (₹49 / ₹149)"
                                        : "🎁 Free Early-Spot Mode"}
                                </b>
                                <small>
                                    {indiaActive
                                        ? "Indian visitors see 1-tap UPI (GPay, PhonePe, Paytm), Cards & Netbanking for ₹49 (30d) and ₹149 (1y)."
                                        : "Paused paid checkout in India — visitors temporarily claim free launch spots."}
                                </small>
                            </div>
                            <form action={toggleIndiaVaultAction}>
                                <input type="hidden" name="enable" value={indiaActive ? "0" : "1"} />
                                <button type="submit" className={`adm-btn ${indiaActive ? "ghost" : ""}`}>
                                    {indiaActive ? "Pause India Paid" : "🟢 Enable India Paid"}
                                </button>
                            </form>
                        </div>

                        <div className="adm-ai-sw-card">
                            <div>
                                <b>
                                    🌍 International (USD / GBP):{" "}
                                    {intlActive
                                        ? "🟢 Live Razorpay Paid ($2.49/$4.99 · £1.99/£3.99)"
                                        : `🎁 Free Early Claim (${fl.spotsLeft}/${fl.totalSpots} spots left)`}
                                </b>
                                <small>
                                    {intlActive
                                        ? "Global & UK buyers pay directly in USD ($2.49/$4.99) and GBP (£1.99/£3.99) via Visa/Mastercard/Amex."
                                        : "Safe mode while Razorpay International KYC is under bank review: global buyers unlock free so 0 international cards fail!"}
                                </small>
                            </div>
                            <form action={toggleInternationalVaultAction}>
                                <input type="hidden" name="enable" value={v.policy.internationalPaidEnabled ? "0" : "1"} />
                                <button type="submit" className={`adm-btn ${v.policy.internationalPaidEnabled ? "ghost" : ""}`}>
                                    {v.policy.internationalPaidEnabled
                                        ? "Switch Intl to Free Claim"
                                        : "💳 Enable Intl Paid Razorpay"}
                                </button>
                            </form>
                        </div>

                        <div className="adm-ai-sw-card" style={{ gridColumn: "1 / -1" }}>
                            <div>
                                <b>
                                    🔄 Sync Exact Razorpay Settlements &amp; Pending Mobile UPI ({fmt(rev.unpaidRecent7d)} open modal order{rev.unpaidRecent7d === 1 ? "" : "s"} in last 7d)
                                </b>
                                <small>
                                    Verifies any mobile UPI order where the buyer closed their browser tab AND pulls exact Razorpay fee, GST, and final bank payout figures.
                                </small>
                            </div>
                            <form action={reconcilePendingVaultOrdersAction}>
                                <button type="submit" className="adm-btn ghost">
                                    🔄 Sync &amp; Reconcile Razorpay Payments
                                </button>
                            </form>
                        </div>
                    </div>
                </div>
            </Card>

            {/* 3. Smart Data-Driven Revenue & Vault Intelligence */}
            {v.insights.length > 0 && (
                <Card
                    title="💡 Smart Memory Vault Intelligence & Profit Insights"
                    sub="Auto-diagnosed from your live checkout funnel, surface conversion rates, plan mix, and active Vault wish engagement."
                    wide
                >
                    <div className="adm-grid">
                        {v.insights.map((ins, idx) => (
                            <div
                                key={idx}
                                style={{
                                    padding: "12px 14px",
                                    borderRadius: 14,
                                    border:
                                        ins.tone === "good"
                                            ? "1px solid rgba(34,197,94,0.32)"
                                            : ins.tone === "warn"
                                                ? "1px solid rgba(245,158,11,0.35)"
                                                : "1px solid rgba(124,92,255,0.28)",
                                    background:
                                        ins.tone === "good"
                                            ? "rgba(34,197,94,0.07)"
                                            : ins.tone === "warn"
                                                ? "rgba(245,158,11,0.07)"
                                                : "rgba(124,92,255,0.07)",
                                }}
                            >
                                <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 4 }}>
                                    {ins.icon} {ins.title}
                                </div>
                                <div style={{ fontSize: 12.5, lineHeight: 1.48, opacity: 0.86 }}>{ins.detail}</div>
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            {/* 4. Interactive Hourly / Daily Profit & Checkout Trend */}
            <Card
                title={
                    period.isSingleDay
                        ? `📈 Hourly Asli Net Profit & Checkout Trend (${period.label} · IST)`
                        : `📈 Daily Asli Net Profit & Checkout Trend (${period.label})`
                }
                sub="Hover any point or toggle series to compare Asli Bank Profit (₹), Customer Gross (₹), Card Views, and Checkout Modals."
                wide
            >
                <InteractiveLineChart
                    labels={v.series.map((s) => s.day)}
                    series={[
                        { name: "Asli Net Profit (₹)", color: "#22C55E", values: v.series.map((s) => s.netProfitInr) },
                        { name: "Customer Gross (₹)", color: "#38BDF8", values: v.series.map((s) => s.inr) },
                        { name: "Vault Card Views", color: "#7C5CFF", values: v.series.map((s) => s.views) },
                        { name: "Checkout Modals Opened", color: "#FF9F43", values: v.series.map((s) => s.checkouts) },
                    ]}
                />
            </Card>

            {/* 5. Four Visual Profit & Health Gauges + Conversion Funnel */}
            <Card
                title={`📊 Checkout Conversion Funnel & Health Gauges (${period.label})`}
                sub="Tracks exact progression from seeing KeepAliveCard → opening Razorpay Checkout → completing payment / unlock."
                wide
            >
                <div className="adm-gauge-grid" style={{ marginBottom: 16 }}>
                    <GaugeMeter
                        title="Modal → Paid Completion"
                        valueLabel={fn.checkoutOpens > 0 ? pct(fn.modalToPaidRate) : "—"}
                        subLabel={`${fmt(fn.periodPaid)} paid of ${fmt(fn.checkoutOpens)} Razorpay modals opened`}
                        ratio={fn.modalToPaidRate}
                        tone="growth"
                    />
                    <GaugeMeter
                        title="Net Profit Margin"
                        valueLabel={rev.combinedGrossInr > 0 ? `${rev.profitMarginPct.toFixed(1)}%` : "97.6%"}
                        subLabel={`₹${rev.exactNetProfitInr.toFixed(2)} profit kept from ₹${rev.combinedGrossInr.toFixed(2)} collected`}
                        ratio={rev.combinedGrossInr > 0 ? rev.profitMarginPct / 100 : 0.976}
                        tone="growth"
                    />
                    <GaugeMeter
                        title="1-Year High-Ticket Mix"
                        valueLabel={
                            v.planSplit[0].n + v.planSplit[1].n > 0
                                ? pct(v.planSplit[0].n / (v.planSplit[0].n + v.planSplit[1].n))
                                : "—"
                        }
                        subLabel={`${fmt(v.planSplit[0].n)} × 1-Year (₹145.48 net) vs ${fmt(v.planSplit[1].n)} × 30-Day (₹47.84 net)`}
                        ratio={
                            v.planSplit[0].n + v.planSplit[1].n > 0
                                ? v.planSplit[0].n / (v.planSplit[0].n + v.planSplit[1].n)
                                : 0
                        }
                        tone="growth"
                    />
                    <GaugeMeter
                        title="Early Free Global Pool"
                        valueLabel={`${fl.claimed} / ${fl.totalSpots}`}
                        subLabel={`${fl.spotsLeft} free global spots left ($${fl.usdIntent.toFixed(2)} + ₹${fl.inrIntent.toFixed(0)} validated)`}
                        ratio={fl.claimed / Math.max(1, fl.totalSpots)}
                        tone="quota"
                    />
                </div>

                <Funnel
                    steps={[
                        { key: "1. Saw Memory Vault Card (Keep This Wish Alive)", n: Math.max(fn.cardViews, fn.checkoutOpens, fn.periodTotalUnlocks) },
                        { key: "2. Clicked Plan / Opened Checkout Modal", n: Math.max(fn.checkoutOpens, fn.periodPaid) + fn.periodFree },
                        { key: "3. Unlocked Memory Vault (Paid + Early Global Free)", n: fn.periodTotalUnlocks },
                        { key: "4. Completed Live Razorpay Payment", n: fn.periodPaid },
                    ]}
                />
            </Card>

            {/* 6. Surface-by-Surface Profit & Conversion Matrix */}
            <Card
                title={`🏆 Screen-by-Screen Profit & Conversion Matrix (${period.label})`}
                sub="Compares Creator vs Recipient buying behavior and exact Net Bank Profit across all 4 surfaces where Memory Vault appears."
                wide
            >
                <Table
                    head={[
                        "Placement Screen",
                        "Buyer Side",
                        "Card Views",
                        "Modal Opens",
                        "Live Paid",
                        "Free Unlocks",
                        "Modal → Paid %",
                        "Customer Gross",
                        "Razorpay Fee+GST",
                        "✅ Asli Net Profit",
                    ]}
                    rows={v.surfaceMatrix.map((s) => [
                        <b key="l">{s.label}</b>,
                        <span key="w" className={`adm-tag ${s.who === "Recipient" ? "good" : ""}`}>
                            {s.who === "Recipient" ? "🎂 Recipient" : "🎁 Creator"}
                        </span>,
                        fmt(s.views),
                        fmt(s.checkouts),
                        <b key="p">{fmt(s.paidOrders)}</b>,
                        fmt(s.freeClaims),
                        s.checkouts > 0 ? pct(s.modalToPaidRate) : "—",
                        <span key="gr">
                            ₹{s.inrRevenue.toFixed(2)}
                            {s.usdRevenue > 0 ? ` · $${s.usdRevenue.toFixed(2)}` : ""}
                            {s.gbpRevenue > 0 ? ` · £${s.gbpRevenue.toFixed(2)}` : ""}
                        </span>,
                        s.feeInr > 0 ? (
                            <span key="fe" style={{ color: "#f59e0b" }}>-₹{s.feeInr.toFixed(2)}</span>
                        ) : (
                            "—"
                        ),
                        <b key="np" style={{ color: s.netProfitInr > 0 ? "#22c55e" : undefined }}>
                            ₹{s.netProfitInr.toFixed(2)}
                        </b>,
                    ])}
                    empty="No surface activity recorded in this period yet."
                />
            </Card>

            {/* 7. Plan Mix, Payment Methods, Countries & Peak Buying Hours */}
            <div className="adm-grid">
                <Card title="💎 Plan Duration Split (1-Year vs 30-Days)" sub="All-time paid + early unlocks.">
                    <DonutChart items={v.planSplit} centerLabel="Unlocks" />
                </Card>

                <Card title="💳 Payment Method & Unlock Source" sub="How buyers pay (UPI, Card, Netbanking vs Early Free).">
                    <DonutChart items={v.methodSplit} centerLabel="Unlocks" />
                </Card>

                <Card title="🌍 Top Countries & Currencies" sub="Where Memory Vault unlocks come from.">
                    <Bars items={v.countries} empty="No country data yet" />
                </Card>

                <Card title="🕛 Peak Buying Hours (IST)" sub="Exact hours when creators & recipients unlock Memory Vault.">
                    <Bars items={v.peakHours} empty="No hourly unlock data yet" />
                </Card>
            </div>

            {/* 8. Complete Razorpay Orders & Exact Profit Ledger */}
            <Card
                title={`🧾 Razorpay Orders & Exact Bank Profit Ledger (Latest ${v.allOrders.length} — Live Paid, Unpaid Modals & Test)`}
                sub={`All-Time Verified Math: Customer Gross ₹${rev.combinedGrossInr.toFixed(2)} − Razorpay Fee & GST ₹${rev.totalFeeInr.toFixed(2)} = Asli Bank Profit ₹${rev.exactNetProfitInr.toFixed(2)}. Toggle any founder test order between Live and Test anytime.`}
                wide
            >
                <Table
                    head={[
                        "Status",
                        "Order / Payment ID",
                        "Wish ID",
                        "Customer Paid (Gross)",
                        "Razorpay Fee + GST",
                        "✅ Asli Final Profit",
                        "Method · Screen",
                        "Time · Expiry",
                        "Actions",
                    ]}
                    rows={v.allOrders.map((o2) => {
                        const statusTag =
                            o2.status === "paid" ? (
                                o2.isTest ? (
                                    <span className="adm-tag warn">🧪 TEST PAID</span>
                                ) : (
                                    <span className="adm-tag good">🟢 LIVE PAID</span>
                                )
                            ) : o2.status === "failed" ? (
                                <span className="adm-tag bad">❌ FAILED</span>
                            ) : (
                                <span className="adm-tag">{o2.isTest ? "🧪 TEST OPEN" : "⏳ MODAL OPEN"}</span>
                            );

                        const platFee = Math.max(0, o2.feeInr - o2.taxInr);

                        return [
                            statusTag,
                            <span key="ord">
                                <code>{o2.orderId}</code>
                                {o2.paymentId ? (
                                    <small style={{ display: "block", opacity: 0.72 }}>{o2.paymentId}</small>
                                ) : null}
                            </span>,
                            <code key="w">{o2.wishId}</code>,
                            <span key="gr">
                                <b>
                                    {o2.plan === "1y" ? "1 Year" : "30 Days"} · {fmtMoney(o2.currency, o2.amount)}
                                </b>
                                <small style={{ display: "block", opacity: 0.7 }}>
                                    {o2.country || o2.region}
                                </small>
                            </span>,
                            o2.status === "paid" && !o2.isTest ? (
                                <span key="fee" style={{ color: "#f59e0b" }}>
                                    <b>-₹{o2.feeInr.toFixed(2)}</b>
                                    <small style={{ display: "block", opacity: 0.78 }}>
                                        ₹{platFee.toFixed(2)} + ₹{o2.taxInr.toFixed(2)} GST
                                    </small>
                                </span>
                            ) : (
                                "—"
                            ),
                            o2.status === "paid" && !o2.isTest ? (
                                <span key="net">
                                    <b style={{ color: "#22c55e", fontSize: 13.5 }}>₹{o2.netProfitInr.toFixed(2)}</b>
                                    <small style={{ display: "block", opacity: 0.75 }}>
                                        {o2.exactFromGateway ? "✓ Razorpay Verified" : "~Est. Settlement"}
                                    </small>
                                </span>
                            ) : o2.status === "paid" && o2.isTest ? (
                                <small key="tst" style={{ opacity: 0.7 }}>₹0 (Test)</small>
                            ) : (
                                "—"
                            ),
                            `${o2.method.toUpperCase()} · ${o2.who} (${o2.surface})`,
                            <span key="tm">
                                <span style={{ display: "block" }}>{when(o2.paidAt || o2.createdAt)}</span>
                                {o2.keepUntil && o2.daysLeft > 0 ? (
                                    <small style={{ color: "#22c55e", fontWeight: 700 }}>
                                        Saved ({o2.daysLeft}d left)
                                    </small>
                                ) : null}
                            </span>,
                            <span key="act" style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                                {o2.stillActive && (
                                    <a
                                        href={`/wish/${o2.wishId}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="adm-btn sm ghost"
                                    >
                                        Preview
                                    </a>
                                )}
                                {o2.status === "paid" && (
                                    <form action={toggleVaultOrderModeAction} style={{ display: "inline" }}>
                                        <input type="hidden" name="orderId" value={o2.orderId} />
                                        <input type="hidden" name="makeTest" value={o2.isTest ? "0" : "1"} />
                                        <button
                                            type="submit"
                                            className="adm-btn sm ghost"
                                            title={
                                                o2.isTest
                                                    ? "Count this order in Live Profit"
                                                    : "Mark as Founder Test Order (exclude from Live Profit)"
                                            }
                                        >
                                            {o2.isTest ? "🟢 Count Live" : "🧪 Mark Test"}
                                        </button>
                                    </form>
                                )}
                            </span>,
                        ];
                    })}
                    empty="No Razorpay orders created yet."
                />
            </Card>

            {/* 9. Active Protected Memory Vault Keepsakes & Countdown Monitor */}
            <Card
                title={`🛡️ Active Protected Memory Vault Wishes (${fmt(ks.activeTotal)} Live Keepsakes)`}
                sub="Every wish currently immune to the 10-hour auto-destruct timer, ordered by Paid status & view engagement. Read-Only Preview never affects timers or view counts."
                wide
            >
                <Table
                    head={[
                        "Wish ID / Custom Link",
                        "Unlock Type",
                        "Plan",
                        "Views",
                        "Recipient Status",
                        "Days Remaining",
                        "Protected Until (IST)",
                        "Preview",
                    ]}
                    rows={v.activeKeepsakes.map((ak) => [
                        <span key="id">
                            <code>{ak.wishId}</code>
                            {ak.slug ? <small style={{ display: "block", opacity: 0.75 }}>/w/{ak.slug}</small> : null}
                        </span>,
                        ak.source === "paid_live" ? (
                            <span key="src" className="adm-tag good">
                                💳 PAID ({fmtMoney(ak.currency, ak.amount)})
                            </span>
                        ) : ak.source === "paid_test" ? (
                            <span key="src" className="adm-tag warn">
                                🧪 TEST PAID
                            </span>
                        ) : (
                            <span key="src" className="adm-tag">
                                🎁 FREE {ak.spotNumber ? `#${ak.spotNumber}` : ""}
                            </span>
                        ),
                        <b key="pl">{ak.plan === "1y" ? "1 Full Year" : "30 Days"}</b>,
                        <b key="vw">{fmt(ak.views)}</b>,
                        <span key="op" className={`adm-tag ${ak.opened ? "good" : "warn"}`}>
                            {ak.opened ? "Opened" : "Unopened"}
                        </span>,
                        <b
                            key="dl"
                            style={{
                                color: ak.daysLeft <= 7 ? "#f59e0b" : "#22c55e",
                            }}
                        >
                            {ak.daysLeft} days left
                        </b>,
                        when(ak.keepUntil),
                        <a
                            key="pv"
                            href={`/wish/${ak.wishId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="adm-btn sm ghost"
                        >
                            Open (Read-Only)
                        </a>,
                    ])}
                    empty="No active Memory Vault keepsakes right now."
                />
            </Card>

            {/* 10. Pre-Launch / International Early Free Supporters Ledger */}
            {v.freeClaims.length > 0 && (
                <Card
                    title={`🎁 Early Free Supporters Cohort (${fl.claimed} / ${fl.totalSpots} Claimed · ${fl.spotsLeft} Left for Global Pending KYC)`}
                    sub={`Validated ₹${fl.inrIntent.toFixed(0)} INR + $${fl.usdIntent.toFixed(2)} USD + £${fl.gbpIntent.toFixed(2)} GBP purchase intent before Razorpay launch.`}
                    wide
                >
                    <Table
                        head={["Spot", "Wish ID", "Plan & Listed Price", "Who · Screen", "Claimed At", "Saved Until", "Preview"]}
                        rows={v.freeClaims.map((c) => [
                            <b key="sp">#{c.spot || "—"}</b>,
                            <code key="id">{c.wishId}</code>,
                            `${c.plan === "1y" ? "1 Year" : "30 Days"} · ${fmtMoney(c.currency, c.price)} (${c.country || c.region})`,
                            `${c.who} · ${c.surface}`,
                            when(c.createdAt),
                            when(c.keepUntil),
                            c.stillActive ? (
                                <a
                                    key="p"
                                    href={`/wish/${c.wishId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="adm-btn sm ghost"
                                >
                                    Open (Read-Only)
                                </a>
                            ) : (
                                <span key="exp" style={{ opacity: 0.55 }}>
                                    Expired
                                </span>
                            ),
                        ])}
                        empty="No free claims recorded."
                    />
                </Card>
            )}
        </>
    );
}
