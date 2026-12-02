import type { ReactNode } from "react";

/* Lightweight, dependency-free visual & behavioral chart components for the admin dashboard. */

export const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toLocaleString("en-IN"));
export const pct = (x: number) => `${Math.round(x * 100)}%`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-05" -> "5 Nov" */
export const shortDay = (l: string) => {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(l);
    return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : l;
};

export const CHART_PALETTE = [
    "#FF5C8A",
    "#7C5CFF",
    "#2ED8B6",
    "#FF9F43",
    "#38BDF8",
    "#A855F7",
    "#22C55E",
    "#F43F5E",
];

function MiniSparkline({ values, color = "#FF5C8A" }: { values: number[]; color?: string }) {
    if (!values || values.length < 2) return null;
    const W = 140;
    const H = 28;
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const span = Math.max(1, max - min);
    const pts = values
        .map((v, i) => {
            const x = (i / (values.length - 1)) * W;
            const y = H - 3 - ((v - min) / span) * (H - 6);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
    return (
        <svg className="adm-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            <polygon points={`0,${H} ${pts} ${W},${H}`} fill={color} opacity="0.14" />
            <polyline
                points={pts}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

export function Kpi({
    label,
    value,
    prev,
    hint,
    suffix = "",
    invert = false,
    sparkline,
    sparkColor = "#FF5C8A",
}: {
    label: string;
    value: number | string;
    prev?: number;
    hint?: string;
    suffix?: string;
    invert?: boolean;
    sparkline?: number[];
    sparkColor?: string;
}) {
    let delta: ReactNode = null;
    if (typeof value === "number" && typeof prev === "number" && prev > 0) {
        const d = (value - prev) / prev;
        const up = d >= 0;
        const good = invert ? !up : up;
        delta = (
            <span className={`adm-delta ${good ? "up" : "down"}`}>
                {up ? "▲" : "▼"} {Math.abs(Math.round(d * 100))}%
            </span>
        );
    }
    return (
        <div className="adm-card adm-kpi">
            <span className="lbl">{label}</span>
            <b>
                {typeof value === "number" ? fmt(value) : value}
                {suffix}
            </b>
            <span className="sub">
                {delta}
                {hint && <span>{hint}</span>}
            </span>
            {sparkline && sparkline.length >= 2 && <MiniSparkline values={sparkline} color={sparkColor} />}
        </div>
    );
}

export function LineChart({
    labels,
    series,
    height = 200,
}: {
    labels: string[];
    series: Array<{ name: string; color: string; values: number[] }>;
    height?: number;
}) {
    const W = 720,
        H = height,
        P = { l: 34, r: 16, t: 12, b: 26 };
    const max = Math.max(1, ...series.flatMap((s) => s.values));
    const n = Math.max(1, labels.length - 1);
    const x = (i: number) => P.l + (i / n) * (W - P.l - P.r);
    const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b);
    const ticks = [...new Set([0, 0.5, 1].map((k) => Math.round(max * k)))];
    const every = Math.max(1, Math.ceil(labels.length / 8));
    return (
        <div className="adm-chart">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.name).join(", ")}>
                {ticks.map((t) => (
                    <g key={t}>
                        <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" />
                        <text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="ax">
                            {fmt(t)}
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
                                {shortDay(l)}
                            </text>
                        )
                    );
                })}
                {series.map((s) => {
                    const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
                    return (
                        <g key={s.name}>
                            <polygon
                                points={`${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}`}
                                fill={s.color}
                                opacity=".10"
                            />
                            <polyline
                                points={pts}
                                fill="none"
                                stroke={s.color}
                                strokeWidth="2.5"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                            />
                            {s.values.length <= 31 &&
                                s.values.map((v, i) => (
                                    <circle key={i} cx={x(i)} cy={y(v)} r="2.6" fill={s.color}>
                                        <title>{`${labels[i]}: ${v} ${s.name}`}</title>
                                    </circle>
                                ))}
                        </g>
                    );
                })}
            </svg>
            <div className="adm-legend">
                {series.map((s) => (
                    <span key={s.name}>
                        <i style={{ background: s.color }} />
                        {s.name}
                    </span>
                ))}
            </div>
        </div>
    );
}

export function DonutChart({
    items,
    centerLabel = "Total",
    empty = "No data yet",
    label,
}: {
    items: Array<{ key: string; n: number; color?: string }>;
    centerLabel?: string;
    empty?: string;
    label?: (k: string) => string;
}) {
    const clean = items.filter((i) => i.n > 0).slice(0, 7);
    const total = clean.reduce((s, i) => s + i.n, 0);
    if (!total) return <p className="adm-empty">{empty}</p>;

    const R = 48;
    const C = 2 * Math.PI * R;
    let offset = 0;

    return (
        <div className="adm-donut-wrap">
            <svg viewBox="0 0 130 130" className="adm-donut-svg" role="img" aria-label={centerLabel}>
                <circle cx="65" cy="65" r={R} fill="none" stroke="var(--p-line)" strokeWidth="16" />
                {clean.map((item, idx) => {
                    const seg = (item.n / total) * C;
                    const dash = `${Math.max(1, seg - (clean.length > 1 ? 1.5 : 0))} ${C}`;
                    const curOffset = -offset;
                    offset += seg;
                    const col = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                    return (
                        <circle
                            key={item.key}
                            cx="65"
                            cy="65"
                            r={R}
                            fill="none"
                            stroke={col}
                            strokeWidth="16"
                            strokeDasharray={dash}
                            strokeDashoffset={curOffset}
                            transform="rotate(-90 65 65)"
                        >
                            <title>{`${label ? label(item.key) : item.key}: ${fmt(item.n)} (${pct(item.n / total)})`}</title>
                        </circle>
                    );
                })}
                <text x="65" y="62" textAnchor="middle" className="adm-donut-big">
                    {fmt(total)}
                </text>
                <text x="65" y="78" textAnchor="middle" className="adm-donut-sub">
                    {centerLabel}
                </text>
            </svg>
            <ul className="adm-donut-list">
                {clean.map((item, idx) => {
                    const col = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                    return (
                        <li key={item.key}>
                            <i style={{ background: col }} />
                            <span className="k" title={item.key}>
                                {label ? label(item.key) : item.key}
                            </span>
                            <b>{pct(item.n / total)}</b>
                            <small>({fmt(item.n)})</small>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export function GaugeMeter({
    title,
    valueLabel,
    subLabel,
    ratio,
    tone = "quota",
}: {
    title: string;
    valueLabel: string;
    subLabel: string;
    ratio: number; // 0..1
    tone?: "quota" | "growth";
}) {
    const clamped = Math.max(0, Math.min(1, ratio));
    const R = 46;
    const semi = Math.PI * R;
    const strokeCol =
        tone === "growth"
            ? clamped >= 0.15
                ? "#22c55e"
                : clamped >= 0.05
                  ? "#7C5CFF"
                  : "#FF5C8A"
            : clamped >= 0.85
              ? "#e11d48"
              : clamped >= 0.65
                ? "#f59e0b"
                : "#22c55e";

    return (
        <div className="adm-gauge">
            <svg viewBox="0 0 130 78" className="adm-gauge-svg" aria-label={title}>
                <path
                    d="M 19 66 A 46 46 0 0 1 111 66"
                    fill="none"
                    stroke="color-mix(in srgb, var(--p-text) 10%, transparent)"
                    strokeWidth="12"
                    strokeLinecap="round"
                />
                <path
                    d="M 19 66 A 46 46 0 0 1 111 66"
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={`${clamped * semi} ${semi + 10}`}
                />
                <text x="65" y="54" textAnchor="middle" className="adm-gauge-val">
                    {valueLabel}
                </text>
            </svg>
            <b className="adm-gauge-title">{title}</b>
            <small className="adm-gauge-sub">{subLabel}</small>
        </div>
    );
}

export function JourneyFlow({
    sources,
    surfaces,
    stages,
}: {
    sources: Array<{ key: string; n: number }>;
    surfaces: Array<{ key: string; n: number }>;
    stages: {
        visited: number;
        openedWizard: number;
        filledContent: number;
        reachedReview: number;
        createdWish: number;
        sharedWish: number;
        abandonedWizard: number;
    };
}) {
    const srcTotal = Math.max(1, sources.reduce((s, x) => s + x.n, 0));
    const surfTotal = Math.max(1, surfaces.reduce((s, x) => s + x.n, 0));
    const wizBase = Math.max(1, stages.visited);

    const wizSteps = [
        { label: "1. Visited Site", n: stages.visited, color: "#7C5CFF" },
        { label: "2. Opened Wizard", n: stages.openedWizard, color: "#38BDF8" },
        { label: "3. Added Name / Content", n: stages.filledContent, color: "#FF9F43" },
        { label: "4. Reached Review", n: stages.reachedReview, color: "#A855F7" },
        { label: "5. Created Wish", n: stages.createdWish, color: "#22C55E" },
        { label: "6. Shared (WA / Copy)", n: stages.sharedWish, color: "#2ED8B6" },
    ];

    return (
        <div className="adm-flow-board">
            <div className="adm-flow-col">
                <div className="adm-flow-hdr">1. Traffic Source</div>
                {sources.length ? (
                    sources.slice(0, 6).map((s, i) => (
                        <div key={s.key} className="adm-flow-node">
                            <div className="adm-flow-row">
                                <span>{s.key}</span>
                                <b>
                                    {fmt(s.n)} <small>({pct(s.n / srcTotal)})</small>
                                </b>
                            </div>
                            <div className="adm-flow-bar">
                                <i
                                    style={{
                                        width: `${Math.max(3, (s.n / srcTotal) * 100)}%`,
                                        background: CHART_PALETTE[i % CHART_PALETTE.length],
                                    }}
                                />
                            </div>
                        </div>
                    ))
                ) : (
                    <p className="adm-empty">No traffic yet</p>
                )}
            </div>

            <div className="adm-flow-arrow" aria-hidden="true">
                ➔
            </div>

            <div className="adm-flow-col">
                <div className="adm-flow-hdr">2. First Landing Surface</div>
                {surfaces.length ? (
                    surfaces.slice(0, 6).map((s, i) => (
                        <div key={s.key} className="adm-flow-node">
                            <div className="adm-flow-row">
                                <span>{s.key}</span>
                                <b>
                                    {fmt(s.n)} <small>({pct(s.n / surfTotal)})</small>
                                </b>
                            </div>
                            <div className="adm-flow-bar">
                                <i
                                    style={{
                                        width: `${Math.max(3, (s.n / surfTotal) * 100)}%`,
                                        background: CHART_PALETTE[(i + 2) % CHART_PALETTE.length],
                                    }}
                                />
                            </div>
                        </div>
                    ))
                ) : (
                    <p className="adm-empty">No pageviews yet</p>
                )}
            </div>

            <div className="adm-flow-arrow" aria-hidden="true">
                ➔
            </div>

            <div className="adm-flow-col">
                <div className="adm-flow-hdr">3. Creator Action &amp; Outcome</div>
                {wizSteps.map((ws) => (
                    <div key={ws.label} className="adm-flow-node">
                        <div className="adm-flow-row">
                            <span>{ws.label}</span>
                            <b>
                                {fmt(ws.n)} <small>({pct(ws.n / wizBase)})</small>
                            </b>
                        </div>
                        <div className="adm-flow-bar">
                            <i style={{ width: `${Math.max(2, (ws.n / wizBase) * 100)}%`, background: ws.color }} />
                        </div>
                    </div>
                ))}
                {stages.abandonedWizard > 0 && (
                    <div className="adm-flow-drop-pill">
                        ⚠️ <b>{fmt(stages.abandonedWizard)}</b> opened Wizard but left before creating (
                        {stages.openedWizard ? pct(stages.abandonedWizard / stages.openedWizard) : "0%"})
                    </div>
                )}
            </div>
        </div>
    );
}

export function AttentionWaterfall({
    items,
    label,
}: {
    items: Array<{ key: string; views: number; medSecs: number; exits: number }>;
    label?: (k: string) => string;
}) {
    if (!items.length) return <p className="adm-empty">No recipient slide interactions tracked in this period yet.</p>;
    const topViews = Math.max(1, items[0]?.views || 1, ...items.map((x) => x.views));

    return (
        <div className="adm-waterfall">
            {items.map((s) => {
                const ratio = s.views / topViews;
                const exitPct = s.views > 0 ? s.exits / s.views : 0;
                return (
                    <div key={s.key} className="adm-wf-row">
                        <div className="adm-wf-head">
                            <span className="k">{label ? label(s.key) : s.key}</span>
                            <div className="adm-wf-badges">
                                <span className="adm-tag good">⏱ {s.medSecs}s median</span>
                                <b>
                                    {fmt(s.views)} views <small>({pct(ratio)})</small>
                                </b>
                                {s.exits > 0 && (
                                    <span className={`adm-tag ${exitPct >= 0.25 ? "bad" : "warn"}`}>
                                        −{fmt(s.exits)} closed here
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className="adm-wf-track">
                            <i
                                style={{
                                    width: `${Math.max(3, ratio * 100)}%`,
                                    background:
                                        exitPct >= 0.25
                                            ? "linear-gradient(90deg, #f59e0b, #e11d48)"
                                            : "linear-gradient(90deg, #7C5CFF, #2ED8B6)",
                                }}
                            />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export function Bars({
    items,
    empty = "No data yet",
    max,
    format = fmt,
    color,
    limit = 12,
    label,
}: {
    items: Array<{ key: string; n: number; extra?: ReactNode }>;
    empty?: string;
    max?: number;
    format?: (n: number) => string;
    color?: string;
    limit?: number;
    label?: (k: string) => string;
}) {
    if (!items.length) return <p className="adm-empty">{empty}</p>;
    const top = items.slice(0, limit);
    const m = max ?? Math.max(1, ...top.map((i) => i.n));
    return (
        <ul className="adm-bars">
            {top.map((i) => (
                <li key={i.key}>
                    <span className="k" title={i.key}>
                        {label ? label(i.key) : i.key}
                    </span>
                    <span className="bar">
                        <i style={{ width: `${Math.max(2, (i.n / m) * 100)}%`, background: color }} />
                    </span>
                    <span className="v">
                        {format(i.n)}
                        {i.extra}
                    </span>
                </li>
            ))}
        </ul>
    );
}

export function Funnel({ steps }: { steps: Array<{ key: string; n: number }> }) {
    const first = steps[0]?.n || 0;
    if (!first) return <p className="adm-empty">No visits tracked in this period yet.</p>;
    return (
        <ol className="adm-funnel">
            {steps.map((s, i) => {
                const prev = i ? steps[i - 1].n : s.n;
                const drop = prev ? 1 - s.n / prev : 0;
                return (
                    <li key={s.key}>
                        <div className="row">
                            <span className="k">
                                {i + 1}. {s.key}
                            </span>
                            <span className="v">
                                {fmt(s.n)} <small>({pct(s.n / first)})</small>
                            </span>
                        </div>
                        <div className="bar">
                            <i style={{ width: `${Math.max(1.5, (s.n / first) * 100)}%` }} />
                        </div>
                        {i > 0 && drop > 0.001 && (
                            <div className={`drop ${drop >= 0.4 ? "bad" : drop >= 0.2 ? "warn" : ""}`}>
                                −{pct(drop)} left at this step
                            </div>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

export function Table({
    head,
    rows,
    empty = "No data yet",
}: {
    head: string[];
    rows: ReactNode[][];
    empty?: string;
}) {
    if (!rows.length) return <p className="adm-empty">{empty}</p>;
    return (
        <div className="adm-table-wrap">
            <table className="adm-table">
                <thead>
                    <tr>
                        {head.map((h) => (
                            <th key={h}>{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={i}>
                            {r.map((c, j) => (
                                <td key={j}>{c}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function Card({
    title,
    sub,
    children,
    wide = false,
}: {
    title: string;
    sub?: string;
    children: ReactNode;
    wide?: boolean;
}) {
    return (
        <section className={`adm-card ${wide ? "wide" : ""}`}>
            <h3>{title}</h3>
            {sub && <p className="adm-sub">{sub}</p>}
            {children}
        </section>
    );
}
