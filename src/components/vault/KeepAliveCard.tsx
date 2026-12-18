"use client";

import "./vault.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/lib/track";
import {
    SELF_DESTRUCT_WINDOW_MS,
    VAULT_FREE_LIMIT,
    formatVaultCountdown,
    getMonthlyEquivalentHint,
    type VaultPlanId,
    type VaultRegionConfig,
    type VaultSurface,
} from "@/lib/vaultPricing";

interface VaultWishContextClient {
    recipientName: string;
    wishType: "birthday" | "anniversary";
    photosCount: number;
    videosCount: number;
    hasVoice: boolean;
    gamesCount: number;
    slidesCount: number;
}

interface VaultApiResponse {
    status?: "claimed" | "already_saved" | "sold_out" | "not_found" | "paid" | "already_paid";
    checkoutMode?: "razorpay" | "free_gift";
    razorpayMode?: "live" | "test" | "unconfigured";
    savedVia?: "razorpay_live" | "razorpay_test" | "free_spot" | null;
    paidCurrency?: string | null;
    paidAmount?: number | null;
    openedAt?: string | null;
    createdAt?: string | null;
    wishContext?: VaultWishContextClient | null;
    isTestMode?: boolean;
    totalSpots: number;
    claimedSpots: number;
    spotsLeft: number;
    wishSaved: boolean;
    savedPlan: VaultPlanId | null;
    keepUntil: string | null;
    spotNumber: number | null;
    region: "IN" | "GB" | "GLOBAL";
    country: string;
    config: VaultRegionConfig;
    error?: string;
}

interface RazorpayOrderApiResponse extends Omit<Partial<VaultApiResponse>, "status" | "razorpayMode"> {
    status?: "order_created" | "already_saved";
    orderId?: string;
    keyId?: string;
    razorpayMode?: "live" | "test";
    currency?: string;
    amountSubunits?: number;
    displayPrice?: string;
    plan?: VaultPlanId;
    planLabel?: string;
    description?: string;
    wishId?: string;
    error?: string;
}

interface ReadyRazorpayOrder {
    orderId: string;
    keyId: string;
    razorpayMode: "live" | "test";
    currency: string;
    amountSubunits: number;
    description: string;
    plan: VaultPlanId;
}

interface RazorpaySuccessPayload {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
}

interface RazorpayFailurePayload {
    error?: {
        code?: string;
        description?: string;
        reason?: string;
    };
}

interface RazorpayInstance {
    open: () => void;
    on: (event: "payment.failed", cb: (resp: RazorpayFailurePayload) => void) => void;
}

declare global {
    interface Window {
        Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
    }
}

let razorpayScriptPromise: Promise<boolean> | null = null;
let preconnectInjected = false;

function ensureRazorpayPreconnect() {
    if (preconnectInjected || typeof document === "undefined") return;
    preconnectInjected = true;
    for (const origin of ["https://checkout.razorpay.com", "https://api.razorpay.com"]) {
        const link = document.createElement("link");
        link.rel = "preconnect";
        link.href = origin;
        link.crossOrigin = "anonymous";
        document.head.appendChild(link);
    }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
    if (typeof window === "undefined") return Promise.resolve(false);
    if (typeof window.Razorpay === "function") return Promise.resolve(true);
    if (razorpayScriptPromise) return razorpayScriptPromise;

    ensureRazorpayPreconnect();

    razorpayScriptPromise = new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            if (!ok) razorpayScriptPromise = null;
            resolve(ok);
        };

        // 8-second mobile network timeout guard so a stalled cellular socket never hangs forever
        const timer = window.setTimeout(() => {
            finish(typeof window.Razorpay === "function");
        }, 8000);

        const existing = document.querySelector<HTMLScriptElement>(
            'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
        );
        if (existing) {
            if (typeof window.Razorpay === "function") {
                window.clearTimeout(timer);
                finish(true);
                return;
            }
            existing.addEventListener(
                "load",
                () => {
                    window.clearTimeout(timer);
                    finish(typeof window.Razorpay === "function");
                },
                { once: true },
            );
            existing.addEventListener(
                "error",
                () => {
                    window.clearTimeout(timer);
                    existing.remove();
                    finish(false);
                },
                { once: true },
            );
            return;
        }

        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => {
            window.clearTimeout(timer);
            finish(typeof window.Razorpay === "function");
        };
        script.onerror = () => {
            window.clearTimeout(timer);
            script.remove();
            finish(false);
        };
        document.body.appendChild(script);
    });

    return razorpayScriptPromise;
}

export function KeepAliveCard({
    wishId,
    surface,
    variant = "party",
    previewOnly = false,
    onSaved,
}: {
    wishId?: string;
    surface: VaultSurface;
    variant?: "party" | "dark";
    previewOnly?: boolean;
    onSaved?: (keepUntil: string, plan: VaultPlanId) => void;
}) {
    const [data, setData] = useState<VaultApiResponse | null>(null);
    const [claiming, setClaiming] = useState<VaultPlanId | null>(null);
    const [verifying, setVerifying] = useState(false);
    const [justClaimed, setJustClaimed] = useState(false);
    const [soldOutMsg, setSoldOutMsg] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const [tick, setTick] = useState(false);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    const cardRef = useRef<HTMLElement | null>(null);
    const prevSpotsRef = useRef<number | null>(null);
    const trackedViewRef = useRef(false);
    const simClaimRef = useRef<{ keepUntil: string; savedPlan: VaultPlanId } | null>(null);

    // Pre-warmed Razorpay orders per plan so iPhone iOS Safari opens `rzp.open()` synchronously in 0ms on the 1st tap!
    const readyOrdersRef = useRef<Partial<Record<VaultPlanId, ReadyRazorpayOrder>>>({});
    const inflightOrdersRef = useRef<Partial<Record<VaultPlanId, Promise<RazorpayOrderApiResponse | null>>>>({});
    const prewarmStartedForWishRef = useRef<string>("");

    const getClientHints = useCallback(() => {
        let tz = "";
        let previewCountry = "";
        let isOwnerBrowser = false;
        try {
            tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
            if (typeof window !== "undefined") {
                previewCountry = new URLSearchParams(window.location.search).get("previewCountry") || "";
                isOwnerBrowser = window.localStorage.getItem("bw_exclude") === "1";
            }
        } catch {
            // ignore
        }
        return { tz, previewCountry, isOwnerBrowser };
    }, []);

    const celebrateUnlock = useCallback((keepIso: string, unlockedPlan: VaultPlanId) => {
        setJustClaimed(true);
        onSaved?.(keepIso, unlockedPlan);
        void import("canvas-confetti")
            .then(({ default: confetti }) => {
                confetti({
                    particleCount: 75,
                    spread: 72,
                    origin: { y: 0.7 },
                    disableForReducedMotion: true,
                    zIndex: 400,
                });
            })
            .catch(() => {});
    }, [onSaved]);

    const requestOrder = useCallback(
        async (plan: VaultPlanId, prewarm: boolean): Promise<RazorpayOrderApiResponse | null> => {
            if (!wishId) return null;
            const cached = readyOrdersRef.current[plan];
            if (cached) {
                if (!prewarm) {
                    void fetch("/api/razorpay/order", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ orderId: cached.orderId }),
                    }).catch(() => {});
                }
                return {
                    status: "order_created",
                    ...cached,
                };
            }

            const existingInflight = inflightOrdersRef.current[plan];
            if (existingInflight) {
                const res = await existingInflight;
                if (!prewarm && res?.orderId) {
                    void fetch("/api/razorpay/order", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ orderId: res.orderId }),
                    }).catch(() => {});
                }
                return res;
            }

            const { tz, previewCountry, isOwnerBrowser } = getClientHints();
            const promise = (async (): Promise<RazorpayOrderApiResponse | null> => {
                try {
                    const res = await fetch("/api/razorpay/order", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            ...(isOwnerBrowser ? { "x-bw-owner": "1" } : {}),
                        },
                        body: JSON.stringify({
                            wishId,
                            plan,
                            surface,
                            tz,
                            prewarm,
                            ...(previewCountry ? { previewCountry } : {}),
                        }),
                    });
                    const json = (await res.json()) as RazorpayOrderApiResponse;
                    if (res.ok && json.status === "order_created" && json.orderId && json.keyId && json.amountSubunits) {
                        readyOrdersRef.current[plan] = {
                            orderId: json.orderId,
                            keyId: json.keyId,
                            razorpayMode: json.razorpayMode || "live",
                            currency: json.currency || "INR",
                            amountSubunits: json.amountSubunits,
                            description:
                                json.description ||
                                `Memory Vault (${plan === "1y" ? "1 Full Year" : "30 Days"})`,
                            plan,
                        };
                    }
                    if (!res.ok) {
                        return { error: json.error || "Could not start checkout right now." };
                    }
                    return json;
                } catch {
                    return null;
                } finally {
                    delete inflightOrdersRef.current[plan];
                }
            })();

            inflightOrdersRef.current[plan] = promise;
            return promise;
        },
        [wishId, surface, getClientHints],
    );

    const fetchStatus = useCallback(async () => {
        if (!wishId) return;
        const { tz, previewCountry, isOwnerBrowser } = getClientHints();
        const qs = new URLSearchParams({ wishId });
        if (tz) qs.set("tz", tz);
        if (previewCountry) qs.set("previewCountry", previewCountry);

        try {
            const res = await fetch(`/api/wish/keep?${qs.toString()}`, {
                cache: "no-store",
                headers: isOwnerBrowser ? { "x-bw-owner": "1" } : undefined,
            });
            if (!res.ok) return;
            const json = (await res.json()) as VaultApiResponse;
            if (prevSpotsRef.current !== null && prevSpotsRef.current !== json.spotsLeft) {
                setTick(true);
                window.setTimeout(() => setTick(false), 650);
            }
            prevSpotsRef.current = json.spotsLeft;

            if (simClaimRef.current && json.checkoutMode !== "razorpay") {
                setData({
                    ...json,
                    wishSaved: true,
                    keepUntil: simClaimRef.current.keepUntil,
                    savedPlan: simClaimRef.current.savedPlan,
                });
            } else {
                setData(json);
            }

            if (!trackedViewRef.current && !json.wishSaved && !previewOnly) {
                trackedViewRef.current = true;
                if (!json.isTestMode) {
                    track(
                        "vault_view",
                        {
                            region: json.region,
                            surface,
                            mode: json.checkoutMode || "razorpay",
                        },
                        wishId,
                    );
                }
            }
        } catch {
            // silent retry on next user action
        }
    }, [wishId, surface, previewOnly, getClientHints]);

    useEffect(() => {
        if (!wishId) return;
        readyOrdersRef.current = {};
        inflightOrdersRef.current = {};
        prewarmStartedForWishRef.current = "";
        void fetchStatus();
    }, [wishId, fetchStatus]);

    // Live 1-second self-destruct countdown ticker (active ONLY while wish is opened & not yet saved in Vault)
    useEffect(() => {
        if (!data?.openedAt || data.wishSaved) return;
        setNowMs(Date.now());
        const id = window.setInterval(() => {
            setNowMs(Date.now());
        }, 1000);
        return () => window.clearInterval(id);
    }, [data?.openedAt, data?.wishSaved]);

    // Preload `checkout.js` AND pre-warm Razorpay orders as soon as KeepAliveCard is active in Razorpay mode!
    // This makes `new window.Razorpay(...).open()` run 100% SYNCHRONOUSLY in 0ms on the 1st tap on iPhone Safari!
    useEffect(() => {
        if (!wishId || !data || previewOnly) return;
        if (data.checkoutMode !== "razorpay") return;

        // If wish is saved for 1y already, no checkout needed; if saved for 30d, only 1y upgrade might be tapped
        if (data.wishSaved && data.savedPlan === "1y") return;

        void loadRazorpayCheckoutScript();

        const prewarmKey = `${wishId}:${data.region}:${data.wishSaved ? "upg" : "full"}`;
        if (prewarmStartedForWishRef.current === prewarmKey) return;

        const runPrewarm = () => {
            if (prewarmStartedForWishRef.current === prewarmKey) return;
            prewarmStartedForWishRef.current = prewarmKey;
            if (data.wishSaved && data.savedPlan === "30d") {
                void requestOrder("1y", true);
            } else {
                void requestOrder("1y", true);
                void requestOrder("30d", true);
            }
        };

        // Pre-warm immediately when card enters or approaches viewport (or after 350ms fallback)
        const el = cardRef.current;
        if (typeof IntersectionObserver === "function" && el) {
            const io = new IntersectionObserver(
                (entries) => {
                    if (entries.some((e) => e.isIntersecting)) {
                        io.disconnect();
                        runPrewarm();
                    }
                },
                { rootMargin: "280px" },
            );
            io.observe(el);
            const fallbackTimer = window.setTimeout(() => {
                io.disconnect();
                runPrewarm();
            }, 900);
            return () => {
                io.disconnect();
                window.clearTimeout(fallbackTimer);
            };
        }

        const t = window.setTimeout(runPrewarm, 250);
        return () => window.clearTimeout(t);
    }, [wishId, data, previewOnly, requestOrder]);

    const openRazorpayInstanceSynchronously = useCallback(
        (plan: VaultPlanId, readyOrder: ReadyRazorpayOrder, currentData: VaultApiResponse) => {
            if (!wishId || typeof window.Razorpay !== "function") return false;
            const { isOwnerBrowser } = getClientHints();

            const rzp = new window.Razorpay({
                key: readyOrder.keyId,
                amount: readyOrder.amountSubunits,
                currency: readyOrder.currency || currentData.config.currency,
                name: "BirthdayWisher.fun",
                image: "https://www.birthdaywisher.fun/favicon-192x192.png",
                description: readyOrder.description,
                order_id: readyOrder.orderId,
                theme: {
                    color: "#FF5C8A",
                    backdrop_color: "rgba(20, 14, 38, 0.72)",
                },
                retry: {
                    enabled: true,
                    max_count: 3,
                },
                modal: {
                    confirm_close: false,
                    ondismiss: () => {
                        setClaiming(null);
                        if (!currentData.isTestMode) {
                            track("vault_checkout_dismiss", { plan, region: currentData.region, surface }, wishId);
                        }
                    },
                },
                handler: async (paymentResp: RazorpaySuccessPayload) => {
                    setVerifying(true);
                    setErrorMsg("");
                    delete readyOrdersRef.current[plan];
                    try {
                        const verifyRes = await fetch("/api/razorpay/verify", {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                ...(isOwnerBrowser ? { "x-bw-owner": "1" } : {}),
                            },
                            body: JSON.stringify({
                                wishId,
                                razorpay_order_id: paymentResp.razorpay_order_id,
                                razorpay_payment_id: paymentResp.razorpay_payment_id,
                                razorpay_signature: paymentResp.razorpay_signature,
                            }),
                        });

                        const verifiedJson = (await verifyRes.json()) as VaultApiResponse;
                        if (!verifyRes.ok || !verifiedJson.wishSaved || !verifiedJson.keepUntil) {
                            setErrorMsg(
                                verifiedJson.error ||
                                    "Payment succeeded — unlocking your wish now. Refreshing status...",
                            );
                            await fetchStatus();
                            return;
                        }

                        setData(verifiedJson);
                        celebrateUnlock(verifiedJson.keepUntil, verifiedJson.savedPlan || plan);
                    } catch {
                        setErrorMsg("Payment received! Refreshing your Vault status...");
                        await fetchStatus();
                    } finally {
                        setVerifying(false);
                        setClaiming(null);
                    }
                },
            });

            rzp.on("payment.failed", (failResp: RazorpayFailurePayload) => {
                const desc =
                    failResp?.error?.description ||
                    "Payment did not complete. You can retry with UPI or Card.";
                setErrorMsg(desc);
            });

            // Synchronous call preserves iOS Safari's transient user activation token!
            rzp.open();

            // Non-blocking background telemetry & prewarm->created status promotion
            void fetch("/api/razorpay/order", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ orderId: readyOrder.orderId }),
            }).catch(() => {});

            if (!currentData.isTestMode) {
                track(
                    "vault_checkout_open",
                    {
                        plan,
                        region: currentData.region,
                        currency: readyOrder.currency,
                        surface,
                    },
                    wishId,
                );
            }

            return true;
        },
        [wishId, surface, getClientHints, fetchStatus, celebrateUnlock],
    );

    const handleRazorpayCheckout = async (plan: VaultPlanId) => {
        if (!wishId || !data) return;
        setErrorMsg("");

        // 1. ULTRA-FAST SYNCHRONOUS 0ms PATH (1st tap on iPhone Safari / Android Chrome!)
        const prewarmed = readyOrdersRef.current[plan];
        if (prewarmed && typeof window.Razorpay === "function") {
            setClaiming(plan);
            try {
                const opened = openRazorpayInstanceSynchronously(plan, prewarmed, data);
                if (opened) return;
            } catch {
                delete readyOrdersRef.current[plan];
            }
        }

        // 2. FALLBACK ASYNC PATH (only if user tapped within first ~300ms before prewarm finished)
        setClaiming(plan);
        try {
            const [scriptLoaded, orderJson] = await Promise.all([
                loadRazorpayCheckoutScript(),
                requestOrder(plan, false),
            ]);

            if (!orderJson || orderJson.error) {
                setErrorMsg(orderJson?.error || "Could not start checkout right now. Please tap once more.");
                setClaiming(null);
                return;
            }

            if (orderJson.status === "already_saved" && orderJson.keepUntil) {
                setData((prev) =>
                    prev
                        ? {
                              ...prev,
                              wishSaved: true,
                              keepUntil: orderJson.keepUntil ?? prev.keepUntil,
                              savedPlan: orderJson.savedPlan ?? plan,
                              savedVia: orderJson.savedVia ?? prev.savedVia,
                          }
                        : prev,
                );
                celebrateUnlock(orderJson.keepUntil, orderJson.savedPlan || plan);
                setClaiming(null);
                return;
            }

            if (!scriptLoaded || typeof window.Razorpay !== "function") {
                setErrorMsg("Payment window could not load. Please check your connection or ad-blocker and tap again.");
                setClaiming(null);
                return;
            }

            const ready = readyOrdersRef.current[plan];
            if (!ready) {
                setErrorMsg("Payment order could not be created. Please tap once more.");
                setClaiming(null);
                return;
            }

            openRazorpayInstanceSynchronously(plan, ready, data);
        } catch {
            setErrorMsg("Network hiccup while opening checkout. Please tap once more.");
            setClaiming(null);
        }
    };

    const handleLegacyFreeClaim = async (plan: VaultPlanId) => {
        if (!wishId || !data || claiming) return;
        setErrorMsg("");

        if (data.spotsLeft <= 0 && !data.isTestMode) {
            track("vault_post200_click", { plan, region: data.region, surface }, wishId);
            setSoldOutMsg(true);
            return;
        }

        setClaiming(plan);
        const { tz, previewCountry, isOwnerBrowser } = getClientHints();
        try {
            const res = await fetch("/api/wish/keep", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(isOwnerBrowser ? { "x-bw-owner": "1" } : {}),
                },
                body: JSON.stringify({
                    wishId,
                    plan,
                    surface,
                    tz,
                    ...(previewCountry ? { previewCountry } : {}),
                }),
            });
            const json = (await res.json()) as VaultApiResponse;
            if (!res.ok) {
                setErrorMsg(json.error || "Could not save right now. Please try again.");
                return;
            }

            if (json.isTestMode && json.keepUntil) {
                simClaimRef.current = {
                    keepUntil: json.keepUntil,
                    savedPlan: json.savedPlan || plan,
                };
            }
            setData(json);

            if (json.status === "sold_out") {
                setSoldOutMsg(true);
                return;
            }

            if (json.wishSaved && json.keepUntil) {
                if (!json.isTestMode) {
                    track(
                        "vault_claim",
                        {
                            plan: json.savedPlan || plan,
                            region: json.region,
                            currency: json.config.currency,
                            spot: json.spotNumber ?? undefined,
                            surface,
                        },
                        wishId,
                    );
                }
                celebrateUnlock(json.keepUntil, json.savedPlan || plan);
            }
        } catch {
            setErrorMsg("Network error. Please tap once more.");
        } finally {
            setClaiming(null);
        }
    };

    const handleClaim = (plan: VaultPlanId) => {
        if (!wishId || !data || claiming || verifying) return;
        if (data.checkoutMode === "razorpay") {
            void handleRazorpayCheckout(plan);
        } else {
            void handleLegacyFreeClaim(plan);
        }
    };

    // Warm up on finger touchstart / pointerenter just in case IntersectionObserver hasn't fired yet
    const handleWarmup = (plan: VaultPlanId) => {
        if (!wishId || !data || data.checkoutMode !== "razorpay") return;
        void loadRazorpayCheckoutScript();
        if (!readyOrdersRef.current[plan] && !inflightOrdersRef.current[plan]) {
            void requestOrder(plan, true);
        }
    };

    if (!wishId || !data) return null;

    const {
        config,
        spotsLeft,
        claimedSpots,
        totalSpots,
        wishSaved,
        keepUntil,
        spotNumber,
        savedPlan,
        savedVia,
        checkoutMode,
        razorpayMode,
        isTestMode,
    } = data;

    const isRazorpayActive = checkoutMode === "razorpay";

    if (wishSaved && keepUntil) {
        const formattedDate = new Date(keepUntil).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
        const planLabel = savedPlan === "1y" ? "1 Full Year" : "30 Days";
        const origin = typeof window !== "undefined" ? window.location.origin : "https://www.birthdaywisher.fun";
        const wishUrl = `${origin}/wish/${wishId}`;
        const waReceiptHref = `https://wa.me/?text=${encodeURIComponent(
            `Memory Vault Active (${planLabel} — saved until ${formattedDate}):\n${wishUrl}`,
        )}`;
        const isPaidUnlock = savedVia === "razorpay_live" || savedVia === "razorpay_test" || isRazorpayActive;
        const oneYearOffer = config.plans.find((p) => p.id === "1y");

        return (
            <div ref={(el) => { cardRef.current = el; }} className={`mv-card mv-${variant}`} role="status" aria-live="polite">
                <div className="mv-saved">
                    <div className="mv-saved-head">
                        <span aria-hidden="true">✅</span>
                        <span>Memory Vault Active Until {formattedDate} ({planLabel})</span>
                    </div>

                    {isPaidUnlock && !spotNumber ? (
                        <p className="mv-saved-gift">
                            🛡️ {justClaimed ? `${config.paidSuccessTitle} ${config.paidSuccessNote}` : config.paidSuccessNote}
                        </p>
                    ) : (
                        <p className="mv-saved-gift">
                            🎁 {justClaimed ? `${config.freeGiftTitle} ${config.freeGiftNote}` : config.freeGiftNote}
                        </p>
                    )}

                    {savedVia === "razorpay_test" && (
                        <p className="mv-saved-meta">
                            🧪 <b>Razorpay Test Mode Verified:</b> Simulated test payment succeeded (₹0 real money charged).
                        </p>
                    )}

                    {spotNumber ? (
                        <p className="mv-saved-meta">
                            Early Supporter #{spotNumber} of {totalSpots || VAULT_FREE_LIMIT} · Protected from 10-hour auto-delete
                        </p>
                    ) : null}

                    <div className="mv-saved-actions">
                        <a
                            href={waReceiptHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mv-wa-receipt"
                        >
                            📲 Save Vault Link on WhatsApp
                        </a>

                        {isRazorpayActive && savedPlan === "30d" && oneYearOffer && (
                            <button
                                type="button"
                                className="mv-upgrade-btn"
                                onPointerEnter={() => handleWarmup("1y")}
                                onTouchStart={() => handleWarmup("1y")}
                                onClick={() => handleClaim("1y")}
                                disabled={claiming !== null || verifying}
                            >
                                {claiming === "1y" || verifying
                                    ? "Opening Razorpay…"
                                    : `Extend to 1 Full Year (${oneYearOffer.displayPrice}) →`}
                            </button>
                        )}
                    </div>

                    {errorMsg && <p className="mv-err" role="alert">{errorMsg}</p>}
                </div>
            </div>
        );
    }

    const progressPct = Math.min(100, Math.max(4, Math.round((claimedSpots / (totalSpots || VAULT_FREE_LIMIT)) * 100)));

    // Dynamic personalization & live self-destruct countdown state
    const ctx = data.wishContext;
    const rName = ctx?.recipientName || "";
    const occasionWord = ctx?.wishType === "anniversary" ? "Anniversary Keepsake" : "Birthday Surprise";
    const openedMs = data.openedAt ? Date.parse(data.openedAt) : NaN;
    const hasLiveTimer = Number.isFinite(openedMs) && openedMs > 0;
    const countdown = hasLiveTimer
        ? formatVaultCountdown(openedMs + SELF_DESTRUCT_WINDOW_MS - nowMs)
        : null;

    let dynamicTitle = `🔒 ${config.title}`;
    let dynamicSubtext = config.subtext;

    if (surface === "finale") {
        dynamicTitle = rName
            ? `🔒 ${rName}, Keep Your ${occasionWord} Forever!`
            : `🔒 Save Your ${occasionWord} Before It Deletes!`;
        dynamicSubtext = hasLiveTimer
            ? "Everything inside this magic link permanently self-destructs when the timer hits 00:00:00. Lock it in Memory Vault to revisit anytime:"
            : config.subtext;
    } else if (hasLiveTimer) {
        dynamicTitle = rName
            ? `🔒 Don't Let ${rName}'s ${occasionWord} Delete Tonight!`
            : `🔒 Don't Let This ${occasionWord} Self-Destruct!`;
        dynamicSubtext =
            "The 10-hour self-destruct timer is live right now. Lock it in Memory Vault before everything permanently vanishes at 00:00:00:";
    } else {
        dynamicTitle = rName
            ? `🔒 Keep ${rName}'s ${occasionWord} Alive Past 10 Hours`
            : `🔒 Keep This ${occasionWord} Alive Past 10 Hours`;
        dynamicSubtext = rName
            ? `The moment ${rName} opens this link, a 10-hour self-destruct countdown permanently deletes these memories unless saved:`
            : "Once opened, a strict 10-hour self-destruct timer permanently deletes these memories unless saved in Memory Vault:";
    }

    const assetChips: string[] = [];
    if (ctx) {
        if (ctx.photosCount > 0) {
            assetChips.push(`📸 ${ctx.photosCount} ${ctx.photosCount === 1 ? "Photo" : "Photos"}`);
        }
        if (ctx.videosCount > 0) {
            assetChips.push(`🎬 ${ctx.videosCount} ${ctx.videosCount === 1 ? "Video" : "Videos"}`);
        }
        if (ctx.hasVoice) {
            assetChips.push("🎙️ Voice Note");
        }
        if (ctx.gamesCount > 0) {
            assetChips.push(`🎮 ${ctx.gamesCount} ${ctx.gamesCount === 1 ? "Mini-Game" : "Mini-Games"}`);
        }
    }
    assetChips.push("💌 Personal Letter & Link");

    return (
        <section ref={(el) => { cardRef.current = el; }} className={`mv-card mv-${variant}`} aria-label="Keep this wish alive">
            {countdown ? (
                <div className={`mv-timer-strip ${countdown.isUrgent ? "is-urgent" : ""}`}>
                    <div className="mv-timer-row">
                        <span className="mv-timer-label">
                            <span className="mv-red-dot" aria-hidden="true" />
                            <span>
                                {countdown.isOverdue
                                    ? "Queued for permanent cleanup — rescue now!"
                                    : countdown.isUrgent
                                      ? "Urgent: Deleting forever in"
                                      : "Live self-destruct timer"}
                            </span>
                        </span>
                        <span className="mv-clock-digits">{countdown.clock}</span>
                    </div>
                    <div className="mv-decay-track" aria-hidden="true">
                        <i className="mv-decay-fill" style={{ width: `${countdown.pctLeft}%` }} />
                    </div>
                </div>
            ) : (
                <div className="mv-timer-strip is-armed">
                    <div className="mv-timer-row">
                        <span className="mv-timer-label">
                            <span aria-hidden="true">⏳</span>
                            <span>Self-destruct armed · starts on 1st open</span>
                        </span>
                        <span className="mv-clock-digits">10h : 00m : 00s</span>
                    </div>
                </div>
            )}

            {isRazorpayActive && razorpayMode === "test" && isTestMode && (
                <div className="mv-top">
                    <span className="mv-test-pill" title="Razorpay Test Mode keys active">
                        🧪 Test Mode
                    </span>
                </div>
            )}

            <h3 className="mv-title">{dynamicTitle}</h3>
            <p className="mv-sub">{dynamicSubtext}</p>

            <div className="mv-assets" aria-label="Memories protected by Memory Vault">
                {assetChips.map((chip) => (
                    <span key={chip} className="mv-asset-chip">
                        {chip}
                    </span>
                ))}
            </div>

            {!isRazorpayActive && spotsLeft > 0 && (
                <div className="mv-bar" aria-hidden="true">
                    <i style={{ width: `${progressPct}%` }} />
                </div>
            )}

            {soldOutMsg && !isRazorpayActive ? (
                <p className="mv-saved-gift" role="status">
                    Online payment checkout ({config.plans[0].displayPrice} / {config.plans[1].displayPrice}) is activating shortly — thank you!
                </p>
            ) : (
                <>
                    <div className="mv-plans">
                        {config.plans.map((p, idx) => {
                            const isPrimary = idx === 1;
                            const isBusy = claiming === p.id || (verifying && claiming === p.id);
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    className={`mv-plan-btn ${isPrimary ? "is-primary" : "is-secondary"}`}
                                    onPointerEnter={() => handleWarmup(p.id)}
                                    onTouchStart={() => handleWarmup(p.id)}
                                    onClick={() => handleClaim(p.id)}
                                    disabled={claiming !== null || verifying}
                                >
                                    {p.badge && <span className="mv-plan-badge">{p.badge}</span>}
                                    <span className="mv-plan-dur">{p.label}</span>
                                    <span className="mv-plan-price">
                                        <span>{p.displayPrice}</span>
                                        {isPrimary ? (
                                            <small className="mv-plan-micro">
                                                {getMonthlyEquivalentHint(p.currency, p.price)}
                                            </small>
                                        ) : (
                                            <small className="mv-plan-once">one-time</small>
                                        )}
                                    </span>
                                    <span className="mv-plan-cta">
                                        {verifying && claiming === p.id
                                            ? "Verifying unlock…"
                                            : isBusy
                                                ? "Opening checkout…"
                                                : isPrimary
                                                    ? "🔒 Lock for 1 Full Year →"
                                                    : "Keep for 30 Days →"}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {isRazorpayActive && (
                        <p className="mv-trust-note">
                            {data.region === "IN"
                                ? "🛡️ 1-Tap UPI (GPay / PhonePe / Paytm) & Cards · Instant Permanent Lock"
                                : "🛡️ Secured by Razorpay · Visa, Mastercard & Amex · Instant Permanent Lock"}
                        </p>
                    )}
                </>
            )}

            {errorMsg && <p className="mv-err" role="alert">{errorMsg}</p>}
        </section>
    );
}
