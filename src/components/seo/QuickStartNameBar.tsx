"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { track } from "@/lib/track";

export function QuickStartNameBar({
    wishType = "birthday",
    template,
    placeholder,
    buttonLabel = "⚡ Start Free in 60s →",
    surface = "use_case",
}: {
    wishType?: "birthday" | "anniversary";
    template?: string;
    placeholder?: string;
    buttonLabel?: string;
    surface?: string;
}) {
    const [name, setName] = useState("");
    const router = useRouter();

    const defaultPlaceholder =
        wishType === "anniversary"
            ? "Type couple or partner's name (e.g. Riya & Aman)…"
            : "Type their name to start (e.g. Rahul)…";

    const go = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = name.trim().slice(0, 50);
        const qs = new URLSearchParams();
        if (wishType === "anniversary") qs.set("type", "anniversary");
        if (template) {
            qs.set("template", template);
        } else {
            qs.set("mode", "quick");
        }
        if (trimmed) qs.set("name", trimmed);
        track("cta_click", { label: `quickstart_${surface}` });
        router.push(`/create?${qs.toString()}`);
    };

    return (
        <form
            onSubmit={go}
            style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                marginTop: 14,
                marginBottom: 6,
                padding: "4px 5px 4px 14px",
                borderRadius: 999,
                background: "var(--p-surface)",
                border: "1.5px solid color-mix(in srgb, var(--p-pink) 42%, var(--p-line))",
                boxShadow: "0 6px 18px rgba(255, 92, 138, 0.1)",
                width: "100%",
                maxWidth: 420,
            }}
        >
            <input
                type="text"
                value={name}
                maxLength={50}
                onChange={(e) => setName(e.target.value)}
                placeholder={placeholder || defaultPlaceholder}
                aria-label="Recipient name"
                style={{
                    flex: 1,
                    minWidth: 0,
                    border: 0,
                    outline: "none",
                    background: "transparent",
                    padding: "6px 6px",
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: "var(--p-text)",
                }}
            />
            <button
                type="submit"
                className="bw-btn bw-btn-primary bw-btn-sm"
                style={{ flexShrink: 0, padding: "7px 14px", fontSize: 13, borderRadius: 999, minHeight: 0 }}
            >
                {buttonLabel}
            </button>
        </form>
    );
}
