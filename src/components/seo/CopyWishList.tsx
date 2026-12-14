"use client";

import { useState } from "react";
import Link from "next/link";
import { track } from "@/lib/track";

export interface CopyWishSectionProps {
    id: string;
    heading: string;
    intro?: string;
    wishes: string[];
    gameCta?: { label: string; href: string };
}

export function CopyWishJumpNav({ items }: { items: Array<{ id: string; label: string }> }) {
    return (
        <nav
            aria-label="Quick category jump"
            style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                margin: "18px 0 28px",
                padding: "14px 16px",
                borderRadius: 18,
                background: "color-mix(in srgb, var(--p-pink) 8%, var(--p-surface))",
                border: "1.5px solid var(--p-line)",
            }}
        >
            <span
                style={{
                    fontSize: 12,
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.6px",
                    color: "var(--p-muted)",
                    alignSelf: "center",
                    marginRight: 4,
                }}
            >
                Jump to:
            </span>
            {items.map((it) => (
                <a
                    key={it.id}
                    href={`#${it.id}`}
                    style={{
                        fontSize: 13,
                        fontWeight: 800,
                        padding: "6px 12px",
                        borderRadius: 999,
                        background: "var(--p-surface)",
                        border: "1.5px solid var(--p-line)",
                        color: "var(--p-text)",
                        textDecoration: "none",
                    }}
                >
                    {it.label}
                </a>
            ))}
        </nav>
    );
}

export function CopyWishSection({ id, heading, intro, wishes, gameCta }: CopyWishSectionProps) {
    const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

    const handleCopy = async (text: string, idx: number) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedIdx(idx);
            track("cta_click", { label: `blog_copy_${id}` });
            setTimeout(() => {
                setCopiedIdx((cur) => (cur === idx ? null : cur));
            }, 1800);
        } catch {
            /* ignore clipboard errors on restricted webviews */
        }
    };

    return (
        <section id={id} style={{ scrollMarginTop: 90, marginTop: 36, marginBottom: 32 }}>
            <h2 className="text-2xl sm:text-3xl font-bold mb-3 text-primary">{heading}</h2>
            {intro && <p className="mb-4 text-foreground/75 leading-relaxed">{intro}</p>}
            <div style={{ display: "grid", gap: 10 }}>
                {wishes.map((w, i) => {
                    const isCopied = copiedIdx === i;
                    return (
                        <div
                            key={i}
                            style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 12,
                                padding: "13px 15px",
                                borderRadius: 16,
                                background: "var(--p-surface)",
                                border: isCopied ? "1.5px solid #16a34a" : "1.5px solid var(--p-line)",
                                boxShadow: "0 2px 8px rgba(0,0,0,0.03)",
                            }}
                        >
                            <p
                                style={{
                                    margin: 0,
                                    fontSize: 15.5,
                                    lineHeight: 1.55,
                                    fontWeight: 600,
                                    color: "var(--p-text)",
                                    flex: 1,
                                }}
                            >
                                &ldquo;{w}&rdquo;
                            </p>
                            <button
                                type="button"
                                onClick={() => void handleCopy(w, i)}
                                aria-label="Copy birthday wish"
                                style={{
                                    flexShrink: 0,
                                    padding: "7px 13px",
                                    borderRadius: 999,
                                    fontSize: 12.5,
                                    fontWeight: 800,
                                    cursor: "pointer",
                                    border: "none",
                                    background: isCopied
                                        ? "#16a34a"
                                        : "color-mix(in srgb, var(--p-pink) 14%, var(--p-surface))",
                                    color: isCopied ? "#fff" : "var(--p-pink)",
                                    transition: "all 0.15s ease",
                                }}
                            >
                                {isCopied ? "✓ Copied" : "📋 Copy"}
                            </button>
                        </div>
                    );
                })}
            </div>
            {gameCta && (
                <div style={{ marginTop: 12, textAlign: "right" }}>
                    <Link
                        href={gameCta.href}
                        style={{
                            fontSize: 13.5,
                            fontWeight: 800,
                            color: "var(--p-pink)",
                            textDecoration: "underline",
                        }}
                    >
                        {gameCta.label} →
                    </Link>
                </div>
            )}
        </section>
    );
}
