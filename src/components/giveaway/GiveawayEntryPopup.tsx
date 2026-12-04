"use client";

import "@/components/giveaway/giveaway.css";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { track } from "@/lib/track";
import {
    GIVEAWAY_HASHTAG,
    GIVEAWAY_REGION_PACKS,
    resolveGiveawayRegion,
    type GiveawayRegion,
} from "@/lib/giveawayTypes";

const POPUP_DISMISS_KEY = "bw_reelfest_popup_ts";
// Popup shows prizes at 54px: use pre-sized 192px WebP thumbs (public/giveaway/thumb) instead of the full photos
const popupThumb = (src: string) => src.replace("/giveaway/", "/giveaway/thumb/").replace(/\.jpe?g$/, ".webp");
const COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours exact

const BLOCKED_PREFIXES = ["/giveaway", "/create", "/wish/", "/w/", "/admin", "/dev/", "/api/"];

function isBlockedRoute(pathname: string | null): boolean {
    if (!pathname) return true;
    return BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

const GLOBAL_REDEEM_BRANDS = [
    { icon: "🛒", name: "$25 Amazon Card", sub: "US · UK · CA · EU · Global" },
    { icon: "🎮", name: "$25 Steam Wallet", sub: "Global Gaming Credit" },
    { icon: "🍎", name: "$25 Apple Gift Card", sub: "App Store & Subscriptions" },
    { icon: "▶️", name: "$25 Google Play", sub: "Apps, Games & Movies" },
];

export function GiveawayEntryPopup() {
    const pathname = usePathname();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [region, setRegion] = useState<GiveawayRegion>("IN");
    const [isUpcoming, setIsUpcoming] = useState(false);

    useEffect(() => {
        if (isBlockedRoute(pathname)) {
            setOpen(false);
            return;
        }

        let cancelled = false;
        let timer: number | undefined;

        try {
            const sp = new URLSearchParams(window.location.search);
            const forcePreview = sp.get("previewPopup") === "1";
            const lastDismissed = Number(window.localStorage.getItem(POPUP_DISMISS_KEY) || "0");
            if (!forcePreview && lastDismissed > 0 && Date.now() - lastDismissed < COOLDOWN_MS) {
                return;
            }

            const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
            const previewCountry = sp.get("previewCountry") || "";
            const localRegion = resolveGiveawayRegion(previewCountry, tz).region;
            setRegion(localRegion);

            const qs = new URLSearchParams();
            if (tz) qs.set("tz", tz);
            if (previewCountry) qs.set("previewCountry", previewCountry);

            fetch(`/api/giveaway?${qs.toString()}`, { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .then(
                    (
                        d: {
                            config?: {
                                active?: boolean;
                                showPromos?: boolean;
                                showPopup?: boolean;
                                phase?: string;
                                startsAt?: string;
                            };
                            region?: GiveawayRegion;
                        } | null,
                    ) => {
                        if (cancelled || !d?.config) return;
                        if (
                            d.config.active === false ||
                            d.config.showPromos === false ||
                            d.config.showPopup === false ||
                            d.config.phase === "ended"
                        ) {
                            return;
                        }
                        const resolvedReg: GiveawayRegion =
                            d.region || resolveGiveawayRegion(previewCountry, tz).region;
                        setRegion(resolvedReg);
                        setIsUpcoming(
                            Boolean(d.config.startsAt && Date.now() < Date.parse(d.config.startsAt)),
                        );

                        timer = window.setTimeout(() => {
                            if (cancelled) return;
                            setOpen(true);
                            track("giveaway_popup_view", { region: resolvedReg });
                        }, 1100);
                    },
                )
                .catch(() => {});
        } catch {
            // ignore storage/browser restrictions
        }

        return () => {
            cancelled = true;
            if (timer) window.clearTimeout(timer);
        };
    }, [pathname]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") dismiss();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, region]);

    const muteFor24h = () => {
        try {
            window.localStorage.setItem(POPUP_DISMISS_KEY, String(Date.now()));
        } catch {
            // ignore
        }
    };

    const dismiss = () => {
        muteFor24h();
        setOpen(false);
        track("giveaway_popup_dismiss", { region });
    };

    const handleJoin = () => {
        muteFor24h();
        setOpen(false);
        track("giveaway_popup_click", { region });
        router.push(region === "IN" ? "/giveaway?from=popup_in" : "/giveaway?from=popup_global");
    };

    if (!open || isBlockedRoute(pathname)) return null;

    const indiaPrizes = GIVEAWAY_REGION_PACKS.IN.prizes;

    return (
        <div
            className="party gw-pop-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gw-pop-title"
            onClick={(e) => {
                if (e.target === e.currentTarget) dismiss();
            }}
        >
            <div className="gw-pop-modal">
                {/* Top Festive Stage Header */}
                <div className="gw-pop-head">
                    <button
                        type="button"
                        className="gw-pop-close"
                        aria-label="Close ReelFest popup for 24 hours"
                        onClick={dismiss}
                    >
                        ✕
                    </button>

                    <div className="gw-pop-badges">
                        <span className="gw-pop-live">
                            <span className="gw-live-dot" aria-hidden="true" />
                            {region === "IN"
                                ? isUpcoming
                                    ? "🇮🇳 REELFEST · OPENS SOON"
                                    : "🇮🇳 INDIA REELFEST · LIVE NOW"
                                : isUpcoming
                                  ? "🌍 GLOBAL REELFEST · OPENS SOON"
                                  : "🌍 WORLDWIDE REELFEST · LIVE NOW"}
                        </span>
                        <span className="gw-pop-bonus">🎥 +15 PTS IN-PERSON BONUS</span>
                    </div>

                    <h2 id="gw-pop-title" className="gw-pop-title">
                        {region === "IN" ? (
                            <>
                                Post a 15–30s Reel,{" "}
                                <span className="gw-hero-grad">Win ₹2,000 Gifts!</span> 🎁
                            </>
                        ) : (
                            <>
                                Post a 15–30s Reel,{" "}
                                <span className="gw-hero-grad">Win a $25 Gift Card!</span> 🎁
                            </>
                        )}
                    </h2>

                    <p className="gw-pop-sub">
                        {region === "IN"
                            ? `Make a free surprise on BirthdayWisher.fun, drop an original 15–30s Instagram Reel (${GIVEAWAY_HASHTAG}), and pick ANY 1 official reward:`
                            : `Make a free surprise on BirthdayWisher.fun & post an original 15–30s Instagram Reel (${GIVEAWAY_HASHTAG}) — instant email delivery worldwide!`}
                    </p>
                </div>

                {/* Regional Gift Showcase Body */}
                <div className="gw-pop-body">
                    {region === "IN" ? (
                        <div className="gw-pop-grid-in">
                            {indiaPrizes.map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    className="gw-pop-gift-card"
                                    onClick={handleJoin}
                                >
                                    <div className="gw-pop-gift-img">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={popupThumb(p.imageSrc)} alt={p.shortTitle} loading="eager" decoding="async" />
                                    </div>
                                    <div className="gw-pop-gift-meta">
                                        <span className="gw-pop-gift-tag">{p.valueLabel}</span>
                                        <b>
                                            {p.emoji} {p.shortTitle}
                                        </b>
                                    </div>
                                </button>
                            ))}
                        </div>
                    ) : (
                        <div className="gw-pop-global-wrap">
                            <div className="gw-pop-global-hero">
                                <div className="gw-pop-global-img">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src="/giveaway/thumb/amazon-pay-card.webp"
                                        alt="$25 USD Official Digital Gift Card"
                                        loading="eager"
                                        decoding="async"
                                    />
                                </div>
                                <div>
                                    <span className="gw-pop-gift-tag">WORLDWIDE INSTANT PRIZE</span>
                                    <h3 style={{ margin: "4px 0 3px", fontSize: 19, fontWeight: 900 }}>
                                        💳 $25 USD Official Digital Gift Card
                                    </h3>
                                    <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: "var(--p-muted)" }}>
                                        Delivered straight to your email within 48h — zero shipping or customs!
                                    </p>
                                </div>
                            </div>

                            <div className="gw-pop-global-brands">
                                {GLOBAL_REDEEM_BRANDS.map((b) => (
                                    <div key={b.name} className="gw-pop-brand-pill">
                                        <span style={{ fontSize: 18 }} aria-hidden="true">{b.icon}</span>
                                        <div>
                                            <b>{b.name}</b>
                                            <small>{b.sub}</small>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="gw-pop-actions">
                        <button type="button" className="bw-btn gw-btn-gold gw-pop-cta" onClick={handleJoin}>
                            {region === "IN"
                                ? "🎟️ Join ReelFest & Claim VIP Pass →"
                                : "🎟️ Join ReelFest ($25 USD Prize) →"}
                        </button>
                        <button type="button" className="gw-pop-later" onClick={dismiss}>
                            Maybe Later (Hide for 24h)
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
