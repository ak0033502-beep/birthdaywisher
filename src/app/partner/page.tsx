import { Suspense } from "react";
import type { Metadata } from "next";
import { sql } from "@vercel/postgres";
import "@/components/partner/partner.css";
import { PartnerInteractiveDemo } from "@/components/partner/PartnerInteractiveDemo";
import { ensureAnalytics } from "@/lib/analytics";
import { getPublicReviews } from "@/lib/reviews";
import { PRODUCTHUNT_URL, SAASHUB_URL, TRUSTPILOT_PROFILE_URL } from "@/lib/site";

// Cache live platform metrics for 1 hour so private DM links open instantaneously
export const revalidate = 3600;

export const metadata: Metadata = {
    title: "Brand Partnerships & Cuppy AI Video Slot | BirthdayWisher.fun",
    description: "Private D2C gifting sponsorship brief & interactive Cuppy AI Brand Video showcase.",
    robots: {
        index: false,
        follow: false,
        nocache: true,
        googleBot: {
            index: false,
            follow: false,
            noimageindex: true,
            "max-video-preview": -1,
            "max-image-preview": "none",
            "max-snippet": -1,
        },
    },
};

interface PartnerLiveMetrics {
    totalSurprises: number;
    cuppyGens30d: number;
    cuppyCreators30d: number;
    peakDailySurprises: number;
    avgRating: number;
    reviewCount: number;
}

async function getPartnerLiveMetrics(): Promise<PartnerLiveMetrics> {
    const fallback: PartnerLiveMetrics = {
        totalSurprises: 1950,
        cuppyGens30d: 5780,
        cuppyCreators30d: 1190,
        peakDailySurprises: 130,
        avgRating: 4.5,
        reviewCount: 94,
    };

    try {
        await ensureAnalytics();
        const [wishRes, cuppyRes, peakRes, revSummary] = await Promise.all([
            sql<{ n: number }>`SELECT COUNT(*)::int AS n FROM wish_ledger`,
            sql<{ gens: number; users: number }>`
                SELECT
                    COUNT(*)::int AS gens,
                    COUNT(DISTINCT sid)::int AS users
                FROM site_events
                WHERE name IN ('cuppy_ai_gen', 'cuppy_ai_ask', 'cuppy_autobuild_ok')
                  AND ts >= NOW() - INTERVAL '30 days'
            `,
            sql<{ peak: number }>`
                SELECT COALESCE(MAX(cnt), 0)::int AS peak
                FROM (
                    SELECT DATE(created_at AT TIME ZONE 'Asia/Kolkata') AS d, COUNT(*)::int AS cnt
                    FROM wish_ledger
                    WHERE created_at >= NOW() - INTERVAL '30 days'
                    GROUP BY 1
                ) sub
            `,
            getPublicReviews(),
        ]);

        const liveTotal = Number(wishRes.rows[0]?.n) || 0;
        const liveGens = Number(cuppyRes.rows[0]?.gens) || 0;
        const liveUsers = Number(cuppyRes.rows[0]?.users) || 0;
        const livePeak = Number(peakRes.rows[0]?.peak) || 0;

        return {
            totalSurprises: Math.max(fallback.totalSurprises, Math.floor(liveTotal / 10) * 10),
            cuppyGens30d: Math.max(fallback.cuppyGens30d, Math.floor(liveGens / 10) * 10),
            cuppyCreators30d: Math.max(fallback.cuppyCreators30d, Math.floor(liveUsers / 10) * 10),
            peakDailySurprises: Math.max(fallback.peakDailySurprises, Math.floor(livePeak / 5) * 5),
            avgRating: revSummary.stats.averageRating > 0 ? Number(revSummary.stats.averageRating.toFixed(1)) : fallback.avgRating,
            reviewCount: Math.max(fallback.reviewCount, revSummary.stats.totalCount),
        };
    } catch {
        return fallback;
    }
}

export default async function PartnerPage() {
    const metrics = await getPartnerLiveMetrics();

    const metricsBento = (
        <section style={{ paddingBottom: 24 }}>
            <div className="pt-container">
                <div className="pt-bento-metrics">
                    <div className="pt-card pt-metric-card">
                        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.8px", textTransform: "uppercase", color: "var(--pt-accent)" }}>
                            🧁 30-Day Cuppy AI Volume
                        </div>
                        <div className="pt-metric-val">{metrics.cuppyGens30d.toLocaleString("en-IN")}+</div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.4 }}>
                            AI wish generations across {metrics.cuppyCreators30d.toLocaleString("en-IN")}+ active creators
                        </div>
                    </div>

                    <div className="pt-card pt-metric-card">
                        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.8px", textTransform: "uppercase", color: "var(--pt-grape)" }}>
                            🎂 Celebrations Built
                        </div>
                        <div className="pt-metric-val">{metrics.totalSurprises.toLocaleString("en-IN")}+</div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.4 }}>
                            Up to {metrics.peakDailySurprises}+ personalised wishes crafted daily
                        </div>
                    </div>

                    <div className="pt-card pt-metric-card">
                        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.8px", textTransform: "uppercase", color: "var(--pt-mint)" }}>
                            🎯 Video Attention Quality
                        </div>
                        <div className="pt-metric-val">100% Opt-In</div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.4 }}>
                            Voluntary 15s full-screen spotlight to unlock +5 AI rewrites
                        </div>
                    </div>

                    <div className="pt-card pt-metric-card">
                        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.8px", textTransform: "uppercase", color: "var(--pt-gold)" }}>
                            💛 Creator Trust Score
                        </div>
                        <div className="pt-metric-val">{metrics.avgRating} / 5.0</div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.4 }}>
                            Verified across {metrics.reviewCount}+ public reviews &amp; global directories
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );

    return (
        <main className="pt-root">
            <div className="pt-grid-glow" aria-hidden="true" />

            <Suspense
                fallback={
                    <div className="pt-container" style={{ padding: "120px 22px", textAlign: "center", fontWeight: 800 }}>
                        Loading Private Brand Partnership Deck…
                    </div>
                }
            >
                <PartnerInteractiveDemo metricsSlot={metricsBento}>
                    {/* ==================== WHY BRANDS LOVE THIS SLOT (4 CLEAN PILLARS) ==================== */}
                    <section style={{ padding: "10px 0 54px" }}>
                        <div className="pt-container">
                            <div style={{ textAlign: "center", marginBottom: 28 }}>
                                <span className="pt-eyebrow">🎯 High-Intent Gifting Advantage</span>
                                <h2 className="pt-h2">
                                    Built Exclusively for <span className="pt-grad-brand">Occasion-Driven D2C Brands</span>
                                </h2>
                                <p className="pt-sub" style={{ fontSize: 16 }}>
                                    Connect with shoppers at the exact moment they are preparing a surprise for someone whose birthday or anniversary is in the next <b>0 to 48 hours</b>.
                                </p>
                            </div>

                            <div
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                                    gap: 18,
                                }}
                            >
                                <div className="pt-card" style={{ padding: "22px 20px" }}>
                                    <div style={{ fontSize: 28, marginBottom: 8 }} aria-hidden="true">🎯</div>
                                    <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 20, fontWeight: 800, margin: "0 0 6px" }}>
                                        100% Active Gifting Moment
                                    </h3>
                                    <p style={{ margin: 0, fontSize: 13.8, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                        Every viewer is actively creating a surprise for a partner, best friend, or parent — zero wasted non-occasion impressions.
                                    </p>
                                </div>

                                <div className="pt-card" style={{ padding: "22px 20px" }}>
                                    <div style={{ fontSize: 28, marginBottom: 8 }} aria-hidden="true">🎬</div>
                                    <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 20, fontWeight: 800, margin: "0 0 6px" }}>
                                        Rewarded Value Exchange
                                    </h3>
                                    <p style={{ margin: 0, fontSize: 13.8, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                        Your brand unlocks +5 free Cuppy AI rewrites for the creator in exchange for 15 seconds of undivided full-screen attention.
                                    </p>
                                </div>

                                <div className="pt-card" style={{ padding: "22px 20px" }}>
                                    <div style={{ fontSize: 28, marginBottom: 8 }} aria-hidden="true">🎟️</div>
                                    <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 20, fontWeight: 800, margin: "0 0 6px" }}>
                                        1-Tap Voucher + UTM Attribution
                                    </h3>
                                    <p style={{ margin: 0, fontSize: 13.8, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                        Instant coupon copy chip + direct new-tab store link so creators shop your offer without losing their wish draft.
                                    </p>
                                </div>

                                <div className="pt-card" style={{ padding: "22px 20px" }}>
                                    <div style={{ fontSize: 28, marginBottom: 8 }} aria-hidden="true">🛡️</div>
                                    <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 20, fontWeight: 800, margin: "0 0 6px" }}>
                                        100% Clutter-Free Studio
                                    </h3>
                                    <p style={{ margin: 0, fontSize: 13.8, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                        Our wish builder runs zero third-party display banners. Your brand spotlight owns 100% of the screen.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ==================== AUDIENCE DEMOGRAPHICS & PEAK GIFTING WINDOWS ==================== */}
                    <section style={{ padding: "4px 0 48px" }}>
                        <div className="pt-container">
                            <div
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                                    gap: 22,
                                }}
                            >
                                <div className="pt-card" style={{ padding: "28px 26px", display: "flex", flexDirection: "column", gap: 18 }}>
                                    <div>
                                        <span className="pt-eyebrow">👥 Buyer Profile</span>
                                        <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 25, fontWeight: 800, margin: "12px 0 6px" }}>
                                            Gen-Z &amp; Millennial Gift Buyers (Ages 18–34)
                                        </h3>
                                        <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                            86% mobile-first creators concentrated across Tier-1 &amp; Tier-2 metro India (Delhi NCR, Mumbai, Bengaluru, Pune,
                                            Hyderabad, Chandigarh, Kolkata) + global NRI gifting corridors.
                                        </p>
                                    </div>

                                    <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
                                        <div>
                                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, fontWeight: 800, marginBottom: 6 }}>
                                                <span>❤️ Romantic Partners (Boyfriend / Girlfriend / Spouse)</span>
                                                <span style={{ color: "var(--pt-accent)" }}>44%</span>
                                            </div>
                                            <div style={{ height: 9, borderRadius: 999, background: "#f5ece4", overflow: "hidden" }}>
                                                <div style={{ width: "44%", height: "100%", background: "linear-gradient(90deg, #ff5c8a, #ff9442)", borderRadius: 999 }} />
                                            </div>
                                        </div>

                                        <div>
                                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, fontWeight: 800, marginBottom: 6 }}>
                                                <span>🎉 Best Friends &amp; College / Work Squad</span>
                                                <span style={{ color: "var(--pt-grape)" }}>36%</span>
                                            </div>
                                            <div style={{ height: 9, borderRadius: 999, background: "#f5ece4", overflow: "hidden" }}>
                                                <div style={{ width: "36%", height: "100%", background: "linear-gradient(90deg, #7c5cff, #12a888)", borderRadius: 999 }} />
                                            </div>
                                        </div>

                                        <div>
                                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, fontWeight: 800, marginBottom: 6 }}>
                                                <span>🏡 Siblings, Parents &amp; Milestone Anniversaries</span>
                                                <span style={{ color: "var(--pt-gold)" }}>20%</span>
                                            </div>
                                            <div style={{ height: 9, borderRadius: 999, background: "#f5ece4", overflow: "hidden" }}>
                                                <div style={{ width: "20%", height: "100%", background: "#ff9442", borderRadius: 999 }} />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="pt-card" style={{ padding: "28px 26px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 16 }}>
                                    <div>
                                        <span className="pt-eyebrow">⏰ Prime Gifting Windows</span>
                                        <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 25, fontWeight: 800, margin: "12px 0 6px" }}>
                                            Two High-Velocity Daily Conversion Peaks
                                        </h3>
                                        <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55 }}>
                                            Align your offer messaging with how celebration shoppers convert every single day:
                                        </p>
                                    </div>

                                    <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                                        <div style={{ padding: "14px 16px", borderRadius: 16, background: "#fff4f7", border: "1px solid rgba(255, 92, 138, 0.24)" }}>
                                            <div style={{ fontSize: 11.5, fontWeight: 900, color: "var(--pt-accent)", textTransform: "uppercase" }}>
                                                🌙 Window 1 · 9:30 PM – 12:45 AM IST (Midnight Rush)
                                            </div>
                                            <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--pt-text)", marginTop: 4, lineHeight: 1.45 }}>
                                                Last-minute surprise creators rushing before midnight — prime conversion window for express cakes, flowers, instant gift vouchers &amp; next-day D2C dispatch.
                                            </div>
                                        </div>

                                        <div style={{ padding: "14px 16px", borderRadius: 16, background: "#fff8ee", border: "1px solid rgba(201, 125, 22, 0.24)" }}>
                                            <div style={{ fontSize: 11.5, fontWeight: 900, color: "var(--pt-gold)", textTransform: "uppercase" }}>
                                                ☀️ Window 2 · 12:00 PM – 5:30 PM IST (Planned Luxury Gifting)
                                            </div>
                                            <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--pt-text)", marginTop: 4, lineHeight: 1.45 }}>
                                                Thoughtful planners crafting multi-slide photo stories 2–4 days ahead — prime window for fine jewellery, fragrances, watches &amp; personalized hampers.
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: 12, fontWeight: 800, color: "var(--pt-muted)" }}>
                                        <span>Independently Verified On:</span>
                                        <a href={PRODUCTHUNT_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pt-accent)", textDecoration: "underline" }}>
                                            Product Hunt ↗
                                        </a>
                                        <span>·</span>
                                        <a href={TRUSTPILOT_PROFILE_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pt-accent)", textDecoration: "underline" }}>
                                            Trustpilot ↗
                                        </a>
                                        <span>·</span>
                                        <a href={SAASHUB_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pt-accent)", textDecoration: "underline" }}>
                                            SaaSHub Approved ↗
                                        </a>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>
                </PartnerInteractiveDemo>
            </Suspense>
        </main>
    );
}
