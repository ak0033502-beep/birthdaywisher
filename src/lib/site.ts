/**
 * Central site config for SEO.
 * Google indexes the www host, so every canonical, sitemap, Open Graph and
 * JSON-LD URL must use it (non-www only redirects here).
 */
export const SITE_URL = "https://www.birthdaywisher.fun";
export const SITE_NAME = "BirthdayWisher.fun";
export const INSTAGRAM_URL = "https://www.instagram.com/birthdaywisher.fun/";
export const INSTAGRAM_HANDLE = "@birthdaywisher.fun";
export const TRUSTPILOT_REVIEW_URL = "https://www.trustpilot.com/evaluate/birthdaywisher.fun";
export const TRUSTPILOT_PROFILE_URL = "https://www.trustpilot.com/review/birthdaywisher.fun";
export const PRODUCTHUNT_URL = "https://www.producthunt.com/products/birthdaywisher-fun";
export const PRODUCTHUNT_EMBED_HREF =
    "https://www.producthunt.com/products/birthdaywisher-fun?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-birthdaywisher-fun";
export const PRODUCTHUNT_BADGE_LIGHT =
    "https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1334338&theme=light&t=1795968029020";
export const PRODUCTHUNT_BADGE_DARK =
    "https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1334338&theme=dark&t=1795968029020";
export const SAASHUB_URL = "https://www.saashub.com/birthdaywisher-fun";
export const SAASHUB_BADGE_HREF =
    "https://www.saashub.com/birthdaywisher-fun?utm_source=badge&utm_campaign=badge&utm_content=birthdaywisher-fun&badge_variant=color&badge_kind=approved";
export const SAASHUB_BADGE_IMG = "https://cdn-b.saashub.com/img/badges/approved-color.png?v=1";

/** Build an absolute URL on the canonical host, e.g. absUrl("/blog") */
export function absUrl(path = "/"): string {
    return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`.replace(/\/$/, "") || SITE_URL;
}

/** Convert human dates like "Oct 24, 2024" to ISO 8601 (what Google expects in schema). */
export function toIsoDate(date: string): string {
    const d = new Date(date);
    return isNaN(d.getTime()) ? date : d.toISOString().slice(0, 10);
}
