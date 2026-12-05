"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const ADSENSE_CLIENT = "ca-pub-6302942607473891";

// Routes that must stay 100% ad-free (creating a wish, opening a wish, admin, dev)
export const NO_ADS_PREFIX = /^\/(wish|w|create|admin|dev)(\/|$)/;

function purgeAutoAdsFromDom() {
    const selectors = [
        ".google-auto-placed",
        "ins.adsbygoogle",
        'ins[class*="adsbygoogle"]',
        'div[id^="google-anno-"]',
        'iframe[id^="google_esf"]',
    ];
    document.querySelectorAll(selectors.join(",")).forEach((el) => {
        el.remove();
    });
    // Ensure Google Vignette / modal scroll-lock never traps body scroll on /create or /wish
    if (document.body) {
        document.body.style.removeProperty("overflow");
        document.documentElement.style.removeProperty("overflow");
    }
}

/**
 * Loads Google AdSense fast (250ms) on content & creator-tracker pages
 * (/blog/*, /use-cases/*, /games/*, /anniversary, /my-wishes, /dashboard/*),
 * keeps an idle defer on "/" so 3D balloons start smoothly, and strictly blocks/purges
 * all ads on /create, /wish/*, /w/*, and /admin.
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
                if (document.querySelector(".google-auto-placed, ins.adsbygoogle")) {
                    purgeAutoAdsFromDom();
                }
            });
            if (document.body) {
                mo.observe(document.body, { childList: true, subtree: false });
            }
            return () => mo.disconnect();
        }

        document.documentElement.removeAttribute("data-ad-free");
        if (document.getElementById("bw-adsense-js")) return;

        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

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

        // Fast-load (250ms) on content/SEO/tracker pages so readers don't scroll past before ads render;
        // keep idle defer on "/" so the 3D hero scene compiles at full frame rate first.
        if (pathname !== "/") {
            timer = setTimeout(inject, 250);
            return () => {
                cancelled = true;
                if (timer) clearTimeout(timer);
            };
        }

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
            window.addEventListener("load", scheduleHome, { once: true });
        }

        return () => {
            cancelled = true;
            window.removeEventListener("load", scheduleHome);
            if (timer) clearTimeout(timer);
        };
    }, [pathname]);

    return null;
}
