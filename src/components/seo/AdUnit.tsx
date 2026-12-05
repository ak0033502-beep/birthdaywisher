"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import { NO_ADS_PREFIX } from "./AdSenseLoader";

declare global {
    interface Window {
        adsbygoogle?: unknown[];
    }
}

const ADSENSE_CLIENT = "ca-pub-6302942607473891";
const DEFAULT_IN_ARTICLE_SLOT = "3728622203";

/**
 * CLS-safe Google AdSense unit (defaults to official In-Article fluid slot 3728622203).
 * Re-keys per pathname so Next.js SPA route transitions request a fresh impression
 * on every article/page navigation, and never renders on ad-free wish/wizard routes.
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
    const validSlot = typeof slot === "string" && /^\d{6,20}$/.test(slot.trim()) ? slot.trim() : "";
    const isAdFree = !pathname || NO_ADS_PREFIX.test(pathname);
    const unitKey = `${pathname}::${instanceId}::${validSlot}`;

    useEffect(() => {
        if (!validSlot || isAdFree) return;
        const timer = window.setTimeout(() => {
            try {
                (window.adsbygoogle = window.adsbygoogle || []).push({});
            } catch {
                /* Adblocker or script blocked */
            }
        }, 60);
        return () => window.clearTimeout(timer);
    }, [unitKey, validSlot, isAdFree]);

    if (!validSlot || isAdFree) return null;

    const isFluidInArticle = layout === "in-article";

    return (
        <aside
            key={unitKey}
            className="bw-ad-slot"
            aria-label="Sponsored"
            style={{
                width: "100%",
                maxWidth: 880,
                margin: "28px auto",
                textAlign: "center",
                overflow: "hidden",
            }}
        >
            <ins
                className="adsbygoogle"
                style={{ display: "block", textAlign: isFluidInArticle ? "center" : undefined }}
                data-ad-client={ADSENSE_CLIENT}
                data-ad-slot={validSlot}
                data-ad-format={isFluidInArticle ? "fluid" : format}
                {...(isFluidInArticle
                    ? { "data-ad-layout": "in-article" }
                    : { "data-full-width-responsive": "true" })}
            />
        </aside>
    );
}
