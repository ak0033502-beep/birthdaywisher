"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { isApprovedAdHost, NO_ADS_PREFIX } from "./AdSenseLoader";

declare global {
    interface Window {
        adsbygoogle?: unknown[];
    }
}

const ADSENSE_CLIENT = "ca-pub-6302942607473891";
const DEFAULT_IN_ARTICLE_SLOT = "3728622203";

/**
 * Viewport distance (px) ahead of scroll at which an <AdUnit /> mounts its <ins>
 * and requests an impression. Prevents off-screen footer ads from firing 0%-viewable
 * impressions when visitors jump straight into /create, lifting Active View Viewability
 * and programmatic RPM.
 */
const VIEWPORT_PRELOAD_MARGIN = "280px 0px";

export function isValidAdSlot(slot: unknown): slot is string {
    return typeof slot === "string" && /^\d{6,20}$/.test(slot.trim());
}

/**
 * CLS-safe, high-viewability Google AdSense unit (defaults to In-Article fluid slot 3728622203).
 * Mounts <ins class="adsbygoogle"> and pushes to adsbygoogle ONLY when within 280px of the
 * live viewport, re-keys per pathname for Next.js SPA transitions, and never renders on
 * ad-free wish/wizard/admin/partner routes.
 */
export function AdUnit({
    slot = process.env.NEXT_PUBLIC_ADSENSE_BLOG_SLOT || DEFAULT_IN_ARTICLE_SLOT,
    format = "fluid",
    layout = "in-article",
}: {
    slot?: string;
    format?: "auto" | "fluid";
    layout?: "in-article";
}) {
    const pathname = usePathname() || "";
    const instanceId = useId();
    const validSlot = isValidAdSlot(slot) ? slot.trim() : "";
    const isAdFree = !pathname || NO_ADS_PREFIX.test(pathname);

    if (!validSlot || isAdFree) return null;

    const unitKey = `${pathname}::${instanceId}::${validSlot}`;
    return (
        <AdSlotInner
            key={unitKey}
            validSlot={validSlot}
            format={format}
            isFluidInArticle={layout === "in-article"}
        />
    );
}

function AdSlotInner({
    validSlot,
    format,
    isFluidInArticle,
}: {
    validSlot: string;
    format: "auto" | "fluid";
    isFluidInArticle: boolean;
}) {
    const asideRef = useRef<HTMLElement | null>(null);
    const insRef = useRef<HTMLModElement | null>(null);
    const pushedRef = useRef(false);
    const [shouldLoad, setShouldLoad] = useState(false);

    // Step 1: Wait until the slot is within 280px of the user's viewport before mounting <ins>
    useEffect(() => {
        if (shouldLoad) return;
        if (!isApprovedAdHost(window.location.hostname, window.location.search)) return;
        const el = asideRef.current;
        if (!el) return;

        if (typeof IntersectionObserver === "undefined") {
            const fallbackTimer = window.setTimeout(() => setShouldLoad(true), 0);
            return () => window.clearTimeout(fallbackTimer);
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setShouldLoad(true);
                    observer.disconnect();
                }
            },
            { rootMargin: VIEWPORT_PRELOAD_MARGIN, threshold: 0 }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [shouldLoad]);

    // Step 2: Once <ins> is mounted and has layout width, request exactly 1 AdSense fill
    useEffect(() => {
        if (!shouldLoad || pushedRef.current) return;

        let retryTimer: number | null = null;
        const tryPush = (attempt: number) => {
            if (pushedRef.current) return;
            if (NO_ADS_PREFIX.test(window.location.pathname)) return;
            const ins = insRef.current;
            const container = asideRef.current;
            if (!ins || !container) return;
            if (ins.getAttribute("data-adsbygoogle-status")) {
                pushedRef.current = true;
                return;
            }
            if (container.offsetWidth <= 0 && attempt < 2) {
                retryTimer = window.setTimeout(() => tryPush(attempt + 1), 160);
                return;
            }
            pushedRef.current = true;
            try {
                (window.adsbygoogle = window.adsbygoogle || []).push({});
            } catch {
                /* Adblocker or script blocked */
            }
        };

        const timer = window.setTimeout(() => tryPush(0), 50);
        return () => {
            window.clearTimeout(timer);
            if (retryTimer !== null) window.clearTimeout(retryTimer);
        };
    }, [shouldLoad]);

    return (
        <aside
            ref={asideRef}
            className="bw-ad-slot"
            aria-label="Sponsored"
            data-ad-ready={shouldLoad ? "1" : "0"}
            style={{
                width: "100%",
                maxWidth: 880,
                margin: shouldLoad ? "24px auto" : "0 auto",
                minHeight: shouldLoad ? undefined : 1,
                textAlign: "center",
                overflow: "hidden",
            }}
        >
            {shouldLoad && (
                <ins
                    ref={insRef}
                    className="adsbygoogle"
                    style={{
                        display: "block",
                        width: "100%",
                        textAlign: isFluidInArticle ? "center" : undefined,
                    }}
                    data-ad-client={ADSENSE_CLIENT}
                    data-ad-slot={validSlot}
                    data-ad-format={isFluidInArticle ? "fluid" : format}
                    {...(isFluidInArticle
                        ? { "data-ad-layout": "in-article" }
                        : { "data-full-width-responsive": "true" })}
                />
            )}
        </aside>
    );
}
