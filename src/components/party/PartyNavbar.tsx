"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { languages } from "@/lib/i18n";
import { useSiteLanguage } from "@/lib/SiteLanguageContext";
import { getSiteTranslations } from "@/lib/siteTranslations";
import { usePartyTheme } from "./partyTheme";
import { BrandMark } from "./BrandLogo";
import { CREATOR_WISHES_EVENT, getSavedCreatorWishes, type SavedCreatorWish } from "@/lib/creatorWishes";
import { setSnowEnabled, useSnowEnabled } from "@/lib/snow";

/** Clean, uncongested "Joyful Party" Navbar with conditional My Wish pill + unified More/Settings popover. */
export function PartyNavbar() {
    const pathname = usePathname();
    const { lang, setLang } = useSiteLanguage();
    const s = getSiteTranslations(lang);
    const { mode, resolved, setMode } = usePartyTheme();

    const [menuOpen, setMenuOpen] = useState(false);
    const [langPickerOpen, setLangPickerOpen] = useState(false);
    const [savedWishes, setSavedWishes] = useState<SavedCreatorWish[]>([]);
    const snowOn = useSnowEnabled();
    const isHome = pathname === "/";
    const ref = useRef<HTMLDivElement>(null);
    const current = languages.find((l) => l.code === lang);

    useEffect(() => {
        const sync = () => setSavedWishes(getSavedCreatorWishes());
        sync();
        const onDown = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) {
                setMenuOpen(false);
                setLangPickerOpen(false);
            }
        };
        document.addEventListener("mousedown", onDown);
        window.addEventListener(CREATOR_WISHES_EVENT, sync);
        window.addEventListener("storage", sync);
        return () => {
            document.removeEventListener("mousedown", onDown);
            window.removeEventListener(CREATOR_WISHES_EVENT, sync);
            window.removeEventListener("storage", sync);
        };
    }, []);

    useEffect(() => {
        setMenuOpen(false);
        setLangPickerOpen(false);
    }, [pathname]);

    const wishCount = savedWishes.length;
    const trackHref = wishCount === 1 ? `/dashboard/${savedWishes[0].id}` : "/my-wishes";

    return (
        <header className="party bw-nav">
            <div className="bw-nav-in">
                <Link href="/" className="bw-logo" aria-label="BirthdayWisher.fun home">
                    <BrandMark size={30} />
                    <span>
                        BirthdayWisher<b>.fun</b>
                    </span>
                </Link>

                {/* Core desktop links only — secondary items live neatly inside ☰ */}
                <nav className="bw-nav-links" aria-label="Main">
                    <Link href="/birthday-wishes-game">Games</Link>
                    <Link href="/anniversary">{s.anniversary}</Link>
                    <Link href="/giveaway" className="bw-nav-fest">
                        🎁 ReelFest
                    </Link>
                    {wishCount > 0 && (
                        <Link href={trackHref} className="bw-nav-mywish">
                            📊 My Wish{wishCount > 1 ? ` (${wishCount})` : ""}
                        </Link>
                    )}
                </nav>

                <div className="bw-nav-right">
                    {/* Mobile quick icon when creator has a saved wish */}
                    {wishCount > 0 && (
                        <Link
                            href={trackHref}
                            className="bw-icon-btn bw-nav-track-mob"
                            title="Track your created wish"
                            aria-label="Track your created wish"
                        >
                            📊
                            {wishCount > 1 && <span className="bw-icon-dot">{wishCount}</span>}
                        </Link>
                    )}

                    {/* Homepage snow on/off */}
                    {isHome && (
                        <button
                            type="button"
                            className={`bw-icon-btn bw-snow-btn ${snowOn ? "is-on" : ""}`}
                            onClick={() => setSnowEnabled(!snowOn)}
                            aria-pressed={snowOn}
                            title={snowOn ? "Turn snow off" : "Turn snow on"}
                            aria-label={snowOn ? "Turn snow off" : "Turn snow on"}
                        >
                            ❄️
                        </button>
                    )}

                    {/* 1-Tap Day / Night Toggle */}
                    <button
                        type="button"
                        className="bw-icon-btn"
                        onClick={() => setMode(resolved === "day" ? "night" : "day")}
                        title={resolved === "day" ? "Switch to Night Party" : "Switch to Day Party"}
                        aria-label={resolved === "day" ? "Switch to Night theme" : "Switch to Day theme"}
                    >
                        {resolved === "day" ? "☀️" : "🌙"}
                    </button>

                    {/* Unified More + Settings Menu */}
                    <div style={{ position: "relative" }} ref={ref}>
                        <button
                            type="button"
                            className={`bw-icon-btn ${menuOpen ? "is-open" : ""}`}
                            onClick={() => {
                                setMenuOpen((o) => !o);
                                setLangPickerOpen(false);
                            }}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            title="Menu, Track Wish & Language"
                            aria-label="Open menu"
                        >
                            {menuOpen ? "✕" : "☰"}
                        </button>

                        {menuOpen && (
                            <div className="bw-more-menu" role="menu">
                                {!langPickerOpen ? (
                                    <>
                                        {/* Mobile-only core links so phone users can reach everything */}
                                        <div className="bw-more-mob-group">
                                            <Link href="/birthday-wishes-game" className="bw-more-item">
                                                <span>🎮</span>
                                                <span>Birthday Games</span>
                                            </Link>
                                            <Link href="/anniversary" className="bw-more-item">
                                                <span>💍</span>
                                                <span>{s.anniversary}</span>
                                            </Link>
                                            <Link href="/giveaway" className="bw-more-item">
                                                <span>🎁</span>
                                                <span style={{ color: "var(--p-pink)", fontWeight: 800 }}>ReelFest Giveaway</span>
                                            </Link>
                                            <div className="bw-more-sep" />
                                        </div>

                                        <Link href="/my-wishes" className="bw-more-item">
                                            <span>📊</span>
                                            <span style={{ flex: 1 }}>Track My Wishes</span>
                                            {wishCount > 0 && <span className="bw-more-pill">{wishCount}</span>}
                                        </Link>
                                        <Link href="/blog" className="bw-more-item">
                                            <span>📝</span>
                                            <span>{s.blog}</span>
                                        </Link>
                                        <Link href="/about" className="bw-more-item">
                                            <span>ℹ️</span>
                                            <span>{s.about}</span>
                                        </Link>

                                        <div className="bw-more-sep" />

                                        <button
                                            type="button"
                                            className="bw-more-item"
                                            onClick={() => setLangPickerOpen(true)}
                                        >
                                            <span>🌐</span>
                                            <span style={{ flex: 1 }}>Language</span>
                                            <small className="bw-more-val">{current?.nativeName || "EN"} ›</small>
                                        </button>

                                        <div className="bw-more-theme-row" aria-label="Theme mode">
                                            <span>Theme</span>
                                            <div className="bw-more-seg">
                                                {(
                                                    [
                                                        ["auto", "🕐 Auto"],
                                                        ["day", "☀️ Day"],
                                                        ["night", "🌙 Night"],
                                                    ] as const
                                                ).map(([m, lbl]) => (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        className={mode === m ? "is-on" : ""}
                                                        onClick={() => setMode(m)}
                                                    >
                                                        {lbl}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="bw-more-langs">
                                        <button
                                            type="button"
                                            className="bw-more-back"
                                            onClick={() => setLangPickerOpen(false)}
                                        >
                                            ← Back to menu
                                        </button>
                                        <div className="bw-more-lang-list" role="listbox">
                                            {languages.map((l) => (
                                                <button
                                                    key={l.code}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={lang === l.code}
                                                    className={lang === l.code ? "is-on" : ""}
                                                    onClick={() => {
                                                        setLang(l.code);
                                                        setLangPickerOpen(false);
                                                        setMenuOpen(false);
                                                    }}
                                                >
                                                    <span>{l.flag}</span>
                                                    <span style={{ flex: 1 }}>
                                                        <b style={{ display: "block", fontSize: 12.5 }}>{l.nativeName}</b>
                                                        <span style={{ fontSize: 10.5, opacity: 0.6 }}>{l.name}</span>
                                                    </span>
                                                    {lang === l.code && <span aria-hidden="true">✓</span>}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <Link href="/create" className="bw-btn bw-btn-primary bw-nav-cta">
                        {s.createWish}
                    </Link>
                </div>
            </div>
        </header>
    );
}
