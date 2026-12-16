"use client";

import "./vault.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/lib/track";
import {
    VAULT_FREE_LIMIT,
    type VaultPlanId,
    type VaultRegionConfig,
    type VaultSurface,
} from "@/lib/vaultPricing";

interface VaultApiResponse {
    status?: "claimed" | "already_saved" | "sold_out" | "not_found" | "paid" | "already_paid";
    checkoutMode?: "razorpay" | "free_gift";
    razorpayMode?: "live" | "test" | "unconfigured";
    savedVia?: "razorpay_live" | "razorpay_test" | "free_spot" | null;
    paidCurrency?: string | null;
    paidAmount?: number | null;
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

function loadRazorpayCheckoutScript(): Promise<boolean> {
    if (typeof window === "undefined") return Promise.resolve(false);
    if (typeof window.Razorpay === "function") return Promise.resolve(true);
    if (razorpayScriptPromise) return razorpayScriptPromise;

    razorpayScriptPromise = new Promise<boolean>((resolve) => {
        const existing = document.querySelector<HTMLScriptElement>(
            'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
        );
        if (existing) {
            existing.addEventListener("load", () => resolve(typeof window.Razorpay === "function"), { once: true });
            existing.addEventListener("error", () => {
                razorpayScriptPromise = null;
                resolve(false);
            }, { once: true });
            return;
        }

        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => resolve(typeof window.Razorpay === "function");
        script.onerror = () => {
            razorpayScriptPromise = null;
            script.remove();
            resolve(false);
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

    const prevSpotsRef = useRef<number | null>(null);
    const trackedViewRef = useRef(false);
    const simClaimRef = useRef<{ keepUntil: string; savedPlan: VaultPlanId } | null>(null);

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
        void fetchStatus();
    }, [wishId, fetchStatus]);

    const handleRazorpayCheckout = async (plan: VaultPlanId) => {
        if (!wishId || !data) return;
        setClaiming(plan);
        setErrorMsg("");

        const { tz, previewCountry, isOwnerBrowser } = getClientHints();
        try {
            const [scriptLoaded, orderRes] = await Promise.all([
                loadRazorpayCheckoutScript(),
                fetch("/api/razorpay/order", {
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
                }),
            ]);

            const orderJson = (await orderRes.json()) as RazorpayOrderApiResponse;
            if (!orderRes.ok) {
                setErrorMsg(orderJson.error || "Could not start checkout right now. Please try again.");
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

            if (!orderJson.orderId || !orderJson.keyId) {
                setErrorMsg("Payment order could not be created. Please tap once more.");
                setClaiming(null);
                return;
            }

            if (!data.isTestMode) {
                track(
                    "vault_checkout_open",
                    {
                        plan,
                        region: data.region,
                        currency: orderJson.currency || data.config.currency,
                        surface,
                    },
                    wishId,
                );
            }

            const rzp = new window.Razorpay({
                key: orderJson.keyId,
                amount: orderJson.amountSubunits,
                currency: orderJson.currency || data.config.currency,
                name: "BirthdayWisher.fun",
                image: "https://www.birthdaywisher.fun/favicon-192x192.png",
                description: orderJson.description || `Memory Vault (${plan === "1y" ? "1 Full Year" : "30 Days"})`,
                order_id: orderJson.orderId,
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
                        if (!data.isTestMode) {
                            track("vault_checkout_dismiss", { plan, region: data.region, surface }, wishId);
                        }
                    },
                },
                handler: async (paymentResp: RazorpaySuccessPayload) => {
                    setVerifying(true);
                    setErrorMsg("");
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
                const desc = failResp?.error?.description || "Payment did not complete. You can retry with UPI or Card.";
                setErrorMsg(desc);
            });

            rzp.open();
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
            <div className={`mv-card mv-${variant}`} role="status" aria-live="polite">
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

    return (
        <section className={`mv-card mv-${variant}`} aria-label="Keep this wish alive">
            <div className="mv-top">
                <span className="mv-live-pill">
                    <span aria-hidden="true">⏳</span>
                    <span>Auto-deletes 10 hours after opening</span>
                </span>
                {isRazorpayActive && razorpayMode === "test" && isTestMode && (
                    <span className="mv-test-pill" title="Razorpay Test Mode keys active">
                        🧪 Test Mode
                    </span>
                )}
            </div>

            <h3 className="mv-title">🔒 {config.title}</h3>
            <p className="mv-sub">{config.subtext}</p>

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
                                    onClick={() => handleClaim(p.id)}
                                    disabled={claiming !== null || verifying}
                                >
                                    {p.badge && <span className="mv-plan-badge">{p.badge}</span>}
                                    <span className="mv-plan-dur">{p.label}</span>
                                    <span className="mv-plan-price">
                                        <span>{p.displayPrice}</span>
                                        <small className="mv-plan-once">one-time</small>
                                    </span>
                                    <span className="mv-plan-cta">
                                        {verifying && claiming === p.id
                                            ? "Verifying unlock…"
                                            : isBusy
                                                ? "Opening checkout…"
                                                : isPrimary
                                                    ? "Save for 1 Year →"
                                                    : "Save for 30 Days"}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {isRazorpayActive && (
                        <p className="mv-trust-note">
                            {data.region === "IN"
                                ? "🛡️ Secured by Razorpay · UPI, GPay, PhonePe & Cards · Instant Unlock"
                                : "🛡️ Secured by Razorpay · Visa, Mastercard & Amex · Instant Digital Unlock"}
                        </p>
                    )}
                </>
            )}

            {errorMsg && <p className="mv-err" role="alert">{errorMsg}</p>}
        </section>
    );
}
