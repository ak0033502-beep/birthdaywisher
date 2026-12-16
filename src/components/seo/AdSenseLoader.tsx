"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const ADSENSE_CLIENT = "ca-pub-6302942607473891";

// Routes that must stay 100% ad-free (creating a wish, opening a wish, admin, dev, B2B brand media kit)
export const NO_ADS_PREFIX = /^\/(wish|w|create|admin|dev|partner)(\/|$)/;

function purgeAutoAdsFromDom() {
    const selectors = [
        ".google-auto-placed",
        "ins.adsbygoogle",
        'ins[class*="adsbygoogle"]',
        'div[id^="google-anno-"]',
        'iframe[id^="google_esf"]',
        'iframe[id^="aswift_"]',
        'div[id^="aswift_"]',
        'div[id^="google_ads_iframe"]',
    ];
    document.querySelectorAll(selectors.join(",")).forEach((el) => {
        if (!el.closest("aside.bw-ad-slot")) {
            el.remove();
        }
    });
    // Purge inline padding/margins/heights injected by AdSense Bottom-Anchor/Auto-Ads & Vignette scroll locks
    const resetProps = [
        "overflow",
        "padding-bottom",
        "padding-top",
        "margin-bottom",
        "margin-top",
        "height",
        "min-height",
    ];
    for (const target of [document.body, document.documentElement]) {
        if (!target) continue;
        for (const prop of resetProps) {
            if (target.style.getPropertyValue(prop)) {
                target.style.removeProperty(prop);
            }
        }
    }
}

/**
 * Protects above-the-fold Hero (<header class="bw-hero">), Navbar (<nav>), and top edge
 * so Google AdSense Auto-Ads can NEVER inject banners inside the hero grid or top navbar,
 * while leaving mid-article & lower-page ads 100% untouched.
 */
function purgeTopAndHeroAutoAds() {
    if (typeof document === "undefined") return;

    const hero = document.querySelector("header.bw-hero, .bw-hero, .bw-page-hero");
    const autoNodes = document.querySelectorAll(".google-auto-placed, ins.adsbygoogle");

    autoNodes.forEach((el) => {
        // Never touch our intentional <aside class="bw-ad-slot"> In-Article placements
        if (el.closest("aside.bw-ad-slot")) return;

        // 1. Inside Navbar or Hero header (e.g. .bw-hero-grid on homepage)
        if (el.closest("nav, .bw-nav, header.bw-hero, .bw-hero, .bw-page-hero")) {
            el.remove();
            return;
        }

        // 2. Auto-placed banner injected above the Hero in DOM order
        if (hero && (el.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING)) {
            el.remove();
            return;
        }

        // 3. Top-docked sticky Anchor ad covering the fixed top navbar
        const htmlEl = el as HTMLElement;
        if (
            htmlEl.hasAttribute("data-anchor-status") ||
            htmlEl.hasAttribute("data-anchor-shown") ||
            htmlEl.style?.position === "fixed"
        ) {
            const topStyle = (htmlEl.style?.top || "").trim();
            const rect = htmlEl.getBoundingClientRect();
            if (topStyle === "0px" || topStyle === "0" || (rect.height > 0 && rect.top >= -5 && rect.top < 80)) {
                htmlEl.remove();
            }
        }
    });

    // Prevent Google Top-Anchor from pushing the fixed navbar / hero down via body padding-top
    if (document.body && document.body.style.paddingTop) {
        document.body.style.removeProperty("padding-top");
    }
}

/**
 * Loads Google AdSense fast (250ms) on content & creator-tracker pages
 * (/blog/*, /use-cases/*, /games/*, /anniversary, /my-wishes, /dashboard/*),
 * keeps an idle defer on "/" so 3D balloons start smoothly, strictly blocks/purges
 * all ads on /create, /wish/*, /w/*, and /admin, and guards the top Hero/Navbar everywhere.
 */
export function AdSenseLoader() {
    const pathname = usePathname() || "";

    useEffect(() => {
        if (!pathname) return;
        const isAdFree = NO_ADS_PREFIX.test(pathname);

        if (isAdFree) {
            document.documentElement.setAttribute("data-ad-free", "1");
            purgeAutoAdsFromDom();
            const mo = new MutationObserver(() => {
                if (
                    document.querySelector(".google-auto-placed, ins.adsbygoogle, iframe[id^='aswift_'], div[id^='aswift_']") ||
                    document.body?.style.paddingBottom ||
                    document.body?.style.paddingTop ||
                    document.documentElement?.style.paddingBottom
                ) {
                    purgeAutoAdsFromDom();
                }
            });
            if (document.body) {
                mo.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ["style"] });
            }
            mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
            return () => mo.disconnect();
        }

        document.documentElement.removeAttribute("data-ad-free");
        purgeTopAndHeroAutoAds();

        let rafPending = false;
        const heroGuardObserver = new MutationObserver(() => {
            if (rafPending) return;
            rafPending = true;
            window.requestAnimationFrame(() => {
                rafPending = false;
                purgeTopAndHeroAutoAds();
            });
        });
        if (document.body) {
            heroGuardObserver.observe(document.body, { childList: true, subtree: true });
        }

        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let loadListener: (() => void) | null = null;

        const inject = () => {
            if (cancelled || NO_ADS_PREFIX.test(window.location.pathname)) return;
            if (document.getElementById("bw-adsense-js")) return;
            const s = document.createElement("script");
            s.id = "bw-adsense-js";
            s.async = true;
            s.crossOrigin = "anonymous";
            s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
            document.head.appendChild(s);
        };

        if (!document.getElementById("bw-adsense-js")) {
            if (pathname !== "/") {
                timer = setTimeout(inject, 250);
            } else {
                const scheduleHome = () => {
                    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
                    if (typeof ric === "function") {
                        ric(() => {
                            timer = setTimeout(inject, 400);
                        }, { timeout: 1800 });
                    } else {
                        timer = setTimeout(inject, 1500);
                    }
                };
                if (document.readyState === "complete") {
                    scheduleHome();
                } else {
                    loadListener = scheduleHome;
                    window.addEventListener("load", scheduleHome, { once: true });
                }
            }
        }

        return () => {
            cancelled = true;
            heroGuardObserver.disconnect();
            if (loadListener) window.removeEventListener("load", loadListener);
            if (timer) clearTimeout(timer);
        };
    }, [pathname]);

    return null;
}
