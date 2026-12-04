import { SNOW_CAP_SELECTOR } from "@/lib/snow";

/**
 * Snow piling on top of every word of the homepage, drawn on the snow canvas (zero DOM changes,
 * so React markup, SEO text and click targets are untouched).
 *  - Only text blocks currently near the viewport are measured (IntersectionObserver)
 *  - Word boxes come from Range.getClientRects(), stored relative to their element, re-measured only on resize
 *  - Each word's pile grows over ~9-12s; hovering/touching a word knocks its snow down, then it piles up again
 */
type Word = { dx: number; dy: number; gt: number; w: number; h: number; shakeAt: number; shakeFrac: number; speed: number; v: number };
type Entry = {
    el: Element; nodes: Text[]; words: Word[]; rw: number; rh: number; measuredAt: number;
    clips: Element[]; masks: Element[]; reveal: Element | null; revealAt: number; fs: number; visible: boolean;
};
type Hit = { x0: number; x1: number; y0: number; y1: number; cx: number; cw: number; top: number; word: Word; frac: number };
type Spill = (x: number, y: number, halfW: number, n: number, soft?: boolean) => void;

const SKIP = `script,style,noscript,canvas,svg,input,textarea,select,[aria-hidden="true"],.bw-gift3d,.bw-step .num,${SNOW_CAP_SELECTOR}`;
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3#*0-9]*\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D]*$/u;
const GROW_DELAY = 1500;
const GROW_TIME = 9000;
const SHAKE_MS = 1500;
const DROP_MS = 220;

// Three lumpy cap outlines (viewBox 100 x 20) so neighbouring words don't look identical
const CAP_PATHS = [
    "M0 20 L1 14 Q4 7 10 10 Q15 3 23 8 Q30 1 39 7 Q46 2 53 6 Q61 0 69 7 Q76 2 83 8 Q90 4 95 10 Q99 9 100 15 L100 20 Q90 17 80 19 Q70 21 60 18 Q50 21 40 18 Q28 21 18 18 Q8 21 0 20 Z",
    "M0 20 L2 13 Q6 5 14 9 Q20 2 30 7 Q38 3 45 8 Q52 1 62 6 Q70 2 77 8 Q84 3 92 9 Q98 8 100 14 L100 20 Q88 18 76 20 Q66 17 54 19 Q44 21 34 18 Q22 20 12 18 Q5 20 0 20 Z",
    "M0 20 L1 15 Q5 9 11 11 Q17 4 26 9 Q33 4 41 9 Q49 3 58 8 Q66 4 74 9 Q82 5 89 10 Q96 8 100 15 L100 20 Q92 18 84 20 Q74 18 64 20 Q52 18 42 20 Q30 18 20 20 Q10 18 0 20 Z",
];

function capSprites(night: boolean) {
    return CAP_PATHS.map((d) => {
        const c = document.createElement("canvas");
        c.width = 136; c.height = 34;
        const g = c.getContext("2d")!;
        g.translate(4, 4);
        g.scale(1.28, 1.2);
        const grad = g.createLinearGradient(0, 0, 0, 20);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.7, night ? "#f2f6ff" : "#eef4ff");
        grad.addColorStop(1, night ? "#d6e2fb" : "#cfdff7");
        g.shadowColor = night ? "rgba(210,225,255,0.55)" : "rgba(60,95,150,0.45)";
        g.shadowBlur = night ? 3 : 2;
        g.shadowOffsetY = night ? 0 : 0.8;
        g.fillStyle = grad;
        g.fill(new Path2D(d));
        return c;
    });
}

export function createWordSnow(root: HTMLElement, spill: Spill, snowOnAt: number) {
    const entries = new Map<Element, Entry>();
    const sprites = { night: capSprites(true), day: capSprites(false) };
    const range = document.createRange();
    const mctx = document.createElement("canvas").getContext("2d");
    let hits: Hit[] = [];
    let spillClock = 1.2;
    let scanTimer = 0;

    const io = new IntersectionObserver((list) => {
        for (const en of list) {
            const e = entries.get(en.target);
            if (e) e.visible = en.isIntersecting;
        }
    }, { rootMargin: "150px 0px" });

    const measure = (e: Entry, rect: DOMRect, now: number) => {
        const old = e.words;
        const words: Word[] = [];
        const cs = getComputedStyle(e.el);
        e.fs = parseFloat(cs.fontSize) || 16;
        // Font metrics so the pile sits exactly on the top of each word's letters
        let asc = 0.8, desc = 0.2;
        const upper = cs.textTransform === "uppercase";
        if (mctx) {
            mctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const fm = mctx.measureText("Hg");
            if (fm.fontBoundingBoxAscent && fm.fontBoundingBoxDescent) { asc = fm.fontBoundingBoxAscent; desc = fm.fontBoundingBoxDescent; }
        }
        for (const node of e.nodes) {
            if (!node.isConnected) continue;
            const re = /\S+/g;
            let m: RegExpExecArray | null;
            while ((m = re.exec(node.data))) {
                if (EMOJI_ONLY.test(m[0])) continue;
                range.setStart(node, m.index);
                range.setEnd(node, m.index + m[0].length);
                const rs = range.getClientRects();
                const glyphAsc = mctx ? mctx.measureText(upper ? m[0].toUpperCase() : m[0]).actualBoundingBoxAscent : e.fs * 0.7;
                for (let i = 0; i < rs.length; i++) {
                    const r = rs[i];
                    if (r.width < 4 || r.height < 4) continue;
                    const prev = old[words.length];
                    const baseline = r.top - rect.top + (r.height * asc) / (asc + desc);
                    words.push({
                        dx: r.left - rect.left, dy: r.top - rect.top, gt: baseline - glyphAsc, w: r.width, h: r.height,
                        shakeAt: prev?.shakeAt ?? -1e9, shakeFrac: prev?.shakeFrac ?? 0,
                        speed: prev?.speed ?? 0.85 + Math.random() * 0.45, v: prev?.v ?? Math.floor(Math.random() * 3),
                    });
                }
            }
        }
        e.words = words;
        e.rw = rect.width; e.rh = rect.height; e.measuredAt = now;
    };

    const scan = () => {
        const seen = new Set<Element>();
        const overflowMemo = new Map<Element, boolean>();
        const maskMemo = new Map<Element, boolean>();
        const masksOf = (el: Element) => {
            const out: Element[] = [];
            for (let a: Element | null = el; a && a !== root; a = a.parentElement) {
                let mk = maskMemo.get(a);
                if (mk === undefined) {
                    const cs = getComputedStyle(a) as CSSStyleDeclaration & { webkitMaskImage?: string };
                    const mi = cs.maskImage || cs.webkitMaskImage || "none";
                    mk = mi !== "none" && mi !== "";
                    maskMemo.set(a, mk);
                }
                if (mk) out.push(a);
            }
            return out;
        };
        const clipsOf = (el: Element) => {
            const out: Element[] = [];
            for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
                let clip = overflowMemo.get(a);
                if (clip === undefined) {
                    const cs = getComputedStyle(a);
                    clip = cs.overflowX !== "visible" || cs.overflowY !== "visible";
                    overflowMemo.set(a, clip);
                }
                if (clip) out.push(a);
            }
            return out;
        };
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const groups = new Map<Element, Text[]>();
        for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
            if (!n.data.trim()) continue;
            const p = n.parentElement;
            if (!p || p.closest(SKIP)) continue;
            const arr = groups.get(p);
            if (arr) arr.push(n); else groups.set(p, [n]);
        }
        for (const [el, nodes] of groups) {
            seen.add(el);
            const ex = entries.get(el);
            if (ex) { ex.nodes = nodes; ex.rw = -1; continue; }
            entries.set(el, { el, nodes, words: [], rw: -1, rh: -1, measuredAt: 0, clips: clipsOf(el), masks: masksOf(el), revealAt: 0, reveal: el.closest("[data-reveal]"), fs: 16, visible: false });
            io.observe(el);
        }
        for (const el of [...entries.keys()]) {
            if (!seen.has(el)) { io.unobserve(el); entries.delete(el); }
        }
    };

    const mo = new MutationObserver(() => {
        window.clearTimeout(scanTimer);
        scanTimer = window.setTimeout(scan, 500);
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    scan();

    const fracOf = (wd: Word, now: number) => {
        const since = now - wd.shakeAt;
        if (since < DROP_MS) return wd.shakeFrac * (1 - since / DROP_MS);
        const from = Math.max(snowOnAt, wd.shakeAt + SHAKE_MS) + GROW_DELAY;
        const k = Math.min(1, Math.max(0, (now - from) / (GROW_TIME * wd.speed)));
        return 1 - Math.pow(1 - k, 2.2);
    };

    function draw(ctx: CanvasRenderingContext2D, now: number, vw: number, vh: number, night: boolean) {
        const sp = night ? sprites.night : sprites.day;
        const clipCache = new Map<Element, DOMRect>();
        const next: Hit[] = [];
        for (const e of entries.values()) {
            if (!e.visible) continue;
            if (e.reveal && !e.reveal.classList.contains("is-in")) { e.revealAt = 0; continue; }
            // Fade piles in together with the scroll-reveal animation of their text (0.8s)
            if (e.reveal && !e.revealAt) e.revealAt = now;
            const revealFade = e.reveal ? Math.min(1, Math.max(0, (now - e.revealAt - 150) / 850)) : 1;
            if (revealFade <= 0) continue;
            const r = e.el.getBoundingClientRect();
            if (r.bottom < -20 || r.top > vh + 20 || r.width === 0) continue;
            if ((Math.abs(r.width - e.rw) > 1 || Math.abs(r.height - e.rh) > 1) && now - e.measuredAt > 200) measure(e, r, now);
            let cl = 0, ct = 0, cr = vw, cb = vh;
            for (const c of e.clips) {
                let cr2 = clipCache.get(c);
                if (!cr2) { cr2 = c.getBoundingClientRect(); clipCache.set(c, cr2); }
                cl = Math.max(cl, cr2.left); ct = Math.max(ct, cr2.top); cr = Math.min(cr, cr2.right); cb = Math.min(cb, cr2.bottom);
            }
            if (cr <= cl || cb <= ct) continue;
            // Fading edge masks (e.g. reviews marquee): fade piles together with the text
            let ml = -1e9, mr = 1e9, mf = 0;
            for (const mEl of e.masks) {
                let mr2 = clipCache.get(mEl);
                if (!mr2) { mr2 = mEl.getBoundingClientRect(); clipCache.set(mEl, mr2); }
                ml = Math.max(ml, mr2.left); mr = Math.min(mr, mr2.right); mf = Math.max(mf, mr2.width * 0.14);
            }
            const maxH = Math.min(15, Math.max(4, e.fs * 0.3));
            for (const wd of e.words) {
                const x = r.left + wd.dx, y = r.top + wd.dy;
                if (x + wd.w < cl || x > cr || y + wd.h < ct || y > cb) continue;
                const frac = fracOf(wd, now);
                const cx = x + wd.w / 2;
                let alpha = revealFade;
                if (mf > 0) alpha *= Math.max(0, Math.min(1, (cx - ml) / mf, (mr - cx) / mf));
                if (alpha <= 0.02) continue;
                const bottom = r.top + wd.gt + Math.min(3, Math.max(1, e.fs * 0.05));
                if (frac > 0.03) {
                    const cw = wd.w * (0.5 + 0.48 * frac);
                    const ch = maxH * Math.pow(frac, 0.8);
                    ctx.globalAlpha = alpha;
                    // sprite has 4px padding → draw slightly larger so the shape matches cw x ch
                    ctx.drawImage(sp[wd.v], cx - cw / 2 - cw * 0.03, bottom - ch - ch * 0.2, cw * 1.06, ch * 1.4);
                }
                next.push({ x0: x - 4, x1: x + wd.w + 4, y0: bottom - maxH - 10, y1: y + wd.h * 0.85, cx, cw: wd.w * (0.5 + 0.48 * frac), top: bottom - maxH * frac * 0.6, word: wd, frac });
            }
        }
        hits = next;
        ctx.globalAlpha = 1;
    }

    function hover(x: number, y: number, now: number) {
        for (const hh of hits) {
            if (hh.frac < 0.3 || x < hh.x0 || x > hh.x1 || y < hh.y0 || y > hh.y1) continue;
            hh.word.shakeFrac = hh.frac;
            hh.word.shakeAt = now;
            spill(hh.cx, hh.top, hh.cw / 2, Math.round(3 + (hh.cw / 8) * hh.frac));
        }
    }

    function idleShed(dt: number) {
        spillClock -= dt;
        if (spillClock > 0) return;
        spillClock = 0.6 + Math.random() * 1.2;
        const full = hits.filter((hh) => hh.frac > 0.92);
        const hh = full[Math.floor(Math.random() * full.length)];
        if (hh) {
            const side = Math.random() < 0.5 ? -1 : 1;
            spill(hh.cx + side * hh.cw * 0.48, hh.top + 3, 2, 1 + Math.floor(Math.random() * 3), true);
        }
    }

    function destroy() {
        window.clearTimeout(scanTimer);
        mo.disconnect();
        io.disconnect();
        entries.clear();
        range.detach();
        hits = [];
    }

    return { draw, hover, idleShed, destroy };
}
