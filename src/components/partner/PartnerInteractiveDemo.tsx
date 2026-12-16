"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BrandMark } from "@/components/party/BrandLogo";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/site";
import { track } from "@/lib/track";
import type { PartnerTierId } from "@/app/api/partner-inquiry/route";

interface BrandPreset {
    id: string;
    label: string;
    emoji: string;
    tagline: string;
    offer: string;
    couponCode: string;
    ctaLabel: string;
    accentA: string;
    accentB: string;
    accentC: string;
    pillars: [string, string, string];
}

const BRAND_PRESETS: BrandPreset[] = [
    {
        id: "jewellery",
        label: "Fine Jewellery",
        emoji: "💍",
        tagline: "Handcrafted Fine Jewellery & Signature Gifting",
        offer: "Flat 15% OFF Birthday & Anniversary Jewellery Collection",
        couponCode: "BDAY15",
        ctaLabel: "Shop Birthday Collection",
        accentA: "#ff5c8a",
        accentB: "#f5d08a",
        accentC: "#8b6cff",
        pillars: ["Certified Fine Quality", "Luxury Gift Box Included", "Express Pan-India Delivery"],
    },
    {
        id: "cakes",
        label: "Cakes & Florals",
        emoji: "🎂",
        tagline: "Midnight Designer Cakes & Fresh Floral Bouquets",
        offer: "Flat 20% OFF Same-Day Midnight Cake & Floral Combos",
        couponCode: "MIDNIGHT20",
        ctaLabel: "Order Midnight Delivery",
        accentA: "#ff5c8a",
        accentB: "#ff9f43",
        accentC: "#f5d08a",
        pillars: ["2-Hour Midnight Delivery", "100+ Cities Covered", "Handwritten Gift Card"],
    },
    {
        id: "perfumes",
        label: "Fragrances & Beauty",
        emoji: "🌸",
        tagline: "Signature Eau De Parfum & Luxury Beauty Gift Sets",
        offer: "Buy 1 Get 1 Free on Signature Perfume Discovery Gift Boxes",
        couponCode: "GIFTSET",
        ctaLabel: "Explore Gift Boxes",
        accentA: "#8b6cff",
        accentB: "#2ed8b6",
        accentC: "#f5d08a",
        pillars: ["Long-Lasting EDP Blends", "Rigid Gift Sleeve", "Bestselling Gift Pick"],
    },
    {
        id: "hampers",
        label: "Gourmet & Hampers",
        emoji: "🍫",
        tagline: "Artisanal Chocolates & Personalized Keepsake Hampers",
        offer: "Flat ₹250 OFF Custom Personalized Birthday Gift Hampers",
        couponCode: "SWEET250",
        ctaLabel: "Build Custom Hamper",
        accentA: "#e2a94b",
        accentB: "#ff5c8a",
        accentC: "#7c5cff",
        pillars: ["Artisanal Assortment", "Custom Name Ribbon", "Temperature-Safe Dispatch"],
    },
    {
        id: "fashion",
        label: "Watches & Lifestyle",
        emoji: "⌚",
        tagline: "Watches, Accessories & Everyday Luxury Gifting",
        offer: "Extra ₹500 OFF Birthday Watches & Lifestyle Editions",
        couponCode: "GIFT500",
        ctaLabel: "Shop Gift Editions",
        accentA: "#2ed8b6",
        accentB: "#8b6cff",
        accentC: "#f5d08a",
        pillars: ["Signature Unboxing", "Easy Gift Exchange", "Priority Express Shipping"],
    },
];

interface DropdownOption<T extends string = string> {
    value: T;
    emoji: string;
    label: string;
    sub: string;
}

const VERTICAL_OPTIONS: DropdownOption[] = [
    {
        value: "jewellery",
        emoji: "💍",
        label: "Fine Jewellery & Silver",
        sub: "Rings, pendants & milestone keepsakes",
    },
    {
        value: "cakes",
        emoji: "🎂",
        label: "Cakes, Florals & Midnight Gifting",
        sub: "Express cakes, bouquets & same-day delivery",
    },
    {
        value: "perfumes",
        emoji: "🌸",
        label: "Fragrances, Beauty & Personal Care",
        sub: "Perfume gift boxes, skincare & cosmetics",
    },
    {
        value: "hampers",
        emoji: "🍫",
        label: "Chocolates & Bespoke Hampers",
        sub: "Artisanal truffles & personalized gift boxes",
    },
    {
        value: "fashion",
        emoji: "⌚",
        label: "Watches, Fashion & Lifestyle",
        sub: "Timepieces, accessories & travel gear",
    },
    {
        value: "other",
        emoji: "🎁",
        label: "Other D2C Gifting Brand",
        sub: "Gadgets, experiences, vouchers & lifestyle",
    },
];

const PACKAGE_OPTIONS: DropdownOption<PartnerTierId>[] = [
    {
        value: "pilot_7d",
        emoji: "🧪",
        label: "7-Day Performance Pilot",
        sub: "Direct 7-day slot · Fast ROAS validation",
    },
    {
        value: "partner_30d",
        emoji: "🚀",
        label: "30-Day Featured Gift Partner",
        sub: "Video slot + Post-share gift card (Recommended)",
    },
    {
        value: "category_exclusive",
        emoji: "👑",
        label: "Exclusive Category Takeover",
        sub: "100% category lockout · Zero competitors",
    },
];

function PremiumDropdown<T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: T;
    options: DropdownOption<T>[];
    onChange: (next: T) => void;
}) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement | null>(null);

    const selected = useMemo(
        () => options.find((o) => o.value === value) || options[0],
        [options, value],
    );

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-text)" }}>{label}</span>
            <div className="pt-dd" ref={wrapRef}>
                <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    className={`pt-dd-trigger ${open ? "is-open" : ""}`}
                    onClick={() => setOpen((prev) => !prev)}
                >
                    <span className="pt-dd-trig-left">
                        <span className="pt-dd-icon" aria-hidden="true">
                            {selected.emoji}
                        </span>
                        <span className="pt-dd-label">{selected.label}</span>
                    </span>
                    <svg
                        className="pt-dd-chevron"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                    >
                        <path
                            d="M6 9l6 6 6-6"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                </button>

                {open && (
                    <div className="pt-dd-menu" role="listbox" aria-label={label}>
                        {options.map((opt) => {
                            const isSel = opt.value === selected.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    role="option"
                                    aria-selected={isSel}
                                    className={`pt-dd-option ${isSel ? "is-selected" : ""}`}
                                    onClick={() => {
                                        onChange(opt.value);
                                        setOpen(false);
                                    }}
                                >
                                    <span className="pt-dd-opt-main">
                                        <span className="pt-dd-icon" aria-hidden="true">
                                            {opt.emoji}
                                        </span>
                                        <span style={{ minWidth: 0 }}>
                                            <div className="pt-dd-opt-title">{opt.label}</div>
                                            <div className="pt-dd-opt-sub">{opt.sub}</div>
                                        </span>
                                    </span>
                                    {isSel && (
                                        <span className="pt-dd-check" aria-hidden="true">
                                            ✓
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

const CUPPY_MASCOT = (
    <svg viewBox="0 0 64 64" width="100%" height="100%" fill="none" aria-hidden="true">
        <path d="M16 34h32l-4 20a4 4 0 0 1-3.9 3.2H23.9A4 4 0 0 1 20 54l-4-20Z" fill="#FF9F43" />
        <path d="M22 34v23M32 34v23M42 34v23" stroke="#E67E22" strokeWidth="2" strokeLinecap="round" opacity=".55" />
        <path
            d="M14 31c0-6 4.5-10 10-10 .8-5 5-8.5 10.5-8.5S44.2 16 45 21c4.2.8 7 4.4 7 9.2 0 3.8-2.8 6.8-6.6 6.8H19.8C16.5 37 14 34.4 14 31Z"
            fill="#FF5C8A"
        />
        <circle cx="33" cy="11" r="4" fill="#FF2E63" />
        <path d="M33 7c1.5-2.5 4-3 5.5-2" stroke="#2ED8B6" strokeWidth="2" strokeLinecap="round" />
        <circle cx="26" cy="28" r="2.2" fill="#2B2240" />
        <circle cx="38" cy="28" r="2.2" fill="#2B2240" />
        <circle cx="26.7" cy="27.3" r=".7" fill="#fff" />
        <circle cx="38.7" cy="27.3" r=".7" fill="#fff" />
        <path d="M29.5 31.5c1.4 1.6 3.6 1.6 5 0" stroke="#2B2240" strokeWidth="2" strokeLinecap="round" />
    </svg>
);

const SPONSOR_TIERS: Array<{
    id: PartnerTierId;
    badge: string;
    emoji: string;
    title: string;
    shortCta: string;
    subtitle: string;
    cadence: string;
    featured?: boolean;
    perks: string[];
}> = [
    {
        id: "pilot_7d",
        badge: "Fast ROAS Validation",
        emoji: "🧪",
        title: "7-Day Performance Pilot",
        shortCta: "7-Day Pilot",
        subtitle: "Validate real coupon redemptions, completion rate & outbound buyer clicks across 7 full nights of live celebration traffic.",
        cadence: "7-Day Direct Slot · Zero Agency Retainer",
        perks: [
            "15s Non-Skippable Cuppy AI Rewarded Video Slot inside /create",
            "1-Tap Coupon Copy Voucher + Direct UTM 'Shop Now' CTA",
            "100% Voluntary User-Initiated Views (zero accidental banner taps)",
            "Day-7 Verified Attribution Report: Views, Completions, Copies & Clicks",
        ],
    },
    {
        id: "partner_30d",
        badge: "Recommended for D2C Brands",
        emoji: "🚀",
        title: "30-Day Featured Gift Partner",
        shortCta: "30-Day Partner",
        subtitle: "Capture gift buyers twice: mid-creation inside Cuppy AI AND on the Finish screen right after they share their WhatsApp link.",
        cadence: "30-Day Dual-Placement Takeover · Highest ROI",
        featured: true,
        perks: [
            "Priority Share-of-Voice in the 15s Cuppy AI Rewarded Video Slot (Full Month)",
            "Bonus Placement #2: Post-Share 'Pair With a Real Gift' Card on Finish Screen",
            "Occasion Context Matching (Birthday Surprises & Wedding Anniversary Creators)",
            "Weekly Telemetry Snapshots + 1 Mid-Campaign Creative / Offer Refresh Included",
        ],
    },
    {
        id: "category_exclusive",
        badge: "100% Category Lockout",
        emoji: "👑",
        title: "Exclusive Category Takeover",
        shortCta: "Category Lockout",
        subtitle: "Lock out every competing brand in your category (e.g. Sole Jewellery Partner or Sole Cake & Floral Partner).",
        cadence: "30–90 Day Category Lock · 1 Brand Per Vertical",
        perks: [
            "100% Competitor Lockout — zero rival brands from your vertical shown anywhere",
            "100% Exclusive Ownership of Cuppy AI Video Slot + Post-Share Gift Card",
            "'Official Gifting Partner' Co-Branded Badge inside the Creator Studio",
            "Custom Coupon Attribution + Founder-Desk Priority Creative Support",
        ],
    },
];

const MANDATORY_NON_SKIP_SECONDS = 15;

function sanitizeExternalUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) return `https://${trimmed}`;
    return "";
}

function looksLikeDirectVideoFile(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("blob:")) return true;
    try {
        const u = new URL(trimmed);
        if (u.protocol !== "https:") return false;
        return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(u.pathname);
    } catch {
        return false;
    }
}

export function PartnerInteractiveDemo({
    metricsSlot,
    children,
}: {
    metricsSlot?: ReactNode;
    children?: ReactNode;
}) {
    const [activePresetId, setActivePresetId] = useState<string>(BRAND_PRESETS[0].id);
    const [brandName, setBrandName] = useState<string>("");
    const [offerText, setOfferText] = useState<string>(BRAND_PRESETS[0].offer);
    const [couponCode, setCouponCode] = useState<string>(BRAND_PRESETS[0].couponCode);
    const [shopUrl, setShopUrl] = useState<string>("");

    // Custom video support: instant local Reel upload (blob:) OR verified direct .mp4 URL
    const [remoteVideoInput, setRemoteVideoInput] = useState<string>("");
    const [uploadedVideoBlobUrl, setUploadedVideoBlobUrl] = useState<string>("");
    const [uploadedVideoName, setUploadedVideoName] = useState<string>("");
    const [videoLoadFailed, setVideoLoadFailed] = useState<boolean>(false);
    const [videoMuted, setVideoMuted] = useState<boolean>(true);

    // Built-in film duration mode (15s standard non-skippable vs 25s extended reel where Skip unlocks at 15s)
    const [demoDurationMode, setDemoDurationMode] = useState<15 | 25>(15);

    // Phone mockup tab ("placement1" = Cuppy AI Video Gate, "placement2" = Post-Share Finish Card)
    const [phonePlacementTab, setPhonePlacementTab] = useState<"placement1" | "placement2">("placement1");

    // Full-screen Brand Video Player state (Strict 15s non-skippable lock; >15s reveals top Skip button)
    const [videoModalOpen, setVideoModalOpen] = useState(false);
    const [elapsedSec, setElapsedSec] = useState(0);
    const [totalDurationSec, setTotalDurationSec] = useState(15);
    const [videoCompleted, setVideoCompleted] = useState(false);
    const [couponCopied, setCouponCopied] = useState(false);
    const [ctaClickedToast, setCtaClickedToast] = useState(false);

    // Lead capture form state
    const [selectedTier, setSelectedTier] = useState<PartnerTierId>("partner_30d");
    const [leadBrand, setLeadBrand] = useState<string>("");
    const [leadContact, setLeadContact] = useState<string>("");
    const [leadWebsite, setLeadWebsite] = useState<string>("");
    const [leadCategory, setLeadCategory] = useState<string>(BRAND_PRESETS[0].id);
    const [leadNotes, setLeadNotes] = useState<string>("");
    const [leadBusy, setLeadBusy] = useState(false);
    const [leadError, setLeadError] = useState<string>("");
    const [leadSuccessId, setLeadSuccessId] = useState<string>("");

    const formSectionRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const videoElRef = useRef<HTMLVideoElement | null>(null);

    const activePreset = useMemo(
        () => BRAND_PRESETS.find((p) => p.id === activePresetId) || BRAND_PRESETS[0],
        [activePresetId],
    );

    useEffect(() => {
        return () => {
            if (uploadedVideoBlobUrl) {
                URL.revokeObjectURL(uploadedVideoBlobUrl);
            }
        };
    }, [uploadedVideoBlobUrl]);

    const activePlayableVideoSrc = useMemo(() => {
        if (videoLoadFailed) return "";
        if (uploadedVideoBlobUrl) return uploadedVideoBlobUrl;
        if (looksLikeDirectVideoFile(remoteVideoInput)) return remoteVideoInput.trim();
        return "";
    }, [uploadedVideoBlobUrl, remoteVideoInput, videoLoadFailed]);

    const nonMp4Hint = useMemo(() => {
        const trimmed = remoteVideoInput.trim();
        if (!trimmed || uploadedVideoBlobUrl) return "";
        if (!looksLikeDirectVideoFile(trimmed)) {
            return "Webpage/Instagram links aren't raw .mp4 files — showing our built-in Luxury Motion Film! Use 'Select .MP4 Reel' above to test a video file from your device.";
        }
        if (videoLoadFailed) {
            return "Could not stream that remote URL — automatically switched to our Luxury Motion Film so your preview stays seamless.";
        }
        return "";
    }, [remoteVideoInput, uploadedVideoBlobUrl, videoLoadFailed]);

    const applyPreset = (preset: BrandPreset) => {
        setActivePresetId(preset.id);
        setOfferText(preset.offer);
        setCouponCode(preset.couponCode);
        setLeadCategory(preset.id);
        setCouponCopied(false);
    };

    const handleLocalVideoFile = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (uploadedVideoBlobUrl) {
            URL.revokeObjectURL(uploadedVideoBlobUrl);
        }
        const blobUrl = URL.createObjectURL(file);
        setUploadedVideoBlobUrl(blobUrl);
        setUploadedVideoName(file.name);
        setVideoLoadFailed(false);
    };

    const clearUploadedVideo = () => {
        if (uploadedVideoBlobUrl) {
            URL.revokeObjectURL(uploadedVideoBlobUrl);
        }
        setUploadedVideoBlobUrl("");
        setUploadedVideoName("");
        setVideoLoadFailed(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const displayBrand = brandName.trim() || "Your Brand";
    const displayOffer = offerText.trim() || activePreset.offer;
    const displayCode = (couponCode.trim() || activePreset.couponCode).toUpperCase();

    const startVideoExperience = useCallback(() => {
        const initialTotal = activePlayableVideoSrc ? 15 : demoDurationMode;
        setElapsedSec(0);
        setTotalDurationSec(initialTotal);
        setVideoCompleted(false);
        setCouponCopied(false);
        setCtaClickedToast(false);
        setVideoModalOpen(true);
        track("partner_demo_play", {
            brand: (brandName.trim() || "universal").slice(0, 32),
            cat: activePresetId,
        });
    }, [activePlayableVideoSrc, activePresetId, brandName, demoDurationMode]);

    // Timer drives the built-in Brand Film (when no <video> element is mounted)
    useEffect(() => {
        if (!videoModalOpen || activePlayableVideoSrc || videoCompleted) return;
        if (elapsedSec >= totalDurationSec) {
            setVideoCompleted(true);
            return;
        }
        const timer = window.setTimeout(() => {
            setElapsedSec((prev) => {
                const next = prev + 1;
                if (next >= totalDurationSec) {
                    setVideoCompleted(true);
                }
                return next;
            });
        }, 1000);
        return () => window.clearTimeout(timer);
    }, [videoModalOpen, activePlayableVideoSrc, elapsedSec, totalDurationSec, videoCompleted]);

    // Strict Non-Skippable Calculation:
    // First 15 seconds (or full duration if video < 15s) are 100% locked — zero Skip button, zero Close button.
    // If video is > 15s (e.g. 25s or 30s Reel), right after 15s a "Skip Ad →" button appears in the top bar!
    const mandatoryLockSec = Math.min(MANDATORY_NON_SKIP_SECONDS, Math.max(1, totalDurationSec));
    const isLockedNonSkippable = !videoCompleted && elapsedSec < mandatoryLockSec;
    const lockSecondsRemaining = Math.max(0, mandatoryLockSec - elapsedSec);
    const rewardUnlocked = videoCompleted || elapsedSec >= mandatoryLockSec;
    const isExtendedReelPlayingAfter15 = totalDurationSec > MANDATORY_NON_SKIP_SECONDS && rewardUnlocked && !videoCompleted;
    const remainingTotalSec = Math.max(0, totalDurationSec - elapsedSec);

    const handleSkipExtendedVideo = () => {
        if (isLockedNonSkippable) return;
        if (videoElRef.current) {
            videoElRef.current.pause();
        }
        setVideoCompleted(true);
        setElapsedSec(totalDurationSec);
    };

    const handleSafeCloseModal = () => {
        // Strictly block closing during the mandatory first 15 seconds
        if (isLockedNonSkippable) return;
        setVideoModalOpen(false);
    };

    const copyCoupon = async () => {
        const cleanCode = displayCode || "BDAY15";
        try {
            await navigator.clipboard.writeText(cleanCode);
        } catch {
            // ignore
        }
        setCouponCopied(true);
        track("partner_demo_cta", { action: "copy_coupon", code: cleanCode.slice(0, 20) });
        window.setTimeout(() => setCouponCopied(false), 2600);
    };

    const jumpToBooking = (tier?: PartnerTierId) => {
        if (isLockedNonSkippable) return;
        if (tier) setSelectedTier(tier);
        if (!leadBrand.trim() && brandName.trim()) {
            setLeadBrand(brandName.trim());
        }
        setVideoModalOpen(false);
        formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const handleShopCtaClick = () => {
        track("partner_demo_cta", { action: "shop_click", brand: displayBrand.slice(0, 32) });
        const target = sanitizeExternalUrl(shopUrl);
        if (target.startsWith("http")) {
            window.open(target, "_blank", "noopener,noreferrer");
        } else {
            setCtaClickedToast(true);
            window.setTimeout(() => setCtaClickedToast(false), 3400);
        }
    };

    const submitLead = async (e: React.FormEvent) => {
        e.preventDefault();
        setLeadError("");
        if (leadBrand.trim().length < 2) {
            setLeadError("Please enter your Brand Name.");
            return;
        }
        if (leadContact.trim().length < 5) {
            setLeadError("Please enter your Work Email or WhatsApp number.");
            return;
        }

        setLeadBusy(true);
        try {
            const res = await fetch("/api/partner-inquiry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    brandName: leadBrand.trim(),
                    contact: leadContact.trim(),
                    website: leadWebsite.trim() || shopUrl.trim(),
                    category: leadCategory,
                    tier: selectedTier,
                    notes: leadNotes.trim(),
                    source: "private_deck",
                }),
            });
            const data = (await res.json().catch(() => ({}))) as { ok?: boolean; inquiryId?: string; error?: string };
            if (!res.ok || !data.ok) {
                setLeadError(data.error || "Could not submit right now. Please email hello@birthdaywisher.fun directly.");
                return;
            }
            setLeadSuccessId(data.inquiryId || "ok");
            track("partner_inquiry", { tier: selectedTier, category: leadCategory });
        } catch {
            setLeadError("Network error — please try again or email hello@birthdaywisher.fun.");
        } finally {
            setLeadBusy(false);
        }
    };

    // 3-Segment Story Progress Calculation mapped smoothly across totalDurationSec
    const segLen = Math.max(1, totalDurationSec / 3);
    const segFill = (segIndex: 0 | 1 | 2) => {
        if (videoCompleted) return 100;
        const start = segIndex * segLen;
        if (elapsedSec <= start) return 0;
        if (elapsedSec >= start + segLen) return 100;
        return Math.round(((elapsedSec - start) / segLen) * 100);
    };

    return (
        <>
            {/* ==================== PRIVATE EXECUTIVE TOPBAR ==================== */}
            <header className="pt-topbar">
                <div className="pt-topbar-in">
                    <div className="pt-brand-lockup">
                        <BrandMark size={30} />
                        <span className="pt-brand-name">
                            BirthdayWisher<b>.fun</b>
                        </span>
                        <span className="pt-private-pill">
                            <span aria-hidden="true">🔒</span>
                            <span>Private Brand Deck</span>
                        </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                        <span className="pt-status-pill">
                            <span className="pt-live-dot" />
                            <span>Direct Brand Slots Open · 0% Ad-Network Cut</span>
                        </span>
                        <a href="#book-pilot" className="pt-btn pt-btn-primary pt-btn-sm">
                            Reserve Pilot →
                        </a>
                    </div>
                </div>
            </header>

            {/* ==================== EXECUTIVE HERO ==================== */}
            <section style={{ padding: "52px 0 32px", textAlign: "center" }}>
                <div className="pt-container">
                    <div className="pt-eyebrow">
                        <span>🎁</span>
                        <span>Official D2C Brand Sponsorship Brief · Invite Only</span>
                    </div>

                    <h1 className="pt-h1">
                        Own the Exact <span className="pt-grad-brand">180 Seconds</span> Before Someone Buys a Birthday Gift.
                    </h1>

                    <p className="pt-sub">
                        Every creator inside <b style={{ color: "var(--pt-text)" }}>Cuppy AI on BirthdayWisher.fun</b> is actively
                        crafting a birthday or wedding anniversary surprise for their partner, best friend, or family member right now —
                        putting your brand at the single highest-intent gifting moment online.
                    </p>

                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 12, marginTop: 26 }}>
                        <button type="button" onClick={startVideoExperience} className="pt-btn pt-btn-primary">
                            🎬 Experience Live 15s Brand Video Slot
                        </button>
                        <a href="#live-studio" className="pt-btn pt-btn-ghost">
                            🎛️ Preview Your Brand Live
                        </a>
                    </div>
                </div>
            </section>

            {metricsSlot}

            {/* ==================== UNIVERSAL INTERACTIVE LIVE STUDIO + IPHONE 16 PRO MOCKUP ==================== */}
            <section id="live-studio" style={{ padding: "40px 0 60px" }}>
                <div className="pt-container">
                    <div style={{ textAlign: "center", marginBottom: 28 }}>
                        <span className="pt-eyebrow">🎬 Interactive Live Placement Studio</span>
                        <h2 className="pt-h2">
                            Preview <span className="pt-grad-brand">{displayBrand}</span> Inside Our Creator Studio
                        </h2>
                        <p className="pt-sub" style={{ fontSize: 16 }}>
                            Select your gifting vertical, type your brand name &amp; offer, or select any Reel (<code>.mp4</code>) from your
                            device to test our strict <b>15s non-skippable lock</b> (videos longer than 15s automatically unlock a top Skip button after 15s).
                        </p>
                    </div>

                    {/* 5 Universal Gifting Category Presets */}
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 9, marginBottom: 26 }}>
                        {BRAND_PRESETS.map((preset) => {
                            const active = preset.id === activePresetId;
                            return (
                                <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => applyPreset(preset)}
                                    style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 7,
                                        padding: "10px 16px",
                                        borderRadius: 999,
                                        cursor: "pointer",
                                        fontWeight: 800,
                                        fontSize: 13.5,
                                        color: active ? "#ffffff" : "var(--pt-text)",
                                        background: active
                                            ? "linear-gradient(135deg, #ff5c8a 0%, #ff8a4c 100%)"
                                            : "#ffffff",
                                        border: active ? "1.5px solid transparent" : "1.5px solid rgba(34, 23, 58, 0.12)",
                                        boxShadow: active
                                            ? "0 10px 24px rgba(255, 92, 138, 0.28)"
                                            : "0 4px 12px rgba(34, 23, 58, 0.04)",
                                        transition: "all 0.2s ease",
                                    }}
                                >
                                    <span>{preset.emoji}</span>
                                    <span>{preset.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="pt-studio-grid">
                        {/* LEFT PANEL: Universal Brand Customizer */}
                        <div className="pt-card" style={{ padding: "28px 26px", display: "flex", flexDirection: "column", gap: 16 }}>
                            <div>
                                <div style={{ fontSize: 11.5, fontWeight: 900, letterSpacing: "0.9px", textTransform: "uppercase", color: "var(--pt-accent)" }}>
                                    Live Creative Sandbox
                                </div>
                                <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 24, fontWeight: 800, margin: "4px 0 0", color: "var(--pt-text)" }}>
                                    Test Your Own Brand &amp; Offer
                                </h3>
                            </div>

                            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 12 }}>
                                    <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-muted)" }}>Your Brand Name</span>
                                        <input
                                            type="text"
                                            className="pt-input"
                                            value={brandName}
                                            maxLength={60}
                                            onChange={(e) => setBrandName(e.target.value)}
                                            placeholder="Type your brand name..."
                                        />
                                    </label>
                                    <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-muted)" }}>Exclusive Creator Code</span>
                                        <input
                                            type="text"
                                            className="pt-input"
                                            value={couponCode}
                                            maxLength={20}
                                            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                                            placeholder="BDAY15"
                                            style={{ color: "var(--pt-accent)", fontWeight: 900, letterSpacing: "0.7px" }}
                                        />
                                    </label>
                                </div>

                                <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                    <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-muted)" }}>Birthday / Gifting Offer Headline</span>
                                    <input
                                        type="text"
                                        className="pt-input"
                                        value={offerText}
                                        maxLength={110}
                                        onChange={(e) => setOfferText(e.target.value)}
                                        placeholder="Flat 15% OFF Birthday Gifting Collection + Free Gift Wrap"
                                    />
                                </label>

                                <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                    <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-muted)" }}>
                                        Destination Product / Store URL (Opens safely in new tab with UTM)
                                    </span>
                                    <input
                                        type="url"
                                        className="pt-input"
                                        value={shopUrl}
                                        maxLength={160}
                                        onChange={(e) => setShopUrl(e.target.value)}
                                        placeholder="https://yourbrand.com/collections/gifts"
                                    />
                                </label>

                                {/* Instant Local Reel File Drop + Optional Direct MP4 + 15s vs 25s Skip Rule Tester */}
                                <div
                                    style={{
                                        padding: "14px 15px",
                                        borderRadius: 16,
                                        background: "#fff6ee",
                                        border: "1.5px dashed rgba(232, 62, 114, 0.32)",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 10,
                                    }}
                                >
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                                        <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                                            <div style={{ fontSize: 12.5, fontWeight: 900, color: "var(--pt-accent)" }}>
                                                🎞️ Test Your Actual Reel Video (15s Lock · &gt;15s Auto-Skip Option)
                                            </div>
                                            <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--pt-muted)" }}>
                                                {uploadedVideoName
                                                    ? `Loaded reel: ${uploadedVideoName} (First 15s non-skippable; Skip appears after 15s if longer)`
                                                    : "First 15 seconds are 100% non-skippable. If a brand provides a 20s–30s Reel, a Skip button unlocks at the top after 15s."}
                                            </div>
                                        </div>

                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept="video/mp4,video/webm,video/quicktime"
                                            onChange={handleLocalVideoFile}
                                            style={{ display: "none" }}
                                        />

                                        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                                            <button
                                                type="button"
                                                onClick={() => fileInputRef.current?.click()}
                                                className="pt-btn pt-btn-ghost pt-btn-sm"
                                            >
                                                📁 {uploadedVideoName ? "Change .MP4" : "Select .MP4 Reel"}
                                            </button>
                                            {uploadedVideoName && (
                                                <button
                                                    type="button"
                                                    onClick={clearUploadedVideo}
                                                    className="pt-btn pt-btn-ghost pt-btn-sm"
                                                >
                                                    ✕ Reset
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {!uploadedVideoName && (
                                        <>
                                            <input
                                                type="url"
                                                className="pt-input"
                                                value={remoteVideoInput}
                                                maxLength={240}
                                                onChange={(e) => {
                                                    setRemoteVideoInput(e.target.value);
                                                    setVideoLoadFailed(false);
                                                }}
                                                placeholder="Or paste a direct CDN .mp4 file link (optional)"
                                                style={{ padding: "9px 12px", fontSize: 12.5, background: "#ffffff" }}
                                            />

                                            {/* Built-in Duration Simulator Toggle so brands can test both 15s & >15s Skip behavior */}
                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                                                <span style={{ fontSize: 11.5, fontWeight: 800, color: "var(--pt-muted)" }}>
                                                    Built-in Demo Length:
                                                </span>
                                                <div style={{ display: "inline-flex", gap: 6 }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDemoDurationMode(15)}
                                                        style={{
                                                            padding: "5px 11px",
                                                            borderRadius: 999,
                                                            border: demoDurationMode === 15 ? "1.5px solid var(--pt-pink)" : "1px solid rgba(34,23,58,0.14)",
                                                            background: demoDurationMode === 15 ? "#fff0f5" : "#ffffff",
                                                            color: demoDurationMode === 15 ? "var(--pt-accent)" : "var(--pt-muted)",
                                                            fontSize: 11.5,
                                                            fontWeight: 800,
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        🔒 15s Cut (Full Non-Skip)
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDemoDurationMode(25)}
                                                        style={{
                                                            padding: "5px 11px",
                                                            borderRadius: 999,
                                                            border: demoDurationMode === 25 ? "1.5px solid var(--pt-pink)" : "1px solid rgba(34,23,58,0.14)",
                                                            background: demoDurationMode === 25 ? "#fff0f5" : "#ffffff",
                                                            color: demoDurationMode === 25 ? "var(--pt-accent)" : "var(--pt-muted)",
                                                            fontSize: 11.5,
                                                            fontWeight: 800,
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        ⏭️ 25s Reel (Skip Unlocks @ 15s)
                                                    </button>
                                                </div>
                                            </div>
                                        </>
                                    )}

                                    {nonMp4Hint && (
                                        <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--pt-gold)", lineHeight: 1.4 }}>
                                            💡 {nonMp4Hint}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
                                <button
                                    type="button"
                                    onClick={startVideoExperience}
                                    className="pt-btn pt-btn-primary"
                                    style={{ flex: "1 1 220px" }}
                                >
                                    🎬 Launch Brand Video Demo
                                </button>
                                <button
                                    type="button"
                                    onClick={() => jumpToBooking("partner_30d")}
                                    className="pt-btn pt-btn-ghost"
                                >
                                    🚀 Check Slot Availability
                                </button>
                            </div>
                        </div>

                        {/* RIGHT PANEL: Titanium iPhone 16 Pro Live Creator Studio Mockup (Light Studio UI) */}
                        <div className="pt-phone-wrap">
                            <div
                                style={{
                                    display: "inline-flex",
                                    flexWrap: "wrap",
                                    justifyContent: "center",
                                    padding: 4,
                                    borderRadius: 999,
                                    background: "#ffffff",
                                    border: "1.5px solid rgba(34, 23, 58, 0.11)",
                                    boxShadow: "0 6px 18px rgba(34, 23, 58, 0.05)",
                                    gap: 4,
                                }}
                            >
                                <button
                                    type="button"
                                    onClick={() => setPhonePlacementTab("placement1")}
                                    style={{
                                        padding: "7px 14px",
                                        borderRadius: 999,
                                        border: "none",
                                        cursor: "pointer",
                                        fontSize: 12,
                                        fontWeight: 900,
                                        background: phonePlacementTab === "placement1" ? "var(--pt-pink)" : "transparent",
                                        color: phonePlacementTab === "placement1" ? "#ffffff" : "var(--pt-muted)",
                                    }}
                                >
                                    🎬 Placement 1: Cuppy AI Video
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPhonePlacementTab("placement2")}
                                    style={{
                                        padding: "7px 14px",
                                        borderRadius: 999,
                                        border: "none",
                                        cursor: "pointer",
                                        fontSize: 12,
                                        fontWeight: 900,
                                        background: phonePlacementTab === "placement2" ? "var(--pt-grape)" : "transparent",
                                        color: phonePlacementTab === "placement2" ? "#ffffff" : "var(--pt-muted)",
                                    }}
                                >
                                    🎁 Placement 2: Post-Share Card
                                </button>
                            </div>

                            <div className="pt-phone-frame">
                                <div className="pt-phone-screen">
                                    <div className="pt-dynamic-island">
                                        <div className="pt-island-lens" />
                                    </div>

                                    <div
                                        style={{
                                            padding: "7px 16px 9px",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            borderBottom: "1px solid rgba(34, 23, 58, 0.08)",
                                            fontSize: 11.5,
                                            fontWeight: 800,
                                            color: "#6b6380",
                                        }}
                                    >
                                        <span>birthdaywisher.fun/create</span>
                                        <span style={{ color: "#12a888" }}>● Ad-Free Studio</span>
                                    </div>

                                    {phonePlacementTab === "placement1" ? (
                                        <div style={{ padding: "15px 14px", display: "flex", flexDirection: "column", gap: 12, flex: 1, justifyContent: "space-between" }}>
                                            <div
                                                style={{
                                                    padding: "11px 13px",
                                                    borderRadius: 15,
                                                    background: "#ffffff",
                                                    border: "1px dashed rgba(34, 23, 58, 0.14)",
                                                }}
                                            >
                                                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 900, color: "#e83e72", textTransform: "uppercase", marginBottom: 4 }}>
                                                    <span>Creator Writing Birthday Surprise</span>
                                                    <span>11:42 PM IST</span>
                                                </div>
                                                <div style={{ fontSize: 12.5, color: "#2b2240", fontWeight: 700, lineHeight: 1.45 }}>
                                                    &ldquo;Happy Birthday Ananya! Every memory with you feels special, and tonight I wanted to surprise you with...&rdquo;
                                                </div>
                                            </div>

                                            <div
                                                style={{
                                                    padding: "17px 15px",
                                                    borderRadius: 22,
                                                    background: "#ffffff",
                                                    border: "1.5px solid rgba(255, 92, 138, 0.34)",
                                                    boxShadow: "0 14px 34px rgba(255, 92, 138, 0.13)",
                                                    textAlign: "center",
                                                    display: "flex",
                                                    flexDirection: "column",
                                                    gap: 9,
                                                }}
                                            >
                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                                                    <div style={{ width: 36, height: 36 }}>{CUPPY_MASCOT}</div>
                                                    <span
                                                        style={{
                                                            padding: "4px 10px",
                                                            borderRadius: 999,
                                                            background: "#fff1f5",
                                                            border: "1px solid rgba(255, 92, 138, 0.28)",
                                                            color: "#e83e72",
                                                            fontSize: 10.5,
                                                            fontWeight: 900,
                                                        }}
                                                    >
                                                        {activePreset.emoji} {displayBrand}
                                                    </span>
                                                </div>

                                                <div style={{ fontFamily: "var(--pt-font-display)", fontSize: 19, fontWeight: 800, lineHeight: 1.15, color: "#1e1633" }}>
                                                    Unlock +5 Cuppy AI Rewrites 🧁
                                                </div>

                                                <div style={{ fontSize: 12, color: "#5f5677", fontWeight: 700, lineHeight: 1.45 }}>
                                                    Watch a 15s gift spotlight from <b style={{ color: "#1e1633" }}>{displayBrand}</b> to unlock{" "}
                                                    <b style={{ color: "#1e1633" }}>+5 AI rewrites</b> + claim:
                                                </div>

                                                <div
                                                    style={{
                                                        padding: "8px 10px",
                                                        borderRadius: 12,
                                                        background: "#fff5f8",
                                                        border: "1px solid rgba(255, 92, 138, 0.22)",
                                                        fontSize: 12,
                                                        fontWeight: 800,
                                                        color: "#c92559",
                                                    }}
                                                >
                                                    {displayOffer}
                                                </div>

                                                <div className="pt-ticket-light">
                                                    <span style={{ fontSize: 11.5, fontWeight: 900, color: "#9e5f08" }}>
                                                        🎟️ CODE: {displayCode}
                                                    </span>
                                                    <span style={{ fontSize: 10.5, fontWeight: 800, color: "#12a888" }}>
                                                        1-Tap Copy
                                                    </span>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={startVideoExperience}
                                                    className="pt-btn pt-btn-primary"
                                                    style={{ width: "100%", padding: "11px 14px", fontSize: 13.5 }}
                                                >
                                                    🎬 Tap to Play Brand Reel
                                                </button>
                                            </div>

                                            <div style={{ fontSize: 11, fontWeight: 700, color: "#8a81a3", textAlign: "center" }}>
                                                First 15s strictly non-skippable · 100% opt-in attention
                                            </div>
                                        </div>
                                    ) : (
                                        <div style={{ padding: "15px 14px", display: "flex", flexDirection: "column", gap: 12, flex: 1, justifyContent: "space-between" }}>
                                            <div
                                                style={{
                                                    padding: "12px",
                                                    borderRadius: 15,
                                                    background: "#ebfbf7",
                                                    border: "1px solid rgba(18, 168, 136, 0.28)",
                                                    textAlign: "center",
                                                }}
                                            >
                                                <div style={{ fontSize: 12, fontWeight: 900, color: "#0e8a6f" }}>
                                                    🎉 Surprise Link Ready &amp; Shared on WhatsApp!
                                                </div>
                                                <div style={{ fontSize: 11, color: "#5f5677", fontWeight: 700, marginTop: 2 }}>
                                                    birthdaywisher.fun/w/ananya-birthday
                                                </div>
                                            </div>

                                            <div
                                                style={{
                                                    padding: "17px 15px",
                                                    borderRadius: 22,
                                                    background: "#ffffff",
                                                    border: "1.5px solid rgba(124, 92, 255, 0.30)",
                                                    boxShadow: "0 14px 34px rgba(124, 92, 255, 0.11)",
                                                    display: "flex",
                                                    flexDirection: "column",
                                                    gap: 10,
                                                }}
                                            >
                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                    <span style={{ fontSize: 10.5, fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.7px", color: "#7c5cff" }}>
                                                        🎁 Complete Their Surprise
                                                    </span>
                                                    <span style={{ fontSize: 18 }}>{activePreset.emoji}</span>
                                                </div>

                                                <div style={{ fontFamily: "var(--pt-font-display)", fontSize: 18.5, fontWeight: 800, lineHeight: 1.15, color: "#1e1633" }}>
                                                    Pair Your Digital Wish With {displayBrand}
                                                </div>

                                                <div style={{ fontSize: 12, fontWeight: 700, color: "#5f5677", lineHeight: 1.45 }}>
                                                    {displayOffer}
                                                </div>

                                                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                                                    {activePreset.pillars.map((pil) => (
                                                        <span
                                                            key={pil}
                                                            style={{
                                                                fontSize: 10,
                                                                fontWeight: 800,
                                                                padding: "4px 8px",
                                                                borderRadius: 999,
                                                                background: "#f6f3ff",
                                                                color: "#5b45b0",
                                                            }}
                                                        >
                                                            ✓ {pil}
                                                        </span>
                                                    ))}
                                                </div>

                                                <div className="pt-ticket-light">
                                                    <span style={{ fontSize: 11.5, fontWeight: 900, color: "#9e5f08" }}>
                                                        🎟️ {displayCode}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={copyCoupon}
                                                        style={{
                                                            padding: "4px 10px",
                                                            borderRadius: 999,
                                                            border: "none",
                                                            background: couponCopied ? "#12a888" : "#1e1633",
                                                            color: "#ffffff",
                                                            fontSize: 10.5,
                                                            fontWeight: 900,
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        {couponCopied ? "✅ Copied" : "Copy"}
                                                    </button>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={handleShopCtaClick}
                                                    className="pt-btn pt-btn-primary"
                                                    style={{ width: "100%", padding: "11px 14px", fontSize: 13 }}
                                                >
                                                    🛍️ {activePreset.ctaLabel} ↗
                                                </button>
                                            </div>

                                            <div style={{ fontSize: 11, fontWeight: 700, color: "#8a81a3", textAlign: "center" }}>
                                                Included in 30-Day Partner &amp; Category Lockout tiers
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {children}

            {/* ==================== EXECUTIVE SPONSORSHIP TIERS & CONCIERGE RESERVATION ==================== */}
            <section id="packages" style={{ padding: "20px 0 80px" }}>
                <div className="pt-container">
                    <div style={{ textAlign: "center", marginBottom: 34 }}>
                        <span className="pt-eyebrow">👑 Direct Sponsorship Packages</span>
                        <h2 className="pt-h2">
                            Start With a <span className="pt-grad-brand">7-Day Pilot</span> or Lock Out Your Category
                        </h2>
                        <p className="pt-sub" style={{ fontSize: 16 }}>
                            Zero ad-network middleman cuts. Send one 15-second MP4 Reel + your creator promo code, and go live within 24 hours.
                        </p>
                    </div>

                    <div className="pt-tiers-grid">
                        {SPONSOR_TIERS.map((t) => {
                            const isSelected = selectedTier === t.id;
                            return (
                                <div
                                    key={t.id}
                                    className={`pt-card pt-tier-card ${t.featured ? "pt-card-featured" : ""}`}
                                    style={{
                                        borderColor: !t.featured && isSelected ? "var(--pt-grape)" : undefined,
                                    }}
                                >
                                    <div style={{ minWidth: 0 }}>
                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
                                            <span
                                                style={{
                                                    fontSize: 11,
                                                    fontWeight: 900,
                                                    letterSpacing: "0.5px",
                                                    textTransform: "uppercase",
                                                    padding: "5px 11px",
                                                    borderRadius: 999,
                                                    background: t.featured
                                                        ? "linear-gradient(135deg, #ff5c8a, #ff8a4c)"
                                                        : "#f6f2ff",
                                                    color: t.featured ? "#ffffff" : "#6848e8",
                                                    minWidth: 0,
                                                }}
                                            >
                                                {t.badge}
                                            </span>
                                            <span style={{ fontSize: 23, flexShrink: 0 }} aria-hidden="true">
                                                {t.emoji}
                                            </span>
                                        </div>

                                        <h3 style={{ fontFamily: "var(--pt-font-display)", fontSize: 24, fontWeight: 800, margin: "0 0 6px", color: "var(--pt-text)" }}>
                                            {t.title}
                                        </h3>
                                        <div style={{ fontSize: 12.5, fontWeight: 900, color: "var(--pt-accent)", marginBottom: 10 }}>
                                            {t.cadence}
                                        </div>
                                        <p style={{ fontSize: 13.8, fontWeight: 700, color: "var(--pt-muted)", lineHeight: 1.55, margin: "0 0 16px" }}>
                                            {t.subtitle}
                                        </p>

                                        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                                            {t.perks.map((perk, idx) => (
                                                <li key={idx} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13.5, fontWeight: 700, lineHeight: 1.45, color: "var(--pt-text)" }}>
                                                    <span style={{ color: "var(--pt-mint)", fontWeight: 900, flexShrink: 0 }}>✓</span>
                                                    <span style={{ minWidth: 0 }}>{perk}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => jumpToBooking(t.id)}
                                        className={`pt-btn ${t.featured ? "pt-btn-primary" : "pt-btn-ghost"}`}
                                        style={{ width: "100%" }}
                                    >
                                        {isSelected ? `✓ Selected: ${t.shortCta}` : `Select ${t.shortCta} →`}
                                    </button>
                                </div>
                            );
                        })}
                    </div>

                    {/* Concierge Slot Reservation Card (overflow-visible so custom luxury dropdown menus float freely!) */}
                    <div
                        id="book-pilot"
                        ref={formSectionRef}
                        className="pt-card pt-card-featured pt-card-overflow-visible"
                        style={{ maxWidth: 860, margin: "0 auto", padding: "36px 28px" }}
                    >
                        <div style={{ textAlign: "center", marginBottom: 24 }}>
                            <span className="pt-eyebrow">💌 Direct Brand Partnerships Desk</span>
                            <h3 className="pt-h2" style={{ fontSize: "clamp(25px, 3.6vw, 35px)", marginBottom: 6 }}>
                                Request Rate Card &amp; Check Slot Availability
                            </h3>
                            <p style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: "var(--pt-muted)" }}>
                                Share your brand details below — our partnerships desk replies within a few hours with live weekly availability &amp; pilot rates.
                            </p>
                        </div>

                        {leadSuccessId ? (
                            <div
                                style={{
                                    padding: "28px 22px",
                                    borderRadius: 22,
                                    background: "#eefcf8",
                                    border: "1.5px solid var(--pt-mint)",
                                    textAlign: "center",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 12,
                                }}
                            >
                                <div style={{ fontSize: 36 }}>🎉</div>
                                <h4 style={{ fontFamily: "var(--pt-font-display)", fontSize: 24, fontWeight: 800, margin: 0 }}>
                                    Partnership Request Logged for {leadBrand}
                                </h4>
                                <p style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: "var(--pt-muted)" }}>
                                    Reference ID: <code style={{ color: "var(--pt-accent)", fontWeight: 900 }}>#{leadSuccessId}</code>. Our founder desk has
                                    been notified and will reach out shortly on <b style={{ color: "var(--pt-text)" }}>{leadContact}</b>.
                                </p>
                                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 6 }}>
                                    <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="pt-btn pt-btn-primary pt-btn-sm">
                                        💬 Fast-Track on Instagram ({INSTAGRAM_HANDLE})
                                    </a>
                                    <button type="button" onClick={() => setLeadSuccessId("")} className="pt-btn pt-btn-ghost pt-btn-sm">
                                        Submit Another Inquiry
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <form onSubmit={submitLead} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
                                    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-text)" }}>Brand / Agency Name *</span>
                                        <input
                                            type="text"
                                            required
                                            className="pt-input"
                                            value={leadBrand}
                                            maxLength={80}
                                            onChange={(e) => setLeadBrand(e.target.value)}
                                            placeholder="Enter your brand or agency name"
                                        />
                                    </label>
                                    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-text)" }}>Work Email or WhatsApp Number *</span>
                                        <input
                                            type="text"
                                            required
                                            className="pt-input"
                                            value={leadContact}
                                            maxLength={120}
                                            onChange={(e) => setLeadContact(e.target.value)}
                                            placeholder="partnerships@yourbrand.com or +91 98..."
                                        />
                                    </label>
                                </div>

                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
                                    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-text)" }}>Brand Website / Instagram</span>
                                        <input
                                            type="text"
                                            className="pt-input"
                                            value={leadWebsite}
                                            maxLength={160}
                                            onChange={(e) => setLeadWebsite(e.target.value)}
                                            placeholder="https://yourbrand.com"
                                        />
                                    </label>

                                    <PremiumDropdown
                                        label="Vertical"
                                        value={leadCategory}
                                        options={VERTICAL_OPTIONS}
                                        onChange={(next) => setLeadCategory(next)}
                                    />

                                    <PremiumDropdown<PartnerTierId>
                                        label="Partnership Package"
                                        value={selectedTier}
                                        options={PACKAGE_OPTIONS}
                                        onChange={(next) => setSelectedTier(next)}
                                    />
                                </div>

                                <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                    <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--pt-text)" }}>Target Dates or Campaign Goal (Optional)</span>
                                    <textarea
                                        rows={3}
                                        className="pt-input"
                                        value={leadNotes}
                                        maxLength={600}
                                        onChange={(e) => setLeadNotes(e.target.value)}
                                        placeholder="Share your target launch week, birthday coupon offer idea, or any questions..."
                                        style={{ resize: "vertical" }}
                                    />
                                </label>

                                {leadError && (
                                    <div
                                        style={{
                                            padding: "11px 14px",
                                            borderRadius: 12,
                                            background: "#fff0f4",
                                            border: "1px solid rgba(232, 62, 114, 0.3)",
                                            color: "#c91e52",
                                            fontSize: 13.5,
                                            fontWeight: 800,
                                        }}
                                    >
                                        {leadError}
                                    </div>
                                )}

                                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 4 }}>
                                    <button
                                        type="submit"
                                        disabled={leadBusy}
                                        className="pt-btn pt-btn-primary"
                                        style={{ flex: "1 1 260px" }}
                                    >
                                        {leadBusy ? "Submitting Inquiry…" : "🚀 Request Rate Card & Reserve Slot"}
                                    </button>
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                        <a
                                            href="mailto:hello@birthdaywisher.fun?subject=Direct%20Brand%20Sponsorship%20Inquiry"
                                            className="pt-btn pt-btn-ghost pt-btn-sm"
                                        >
                                            📧 hello@birthdaywisher.fun
                                        </a>
                                        <a
                                            href={INSTAGRAM_URL}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="pt-btn pt-btn-ghost pt-btn-sm"
                                        >
                                            📸 {INSTAGRAM_HANDLE}
                                        </a>
                                    </div>
                                </div>
                            </form>
                        )}
                    </div>

                    {/* Minimal Confidential Footer */}
                    <div
                        style={{
                            marginTop: 48,
                            paddingTop: 20,
                            borderTop: "1px solid rgba(34, 23, 58, 0.09)",
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12,
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: "var(--pt-dim)",
                        }}
                    >
                        <span>© {new Date().getFullYear()} BirthdayWisher.fun · Direct Brand Partnerships Desk</span>
                        <span>🔒 Private Unlisted Link · Shared via Direct Invitation Only</span>
                    </div>
                </div>
            </section>

            {/* ==================== FULL-SCREEN BRAND CINEMA MODAL (15s STRICT LOCK + >15s TOP SKIP) ==================== */}
            {videoModalOpen &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Brand Video Slot Demo for ${displayBrand}`}
                        onClick={handleSafeCloseModal}
                        style={{
                            position: "fixed",
                            inset: 0,
                            zIndex: 1400,
                            background: "rgba(18, 13, 32, 0.86)",
                            backdropFilter: "blur(14px)",
                            WebkitBackdropFilter: "blur(14px)",
                            display: "grid",
                            placeItems: "center",
                            padding: "14px",
                            overflowY: "auto",
                            fontFamily: "var(--font-nunito), system-ui, sans-serif",
                        }}
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                width: "min(520px, 100%)",
                                borderRadius: 30,
                                overflow: "hidden",
                                background: "#140f26",
                                color: "#fbf7f2",
                                border: "1.5px solid rgba(245, 208, 138, 0.36)",
                                boxShadow: "0 36px 100px rgba(0, 0, 0, 0.65)",
                                display: "flex",
                                flexDirection: "column",
                            }}
                        >
                            {/* 3-Segment Story Progress Bars */}
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, padding: "12px 16px 0" }}>
                                {([0, 1, 2] as const).map((seg) => (
                                    <div
                                        key={seg}
                                        style={{
                                            height: 3.5,
                                            borderRadius: 999,
                                            background: "rgba(255, 255, 255, 0.16)",
                                            overflow: "hidden",
                                        }}
                                    >
                                        <div
                                            style={{
                                                height: "100%",
                                                width: `${segFill(seg)}%`,
                                                background: "linear-gradient(90deg, #f5d08a, #ff5c8a)",
                                                transition: "width 0.85s linear",
                                            }}
                                        />
                                    </div>
                                ))}
                            </div>

                            {/* Top Brand Header Bar:
                                - 0..15s: Locked badge "🔒 Non-Skippable · Xs" (NO Skip button, NO X button!)
                                - >15s (if video > 15s and still playing): "✅ +5 AI Unlocked" + prominent "⏭️ Skip Video →" at the top!
                                - Completed: "✅ +5 Cuppy AI Unlocked!" + "✕" button */}
                            <div
                                style={{
                                    padding: "12px 16px",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 10,
                                    flexWrap: "wrap",
                                }}
                            >
                                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                    <span
                                        style={{
                                            width: 38,
                                            height: 38,
                                            borderRadius: 12,
                                            display: "grid",
                                            placeItems: "center",
                                            fontSize: 19,
                                            background: `linear-gradient(135deg, ${activePreset.accentA}, ${activePreset.accentB})`,
                                            boxShadow: "0 6px 16px rgba(0,0,0,0.35)",
                                        }}
                                    >
                                        {activePreset.emoji}
                                    </span>
                                    <div>
                                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                            <span style={{ fontSize: 15, fontWeight: 900 }}>{displayBrand}</span>
                                            <span
                                                style={{
                                                    fontSize: 10,
                                                    fontWeight: 900,
                                                    padding: "2px 7px",
                                                    borderRadius: 999,
                                                    background: "rgba(245, 208, 138, 0.18)",
                                                    color: "#f5d08a",
                                                }}
                                            >
                                                ✓ PARTNER
                                            </span>
                                        </div>
                                        <div style={{ fontSize: 11, fontWeight: 700, color: "#c2b8dc" }}>
                                            Sponsored Birthday Gift Spotlight · Cuppy AI
                                        </div>
                                    </div>
                                </div>

                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    {isLockedNonSkippable ? (
                                        <span
                                            style={{
                                                padding: "6px 13px",
                                                borderRadius: 999,
                                                background: "rgba(245, 208, 138, 0.14)",
                                                border: "1px solid rgba(245, 208, 138, 0.42)",
                                                color: "#f5d08a",
                                                fontSize: 12,
                                                fontWeight: 900,
                                                whiteSpace: "nowrap",
                                            }}
                                        >
                                            🔒 {totalDurationSec > MANDATORY_NON_SKIP_SECONDS
                                                ? `Skip unlocks in ${lockSecondsRemaining}s`
                                                : `Reward in ${lockSecondsRemaining}s`}
                                        </span>
                                    ) : isExtendedReelPlayingAfter15 ? (
                                        <>
                                            <span
                                                style={{
                                                    padding: "5px 10px",
                                                    borderRadius: 999,
                                                    background: "rgba(46, 216, 182, 0.16)",
                                                    border: "1px solid rgba(46, 216, 182, 0.45)",
                                                    color: "#2ed8b6",
                                                    fontSize: 11.5,
                                                    fontWeight: 900,
                                                    whiteSpace: "nowrap",
                                                }}
                                            >
                                                ✅ +5 AI Unlocked
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleSkipExtendedVideo}
                                                style={{
                                                    padding: "6px 14px",
                                                    borderRadius: 999,
                                                    background: "linear-gradient(135deg, #ffffff, #f5d08a)",
                                                    border: "none",
                                                    color: "#140f26",
                                                    fontSize: 12,
                                                    fontWeight: 900,
                                                    cursor: "pointer",
                                                    boxShadow: "0 6px 18px rgba(245, 208, 138, 0.32)",
                                                    whiteSpace: "nowrap",
                                                }}
                                            >
                                                ⏭️ Skip ({remainingTotalSec}s) →
                                            </button>
                                        </>
                                    ) : (
                                        <>
                                            <span
                                                style={{
                                                    padding: "5px 12px",
                                                    borderRadius: 999,
                                                    background: "rgba(46, 216, 182, 0.18)",
                                                    border: "1px solid #2ed8b6",
                                                    color: "#2ed8b6",
                                                    fontSize: 12,
                                                    fontWeight: 900,
                                                    whiteSpace: "nowrap",
                                                }}
                                            >
                                                ✅ +5 Cuppy AI Unlocked!
                                            </span>
                                            <button
                                                type="button"
                                                aria-label="Close video demo"
                                                onClick={handleSafeCloseModal}
                                                style={{
                                                    width: 30,
                                                    height: 30,
                                                    borderRadius: 999,
                                                    background: "rgba(255,255,255,0.10)",
                                                    border: "none",
                                                    color: "#c2b8dc",
                                                    fontWeight: 900,
                                                    cursor: "pointer",
                                                }}
                                            >
                                                ✕
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* CENTER CINEMA REEL STAGE */}
                            <div style={{ padding: "0 14px" }}>
                                {activePlayableVideoSrc ? (
                                    <div
                                        style={{
                                            position: "relative",
                                            borderRadius: 22,
                                            overflow: "hidden",
                                            background: "#06040c",
                                            minHeight: 340,
                                            maxHeight: 440,
                                            display: "grid",
                                            placeItems: "center",
                                            border: "1px solid rgba(255,255,255,0.14)",
                                        }}
                                    >
                                        <video
                                            ref={videoElRef}
                                            src={activePlayableVideoSrc}
                                            autoPlay
                                            playsInline
                                            muted={videoMuted}
                                            onLoadedMetadata={(e) => {
                                                const dur = Math.ceil(e.currentTarget.duration);
                                                if (Number.isFinite(dur) && dur > 0) {
                                                    setTotalDurationSec(dur);
                                                }
                                            }}
                                            onTimeUpdate={(e) => {
                                                const cur = Math.floor(e.currentTarget.currentTime);
                                                setElapsedSec(cur);
                                            }}
                                            onEnded={() => {
                                                setVideoCompleted(true);
                                            }}
                                            onError={() => setVideoLoadFailed(true)}
                                            style={{ width: "100%", maxHeight: 440, objectFit: "cover", display: "block" }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setVideoMuted((m) => !m)}
                                            style={{
                                                position: "absolute",
                                                right: 12,
                                                bottom: 12,
                                                padding: "6px 12px",
                                                borderRadius: 999,
                                                background: "rgba(10, 7, 20, 0.72)",
                                                backdropFilter: "blur(8px)",
                                                border: "1px solid rgba(255,255,255,0.2)",
                                                color: "#fff",
                                                fontSize: 12,
                                                fontWeight: 800,
                                                cursor: "pointer",
                                            }}
                                        >
                                            {videoMuted ? "🔇 Tap for Sound" : "🔊 Sound On"}
                                        </button>
                                    </div>
                                ) : (
                                    <div className="pt-reel-stage">
                                        <div
                                            className="pt-reel-aurora"
                                            style={{
                                                background: `radial-gradient(circle at 25% 25%, ${activePreset.accentA}88 0%, transparent 50%), radial-gradient(circle at 78% 72%, ${activePreset.accentB}77 0%, transparent 52%), radial-gradient(circle at 50% 50%, ${activePreset.accentC}66 0%, transparent 60%)`,
                                            }}
                                        />
                                        <div className="pt-reel-mesh" />

                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                            <span
                                                style={{
                                                    padding: "5px 12px",
                                                    borderRadius: 999,
                                                    background: "rgba(0, 0, 0, 0.42)",
                                                    border: "1px solid rgba(255, 255, 255, 0.18)",
                                                    fontSize: 11,
                                                    fontWeight: 900,
                                                    letterSpacing: "0.6px",
                                                    textTransform: "uppercase",
                                                    color: "#f5d08a",
                                                }}
                                            >
                                                {elapsedSec < 5
                                                    ? "Act I · The Gifting Moment"
                                                    : elapsedSec < 10
                                                      ? "Act II · Signature Brand Offer"
                                                      : elapsedSec < 15
                                                        ? "Act III · Exclusive Creator Perk"
                                                        : "Extended Brand Story · Skip Unlocked"}
                                            </span>
                                            {videoCompleted && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setElapsedSec(0);
                                                        setVideoCompleted(false);
                                                    }}
                                                    style={{
                                                        padding: "4px 10px",
                                                        borderRadius: 999,
                                                        background: "rgba(0,0,0,0.38)",
                                                        border: "1px solid rgba(255,255,255,0.15)",
                                                        color: "#e2dcf5",
                                                        fontSize: 11,
                                                        fontWeight: 800,
                                                        cursor: "pointer",
                                                    }}
                                                >
                                                    ↻ Replay
                                                </button>
                                            )}
                                        </div>

                                        <div
                                            key={elapsedSec < 5 ? "s1" : elapsedSec < 10 ? "s2" : "s3"}
                                            className="pt-showcase-card"
                                            style={{ margin: "14px 0", textAlign: "center" }}
                                        >
                                            <div
                                                style={{
                                                    width: 70,
                                                    height: 70,
                                                    margin: "0 auto 12px",
                                                    borderRadius: 22,
                                                    display: "grid",
                                                    placeItems: "center",
                                                    fontSize: 34,
                                                    background: `linear-gradient(145deg, ${activePreset.accentA}33, ${activePreset.accentB}33)`,
                                                    border: "1.5px solid rgba(245, 208, 138, 0.45)",
                                                    boxShadow: `0 12px 32px ${activePreset.accentA}44`,
                                                }}
                                            >
                                                {elapsedSec < 5 ? "🎁" : activePreset.emoji}
                                            </div>

                                            {elapsedSec < 5 ? (
                                                <>
                                                    <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "1.1px", textTransform: "uppercase", color: "#f5d08a", marginBottom: 6 }}>
                                                        You Crafted Their Digital Memory
                                                    </div>
                                                    <h3 style={{ fontFamily: "var(--font-baloo), system-ui, sans-serif", fontSize: "clamp(20px, 4.3vw, 25px)", fontWeight: 800, margin: "0 0 8px", lineHeight: 1.16 }}>
                                                        Now Pair It With a Memorable Gift From {displayBrand}
                                                    </h3>
                                                    <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: "#ded7f4" }}>
                                                        {activePreset.tagline}
                                                    </p>
                                                </>
                                            ) : elapsedSec < 10 ? (
                                                <>
                                                    <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "1.1px", textTransform: "uppercase", color: "#2ed8b6", marginBottom: 6 }}>
                                                        Featured Creator Offer
                                                    </div>
                                                    <h3 style={{ fontFamily: "var(--font-baloo), system-ui, sans-serif", fontSize: "clamp(20px, 4.3vw, 25px)", fontWeight: 800, margin: "0 0 10px", lineHeight: 1.16 }}>
                                                        {displayOffer}
                                                    </h3>
                                                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 6 }}>
                                                        {activePreset.pillars.map((pil) => (
                                                            <span
                                                                key={pil}
                                                                style={{
                                                                    padding: "4px 10px",
                                                                    borderRadius: 999,
                                                                    background: "rgba(0,0,0,0.35)",
                                                                    border: "1px solid rgba(255,255,255,0.16)",
                                                                    fontSize: 11,
                                                                    fontWeight: 800,
                                                                    color: "#fbf7f2",
                                                                }}
                                                            >
                                                                ✓ {pil}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "1.1px", textTransform: "uppercase", color: "#f5d08a", marginBottom: 6 }}>
                                                        Creator Privilege Unlocked
                                                    </div>
                                                    <h3 style={{ fontFamily: "var(--font-baloo), system-ui, sans-serif", fontSize: "clamp(20px, 4.3vw, 25px)", fontWeight: 800, margin: "0 0 8px", lineHeight: 1.16 }}>
                                                        Use Code <span style={{ color: "#f5d08a" }}>{displayCode}</span> at {displayBrand}
                                                    </h3>
                                                    <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#ded7f4" }}>
                                                        {displayOffer} · Tap Copy Below &amp; Shop Anytime
                                                    </p>
                                                </>
                                            )}
                                        </div>

                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, fontWeight: 800, color: "rgba(251, 247, 242, 0.72)" }}>
                                            <span>🎬 {totalDurationSec}s Brand Reel</span>
                                            <span>
                                                {isLockedNonSkippable
                                                    ? "🔒 First 15s Non-Skippable"
                                                    : isExtendedReelPlayingAfter15
                                                      ? "⏭️ Top Skip Unlocked After 15s"
                                                      : "✅ Full Spotlight Complete"}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Persistent Perforated Coupon + Shop Bar */}
                            <div style={{ padding: "14px 16px 18px", display: "flex", flexDirection: "column", gap: 11 }}>
                                <div className="pt-ticket-dark">
                                    <div>
                                        <div style={{ fontSize: 10.5, fontWeight: 900, letterSpacing: "0.7px", textTransform: "uppercase", color: "#c2b8dc" }}>
                                            Creator Gift Voucher
                                        </div>
                                        <div style={{ fontSize: 15, fontWeight: 900, color: "#f5d08a", letterSpacing: "0.5px" }}>
                                            🎟️ {displayCode}
                                        </div>
                                    </div>

                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                                        <button
                                            type="button"
                                            onClick={copyCoupon}
                                            style={{
                                                padding: "8px 13px",
                                                borderRadius: 999,
                                                border: "1px solid rgba(245, 208, 138, 0.35)",
                                                background: couponCopied ? "#2ed8b6" : "rgba(255, 255, 255, 0.10)",
                                                color: couponCopied ? "#0e0a1c" : "#fbf7f2",
                                                fontSize: 12,
                                                fontWeight: 900,
                                                cursor: "pointer",
                                                whiteSpace: "nowrap",
                                            }}
                                        >
                                            {couponCopied ? "✅ Copied!" : "📋 Copy Code"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleShopCtaClick}
                                            style={{
                                                padding: "8px 15px",
                                                borderRadius: 999,
                                                border: "none",
                                                background: "linear-gradient(135deg, #ff5c8a, #ff8a4c)",
                                                color: "#ffffff",
                                                fontSize: 12,
                                                fontWeight: 900,
                                                cursor: "pointer",
                                                whiteSpace: "nowrap",
                                                boxShadow: "0 8px 22px rgba(255, 92, 138, 0.35)",
                                            }}
                                        >
                                            🛍️ {activePreset.ctaLabel} ↗
                                        </button>
                                    </div>
                                </div>

                                {ctaClickedToast && (
                                    <div
                                        style={{
                                            padding: "9px 12px",
                                            borderRadius: 12,
                                            background: "rgba(46, 216, 182, 0.14)",
                                            border: "1px solid rgba(46, 216, 182, 0.35)",
                                            color: "#2ed8b6",
                                            fontSize: 12,
                                            fontWeight: 800,
                                            textAlign: "center",
                                        }}
                                    >
                                        🎯 Outbound Shop Click Tracked! (Opens your brand&apos;s UTM store link in a new tab while keeping their birthday draft safe.)
                                    </div>
                                )}

                                {videoCompleted && (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
                                        <button
                                            type="button"
                                            onClick={() => jumpToBooking("partner_30d")}
                                            className="pt-btn pt-btn-primary pt-btn-sm"
                                            style={{ flex: "1 1 210px" }}
                                        >
                                            🚀 Reserve This Slot Now
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleSafeCloseModal}
                                            style={{
                                                padding: "9px 16px",
                                                borderRadius: 999,
                                                background: "rgba(255,255,255,0.09)",
                                                border: "1px solid rgba(255,255,255,0.18)",
                                                color: "#fbf7f2",
                                                fontSize: 13,
                                                fontWeight: 800,
                                                cursor: "pointer",
                                            }}
                                        >
                                            Back to Studio
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </>
    );
}
