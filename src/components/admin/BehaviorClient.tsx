"use client";

import { useMemo, useState } from "react";
import type { SessionStory } from "@/lib/adminStats";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_LABEL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const fmtNum = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toLocaleString("en-IN"));
const shortLabel = (l: string) => {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(l);
    return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : l;
};
const fmtDur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const fmtHour12 = (h: number) => {
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12} ${ampm}`;
};

/* ======================= 1. Interactive Hover + Series-Toggle Line Chart ======================= */

export function InteractiveLineChart({
    labels,
    series,
    height = 220,
}: {
    labels: string[];
    series: Array<{ name: string; color: string; values: number[] }>;
    height?: number;
}) {
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);
    const [hidden, setHidden] = useState<Record<string, boolean>>({});

    const visibleSeries = useMemo(() => {
        const filtered = series.filter((s) => !hidden[s.name]);
        return filtered.length ? filtered : series;
    }, [series, hidden]);

    const W = 740;
    const H = height;
    const P = { l: 38, r: 18, t: 14, b: 28 };
    const max = Math.max(1, ...visibleSeries.flatMap((s) => s.values));
    const n = Math.max(1, labels.length - 1);
    const x = (i: number) => P.l + (i / n) * (W - P.l - P.r);
    const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b);
    const ticks = [...new Set([0, 0.5, 1].map((k) => Math.round(max * k)))];
    const every = Math.max(1, Math.ceil(labels.length / 8));

    const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
        if (!labels.length) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
        const rawIdx = Math.round(((relX - P.l) / Math.max(1, W - P.l - P.r)) * n);
        const clamped = Math.max(0, Math.min(labels.length - 1, rawIdx));
        setHoverIdx(clamped);
    };

    const toggleSeries = (name: string) => {
        setHidden((prev) => ({ ...prev, [name]: !prev[name] }));
    };

    const activeIdx = hoverIdx !== null && hoverIdx < labels.length ? hoverIdx : null;

    return (
        <div className="adm-chart adm-ichart">
            <div className="adm-ichart-bar">
                <div className="adm-legend">
                    {series.map((s) => {
                        const off = Boolean(hidden[s.name]);
                        return (
                            <button
                                key={s.name}
                                type="button"
                                className={`adm-leg-btn ${off ? "off" : ""}`}
                                onClick={() => toggleSeries(s.name)}
                                title="Click to toggle series & auto-rescale chart"
                            >
                                <i style={{ background: s.color }} />
                                {s.name}
                            </button>
                        );
                    })}
                </div>
                <div className="adm-ichart-readout">
                    {activeIdx !== null ? (
                        <>
                            <b>{shortLabel(labels[activeIdx])}</b>
                            {visibleSeries.map((s) => (
                                <span key={s.name}>
                                    <i style={{ background: s.color }} />
                                    {s.name}: <b>{fmtNum(s.values[activeIdx] || 0)}</b>
                                </span>
                            ))}
                        </>
                    ) : (
                        <span className="muted">Hover graph to inspect exact numbers · Click legend to isolate a line</span>
                    )}
                </div>
            </div>

            <svg
                viewBox={`0 0 ${W} ${H}`}
                role="img"
                aria-label={series.map((s) => s.name).join(", ")}
                onMouseMove={handleMove}
                onMouseLeave={() => setHoverIdx(null)}
            >
                {ticks.map((t) => (
                    <g key={t}>
                        <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" />
                        <text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="ax">
                            {fmtNum(t)}
                        </text>
                    </g>
                ))}
                {labels.map((l, i) => {
                    const last = i === labels.length - 1;
                    const show =
                        last || (i % every === 0 && labels.length - 1 - i >= Math.max(2, Math.ceil(every * 0.6)));
                    return (
                        show && (
                            <text
                                key={l + i}
                                x={x(i)}
                                y={H - 6}
                                textAnchor={last ? "end" : i === 0 ? "start" : "middle"}
                                className="ax"
                            >
                                {shortLabel(l)}
                            </text>
                        )
                    );
                })}
                {visibleSeries.map((s) => {
                    const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
                    return (
                        <g key={s.name}>
                            <polygon
                                points={`${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}`}
                                fill={s.color}
                                opacity=".11"
                            />
                            <polyline
                                points={pts}
                                fill="none"
                                stroke={s.color}
                                strokeWidth="2.6"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                            />
                            {s.values.length <= 35 &&
                                s.values.map((v, i) => (
                                    <circle
                                        key={i}
                                        cx={x(i)}
                                        cy={y(v)}
                                        r={activeIdx === i ? 4.8 : 2.5}
                                        fill={s.color}
                                    />
                                ))}
                        </g>
                    );
                })}
                {activeIdx !== null && (
                    <g>
                        <line
                            x1={x(activeIdx)}
                            x2={x(activeIdx)}
                            y1={P.t}
                            y2={H - P.b}
                            stroke="var(--p-pink)"
                            strokeWidth="1.4"
                            strokeDasharray="4 3"
                        />
                        {visibleSeries.map((s) => (
                            <circle
                                key={s.name}
                                cx={x(activeIdx)}
                                cy={y(s.values[activeIdx] || 0)}
                                r="5"
                                fill={s.color}
                                stroke="#fff"
                                strokeWidth="1.8"
                            />
                        ))}
                    </g>
                )}
            </svg>
        </div>
    );
}

/* ======================= 2. 24x7 Peak-Hour IST Heatmap ======================= */

export function HeatmapExplorer({
    visitors,
    created,
    opened,
}: {
    visitors: number[][];
    created: number[][];
    opened: number[][];
}) {
    const [metric, setMetric] = useState<"visitors" | "created" | "opened">("created");
    const [picked, setPicked] = useState<{ d: number; h: number } | null>(null);

    const grid = metric === "visitors" ? visitors : metric === "created" ? created : opened;
    const colorRgb =
        metric === "visitors" ? "124, 92, 255" : metric === "created" ? "255, 92, 138" : "46, 216, 182";
    const unitLabel =
        metric === "visitors" ? "visitors" : metric === "created" ? "wishes created" : "wishes opened";

    const stats = useMemo(() => {
        let max = 0;
        let total = 0;
        let midnight = 0;
        let peakD = 0;
        let peakH = 0;
        for (let d = 0; d < 7; d++) {
            for (let h = 0; h < 24; h++) {
                const v = grid[d]?.[h] || 0;
                total += v;
                if (h === 23 || h === 0 || h === 1) midnight += v;
                if (v > max) {
                    max = v;
                    peakD = d;
                    peakH = h;
                }
            }
        }
        return {
            max: Math.max(1, max),
            total,
            hasData: max > 0,
            peakLabel: max > 0 ? `${DAYS_LABEL[peakD]} · ${fmtHour12(peakH)} IST (${fmtNum(max)})` : "No activity yet",
            midnightPct: total > 0 ? Math.round((midnight / total) * 100) : 0,
        };
    }, [grid]);

    return (
        <div className="adm-hm-wrap">
            <div className="adm-hm-top">
                <div className="adm-range" role="group" aria-label="Heatmap metric">
                    <button
                        type="button"
                        className={`adm-seg-btn ${metric === "created" ? "on" : ""}`}
                        onClick={() => setMetric("created")}
                    >
                        🎁 Wishes Created
                    </button>
                    <button
                        type="button"
                        className={`adm-seg-btn ${metric === "opened" ? "on" : ""}`}
                        onClick={() => setMetric("opened")}
                    >
                        🎂 Wishes Opened
                    </button>
                    <button
                        type="button"
                        className={`adm-seg-btn ${metric === "visitors" ? "on" : ""}`}
                        onClick={() => setMetric("visitors")}
                    >
                        👥 Visitors
                    </button>
                </div>

                <div className="adm-hm-callouts">
                    <span className="adm-tag good">🔥 Peak: {stats.peakLabel}</span>
                    <span className="adm-tag warn">🕛 Midnight Rush (11 PM–1 AM): {stats.midnightPct}%</span>
                    {picked && (
                        <span className="adm-period-pill">
                            {DAYS_LABEL[picked.d]} {fmtHour12(picked.h)} IST:{" "}
                            <b>
                                {fmtNum(grid[picked.d]?.[picked.h] || 0)} {unitLabel}
                            </b>
                        </span>
                    )}
                </div>
            </div>

            <div className="adm-hm-scroll">
                <div className="adm-hm-grid">
                    <div className="adm-hm-corner">IST</div>
                    {Array.from({ length: 24 }, (_, h) => (
                        <div key={h} className="adm-hm-hr">
                            {h % 3 === 0 ? fmtHour12(h).replace(" ", "") : ""}
                        </div>
                    ))}
                    {DAYS_LABEL.map((dayName, d) => (
                        <div key={dayName} className="adm-hm-row-frag">
                            <div className="adm-hm-day">{dayName}</div>
                            {Array.from({ length: 24 }, (_, h) => {
                                const v = grid[d]?.[h] || 0;
                                const alpha = v === 0 ? 0.05 : 0.18 + (v / stats.max) * 0.82;
                                return (
                                    <button
                                        key={h}
                                        type="button"
                                        className={`adm-hm-cell ${picked?.d === d && picked?.h === h ? "sel" : ""}`}
                                        style={{
                                            background:
                                                v === 0
                                                    ? "color-mix(in srgb, var(--p-text) 5%, transparent)"
                                                    : `rgba(${colorRgb}, ${alpha.toFixed(2)})`,
                                        }}
                                        onMouseEnter={() => setPicked({ d, h })}
                                        onClick={() => setPicked({ d, h })}
                                        title={`${dayName} ${fmtHour12(h)} IST: ${v} ${unitLabel}`}
                                        aria-label={`${dayName} ${fmtHour12(h)} IST: ${v} ${unitLabel}`}
                                    >
                                        {v > 0 && v === stats.max ? "🔥" : ""}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

/* ======================= 3. Session Story Explorer (Mini Behavior Replay) ======================= */

const OUTCOME_META: Record<
    SessionStory["outcome"],
    { badge: string; cls: "good" | "warn" | "bad"; title: string }
> = {
    shared_wish: { badge: "📲 Created & Shared", cls: "good", title: "Completed wish and shared link" },
    created_wish: { badge: "🎉 Created Wish", cls: "good", title: "Completed wish creation" },
    abandoned_wizard: { badge: "⚠️ Left Wizard", cls: "bad", title: "Opened wizard but stopped before creating" },
    opened_wish: { badge: "🎂 Wish Recipient", cls: "warn", title: "Opened a wish surprise" },
    browsed: { badge: "👀 Browsed", cls: "warn", title: "Explored pages without opening wizard" },
};

export function SessionStoryExplorer({ sessions }: { sessions: SessionStory[] }) {
    const [filter, setFilter] = useState<"all" | "abandoned" | "created" | "recipient">("all");
    const [selectedSid, setSelectedSid] = useState<string>(sessions[0]?.sid || "");

    const counts = useMemo(
        () => ({
            all: sessions.length,
            abandoned: sessions.filter((s) => s.outcome === "abandoned_wizard").length,
            created: sessions.filter((s) => s.outcome === "created_wish" || s.outcome === "shared_wish").length,
            recipient: sessions.filter((s) => s.outcome === "opened_wish").length,
        }),
        [sessions],
    );

    const filtered = useMemo(() => {
        if (filter === "abandoned") return sessions.filter((s) => s.outcome === "abandoned_wizard");
        if (filter === "created")
            return sessions.filter((s) => s.outcome === "created_wish" || s.outcome === "shared_wish");
        if (filter === "recipient") return sessions.filter((s) => s.outcome === "opened_wish");
        return sessions;
    }, [sessions, filter]);

    const active = filtered.find((s) => s.sid === selectedSid) || filtered[0] || null;

    if (!sessions.length) {
        return <p className="adm-empty">No visitor sessions recorded in this date window yet.</p>;
    }

    return (
        <div className="adm-story-shell">
            <div className="adm-story-filters" role="group" aria-label="Session filter">
                <button
                    type="button"
                    className={`adm-seg-btn ${filter === "all" ? "on" : ""}`}
                    onClick={() => setFilter("all")}
                >
                    All Recent ({counts.all})
                </button>
                <button
                    type="button"
                    className={`adm-seg-btn ${filter === "abandoned" ? "on" : ""}`}
                    onClick={() => setFilter("abandoned")}
                >
                    ⚠️ Abandoned Wizard ({counts.abandoned})
                </button>
                <button
                    type="button"
                    className={`adm-seg-btn ${filter === "created" ? "on" : ""}`}
                    onClick={() => setFilter("created")}
                >
                    🎉 Created / Shared ({counts.created})
                </button>
                <button
                    type="button"
                    className={`adm-seg-btn ${filter === "recipient" ? "on" : ""}`}
                    onClick={() => setFilter("recipient")}
                >
                    🎂 Wish Recipients ({counts.recipient})
                </button>
            </div>

            {!filtered.length ? (
                <p className="adm-empty" style={{ marginTop: 12 }}>
                    No sessions match this filter in the selected period.
                </p>
            ) : (
                <div className="adm-story-grid">
                    <div className="adm-story-list" role="listbox" aria-label="Visitor sessions">
                        {filtered.map((s) => {
                            const meta = OUTCOME_META[s.outcome];
                            const isSel = active?.sid === s.sid;
                            return (
                                <button
                                    key={s.sid + s.startedAt}
                                    type="button"
                                    className={`adm-story-item ${isSel ? "on" : ""}`}
                                    onClick={() => setSelectedSid(s.sid)}
                                >
                                    <div className="adm-story-item-top">
                                        <span className={`adm-tag ${meta.cls}`}>{meta.badge}</span>
                                        <small>{s.startedIst} IST</small>
                                    </div>
                                    <div className="adm-story-item-mid">
                                        <b>
                                            {s.device === "mobile" ? "📱" : s.device === "tablet" ? "📟" : "💻"}{" "}
                                            {s.country || "IN"} · {s.browser}
                                        </b>
                                        <span>via {s.src}</span>
                                    </div>
                                    <div className="adm-story-item-sub">
                                        <span>Landed: {s.entryPath}</span>
                                        <span>
                                            {s.eventCount} steps · {fmtDur(s.durationSecs)}
                                        </span>
                                    </div>
                                    {s.outcome === "abandoned_wizard" && s.lastWizardStep && (
                                        <div className="adm-story-stuck">
                                            Stopped at step: <b>{s.lastWizardStep}</b>
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {active && (
                        <div className="adm-story-detail">
                            <div className="adm-story-head">
                                <div>
                                    <h4>
                                        Session <code>#{active.sid}</code> · {OUTCOME_META[active.outcome].badge}
                                    </h4>
                                    <p>
                                        {active.startedIst} IST · {active.country} · {active.device} ({active.browser}) ·
                                        Source: <b>{active.src}</b> · Active duration: <b>{fmtDur(active.durationSecs)}</b>
                                    </p>
                                </div>
                            </div>

                            <ol className="adm-timeline">
                                {active.events.map((ev, idx) => {
                                    const prevSec = idx > 0 ? active.events[idx - 1].offsetSec : 0;
                                    const deltaSec = Math.max(0, ev.offsetSec - prevSec);
                                    return (
                                        <li key={idx} className={`adm-tl-step tone-${ev.tone}`}>
                                            <span className="adm-tl-dot" aria-hidden="true">
                                                {ev.icon}
                                            </span>
                                            <div className="adm-tl-body">
                                                <div className="adm-tl-row">
                                                    <b>{ev.label}</b>
                                                    <span className="adm-tl-time">
                                                        {idx > 0 && deltaSec > 0 ? (
                                                            <em>+{fmtDur(deltaSec)}</em>
                                                        ) : null}{" "}
                                                        {ev.timeIst}
                                                    </span>
                                                </div>
                                                {ev.detail && <small>{ev.detail}</small>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
