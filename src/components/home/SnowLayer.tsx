"use client";

import { useEffect, useRef } from "react";
import { SNOW_CAP_SELECTOR, SNOW_LITE_EVENT, SNOW_SPILL_EVENT, useSnowEnabled, type SnowSpill } from "@/lib/snow";
import { createWordSnow } from "./wordSnow";

/**
 * Realistic, interactive homepage snow (one 2D canvas, pointer-events: none → nothing is blocked).
 *  - 3 depth layers: tiny far flakes, mid flakes (some real 6-arm crystals that tumble), soft blurred near "bokeh" flakes
 *  - Slowly changing wind, cursor/finger swirl, tap gust, scroll wind
 *  - Snow piles on buttons (CSS caps) and on 3D balloons/gift (scene3d). Hovering a button / balloon knocks the
 *    snow off: it falls down as clumps + powder, then slowly piles up again. Full caps also spill bits on their own.
 *  - Starts after the page is idle, sprites pre-rendered, DPR capped, self-throttles on slow devices
 */
type Flake = {
    x: number; y: number; r: number; vy: number; vx: number;
    sway: number; sway2: number; phase: number; a: number;
    kind: 0 | 1 | 2; // 0 dot, 1 crystal, 2 near bokeh
    depth: number; rot: number; vr: number;
};
type Clump = { x: number; y: number; vx: number; vy: number; r: number; g: number; drag: number; life: number; a: number };

const GROW_DELAY = 1200; // must match the CSS transition-delay on caps
const GROW_TIME = 9000;  // must match the CSS transition-duration on caps
const SHAKE_MS = 1500;   // how long a cap stays knocked off before piling up again

function dotSprite(night: boolean) {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    if (night) {
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.45, "rgba(255,255,255,0.85)");
        grad.addColorStop(1, "rgba(200,215,255,0)");
    } else {
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.35, "rgba(214,233,255,0.95)");
        grad.addColorStop(0.7, "rgba(140,180,235,0.5)");
        grad.addColorStop(1, "rgba(140,180,235,0)");
    }
    g.fillStyle = grad;
    g.beginPath(); g.arc(16, 16, 16, 0, Math.PI * 2); g.fill();
    return c;
}

function bokehSprite(night: boolean) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const rgb = night ? "255,255,255" : "205,225,255";
    grad.addColorStop(0, `rgba(${rgb},0.75)`);
    grad.addColorStop(0.55, `rgba(${rgb},0.45)`);
    grad.addColorStop(0.8, `rgba(${rgb},0.15)`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(32, 32, 32, 0, Math.PI * 2); g.fill();
    return c;
}

function crystalSprite(night: boolean) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.translate(32, 32);
    g.strokeStyle = night ? "rgba(255,255,255,0.95)" : "rgba(236,245,255,1)";
    g.lineCap = "round";
    g.shadowColor = night ? "rgba(200,220,255,0.9)" : "rgba(70,110,170,0.55)";
    g.shadowBlur = night ? 6 : 3;
    for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((i * Math.PI) / 3);
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -25); g.stroke();
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(0, -10); g.lineTo(-7, -16); g.moveTo(0, -10); g.lineTo(7, -16);
        g.moveTo(0, -17); g.lineTo(-5, -22); g.moveTo(0, -17); g.lineTo(5, -22);
        g.stroke();
        g.restore();
    }
    g.fillStyle = g.strokeStyle;
    g.beginPath(); g.arc(0, 0, 3.5, 0, Math.PI * 2); g.fill();
    return c;
}

export function SnowLayer() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const on = useSnowEnabled();

    // <html data-snow="on|off"> drives the snow caps piling on buttons (CSS) and on the 3D balloons/gift
    useEffect(() => {
        document.documentElement.setAttribute("data-snow", on ? "on" : "off");
    }, [on]);
    useEffect(() => () => document.documentElement.removeAttribute("data-snow"), []);

    useEffect(() => {
        if (!on) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d", { alpha: true });
        if (!ctx) return;

        let raf = 0, idle = 0, timer = 0, wordTimer = 0, running = true, started = false;
        let w = 0, h = 0, dpr = 1;
        let flakes: Flake[] = [];
        let clumps: Clump[] = [];
        const sprites = {
            night: { dot: dotSprite(true), bokeh: bokehSprite(true), crystal: crystalSprite(true) },
            day: { dot: dotSprite(false), bokeh: bokehSprite(false), crystal: crystalSprite(false) },
        };
        let night = document.documentElement.getAttribute("data-party") === "night";
        const pointer = { x: -9999, y: -9999, active: false };
        let wind = 0, gust = 0, lastScroll = window.scrollY, last = performance.now();
        let slowSum = 0, slowN = 0, spillClock = 1.5, lite = document.documentElement.getAttribute("data-tier") === "low";
        const snowOnAt = performance.now();
        const lastShake = new WeakMap<Element, number>();
        let capEls: Element[] = [];
        let words: ReturnType<typeof createWordSnow> | null = null;
        let pointerMoved = false;

        /* ---------- Flakes ---------- */
        const spawn = (fromTop: boolean): Flake => {
            const roll = Math.random();
            let f: Flake;
            if (roll < 0.5) { // far: tiny, slow, dim
                const r = 0.7 + Math.random() * 0.8;
                f = { x: 0, y: 0, r, vy: 14 + Math.random() * 12, vx: 0, sway: 6 + Math.random() * 10, sway2: 3, phase: 0, a: 0.45 + Math.random() * 0.25, kind: 0, depth: 0.3, rot: 0, vr: 0 };
            } else if (roll < 0.88) { // mid: main flakes, some real crystals
                const crystal = Math.random() < 0.28;
                const r = crystal ? 2.6 + Math.random() * 2.2 : 1.6 + Math.random() * 1.6;
                f = { x: 0, y: 0, r, vy: 26 + Math.random() * 20, vx: 0, sway: 12 + Math.random() * 18, sway2: 6, phase: 0, a: 0.75 + Math.random() * 0.25, kind: crystal ? 1 : 0, depth: 0.7, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 1.6 };
            } else { // near: big soft out-of-focus flakes
                const r = 5 + Math.random() * 5;
                f = { x: 0, y: 0, r, vy: 55 + Math.random() * 30, vx: 0, sway: 20 + Math.random() * 25, sway2: 10, phase: 0, a: 0.28 + Math.random() * 0.22, kind: 2, depth: 1.2, rot: 0, vr: 0 };
            }
            f.x = Math.random() * w;
            f.y = fromTop ? -12 - Math.random() * 60 : Math.random() * h;
            f.phase = Math.random() * Math.PI * 2;
            return f;
        };

        const resize = () => {
            dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            w = window.innerWidth;
            h = window.innerHeight;
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const target = Math.round(Math.min(w < 640 ? 85 : 175, (w * h) / 8000) * (lite ? 0.5 : 1));
            if (flakes.length > target) flakes.length = target;
            while (flakes.length < target) flakes.push(spawn(!started));
            capEls = Array.from(document.querySelectorAll(SNOW_CAP_SELECTOR));
        };

        /* ---------- Falling snow from caps (clumps + powder) ---------- */
        const addSpill = (x: number, y: number, halfW: number, n: number, soft = false) => {
            if (clumps.length > 420) return;
            for (let i = 0; i < n; i++) {
                const px = x + (Math.random() * 2 - 1) * halfW;
                const out = halfW > 0 ? (px - x) / halfW : Math.random() * 2 - 1;
                const powder = Math.random() < 0.38;
                clumps.push(powder ? {
                    x: px, y: y + Math.random() * 4, vx: out * 40 + (Math.random() - 0.5) * 50, vy: -20 - Math.random() * 40,
                    r: 0.8 + Math.random() * 1.1, g: 70 + Math.random() * 90, drag: 0.985, life: 2.6 + Math.random() * 1.4, a: 0.85,
                } : {
                    x: px, y: y + Math.random() * 4, vx: out * (soft ? 18 : 55) + (Math.random() - 0.5) * 30, vy: soft ? Math.random() * 20 : -50 - Math.random() * 70,
                    r: 1.5 + Math.random() * (soft ? 1.6 : 2.4), g: 650 + Math.random() * 450, drag: 0.995, life: 3, a: 1,
                });
            }
        };

        const capFraction = (el: Element, now: number) => {
            const from = Math.max(snowOnAt, (lastShake.get(el) ?? -1e9) + SHAKE_MS) + GROW_DELAY;
            const k = Math.min(1, Math.max(0, (now - from) / GROW_TIME));
            return 1 - Math.pow(1 - k, 2.2);
        };

        const capRect = (el: Element) => {
            const r = el.getBoundingClientRect();
            const inset = el.classList.contains("bw-icon-btn") ? 0.14 : 0.09;
            return { x: r.left + r.width / 2, y: r.top - 2, halfW: (r.width * (1 - inset * 2)) / 2, visible: r.bottom > 0 && r.top < h && r.width > 0 };
        };

        const shakeCap = (el: Element) => {
            const now = performance.now();
            const frac = capFraction(el, now);
            if (frac < 0.25) return;
            const c = capRect(el);
            if (!c.visible) return;
            lastShake.set(el, now);
            el.classList.add("snow-shake");
            window.setTimeout(() => el.classList.remove("snow-shake"), SHAKE_MS);
            addSpill(c.x, c.y, c.halfW, Math.round(8 + 34 * frac * Math.min(1.6, c.halfW / 80)));
        };

        /* ---------- Loop ---------- */
        const tick = (now: number) => {
            raf = 0;
            if (!running || document.hidden) return;
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const t = now / 1000;

            // Self-governor: on a struggling device, halve the flakes (keeps 3D balloons + page smooth)
            slowSum += dt; slowN++;
            if (slowN >= 120) {
                if (slowSum / slowN > 0.028 && flakes.length > 30) flakes.length = Math.floor(flakes.length / 2);
                slowSum = 0; slowN = 0;
            }

            // Full caps on buttons spill small bits on their own
            spillClock -= dt;
            if (spillClock <= 0) {
                spillClock = 0.9 + Math.random() * 1.6;
                const full = capEls.filter((el) => capFraction(el, now) > 0.85);
                const el = full[Math.floor(Math.random() * full.length)];
                if (el) {
                    const c = capRect(el);
                    if (c.visible) {
                        const side = Math.random() < 0.5 ? -1 : 1;
                        addSpill(c.x + side * c.halfW * 0.95, c.y + 6, 4, 2 + Math.floor(Math.random() * 4), true);
                    }
                }
            }

            wind *= 0.96;
            gust *= 0.92;
            const breeze = Math.sin(t * 0.13) * 14 + Math.sin(t * 0.41 + 1.7) * 7;
            ctx.clearRect(0, 0, w, h);
            const sp = night ? sprites.night : sprites.day;

            // Snow piled on every word (drawn under the falling flakes)
            if (words) {
                words.draw(ctx, now, w, h, night);
                if (pointerMoved && pointer.active) { words.hover(pointer.x, pointer.y, now); pointerMoved = false; }
                if (!lite) words.idleShed(dt);
            }

            let hasCrystal = false;
            for (const f of flakes) {
                if (pointer.active) {
                    const dx = f.x - pointer.x, dy = f.y - pointer.y;
                    const d2 = dx * dx + dy * dy;
                    if (d2 < 130 * 130 && d2 > 0.01) {
                        const d = Math.sqrt(d2);
                        const force = (1 - d / 130) * 280 * f.depth;
                        f.vx += (dx / d) * force * dt;
                        f.y += (dy / d) * force * dt * 0.3;
                    }
                }
                f.vx *= 0.94;
                const flutter = Math.sin(t * 0.8 + f.phase) * f.sway + Math.sin(t * 2.3 + f.phase * 1.7) * f.sway2;
                f.x += (flutter + (breeze + wind) * f.depth + gust * (f.x < w / 2 ? -1 : 1) * f.depth) * dt + f.vx * dt;
                f.y += f.vy * (0.9 + 0.1 * Math.sin(t * 1.3 + f.phase)) * dt;
                f.rot += f.vr * dt;

                if (f.y > h + 14) Object.assign(f, spawn(true));
                if (f.x < -16) f.x = w + 14;
                else if (f.x > w + 16) f.x = -14;

                if (f.kind === 1) { hasCrystal = true; continue; }
                const s = f.kind === 2 ? f.r * 2.6 : f.r * 2.6;
                ctx.globalAlpha = f.a;
                ctx.drawImage(f.kind === 2 ? sp.bokeh : sp.dot, f.x - s / 2, f.y - s / 2, s, s);
            }

            // Crystals (rotated) in a second pass
            if (hasCrystal) {
                for (const f of flakes) {
                    if (f.kind !== 1) continue;
                    const s = f.r * 3.4;
                    const cos = Math.cos(f.rot) * dpr, sin = Math.sin(f.rot) * dpr;
                    ctx.setTransform(cos, sin, -sin, cos, f.x * dpr, f.y * dpr);
                    ctx.globalAlpha = f.a;
                    ctx.drawImage(sp.crystal, -s / 2, -s / 2, s, s);
                }
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            }

            // Snow knocked off buttons / balloons
            if (clumps.length) {
                const next: Clump[] = [];
                for (const c of clumps) {
                    c.vy += c.g * dt;
                    c.vx = c.vx * c.drag + (breeze + wind) * 0.02;
                    c.x += c.vx * dt;
                    c.y += c.vy * dt;
                    c.life -= dt;
                    if (c.life <= 0 || c.y > h + 12) continue;
                    const s = c.r * 2.5;
                    ctx.globalAlpha = c.a * Math.min(1, c.life / 0.6);
                    ctx.drawImage(sp.dot, c.x - s / 2, c.y - s / 2, s, s);
                    next.push(c);
                }
                clumps = next;
            }

            ctx.globalAlpha = 1;
            raf = requestAnimationFrame(tick);
        };

        const kick = () => { if (!raf && running && started && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } };

        const onMove = (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; pointerMoved = true; };
        const onLeave = () => { pointer.active = false; };
        const onDown = (e: PointerEvent) => {
            for (const f of flakes) {
                const dx = f.x - e.clientX, dy = f.y - e.clientY;
                const d = Math.sqrt(dx * dx + dy * dy) || 1;
                if (d < 220) { const k = (1 - d / 220) * 420 * f.depth; f.vx += (dx / d) * k; f.y += (dy / d) * k * 0.05; }
            }
        };
        const onOver = (e: PointerEvent) => {
            const el = (e.target as Element | null)?.closest?.(SNOW_CAP_SELECTOR);
            if (el) shakeCap(el);
        };
        const onSpill = (e: Event) => {
            const d = (e as CustomEvent<SnowSpill>).detail;
            if (d) addSpill(d.x, d.y, d.halfW, d.n, d.soft);
        };
        const onLite = () => { lite = true; if (flakes.length > 30) flakes.length = Math.max(30, Math.floor(flakes.length / 2)); };
        const onScroll = () => { const y = window.scrollY; wind = Math.max(-120, Math.min(120, wind + (y - lastScroll) * 0.6)); lastScroll = y; };
        const onVis = () => kick();
        const mo = new MutationObserver(() => { night = document.documentElement.getAttribute("data-party") === "night"; });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-party"] });

        const start = () => {
            if (!running) return;
            started = true;
            resize();
            const root = canvas.parentElement;
            // Word piles start a moment later so they never land on the same frames as the 3D scene warm-up
            if (root) wordTimer = window.setTimeout(() => { if (running) words = createWordSnow(root, addSpill, snowOnAt); }, 1200);
            window.addEventListener("resize", resize, { passive: true });
            window.addEventListener("pointermove", onMove, { passive: true });
            window.addEventListener("pointerdown", onDown, { passive: true });
            document.addEventListener("pointerover", onOver, { passive: true });
            document.addEventListener("pointerleave", onLeave, { passive: true });
            window.addEventListener("scroll", onScroll, { passive: true });
            window.addEventListener(SNOW_SPILL_EVENT, onSpill);
            window.addEventListener(SNOW_LITE_EVENT, onLite);
            document.addEventListener("visibilitychange", onVis);
            canvas.classList.add("is-on");
            kick();
        };

        const wIdle = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
        // Start only after the page has fully loaded and the browser is idle (never competes with first paint)
        const schedule = () => {
            if (!running) return;
            if (wIdle.requestIdleCallback) idle = wIdle.requestIdleCallback(start, { timeout: 1500 });
            else timer = window.setTimeout(start, 400);
        };
        if (document.readyState === "complete") schedule(); else window.addEventListener("load", schedule, { once: true });

        return () => {
            running = false;
            window.removeEventListener("load", schedule);
            if (raf) cancelAnimationFrame(raf);
            if (idle && wIdle.cancelIdleCallback) wIdle.cancelIdleCallback(idle);
            if (timer) window.clearTimeout(timer);
            if (wordTimer) window.clearTimeout(wordTimer);
            mo.disconnect();
            window.removeEventListener("resize", resize);
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerdown", onDown);
            document.removeEventListener("pointerover", onOver);
            document.removeEventListener("pointerleave", onLeave);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener(SNOW_SPILL_EVENT, onSpill);
            window.removeEventListener(SNOW_LITE_EVENT, onLite);
            document.removeEventListener("visibilitychange", onVis);
            document.querySelectorAll(".snow-shake").forEach((el) => el.classList.remove("snow-shake"));
            canvas.classList.remove("is-on");
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            flakes = [];
            clumps = [];
            words?.destroy();
            words = null;
        };
    }, [on]);

    return <canvas ref={canvasRef} className="bw-snow" aria-hidden="true" />;
}
