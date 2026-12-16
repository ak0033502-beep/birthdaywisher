"use client";

import "./wizard2.css";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { languages } from "@/lib/i18n";
import { BLOCKS, isGame, type GameType } from "@/blocks/registry";
import type { BlockConfigMap, BlockType, MediaItem, WishType } from "@/lib/wish/schema";
import { Balloons, GiftCube } from "@/components/party/Decor";
import { PartyThemeToggle } from "@/components/party/PartyThemeToggle";
import { burst, useTier } from "@/components/party/interactions";
import {
    CHAPTERS, INGREDIENTS, REQUIRED, TEMPLATES, applyAutoBuild, applyTemplate, buildStoryMemory, buildWish, getConfig, isOn, newDraft, recommended,
    stepValid, supports, visibleSteps, wishPower, chosenGames, MAX_GAMES, type Draft, type Mode,
} from "./draft";
import { GameConfigEditor, GAME_LIBRARY, PlacementChips } from "./gameEditors";
import { BLOCK_COPY, EDITORS, type EditorEnv } from "./editors";
import { CuppyAiBox, CuppyFeedbackBar, CuppyMagicAutoBuild, DEFAULT_PUBLIC_CUPPY_STATUS, type PublicCuppyStatus } from "./CuppyAiBox";
import { Cuppy, PowerMeter, RELATIONS, VIBES, popSound, useWizardSettings } from "./ui";
import { FullPreview, PreviewPhone, type PreviewScene } from "./PreviewPhone";
import { track } from "@/lib/track";
import { STYLE_IDS, STYLE_INFO, normalizeStyle, type StyleId } from "@/components/viewer/styles";
import { SOUNDTRACK_OPTIONS, normalizeSoundtrack, prefetchStyleBgm, startBgm, type BgmController, type SoundtrackMode } from "@/lib/celebration/bgm";
import { ReviewPrompt, shouldAskReview } from "@/components/review/ReviewPrompt";
import { KeepAliveCard } from "@/components/vault/KeepAliveCard";
import { saveCreatorWish } from "@/lib/creatorWishes";

const DRAFT_KEY = "bw-wizard2-draft";

const BIRTHDAY_SKINS = [
    { id: "party", t: "Party Pop", sub: "Balloons & bright joy", e: "🎉", bg: "linear-gradient(160deg,#FFE3EC,#FFF1C9)" },
    { id: "neon", t: "Neon Night", sub: "Electric cyber glow", e: "🌌", bg: "linear-gradient(160deg,#312e81,#09090b)" },
    { id: "elegant", t: "Golden Elegant", sub: "Gold dust & velvet", e: "🥂", bg: "linear-gradient(160deg,#292524,#000)" },
    { id: "pastel", t: "Pastel Dream", sub: "Soft drifting petals", e: "🌸", bg: "linear-gradient(160deg,#ffe4e6,#ede9fe)" },
    { id: "monochrome", t: "Monochrome", sub: "Film-noir spotlight", e: "🖤", bg: "linear-gradient(160deg,#27272a,#09090b)" },
    { id: "paper", t: "Old Paper", sub: "Warm vintage ink", e: "📜", bg: "#d4c5b0" },
];
const ANNIVERSARY_SKINS = [
    { id: "rosegold-elegance", t: "Rose Gold", sub: "Warm blush & gold", e: "🌹", bg: "linear-gradient(160deg,#3b1d2a,#120a10)" },
    { id: "golden-anniversary", t: "Golden", sub: "Champagne shimmer", e: "🥇", bg: "linear-gradient(160deg,#3f2d0c,#0c0a05)" },
    { id: "moonlit-romance", t: "Moonlit", sub: "Midnight indigo", e: "🌙", bg: "linear-gradient(160deg,#1e1b4b,#020617)" },
    { id: "vintage-love", t: "Vintage Love", sub: "Love-letter sepia", e: "💌", bg: "#e9dcc9" },
    { id: "cherry-blossom", t: "Cherry Blossom", sub: "Floating pink petals", e: "🌸", bg: "linear-gradient(160deg,#fff1f2,#fce7f3)" },
    { id: "royal-navy", t: "Royal Navy", sub: "Deep velvet & gold", e: "⚓", bg: "linear-gradient(160deg,#1e3a8a,#020617)" },
];
const STYLES = STYLE_IDS.map((id) => ({ id, e: STYLE_INFO[id].e, t: STYLE_INFO[id].t, d: STYLE_INFO[id].d, music: STYLE_INFO[id].music, tag: STYLE_INFO[id].tag, bestSkin: STYLE_INFO[id].bestSkin }));
const FINALES = [{ id: "fireworks", t: "🎆 Grand fireworks" }, { id: "hearts", t: "💗 Hearts & fireworks" }, { id: "lanterns", t: "🏮 Lanterns & fireworks" }];

const fill = (s: string, name: string) => s.replace(/\{name\}/g, name || "them");

function loadDraft(): Draft | null {
    try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw) as Draft;
        return d && d.v === 1 ? { ...newDraft(d.wishType), ...d } : null;
    } catch { return null; }
}

export function Wizard2() {
    const params = useSearchParams();
    const typeParam: WishType = params.get("type") === "anniversary" ? "anniversary" : "birthday";
    const nameParam = (params.get("name") || "").trim().slice(0, 50);
    const modeParam = params.get("mode");
    const tplParam = (params.get("template") || "").trim();
    const tier = useTier();
    const { settings, toggle } = useWizardSettings();
    const [quickName, setQuickName] = useState(nameParam);

    const [d, setD] = useState<Draft>(() => {
        let base = newDraft(typeParam);
        if (tplParam && TEMPLATES.some((t) => t.id === tplParam)) {
            base = applyTemplate(base, tplParam);
            if (nameParam) {
                base = {
                    ...base,
                    recipient: {
                        ...base.recipient,
                        name: nameParam,
                        ...(base.wishType === "anniversary" ? { coupleName: nameParam } : {}),
                    },
                };
            }
            return { ...base, step: "name" };
        }
        if (modeParam === "quick" || modeParam === "custom" || modeParam === "template") {
            base = { ...base, mode: modeParam };
            if (nameParam) {
                base = {
                    ...base,
                    recipient: {
                        ...base.recipient,
                        name: nameParam,
                        ...(typeParam === "anniversary" ? { coupleName: nameParam } : {}),
                    },
                };
            }
            const nextStep =
                modeParam === "template"
                    ? "template"
                    : modeParam === "quick" && nameParam
                        ? "block:photos"
                        : "name";
            return { ...base, step: nextStep };
        }
        if (nameParam) {
            return {
                ...base,
                mode: "quick",
                recipient: {
                    ...base.recipient,
                    name: nameParam,
                    ...(typeParam === "anniversary" ? { coupleName: nameParam } : {}),
                },
                step: "block:photos",
            };
        }
        return base;
    });
    const [loaded, setLoaded] = useState(false);
    const [resume, setResume] = useState<Draft | null>(null);
    const [dir, setDir] = useState<"next" | "prev">("next");
    const [savedAt, setSavedAt] = useState(0);
    const [menu, setMenu] = useState(false);
    const [cuppyHidden, setCuppyHidden] = useState(false);
    const [happy, setHappy] = useState(0);
    const [sheet, setSheet] = useState(false);
    const [full, setFull] = useState(false);
    const [lookScene, setLookScene] = useState<PreviewScene>("slide");
    const [focusGame, setFocusGame] = useState<GameType | null>(null);
    const [hearingMusic, setHearingMusic] = useState(false);
    const wizBgmRef = useRef<BgmController | null>(null);
    const [nudge, setNudge] = useState("");
    const [autoBuiltBanner, setAutoBuiltBanner] = useState("");
    const [aiUsed, setAiUsed] = useState<"none" | "assist" | "autobuild">("none");
    const [cuppyStatus, setCuppyStatus] = useState<PublicCuppyStatus>(DEFAULT_PUBLIC_CUPPY_STATUS);
    const [result, setResult] = useState<{ id: string; slug?: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [saveError, setSaveError] = useState("");
    const [isDesktop, setIsDesktop] = useState(false);

    useEffect(() => {
        const mq = window.matchMedia("(min-width: 901px)");
        const sync = () => setIsDesktop(mq.matches);
        sync();
        mq.addEventListener("change", sync);
        return () => mq.removeEventListener("change", sync);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetch("/api/cuppy/config")
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
                if (!cancelled && j && typeof j.enabled === "boolean") {
                    setCuppyStatus({
                        enabled: j.enabled,
                        allowNoFilter: j.allowNoFilter !== false,
                        pauseMessage: typeof j.pauseMessage === "string" ? j.pauseMessage : DEFAULT_PUBLIC_CUPPY_STATUS.pauseMessage,
                        rewardedEnabled: j.rewardedEnabled !== false,
                        freeClicksLimit: typeof j.freeClicksLimit === "number" ? j.freeClicksLimit : 6,
                        rewardedBonusClicks: typeof j.rewardedBonusClicks === "number" ? j.rewardedBonusClicks : 5,
                        rewardedAdUnit: typeof j.rewardedAdUnit === "string" ? j.rewardedAdUnit : DEFAULT_PUBLIC_CUPPY_STATUS.rewardedAdUnit,
                    });
                }
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    /* ---------- analytics: wizard funnel (anonymous) ---------- */
    const openedAt = useRef(Date.now());
    const openTracked = useRef("");
    useEffect(() => { if (openTracked.current === typeParam) return; openTracked.current = typeParam; track("wizard_open", { type: typeParam }); }, [typeParam]);
    const lastStep = useRef("");

    /* ---------- load / autosave ---------- */
    useEffect(() => {
        const saved = loadDraft();
        if (saved && saved.recipient.name && saved.step !== "finish" && saved.wishType === typeParam) setResume(saved);
        setLoaded(true);
    }, [typeParam]);

    useEffect(() => {
        if (!loaded || d.step === "start") return;
        const t = setTimeout(() => {
            try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); setSavedAt(Date.now()); } catch { /* storage full */ }
        }, 350);
        return () => clearTimeout(t);
    }, [d, loaded]);

    /* ---------- derived ---------- */
    const steps = useMemo(() => visibleSteps(d), [d]);
    const idx = Math.max(0, steps.findIndex((s) => s.id === d.step));
    const step = steps[idx];
    const wish = useMemo(() => buildWish(d), [d]);
    const deferredWish = useDeferredValue(wish);
    useEffect(() => {
        if (!loaded || !step || step.id === lastStep.current) return;
        lastStep.current = step.id;
        track("wizard_step", { step: step.id, idx, total: steps.length, mode: d.mode ?? undefined, type: d.wishType });
    }, [loaded, step, idx, steps.length, d.mode, d.wishType]);
    const power = wishPower(d);
    const name = d.recipient.name.trim();
    const Name = name || (d.wishType === "anniversary" ? "the couple" : "them");

    const patch = useCallback((p: Partial<Draft>) => { setNudge(""); setD((x) => ({ ...x, ...p })); }, []);
    const setConfig = useCallback(<K extends BlockType>(type: K, v: BlockConfigMap[K]) => { setNudge(""); setD((x) => ({ ...x, configs: { ...x.configs, [type]: v } })); }, []);
    const react = useCallback(() => { setHappy((n) => n + 1); popSound(settings.sound, 620); }, [settings.sound]);
    const celebrate = useCallback((el?: Element | null, n = 50) => {
        if (!settings.celebrate) return popSound(settings.sound);
        const r = el?.getBoundingClientRect();
        burst(r ? r.left + r.width / 2 : window.innerWidth / 2, r ? r.top + r.height / 2 : 140, n);
        popSound(settings.sound, 700);
    }, [settings.celebrate, settings.sound]);

    const stopWizMusic = useCallback(() => {
        if (wizBgmRef.current) {
            wizBgmRef.current.stop();
            wizBgmRef.current = null;
            setHearingMusic(false);
        }
    }, []);
    useEffect(() => () => { wizBgmRef.current?.stop(); wizBgmRef.current = null; }, []);

    const goTo = useCallback((id: string, direction: "next" | "prev" = "next") => {
        if (id !== "look") stopWizMusic();
        setDir(direction); setCuppyHidden(false); setNudge("");
        setD((x) => ({ ...x, step: id }));
        window.scrollTo({ top: 0 });
    }, [stopWizMusic]);

    const next = useCallback(() => {
        if (!stepValid(d, step)) {
            setNudge(step.id === "name" ? "Add their name to continue 👆" : step.block === "message" ? "Write a short message, or tap a ready-made line 👇" : step.id === "games" ? "Finish the quiz questions (question, 2+ options, tap the right one) or remove the game 🎮" : "Please complete this step");
            return;
        }
        const nxt = steps[idx + 1];
        if (!nxt) return;
        if (nxt.chapter !== step.chapter && step.chapter >= 0) celebrate(null, 60);
        goTo(nxt.id, "next");
    }, [d, step, steps, idx, goTo, celebrate]);

    const back = useCallback(() => { const p = steps[idx - 1]; if (p) goTo(p.id, "prev"); }, [steps, idx, goTo]);

    const canReach = (target: number) => steps.slice(0, target).every((s) => stepValid(d, s));

    /* ---------- save to server ---------- */
    const create = async () => {
        setBusy(true); setSaveError("");
        const trimmedSlug = d.customSlug.replace(/^-+|-+$/g, "");
        const activeSlug =
            trimmedSlug.length > 0 && trimmedSlug.length < 3
                ? `${trimmedSlug}-${d.wishType === "anniversary" ? "love" : "bday"}`
                : trimmedSlug;
        if (activeSlug !== d.customSlug) {
            patch({ customSlug: activeSlug });
        }
        try {
            const bodyStr = JSON.stringify({ ...wish, ...(activeSlug ? { customSlug: activeSlug } : {}) });
            const retryDelays = [0, 1200, 2600];
            let res: Response | null = null;
            let lastNetErr: unknown = null;
            for (let attempt = 0; attempt < retryDelays.length; attempt++) {
                if (retryDelays[attempt] > 0) {
                    if (typeof navigator !== "undefined" && navigator.onLine === false) {
                        await new Promise<void>((resolve) => {
                            const done = () => { clearTimeout(tm); window.removeEventListener("online", done); resolve(); };
                            const tm = setTimeout(done, 4000);
                            window.addEventListener("online", done, { once: true });
                        });
                    }
                    await new Promise((r) => setTimeout(r, retryDelays[attempt]));
                }
                try {
                    res = await fetch("/api/wish", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: bodyStr,
                    });
                    if (res.status >= 500 && attempt < retryDelays.length - 1) continue;
                    break;
                } catch (netErr) {
                    lastNetErr = netErr;
                }
            }
            if (!res) {
                throw lastNetErr instanceof Error
                    ? new Error("Network connection dropped — please check your internet and tap Create once more.")
                    : new Error("Could not connect. Please try again.");
            }
            const data = await res.json();
            if (!res.ok || !data.id) {
                if (res.status === 409 && activeSlug) {
                    const fallbackSlug = `${activeSlug.slice(0, 32)}-${Math.floor(10 + Math.random() * 89)}`;
                    patch({ customSlug: fallbackSlug });
                    setSaveError(`"/w/${activeSlug}" was already taken — we switched your link to "/w/${fallbackSlug}". Tap Create once more!`);
                    return;
                }
                track("api_error", { route: "/api/wish", status: res.status });
                throw new Error(data.error || "Could not create the link");
            }
            track("wizard_create_ok", {
                mode: d.mode ?? undefined, type: d.wishType, style: wish.look.presentationStyle, theme: wish.look.theme, lang: wish.look.language,
                blocks: wish.blocks.length, games: wish.blocks.filter((b) => isGame(b.type)).length, slug: !!activeSlug,
                ai: aiUsed,
                secs: Math.round((Date.now() - openedAt.current) / 1000),
            }, data.id);
            saveCreatorWish({
                id: data.id,
                creatorToken: data.creatorToken,
                slug: activeSlug || undefined,
                recipientName: name,
                wishType: d.wishType,
            });
            try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
            setResult({ id: data.id, slug: activeSlug || undefined });
            goTo("finish");
        } catch (e) {
            track("wizard_create_fail", { reason: ((e as Error).message || "unknown").slice(0, 120) });
            setSaveError((e as Error).message || "Something went wrong. Your draft is saved; please try again.");
        } finally { setBusy(false); }
    };

    const markAiUsed = useCallback((how: "assist" | "autobuild") => {
        setAiUsed((prev) => (prev === "autobuild" ? "autobuild" : how));
    }, []);

    /* ---------- editor env ---------- */
    const photos: MediaItem[] = isOn(d, "photos") ? getConfig(d, "photos").items : [];
    const storyMemory = useMemo(() => buildStoryMemory(d, step.block), [d, step.block]);
    const env: EditorEnv = {
        name,
        nickname: d.recipient.nickname,
        age: d.wishType === "anniversary" ? d.recipient.anniversaryYear : d.recipient.age,
        relationship: d.recipient.relationship,
        vibe: d.recipient.vibe,
        wishType: d.wishType,
        storyMemory,
        cuppyStatus,
        onAiUsed: markAiUsed,
        photos,
        react,
    };

    /* ---------- chapters bar ---------- */
    const usedChapters = [...new Set(steps.filter((s) => s.chapter >= 0).map((s) => s.chapter))];
    // Chapter label matching the numbered stepper (Quick mode skips chapters, so numbers must follow the visible order)
    const chapNo = (c: number) => { const k = usedChapters.indexOf(c); return `Chapter ${(k < 0 ? c : k) + 1}`; };


    const cuppyLine = cuppyFor(step.id, step.block, d, Name);

    return (
        <div className="party wz2 notranslate" translate="no">
            <Balloons count={tier === "low" ? 0 : 6} />

            {/* Top bar */}
            {step.id !== "finish" && (
                <div className="wz2-top">
                    <div className="wz2-top-in">
                        <Link href="/" className="wz2-x" aria-label="Exit to homepage">✕</Link>
                        <nav className="wz2-chapters" aria-label="Chapters">
                            {usedChapters.map((c, n) => {
                                const first = steps.findIndex((s) => s.chapter === c);
                                const state = step.chapter === c ? "is-now" : step.chapter > c ? "is-done" : "";
                                return (
                                    <button key={c} type="button" className={`wz2-ch ${state}`} onClick={() => (first <= idx || canReach(first) ? goTo(steps[first].id, first < idx ? "prev" : "next") : setNudge("Finish the required steps first 🙂"))}>
                                        <span className="n">{state === "is-done" ? "✓" : n + 1}</span><span className="t">{CHAPTERS[c]}</span>
                                    </button>
                                );
                            })}
                        </nav>
                        {d.step !== "start" && <span className="wz2-saved" aria-live="polite">{savedAt ? "Saved ✓" : ""}</span>}
                        <div className="wz2-gear">
                            <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Wizard settings">⚙️</button>
                            {menu && (
                                <div className="bw-card wz2-menu" role="menu">
                                    <h5>Wizard settings</h5>
                                    {([["mascot", "🧁 Cuppy (guide)"], ["sound", "🔊 Sounds"], ["celebrate", "🎉 Celebrations"]] as const).map(([k, l]) => (
                                        <div key={k} className="wz2-row">{l}<button type="button" role="switch" aria-checked={settings[k]} className={`wz2-switch ${settings[k] ? "is-on" : ""}`} onClick={() => { toggle(k); if (k === "mascot") setCuppyHidden(false); }} aria-label={l} /></div>
                                    ))}
                                    <div className="wz2-row" style={{ borderTop: "1px solid var(--p-line)", marginTop: 6, paddingTop: 12 }}>Theme <PartyThemeToggle /></div>
                                    <div className="wz2-row"><Link href="/create/classic" className="wz2-edit">Use the classic wizard</Link></div>
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="wz2-progress"><i style={{ width: `${Math.round((idx / (steps.length - 1)) * 100)}%` }} /></div>
                </div>
            )}

            <div className="wz2-body" style={step.id === "start" || step.id === "finish" ? { gridTemplateColumns: "1fr" } : undefined}>
                <main className="wz2-main">
                    <div key={step.id} className={`wz2-step enter-${dir}`}>
                        {!cuppyHidden && (() => {
                            const blk = step.block;
                            let draftText = "";
                            let applyLabel = "";
                            let onApplyText: ((txt: string) => void) | undefined;
                            if (blk === "message") {
                                draftText = getConfig(d, "message").text;
                                applyLabel = "Message";
                                onApplyText = (txt) => { setConfig("message", { ...getConfig(d, "message"), text: txt.slice(0, 800) }); react(); setAiUsed("assist"); };
                            } else if (blk === "memory") {
                                draftText = getConfig(d, "memory").text;
                                applyLabel = "Memory";
                                onApplyText = (txt) => { setConfig("memory", { ...getConfig(d, "memory"), text: txt.slice(0, 600) }); react(); setAiUsed("assist"); };
                            } else if (blk === "gratitude") {
                                draftText = getConfig(d, "gratitude").text;
                                applyLabel = "Thank-You";
                                onApplyText = (txt) => { setConfig("gratitude", { ...getConfig(d, "gratitude"), text: txt.slice(0, 500) }); react(); setAiUsed("assist"); };
                            } else if (blk === "promise") {
                                draftText = getConfig(d, "promise").text;
                                applyLabel = "Promise";
                                onApplyText = (txt) => { setConfig("promise", { ...getConfig(d, "promise"), text: txt.slice(0, 220) }); react(); setAiUsed("assist"); };
                            } else if (blk === "award") {
                                draftText = getConfig(d, "award").title;
                                applyLabel = "Award";
                                onApplyText = (txt) => { setConfig("award", { ...getConfig(d, "award"), title: txt.slice(0, 80) }); react(); setAiUsed("assist"); };
                            } else if (blk === "quirks") {
                                draftText = getConfig(d, "quirks").items.join(", ");
                                applyLabel = "Quirks";
                                onApplyText = (txt) => {
                                    const cur = getConfig(d, "quirks").items;
                                    const clean = txt.slice(0, 55);
                                    if (!cur.includes(clean) && cur.length < 8) {
                                        setConfig("quirks", { items: [...cur, clean] });
                                        react();
                                        setAiUsed("assist");
                                    }
                                };
                            } else if (step.id === "link") {
                                draftText = d.previewText;
                                applyLabel = "WhatsApp line";
                                onApplyText = (txt) => { patch({ previewText: txt.slice(0, 120) }); react(); setAiUsed("assist"); };
                            }
                            return (
                                <Cuppy
                                    text={step.id === "review" && autoBuiltBanner ? autoBuiltBanner : cuppyLine}
                                    mascot={settings.mascot}
                                    happyKey={happy}
                                    onHide={() => setCuppyHidden(true)}
                                    chatCtx={{
                                        name,
                                        relationship: d.recipient.relationship,
                                        vibe: d.recipient.vibe,
                                        wishType: d.wishType,
                                        stepId: step.id,
                                        storyMemory,
                                        draftText,
                                        applyLabel,
                                        onApplyText,
                                        allowAsk: cuppyStatus.enabled,
                                        allowNoFilter: cuppyStatus.allowNoFilter,
                                        rewardedEnabled: cuppyStatus.rewardedEnabled,
                                        freeClicksLimit: cuppyStatus.freeClicksLimit,
                                        rewardedBonusClicks: cuppyStatus.rewardedBonusClicks,
                                        rewardedAdUnit: cuppyStatus.rewardedAdUnit,
                                    }}
                                />
                            );
                        })()}
                        {renderStep()}
                        {nudge && <div className="wz2-error" role="alert">{nudge}</div>}
                        {step.chapter >= 0 && step.id !== "finish" && <PowerMeter {...power} />}
                    </div>
                </main>
                {isDesktop && step.id !== "finish" && step.id !== "start" && (
                    <aside className="wz2-side">
                        <span className="lbl">📱 LIVE PREVIEW</span>
                        <PreviewPhone
                            wish={deferredWish}
                            focus={step.block ?? (step.id === "games" ? (focusGame && chosenGames(d).includes(focusGame) ? focusGame : chosenGames(d)[0] ?? null) : step.id === "look" ? "intro" : null)}
                            showScenes={step.id === "look"}
                            sceneOverride={step.id === "look" ? lookScene : undefined}
                            onSceneChange={setLookScene}
                        />
                        <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => { stopWizMusic(); setFull(true); }}>▶ Play full wish</button>
                    </aside>
                )}
            </div>

            {/* Bottom bar */}
            {step.id !== "finish" && step.id !== "start" && (
                <div className="wz2-bottom">
                    <div className="wz2-bottom-in">
                        <button type="button" className="bw-btn bw-btn-ghost" onClick={back} disabled={idx === 0}>◀ Back</button>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            {!step.required && step.id !== "review" && step.id !== "template" && step.id !== "name" && <button type="button" className="wz2-skip" onClick={() => { const n = steps[idx + 1]; if (n) goTo(n.id); }}>Skip</button>}
                            <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm wz2-prev-fab" onClick={() => setSheet(true)} aria-label="Preview">👁<span className="wz2-hide-xs"> Preview</span></button>
                        </div>
                        {step.id === "review"
                            ? <button type="button" className="bw-btn bw-btn-primary" onClick={create} disabled={busy}>{busy ? "Creating…" : "🎁 Create my surprise"}</button>
                            : <button type="button" className="bw-btn bw-btn-primary" onClick={next} style={{ opacity: stepValid(d, step) ? 1 : 0.6 }}>Next ▶</button>}
                    </div>
                </div>
            )}

            {sheet && (
                <div className="wz2-sheet" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
                    <div className="wz2-sheet-in">
                        <b>📱 Live preview</b>
                        <PreviewPhone
                            wish={wish}
                            focus={step.block ?? (step.id === "games" ? (focusGame && chosenGames(d).includes(focusGame) ? focusGame : chosenGames(d)[0] ?? null) : step.id === "look" ? "intro" : null)}
                            tilt={false}
                            showScenes={step.id === "look"}
                            sceneOverride={step.id === "look" ? lookScene : undefined}
                            onSceneChange={setLookScene}
                        />
                        <div style={{ display: "flex", gap: 8 }}>
                            <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={() => { setSheet(false); setFull(true); }}>▶ Play full wish</button>
                            <button type="button" className="bw-btn bw-btn-primary bw-btn-sm" onClick={() => setSheet(false)}>Close</button>
                        </div>
                    </div>
                </div>
            )}
            {full && <FullPreview wish={wish} onClose={() => setFull(false)} />}
        </div>
    );

    /* ================= step renderers ================= */
    function renderStep() {
        const flip = (e: React.MouseEvent<HTMLElement>) => { if (tier === "low") return; const el = e.currentTarget; el.classList.remove("flip"); void el.offsetWidth; el.classList.add("flip"); };

        if (step.id === "start") {
            const pick = (m: Mode, e: React.MouseEvent<HTMLElement>) => {
                flip(e); celebrate(e.currentTarget, 40);
                const base = newDraft(typeParam);
                const typed = quickName.trim().slice(0, 50);
                const withName: Draft = typed
                    ? {
                          ...base,
                          recipient: {
                              ...base.recipient,
                              name: typed,
                              ...(typeParam === "anniversary" ? { coupleName: typed } : {}),
                          },
                      }
                    : base;
                const nd: Draft = { ...withName, mode: m };
                track("wizard_mode", { mode: m, type: base.wishType });
                const targetStep = m === "template" ? "template" : m === "quick" && typed ? "block:photos" : "name";
                setD({ ...nd, step: targetStep });
                setDir("next");
            };
            const startFastWithName = (e: React.FormEvent) => {
                e.preventDefault();
                const typed = quickName.trim().slice(0, 50);
                const base = newDraft(typeParam);
                const nd: Draft = {
                    ...base,
                    mode: "quick",
                    recipient: {
                        ...base.recipient,
                        name: typed,
                        ...(typeParam === "anniversary" ? { coupleName: typed } : {}),
                    },
                    step: typed ? "block:photos" : "name",
                };
                celebrate(null, 50);
                track("wizard_mode", { mode: "quick", type: base.wishType, fastBar: true });
                setD(nd);
                setDir("next");
            };
            return (
                <>
                    {resume && (
                        <div className="bw-card" style={{ padding: 14, marginBottom: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                            <span style={{ fontSize: 24 }} aria-hidden="true">💾</span>
                            <div style={{ flex: 1, minWidth: 180 }}><b>Continue your surprise for {resume.recipient.name}?</b><div className="wz2-sub" style={{ margin: 0 }}>Your draft was saved on this device.</div></div>
                            <button type="button" className="bw-btn bw-btn-primary bw-btn-sm" onClick={() => { setD(resume); setResume(null); }}>Continue</button>
                            <button type="button" className="wz2-edit" onClick={() => { setResume(null); try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }}>Start fresh</button>
                        </div>
                    )}
                    <div className="wz2-meta">Let&apos;s begin · 100% Free &amp; No Login</div>
                    <h1 className="wz2-title">{d.wishType === "anniversary" ? "Create an anniversary surprise 💍" : "How do you want to create it?"}</h1>
                    <p className="wz2-sub" style={{ marginBottom: 10 }}>Quick-start with their name, or choose a build mode below.</p>

                    <form
                        onSubmit={startFastWithName}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            width: "100%",
                            maxWidth: 380,
                            padding: "3px 4px 3px 13px",
                            marginBottom: 16,
                            borderRadius: 999,
                            background: "var(--p-surface)",
                            border: "1.5px solid color-mix(in srgb, var(--p-pink) 42%, var(--p-line))",
                            boxShadow: "0 4px 14px rgba(255, 92, 138, 0.09)",
                        }}
                    >
                        <input
                            type="text"
                            style={{
                                flex: 1,
                                minWidth: 0,
                                border: 0,
                                outline: "none",
                                background: "transparent",
                                padding: "5px 4px",
                                fontSize: 13.5,
                                fontWeight: 700,
                                color: "var(--p-text)",
                            }}
                            value={quickName}
                            maxLength={50}
                            placeholder={d.wishType === "anniversary" ? "Couple's name (e.g. Riya & Aman)…" : "Their name (e.g. Rahul)…"}
                            aria-label="Recipient name quick start"
                            onChange={(e) => setQuickName(e.target.value)}
                        />
                        <button
                            type="submit"
                            className="bw-btn bw-btn-primary bw-btn-sm"
                            style={{ flexShrink: 0, padding: "6px 13px", fontSize: 12.5, borderRadius: 999, minHeight: 0 }}
                        >
                            ⚡ 60s Start →
                        </button>
                    </form>

                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        <button type="button" className="bw-card wz2-mode is-rec" onClick={(e) => pick("quick", e)}><div className="e" aria-hidden="true">⚡</div><h3>Quick</h3><p>Name, photos and a heartfelt or funny message. Done.</p><span className="time">🔥 ~1 min · Fastest</span></button>
                        <button type="button" className="bw-card wz2-mode" onClick={(e) => pick("template", e)}><div className="e" aria-hidden="true">🎨</div><h3>Ready Template</h3><p>Pick a ready design; everything is pre-filled.</p><span className="time">⏱ ~2 min</span></button>
                        <button type="button" className="bw-card wz2-mode" onClick={(e) => pick("custom", e)}><div className="e" aria-hidden="true">🛠️</div><h3>Full Custom + 12 Games</h3><p>Choose every ingredient: quiz, voice, mic cake…</p><span className="time">🎮 3–5 min</span></button>
                    </div>
                    <CuppyMagicAutoBuild
                        wishType={typeParam}
                        status={cuppyStatus}
                        onBuilt={(ab, btnEl) => {
                            celebrate(btnEl, 80);
                            react();
                            setAiUsed("autobuild");
                            const nextDraft = applyAutoBuild(newDraft(typeParam), ab);
                            setAutoBuiltBanner(ab.cuppySummary);
                            setResume(null);
                            setDir("next");
                            setD(nextDraft);
                            window.scrollTo({ top: 0 });
                        }}
                    />
                </>
            );
        }

        if (step.id === "template") {
            const list = TEMPLATES.filter((t) => t.wishType === d.wishType || d.wishType === "birthday");
            return (
                <>
                    <div className="wz2-meta">Templates</div>
                    <h1 className="wz2-title">Choose a template</h1>
                    <p className="wz2-sub">Everything is pre-filled. You only change what you want.</p>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        {list.map((t) => (
                            <button key={t.id} type="button" className={`bw-card wz2-choice ${d.template === t.id ? "is-on" : ""}`} style={{ background: t.bg, color: "#fff" }}
                                onClick={(e) => { flip(e); setD((x) => ({ ...applyTemplate(x, t.id), step: x.step })); react(); setTimeout(() => goTo("name"), 420); }}>
                                <span className="e" aria-hidden="true">{t.e}</span><h4 style={{ color: "#fff" }}>{t.t}</h4>
                            </button>
                        ))}
                    </div>
                </>
            );
        }

        if (step.id === "name") {
            const ann = d.wishType === "anniversary";
            return (
                <>
                    <div className="wz2-meta">{chapNo(0)} · About them</div>
                    <h1 className="wz2-title">{ann ? "Who's the lovely couple? 💍" : "Who's the birthday star? 🎂"}</h1>
                    <p className="wz2-sub">Their name appears all through the surprise.</p>
                    <input className="wz2-field" autoFocus value={d.recipient.name} maxLength={50} placeholder={ann ? "e.g. Riya & Aman" : "e.g. Rahul"} aria-label="Name"
                        onChange={(e) => patch({ recipient: { ...d.recipient, name: e.target.value, ...(ann ? { coupleName: e.target.value } : {}) } })}
                        onKeyDown={(e) => { if (e.key === "Enter") next(); }} />
                    {!ann && (
                        <>
                            <span className="wz2-label">Nickname (optional, shown on the cover)</span>
                            <input className="wz2-field" style={{ fontSize: 16 }} value={d.recipient.nickname} maxLength={30} placeholder="e.g. Potato, Pookie, Boss" aria-label="Nickname" onChange={(e) => patch({ recipient: { ...d.recipient, nickname: e.target.value } })} />
                        </>
                    )}
                    <span className="wz2-label">{ann ? "Which anniversary?" : "Turning (optional)"}</span>
                    <div className="wz2-chips">
                        {(ann ? ["1", "5", "10", "15", "25", "50"] : ["18", "21", "25", "30", "40", "50", "60"]).map((a) => {
                            const key = ann ? "anniversaryYear" : "age";
                            const on = d.recipient[key] === a;
                            return <button key={a} type="button" className={`wz2-chip ${on ? "is-on" : ""}`} onClick={() => patch({ recipient: { ...d.recipient, [key]: on ? "" : a } })}>{a}{ann ? (a === "1" ? "st" : "th") : ""}</button>;
                        })}
                        <input className="wz2-chip" style={{ width: 90 }} inputMode="numeric" maxLength={3} placeholder="Other" aria-label="Other number"
                            value={![...(ann ? ["1", "5", "10", "15", "25", "50"] : ["18", "21", "25", "30", "40", "50", "60"])].includes(ann ? d.recipient.anniversaryYear : d.recipient.age) ? (ann ? d.recipient.anniversaryYear : d.recipient.age) : ""}
                            onChange={(e) => patch({ recipient: { ...d.recipient, [ann ? "anniversaryYear" : "age"]: e.target.value.replace(/\D/g, "") } })} />
                    </div>
                </>
            );
        }

        if (step.id === "relation") {
            return (
                <>
                    <div className="wz2-meta">{chapNo(0)} · About them</div>
                    <h1 className="wz2-title">Who {d.wishType === "anniversary" ? "are they" : "is " + Name} to you?</h1>
                    <p className="wz2-sub">This changes the suggestions you&apos;ll see.</p>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 4 }}>
                        {RELATIONS[d.wishType].map((r) => (
                            <button key={r.id} type="button" className={`bw-card wz2-choice ${d.recipient.relationship === r.id ? "is-on" : ""}`}
                                onClick={(e) => { flip(e); patch({ recipient: { ...d.recipient, relationship: r.id } }); react(); setTimeout(next, 430); }}>
                                <span className="e" aria-hidden="true">{r.e}</span><h4>{r.id}</h4>
                            </button>
                        ))}
                    </div>
                </>
            );
        }

        if (step.id === "vibe") {
            return (
                <>
                    <div className="wz2-meta">{chapNo(0)} · About them</div>
                    <h1 className="wz2-title">Pick the vibe</h1>
                    <p className="wz2-sub">We&apos;ll suggest a matching look and lines.</p>
                    <div className="wz2-grid">
                        {VIBES.map((v) => (
                            <button key={v.id} type="button" className={`bw-card wz2-choice ${d.recipient.vibe === v.id ? "is-on" : ""}`}
                                onClick={(e) => {
                                    flip(e);
                                    setD((x) => ({ ...x, recipient: { ...x.recipient, vibe: v.id }, look: x.template || x.wishType === "anniversary" ? x.look : { ...x.look, theme: v.theme } }));
                                    react(); setTimeout(next, 430);
                                }}>
                                <span className="e" aria-hidden="true">{v.e}</span><h4>{v.t}</h4><p>{v.d}</p>
                            </button>
                        ))}
                    </div>
                </>
            );
        }

        if (step.id === "ingredients") {
            const list = INGREDIENTS.filter((t) => supports(d, t));
            const n = list.filter((t) => isOn(d, t)).length;
            return (
                <>
                    <div className="wz2-meta">{chapNo(1)} · Pick ingredients</div>
                    <h1 className="wz2-title">What goes in {Name}&apos;s surprise? 🎁</h1>
                    <p className="wz2-sub">Only the steps for what you pick will appear.</p>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        {list.map((t) => {
                            const on = isOn(d, t), req = REQUIRED.includes(t);
                            return (
                                <button key={t} type="button" className={`bw-card wz2-choice ${on ? "is-on" : ""} ${req ? "is-locked" : ""}`}
                                    onClick={(e) => { if (req) return setNudge("💌 The main message is always included"); flip(e); setD((x) => ({ ...x, enabled: on ? x.enabled.filter((y) => y !== t) : [...x.enabled, t] })); if (!on) react(); }}>
                                    <span className="e" aria-hidden="true">{BLOCKS[t].icon}</span><h4>{BLOCKS[t].label}</h4>
                                </button>
                            );
                        })}
                        <button type="button" className={`bw-card wz2-choice ${d.wantGames ? "is-on" : ""}`} onClick={(e) => { flip(e); setD((x) => ({ ...x, wantGames: !x.wantGames, enabled: !x.wantGames && chosenGames(x).length === 0 ? [...x.enabled, "candles"] : x.enabled })); if (!d.wantGames) react(); }}>
                            <span className="e" aria-hidden="true">🎮</span><h4>Mini-games</h4><p>Candles, prank, quiz…</p>
                        </button>
                    </div>
                    <p className="wz2-sub" style={{ margin: "14px 0 0" }}><b>{n} ingredients</b> · about {Math.max(1, Math.round(n * 0.5))} min</p>
                    <div className="wz2-chips"><button type="button" className="wz2-chip" onClick={() => { setD((x) => ({ ...x, enabled: recommended(x.recipient.vibe, x.wishType) })); react(); }}>⚡ Use recommended for this vibe</button></div>
                </>
            );
        }

        if (step.id === "games") {
            const chosen = chosenGames(d);
            const heartGames = GAME_LIBRARY.filter((g) => g.mood === "heart");
            const funGames = GAME_LIBRARY.filter((g) => g.mood === "fun");
            const toggleGame = (g: GameType, e: React.MouseEvent<HTMLElement>) => {
                if (chosen.includes(g)) { setD((x) => ({ ...x, enabled: x.enabled.filter((y) => y !== g) })); return; }
                if (chosen.length >= MAX_GAMES) return setNudge(`Max ${MAX_GAMES} games per wish 🎮`);
                flip(e); celebrate(e.currentTarget, 30);
                setFocusGame(g);
                setD((x) => ({ ...x, enabled: [...x.enabled, g] }));
            };
            const renderCard = (g: (typeof GAME_LIBRARY)[number]) => (
                <button key={g.type} type="button" className={`bw-card wz2-choice wz2-style-card ${chosen.includes(g.type) ? "is-on" : ""}`} onClick={(e) => toggleGame(g.type, e)}>
                    {g.badge && <span className="wz2-style-tag">{g.badge}</span>}
                    <span className="e" aria-hidden="true">{g.e}</span>
                    <h4>{g.t}</h4>
                    <p>{g.d}</p>
                </button>
            );
            return (
                <>
                    <div className="wz2-meta">{chapNo(3)} · Fun &amp; Games</div>
                    <h1 className="wz2-title">Add games to {Name}&apos;s surprise 🎮</h1>
                    <p className="wz2-sub">Pick up to {MAX_GAMES} ({chosen.length}/{MAX_GAMES} added). Every game is personal, private (no public leaderboard), and auto-skips if needed.</p>

                    <span className="wz2-label">❤️ Sweet, Emotional &amp; Connected</span>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        {heartGames.map(renderCard)}
                    </div>

                    <span className="wz2-label" style={{ marginTop: 18 }}>🎉 Party, Playful &amp; Fun</span>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        {funGames.map(renderCard)}
                    </div>

                    {chosen.map((g) => {
                        const meta = GAME_LIBRARY.find((x) => x.type === g)!;
                        const cfg = getConfig(d, g);
                        return (
                            <div key={g} className="bw-card" style={{ padding: 18, marginTop: 16 }} onFocusCapture={() => setFocusGame(g)} onClick={() => setFocusGame(g)}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                    <b style={{ fontFamily: "var(--p-font-display)", fontSize: 19 }}>{meta.e} {meta.t}</b>
                                    <button type="button" className="wz2-edit" onClick={(ev) => { ev.stopPropagation(); setD((x) => ({ ...x, enabled: x.enabled.filter((y) => y !== g) })); }}>Remove</button>
                                </div>
                                <span className="wz2-label">Where should it play?</span>
                                <PlacementChips value={cfg.placement} onChange={(p) => setConfig(g, { ...cfg, placement: p } as never)} />
                                <GameConfigEditor game={g} value={cfg} onChange={(v) => setConfig(g, v as never)} name={name} age={d.recipient.age} />
                            </div>
                        );
                    })}
                </>
            );
        }

        if (step.block) {
            const t = step.block;
            const copy = BLOCK_COPY[t]!;
            const Editor = EDITORS[t] as unknown as (p: { value: unknown; onChange: (v: unknown) => void; env: EditorEnv }) => React.ReactNode;
            return (
                <>
                    <div className="wz2-meta">{chapNo(step.chapter)} · {CHAPTERS[step.chapter]}</div>
                    <h1 className="wz2-title">{fill(copy.title, Name)}</h1>
                    <p className="wz2-sub">{fill(copy.sub, Name)}</p>
                    <Editor value={getConfig(d, t)} onChange={(v) => setConfig(t, v as never)} env={env} />
                </>
            );
        }

        if (step.id === "look") {
            const skins = d.wishType === "anniversary" ? ANNIVERSARY_SKINS : BIRTHDAY_SKINS;
            const curStyle = normalizeStyle(d.look.presentationStyle);
            const curTrack = normalizeSoundtrack(d.look.soundtrack);
            const bestSkin = d.wishType === "anniversary"
                ? (curStyle === "gallery" ? "golden-anniversary" : curStyle === "storybook" ? "vintage-love" : "rosegold-elegance")
                : STYLE_INFO[curStyle].bestSkin;
            const pickStyleId = (id: StyleId) => {
                patch({ look: { ...d.look, presentationStyle: id } });
                if (lookScene === "finale") setLookScene("slide");
                void prefetchStyleBgm(id, curTrack);
                wizBgmRef.current?.setTrack(id, curTrack);
            };
            const pickSoundtrack = (mode: SoundtrackMode) => {
                patch({ look: { ...d.look, soundtrack: mode } });
                if (mode === "none") {
                    if (wizBgmRef.current) {
                        wizBgmRef.current.stop();
                        wizBgmRef.current = null;
                    }
                    setHearingMusic(false);
                    return;
                }
                void prefetchStyleBgm(curStyle, mode);
                if (wizBgmRef.current) {
                    wizBgmRef.current.setTrack(curStyle, mode);
                } else {
                    wizBgmRef.current = startBgm(curStyle, true, mode);
                    setHearingMusic(true);
                }
            };
            const toggleMusic = () => {
                if (wizBgmRef.current) {
                    wizBgmRef.current.stop();
                    wizBgmRef.current = null;
                    setHearingMusic(false);
                } else {
                    const playMode = curTrack === "none" ? "instrumental" : curTrack;
                    if (curTrack === "none") patch({ look: { ...d.look, soundtrack: playMode } });
                    wizBgmRef.current = startBgm(curStyle, true, playMode);
                    setHearingMusic(true);
                }
            };
            const surpriseMe = (el: HTMLElement) => {
                const others = STYLES.filter((s) => s.id !== curStyle);
                const pickStyle = others[Math.floor(Math.random() * others.length)] || STYLES[0];
                const pickSkin = skins[Math.floor(Math.random() * skins.length)];
                patch({ look: { ...d.look, presentationStyle: pickStyle.id, theme: pickSkin.id } });
                setLookScene("slide");
                void prefetchStyleBgm(pickStyle.id, curTrack);
                wizBgmRef.current?.setTrack(pickStyle.id, curTrack);
                celebrate(el, 45);
            };
            return (
                <>
                    <div className="wz2-meta">{chapNo(5)} · Look &amp; finale</div>
                    <div className="wz2-look-head">
                        <div>
                            <h1 className="wz2-title" style={{ marginBottom: 4 }}>Choose the world 🎨</h1>
                            <p className="wz2-sub" style={{ marginBottom: 0 }}>Pick a presentation style, soundtrack (instrumental or full song), colour mood &amp; finale.</p>
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="button" className={`bw-btn ${hearingMusic ? "bw-btn-primary" : "bw-btn-ghost"} bw-btn-sm`} onClick={toggleMusic}>
                                {hearingMusic ? "🔊 Stop music" : "🎵 Preview music"}
                            </button>
                            <button type="button" className="bw-btn bw-btn-ghost bw-btn-sm" onClick={(e) => surpriseMe(e.currentTarget)}>🎲 Surprise me</button>
                        </div>
                    </div>

                    <span className="wz2-label">1. Presentation style</span>
                    <div className="wz2-grid" style={{ ["--cols" as string]: 3 }}>
                        {STYLES.map((s) => (
                            <button
                                key={s.id}
                                type="button"
                                className={`bw-card wz2-choice wz2-style-card ${curStyle === s.id ? "is-on" : ""}`}
                                onClick={() => pickStyleId(s.id)}
                            >
                                <span className="wz2-style-tag">{s.tag}</span>
                                <span className="e" aria-hidden="true">{s.e}</span>
                                <h4>{s.t}</h4>
                                <p>{s.d}</p>
                                <span className="wz2-style-music">{s.music}</span>
                            </button>
                        ))}
                    </div>

                    <span className="wz2-label">2. Soundtrack (tap any track to listen live)</span>
                    <div className="wz2-themes">
                        {SOUNDTRACK_OPTIONS.map((tr) => (
                            <button
                                key={tr.id}
                                type="button"
                                className={`wz2-theme ${curTrack === tr.id ? "is-on" : ""}`}
                                onClick={() => pickSoundtrack(tr.id)}
                            >
                                <div className="sw" style={{ background: curTrack === tr.id ? "linear-gradient(135deg,var(--p-pink),var(--p-orange))" : "color-mix(in srgb, var(--p-pink) 14%, var(--p-card))" }} aria-hidden="true">
                                    {tr.icon}
                                </div>
                                <div className="nm">
                                    <div>{tr.label}{hearingMusic && curTrack === tr.id && tr.id !== "none" ? " · Playing" : ""}</div>
                                    <small className="wz2-theme-sub">{tr.sub}</small>
                                </div>
                            </button>
                        ))}
                    </div>

                    <span className="wz2-label">3. Colour mood</span>
                    <div className="wz2-themes">
                        {skins.map((s) => (
                            <button
                                key={s.id}
                                type="button"
                                className={`wz2-theme ${d.look.theme === s.id ? "is-on" : ""}`}
                                onClick={() => { patch({ look: { ...d.look, theme: s.id } }); if (lookScene === "finale") setLookScene("slide"); }}
                            >
                                {bestSkin === s.id && <span className="wz2-best">❤️ Best match</span>}
                                <div className="sw" style={{ background: s.bg }} aria-hidden="true">{s.e}</div>
                                <div className="nm">
                                    <div>{s.t}</div>
                                    <small className="wz2-theme-sub">{s.sub}</small>
                                </div>
                            </button>
                        ))}
                    </div>

                    <span className="wz2-label">4. Grand Finale celebration</span>
                    <div className="wz2-chips">
                        {FINALES.map((f) => {
                            const raw = getConfig(d, "finale").effect;
                            const cur = raw === "hearts" || raw === "lanterns" ? raw : "fireworks";
                            return (
                                <button
                                    key={f.id}
                                    type="button"
                                    className={`wz2-chip ${cur === f.id ? "is-on" : ""}`}
                                    onClick={(e) => { setConfig("finale", { effect: f.id }); setLookScene("finale"); celebrate(e.currentTarget, 30); }}
                                >
                                    {f.t}
                                </button>
                            );
                        })}
                    </div>

                    <span className="wz2-label">5. Language &amp; opening time</span>
                    <select className="wz2-field" style={{ fontSize: 16 }} value={d.look.language} onChange={(e) => patch({ look: { ...d.look, language: e.target.value } })} aria-label="Language of the wish">
                        {languages.map((l) => <option key={l.code} value={l.code}>{l.nativeName} ({l.name})</option>)}
                    </select>
                    <div className="wz2-chips" style={{ marginTop: 12 }}>
                        <button type="button" className={`wz2-chip ${d.unlock.mode === "now" ? "is-on" : ""}`} onClick={() => patch({ unlock: { ...d.unlock, mode: "now" } })}>🔓 Open right away</button>
                        <button type="button" className={`wz2-chip ${d.unlock.mode === "date" ? "is-on" : ""}`} onClick={() => patch({ unlock: { ...d.unlock, mode: "date" } })}>🕛 Lock until midnight on…</button>
                        {d.unlock.mode === "date" && <input className="wz2-chip" type="date" value={d.unlock.date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => patch({ unlock: { ...d.unlock, date: e.target.value } })} aria-label="Unlock date" />}
                    </div>
                </>
            );
        }

        if (step.id === "order") {
            const types: BlockType[] = wish.blocks.map((b) => b.type).filter((t) => t !== "intro" && t !== "finale");
            const move = (t: BlockType, delta: -1 | 1) => {
                const i = types.indexOf(t), j = i + delta;
                if (j < 0 || j >= types.length) return;
                const swapped = [...types]; [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
                // rebuild the full order: intro, the new sequence, then everything else (unused types), finale
                const rest = d.order.filter((x) => !swapped.includes(x) && x !== "intro" && x !== "finale");
                patch({ order: ["intro", ...swapped, ...rest, "finale"] });
            };
            return (
                <>
                    <div className="wz2-meta">{chapNo(5)} · Story order</div>
                    <h1 className="wz2-title">In what order should {Name} see it?</h1>
                    <p className="wz2-sub">The cover always comes first and the finale last.</p>
                    <div className="wz2-list">
                        <div className="bw-card wz2-item"><span className="e">🎂</span><div className="grow"><b>Cover</b><small>Always first</small></div></div>
                        {types.map((t, i) => (
                            <div key={t} className="bw-card wz2-item">
                                <span className="e" aria-hidden="true">{BLOCKS[t].icon}</span>
                                <div className="grow"><b>{BLOCKS[t].label}</b><small>{(BLOCKS[t].summary as (c: unknown) => string)(wish.blocks.find((b) => b.type === t)!.config)}</small></div>
                                <div className="mv">
                                    <button type="button" onClick={() => move(t, -1)} disabled={i === 0} aria-label={`Move ${BLOCKS[t].label} up`}>↑</button>
                                    <button type="button" onClick={() => move(t, 1)} disabled={i === types.length - 1} aria-label={`Move ${BLOCKS[t].label} down`}>↓</button>
                                </div>
                            </div>
                        ))}
                        <div className="bw-card wz2-item"><span className="e">🎆</span><div className="grow"><b>Finale</b><small>Always last</small></div></div>
                    </div>
                </>
            );
        }

        if (step.id === "link") return <LinkStep d={d} patch={patch} Name={Name} chap={chapNo(6)} env={env} />;

        if (step.id === "review") {
            const rows = wish.blocks.filter((b) => b.type !== "intro" && b.type !== "finale");
            const photoStep = steps.find((s) => s.block === "photos");
            const hasPhotos = getConfig(d, "photos").items.length > 0;
            return (
                <>
                    <div className="wz2-meta">{chapNo(6)} · Deliver</div>
                    <h1 className="wz2-title">Ready to surprise {Name}? 🎁</h1>
                    <p className="wz2-sub">Tap &quot;Edit&quot; to change anything, or play the full wish first.</p>
                    <div className="wz2-list">
                        <div className="bw-card wz2-item"><span className="e">👤</span><div className="grow"><b>{name}</b><small>{[d.recipient.relationship, VIBES.find((v) => v.id === d.recipient.vibe)?.t].filter(Boolean).join(" · ") || "—"}</small></div><button type="button" className="wz2-edit" onClick={() => goTo("name", "prev")}>Edit</button></div>
                        {rows.map((b) => {
                            const target = isGame(b.type) ? steps.find((s) => s.id === "games") : steps.find((s) => s.block === b.type);
                            return (
                                <div key={b.id} className="bw-card wz2-item">
                                    <span className="e" aria-hidden="true">{BLOCKS[b.type].icon}</span>
                                    <div className="grow"><b>{BLOCKS[b.type].label}</b><small>{(BLOCKS[b.type].summary as (c: unknown) => string)(b.config)}</small></div>
                                    {target && <button type="button" className="wz2-edit" onClick={() => goTo(target.id, "prev")}>Edit</button>}
                                </div>
                            );
                        })}
                        <div className="bw-card wz2-item"><span className="e">🎨</span><div className="grow"><b>Look</b><small>{[...BIRTHDAY_SKINS, ...ANNIVERSARY_SKINS].find((s) => s.id === d.look.theme)?.t} · {STYLES.find((s) => s.id === d.look.presentationStyle)?.t}{d.unlock.mode === "date" && d.unlock.date ? ` · opens ${d.unlock.date}` : ""}</small></div><button type="button" className="wz2-edit" onClick={() => goTo("look", "prev")}>Edit</button></div>
                    </div>
                    <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
                        <button type="button" className="bw-btn bw-btn-ghost" onClick={() => setFull(true)}>▶ Play the full wish</button>
                        {photoStep && !hasPhotos && (
                            <button type="button" className="bw-btn bw-btn-ghost" onClick={() => goTo(photoStep.id, "prev")}>📸 Add photos (optional)</button>
                        )}
                    </div>
                    {aiUsed === "autobuild" && <CuppyFeedbackBar contextLabel="autobuild" />}
                    {saveError && <div className="wz2-error" role="alert">{saveError}</div>}
                </>
            );
        }

        if (step.id === "finish" && result) return <Finish result={result} d={d} Name={Name} onAgain={() => { setResult(null); setD(newDraft(typeParam)); }} celebrate={celebrate} />;
        return null;
    }
}

/* ================= Link step ================= */
function LinkStep({ d, patch, Name, chap, env }: { d: Draft; patch: (p: Partial<Draft>) => void; Name: string; chap: string; env: EditorEnv }) {
    const [checked, setChecked] = useState<{ slug: string; state: "ok" | "taken" | "invalid" | "" }>({ slug: "", state: "" });
    const slug = d.customSlug;
    useEffect(() => {
        if (!slug || slug.length < 3) return;
        let cancelled = false;
        const t = setTimeout(async () => {
            try {
                const r = await fetch(`/api/check-slug?slug=${encodeURIComponent(slug)}`);
                const j = await r.json();
                if (!cancelled) setChecked({ slug, state: j.available ? "ok" : j.error ? "invalid" : "taken" });
            } catch {
                if (!cancelled) setChecked({ slug, state: "" });
            }
        }, 450);
        return () => { cancelled = true; clearTimeout(t); };
    }, [slug]);
    const status: "" | "checking" | "ok" | "taken" | "invalid" = !slug
        ? ""
        : slug.length < 3
            ? "invalid"
            : checked.slug === slug
                ? checked.state
                : "checking";
    const msg = { "": "", checking: "Checking…", ok: "✅ Available!", taken: "❌ Already taken. Try another.", invalid: "3–40 letters, numbers or dashes" }[status];
    return (
        <>
            <div className="wz2-meta">{chap} · Deliver</div>
            <h1 className="wz2-title">Make the link yours 🔗 (optional)</h1>
            <p className="wz2-sub">A custom link is easier to remember. Leave empty for a random one.</p>
            <div className="wz2-linkbox" style={{ margin: 0, maxWidth: "none" }}>
                <code style={{ flex: "0 0 auto", paddingRight: 0, opacity: 0.7 }}>birthdaywisher.fun/w/</code>
                <input className="wz2-field" style={{ border: 0, boxShadow: "none", padding: "8px 4px", fontSize: 16, background: "transparent" }} value={d.customSlug} maxLength={40} placeholder={`${(Name || "rahul").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-bday`}
                    onChange={(e) => patch({ customSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} aria-label="Custom link" />
            </div>
            <p className="wz2-sub" style={{ marginTop: 8 }} aria-live="polite">
                {msg}
                {(status === "taken" || status === "invalid") && slug && slug.replace(/^-+|-+$/g, "").length > 0 && (
                    <button
                        type="button"
                        onClick={() => patch({ customSlug: `${slug.replace(/^-+|-+$/g, "").slice(0, 32)}-${d.wishType === "anniversary" ? "love" : "bday"}` })}
                        style={{ marginLeft: 8, background: "transparent", border: 0, color: "var(--p-pink)", fontWeight: 800, cursor: "pointer", textDecoration: "underline" }}
                    >
                        Use /w/{slug.replace(/^-+|-+$/g, "").slice(0, 32)}-{d.wishType === "anniversary" ? "love" : "bday"} instead →
                    </button>
                )}
            </p>
            <span className="wz2-label">💬 Message to send with the link (WhatsApp)</span>
            <input className="wz2-field" style={{ fontSize: 16 }} value={d.previewText} maxLength={120} placeholder={`🎁 ${Name}, you've got a surprise! Tap to open`} onChange={(e) => patch({ previewText: e.target.value })} aria-label="Share message" />
            <CuppyAiBox
                task="whatsapp"
                env={env}
                draft={d.previewText}
                placeholder="Want suspense, clickbait, or unfiltered WhatsApp bait? Tell Cuppy…"
                onPick={(it) => patch({ previewText: it.text })}
            />
        </>
    );
}

/* ================= Finish ================= */
function Finish({ result, d, Name, onAgain, celebrate }: { result: { id: string; slug?: string }; d: Draft; Name: string; onAgain: () => void; celebrate: (el?: Element | null, n?: number) => void }) {
    const [open, setOpen] = useState(false);
    const [boxHidden, setBoxHidden] = useState(false);
    const [copied, setCopied] = useState(false);
    const [dashCopied, setDashCopied] = useState(false);
    const [sharedOnce, setSharedOnce] = useState(false);
    const [askReview, setAskReview] = useState(false);
    const reviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hideBoxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const giftRef = useRef<HTMLDivElement>(null);
    // Ask for a quick review only AFTER they copy/share their link, and never while Razorpay checkout is open
    const queueReview = useCallback((ms: number) => {
        if (!shouldAskReview("creator")) return;
        if (reviewTimer.current) clearTimeout(reviewTimer.current);
        reviewTimer.current = setTimeout(() => {
            if (typeof document !== "undefined" && document.querySelector(".razorpay-container")) return;
            setAskReview(true);
        }, ms);
    }, []);
    const popAndHideGift = useCallback(() => {
        setOpen((wasOpen) => {
            if (!wasOpen) {
                celebrate(giftRef.current, 180);
                if (hideBoxTimer.current) clearTimeout(hideBoxTimer.current);
                hideBoxTimer.current = setTimeout(() => setBoxHidden(true), 560);
            }
            return true;
        });
    }, [celebrate]);
    useEffect(() => {
        const autoOpenTimer = setTimeout(() => {
            popAndHideGift();
        }, 420);
        return () => clearTimeout(autoOpenTimer);
    }, [popAndHideGift]);
    useEffect(() => () => {
        if (reviewTimer.current) clearTimeout(reviewTimer.current);
        if (hideBoxTimer.current) clearTimeout(hideBoxTimer.current);
    }, []);
    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.birthdaywisher.fun";
    const link = result.slug ? `${origin}/w/${result.slug}` : `${origin}/wish/${result.id}`;
    const dashLink = `${origin}/dashboard/${result.id}`;
    const saveTrackerWaText = `📊 Private Live Open Tracker for ${Name}'s surprise (tap anytime to see views & favourite slides):\n${dashLink}\n\n📋 All my created wishes:\n${origin}/my-wishes`;
    const shareText = `${d.previewText || `🎁 ${Name}, you've got a surprise! Tap to open`}\n${link}`;
    const badges = ["🎉 First Surprise", ...(isOn(d, "photos") && getConfig(d, "photos").items.length >= 3 ? ["📸 Memory Master"] : []), ...(isOn(d, "voice") && getConfig(d, "voice").audioUrl ? ["🎤 Voice of Love"] : []), ...(d.recipient.vibe === "hardcore-roast" ? ["🔥 Roast King"] : []), ...(isOn(d, "quiz") ? ["🧠 Quiz Master"] : []), ...(chosenGames(d).length && d.wantGames ? ["🎮 Game Maker"] : [])];

    return (
        <div className="wz2-finish">
            <h1 className="wz2-title">Your surprise is ready! 🎉</h1>
            <p className="wz2-sub">{boxHidden ? "Send your magic link below — then track live when they open it 👇" : "Unwrapping your magic link…"}</p>
            {!boxHidden && (
                <div ref={giftRef} style={{ display: "flex", justifyContent: "center", margin: "150px 0 40px" }}>
                    <GiftCube big open={open} pop="🔗" label="Open the gift" onClick={popAndHideGift} />
                </div>
            )}
            {boxHidden && (
                <>
                    <div className="wz2-linkbox">
                        <code>{link.replace(/^https?:\/\//, "")}</code>
                        <button type="button" className="bw-btn bw-btn-primary bw-btn-sm" onClick={async () => { track("share_copy"); setSharedOnce(true); queueReview(2800); try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ } }}>{copied ? "Copied ✓" : "Copy"}</button>
                    </div>
                    <div className="wz2-share">
                        <a className="bw-btn bw-btn-primary bw-btn-sm" style={{ background: "#25D366", boxShadow: "none" }} href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer" onClick={() => { track("share_whatsapp"); setSharedOnce(true); queueReview(5000); }}>💬 Send on WhatsApp</a>
                        <a className="bw-btn bw-btn-ghost bw-btn-sm" href={link} target="_blank" rel="noopener noreferrer" onClick={() => track("share_preview")}>👀 Preview it first</a>
                    </div>

                    {/* 🔔 Prominent Live Reaction Tracker Card */}
                    <div
                        className="bw-card"
                        style={{
                            maxWidth: 560,
                            margin: "18px auto 0",
                            padding: "16px 18px",
                            textAlign: "left",
                            borderRadius: 20,
                            border: sharedOnce
                                ? "2px solid var(--p-grape)"
                                : "1.5px solid color-mix(in srgb, var(--p-grape) 38%, var(--p-line))",
                            background: sharedOnce
                                ? "color-mix(in srgb, var(--p-grape) 10%, var(--p-card))"
                                : "color-mix(in srgb, var(--p-grape) 5%, var(--p-card))",
                        }}
                    >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 20 }} aria-hidden="true">🔔</span>
                                <b style={{ fontFamily: "var(--p-font-display)", fontSize: 17 }}>
                                    {sharedOnce ? `Sent! Check live when ${Name} opens it` : `Live Open & Reaction Tracker`}
                                </b>
                            </div>
                            <span
                                style={{
                                    fontSize: 11.5,
                                    fontWeight: 800,
                                    padding: "4px 10px",
                                    borderRadius: 999,
                                    background: "rgba(22, 163, 74, 0.14)",
                                    color: "#15803d",
                                }}
                            >
                                ● Waiting for first open
                            </span>
                        </div>
                        <p style={{ margin: "0 0 12px", fontSize: 13.5, fontWeight: 700, color: "var(--p-muted)", lineHeight: 1.45 }}>
                            See the exact moment {Name} opens your link, total seconds spent, and which photo, game, or message {Name} loved most!
                        </p>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <Link
                                href={`/dashboard/${result.id}`}
                                onClick={() => track("cta_click", { label: "finish_open_dashboard" })}
                                className="bw-btn bw-btn-primary bw-btn-sm"
                                style={{ background: "linear-gradient(135deg, var(--p-grape), var(--p-pink))" }}
                            >
                                📊 Open Live Reaction Tracker →
                            </Link>
                            <Link
                                href="/my-wishes"
                                onClick={() => track("cta_click", { label: "finish_open_my_wishes" })}
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                            >
                                📋 All My Wishes
                            </Link>
                            <a
                                href={`https://wa.me/?text=${encodeURIComponent(saveTrackerWaText)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => track("cta_click", { label: "finish_save_tracker_wa" })}
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                            >
                                📲 Save Tracker on WhatsApp
                            </a>
                            <button
                                type="button"
                                className="bw-btn bw-btn-ghost bw-btn-sm"
                                onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(dashLink);
                                        setDashCopied(true);
                                        setTimeout(() => setDashCopied(false), 1800);
                                    } catch {
                                        /* ignore */
                                    }
                                }}
                            >
                                {dashCopied ? "✅ Tracker Copied!" : "🔖 Copy Tracker URL"}
                            </button>
                        </div>
                    </div>

                    <KeepAliveCard wishId={result.id} surface="finish" variant="party" />
                    <div className="wz2-badges">{badges.map((b) => <span key={b} className="wz2-badge">{b}</span>)}</div>
                    <div style={{ marginTop: 24 }}><button type="button" className="wz2-chip" onClick={onAgain}>＋ Make another surprise</button></div>
                </>
            )}
            {askReview && <ReviewPrompt who="creator" wishId={result.id} mode="modal" onClose={() => setAskReview(false)} />}
        </div>
    );
}

/* ================= Cuppy lines ================= */
function cuppyFor(id: string, block: BlockType | undefined, d: Draft, Name: string): string {
    if (block) return fill(BLOCK_COPY[block]?.tip || "", Name);
    switch (id) {
        case "start": return `Hi! I'm Cuppy 🧁 Let's make someone's ${d.wishType === "anniversary" ? "anniversary" : "birthday"} unforgettable!`;
        case "template": return "Pick a vibe. I'll fill in everything and you can change anything later 🎨";
        case "name": return d.template ? `Nice pick! I filled everything in. First, who's it for?` : "First things first: who's the lucky one? 🎈";
        case "relation": return `Ooh, ${Name}! How do you know ${Name}?`;
        case "vibe": return `What's the mood for ${Name}'s surprise?`;
        case "ingredients": return `This is the fun part! Pick what goes into ${Name}'s surprise 🎁`;
        case "games": return "Games time! 🎮 Blow the Candles is a crowd favourite right before the finale.";
        case "look": return "Make it pretty! Watch the preview phone change 🎨";
        case "order": return "Pro tip: end with your message for the biggest impact 💌";
        case "link": return "A cute custom link makes it feel extra special 🔗";
        case "review": return "Looking amazing! Quick check, then we wrap it up 🎁";
        default: return "";
    }
}
