"use client";

import Link from "next/link";
import { useSiteLanguage } from "@/lib/SiteLanguageContext";
import { getSiteTranslations } from "@/lib/siteTranslations";
import { getHomeStrings } from "@/components/home/homeStrings";
import {
    INSTAGRAM_HANDLE,
    INSTAGRAM_URL,
    PRODUCTHUNT_BADGE_DARK,
    PRODUCTHUNT_BADGE_LIGHT,
    PRODUCTHUNT_EMBED_HREF,
    SAASHUB_BADGE_HREF,
    SAASHUB_BADGE_IMG,
    TRUSTPILOT_REVIEW_URL,
} from "@/lib/site";
import { track } from "@/lib/track";
import { BrandMark } from "./BrandLogo";

/** Site footer in the "Joyful Party" design. Must be rendered inside a `.party` scope. */
export function PartyFooter() {
    const { lang } = useSiteLanguage();
    const s = getSiteTranslations(lang);
    const h = getHomeStrings(lang);
    return (
        <footer className="bw-footer">
            <div className="bw-container">
                <div className="bw-footer-grid">
                    <div>
                        <div className="bw-logo" style={{ marginBottom: 12 }}><BrandMark size={30} /><span>BirthdayWisher<b>.fun</b></span></div>
                        <p>{s.footerDesc}</p>
                        {/* Row 1: Social & Review Pills (Aligned Side-by-Side) */}
                        <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                            <a
                                href={INSTAGRAM_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bw-foot-pill is-ig"
                                aria-label={`Follow ${INSTAGRAM_HANDLE} on Instagram`}
                                title={INSTAGRAM_HANDLE}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                    <defs>
                                        <linearGradient id="ig-grad" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
                                            <stop offset="0%" stopColor="#FF9F43" />
                                            <stop offset="50%" stopColor="#FF5C8A" />
                                            <stop offset="100%" stopColor="#7C5CFF" />
                                        </linearGradient>
                                    </defs>
                                    <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" stroke="url(#ig-grad)" strokeWidth="2.2" />
                                    <circle cx="12" cy="12" r="4.3" stroke="url(#ig-grad)" strokeWidth="2.2" />
                                    <circle cx="17.4" cy="6.6" r="1.3" fill="#FF5C8A" />
                                </svg>
                                <span>Instagram ↗</span>
                            </a>
                            <a
                                href={TRUSTPILOT_REVIEW_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bw-foot-pill is-tp"
                                onClick={() => track("cta_click", { label: "trustpilot_footer" })}
                                aria-label="Review BirthdayWisher.fun on Trustpilot"
                            >
                                <span aria-hidden="true">💚</span>
                                <span>Trustpilot ↗</span>
                            </a>
                        </div>

                        {/* Row 2: Compact Verified Badges Strip */}
                        <div style={{ marginTop: 12 }}>
                            <div
                                style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    letterSpacing: "0.9px",
                                    textTransform: "uppercase",
                                    color: "var(--p-muted)",
                                    opacity: 0.72,
                                    marginBottom: 6,
                                }}
                            >
                                Featured &amp; Verified On
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                                <a
                                    href={PRODUCTHUNT_EMBED_HREF}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="bw-ph-badge"
                                    onClick={() => track("cta_click", { label: "producthunt_footer" })}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        className="bw-ph-light"
                                        alt="BirthdayWisher.fun - Free interactive wish maker & birthday wishes game link | Product Hunt"
                                        width={144}
                                        height={31}
                                        loading="lazy"
                                        decoding="async"
                                        src={PRODUCTHUNT_BADGE_LIGHT}
                                    />
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        className="bw-ph-dark"
                                        alt="BirthdayWisher.fun - Free interactive wish maker & birthday wishes game link | Product Hunt"
                                        width={144}
                                        height={31}
                                        loading="lazy"
                                        decoding="async"
                                        src={PRODUCTHUNT_BADGE_DARK}
                                    />
                                </a>
                                <a
                                    href={SAASHUB_BADGE_HREF}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="bw-saashub-badge"
                                    onClick={() => track("cta_click", { label: "saashub_footer" })}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={SAASHUB_BADGE_IMG}
                                        alt="Birthdaywisher.fun badge"
                                        width={93}
                                        height={31}
                                        loading="lazy"
                                        decoding="async"
                                    />
                                </a>
                            </div>
                        </div>
                    </div>
                    <div>
                        <h4>{h.footerCreate}</h4>
                        <ul>
                            <li><Link href="/create">Create Birthday Wish</Link></li>
                            <li><Link href="/anniversary">Create Anniversary Wish</Link></li>
                            <li><Link href="/my-wishes">📊 Track My Created Wishes</Link></li>
                            <li><Link href="/birthday-wishes-game">Birthday Wishes Games</Link></li>
                            <li><Link href="/games/blow-the-candles">🕯️ Blow the Candles Cake Game</Link></li>
                            <li><Link href="/games/hold-my-hand">🫶 Hold My Hand Heartbeat Link</Link></li>
                            <li><Link href="/blog/best-free-online-birthday-surprise-websites">Best Free Birthday Surprise Sites</Link></li>
                            <li><Link href="/blog">Birthday Wish Ideas (Blog)</Link></li>
                            <li><Link href="/blog/birthday-wishes-for-crush">100+ Birthday Wishes for Crush</Link></li>
                            <li><Link href="/blog/best-friend-quotes">For Best Friends</Link></li>
                            <li><Link href="/blog/romantic-wishes">For Partner / Boyfriend / Girlfriend</Link></li>
                            <li><Link href="/blog/wedding-anniversary-wishes-for-couple">Anniversary Wishes for Couple</Link></li>
                            <li><Link href="/blog/birthday-wishes-for-colleague">For Colleague / Coworker</Link></li>
                            <li><Link href="/blog/long-distance-birthday-ideas">Long Distance Ideas</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h4>{h.footerUseCases}</h4>
                        <ul>
                            <li><Link href="/use-cases/interactive-birthday-wish">Free Interactive Wish Maker</Link></li>
                            <li><Link href="/use-cases/unique-birthday-gift-online">Unique Birthday Gift Online</Link></li>
                            <li><Link href="/use-cases/digital-story-greeting-card">Digital Story Greeting Card</Link></li>
                            <li><Link href="/use-cases/boyfriend-birthday-surprise">Boyfriend Birthday Surprise</Link></li>
                            <li><Link href="/use-cases/girlfriend-birthday-surprise">Girlfriend Birthday Surprise</Link></li>
                            <li><Link href="/use-cases/anniversary-wishes-for-couple">Anniversary Wishes for Couple</Link></li>
                            <li><Link href="/use-cases/long-distance-birthday-surprise">Long Distance Surprise</Link></li>
                            <li><Link href="/use-cases/colleague-birthday-wish">Colleague Birthday Wish</Link></li>
                            <li><Link href="/use-cases/parents-birthday-surprise">Parents Birthday Surprise</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h4>{h.footerCompany}</h4>
                        <ul>
                            <li><Link href="/about">About Us</Link></li>
                            <li><Link href="/contact">Contact</Link></li>
                            <li><Link href="/privacy">Privacy Policy</Link></li>
                            <li><Link href="/terms">Terms &amp; Conditions</Link></li>
                            <li><Link href="/disclaimer">Disclaimer</Link></li>
                            <li><Link href="/dmca">DMCA</Link></li>
                        </ul>
                    </div>
                </div>
                <div className="bw-footer-bottom">© {new Date().getFullYear()} birthdaywisher.fun. {s.footerMade}</div>
            </div>
        </footer>
    );
}
