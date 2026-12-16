import crypto from "crypto";
import { NextResponse } from "next/server";
import { sql } from "@vercel/postgres";
import { ensureAnalytics, kvGet, kvSet } from "@/lib/analytics";
import { getAllowedAdminEmails } from "@/lib/adminAuth";
import { sendResendEmail } from "@/lib/email";
import { checkPersistentRateLimit, getTrustedIp, isSameOriginRequest } from "@/lib/security";

export const dynamic = "force-dynamic";

export type PartnerTierId = "pilot_7d" | "partner_30d" | "category_exclusive";

export interface PartnerInquiryRecord {
    id: string;
    brandName: string;
    contact: string;
    website: string;
    category: string;
    tier: PartnerTierId;
    notes: string;
    source: string;
    country: string;
    createdAt: string;
}

const TIER_LABELS: Record<PartnerTierId, string> = {
    pilot_7d: "7-Day Brand Pilot (Cuppy AI Video Slot Test)",
    partner_30d: "30-Day Featured Gift Partner (Video + Coupon + Finish Card)",
    category_exclusive: "Exclusive Category Takeover (100% Share of Voice)",
};

function cleanText(raw: unknown, maxLen: number): string {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function escapeHtml(str: string): string {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function parseTier(raw: unknown): PartnerTierId {
    if (raw === "partner_30d" || raw === "category_exclusive") return raw;
    return "pilot_7d";
}

export async function POST(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ ok: false, error: "Forbidden origin." }, { status: 403 });
    }

    const ip = getTrustedIp(req);
    const rl = await checkPersistentRateLimit("partner_inq", ip, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
        return NextResponse.json(
            { ok: false, error: "Too many submissions. Please try again in a few minutes or email hello@birthdaywisher.fun." },
            { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
        );
    }

    let body: Record<string, unknown> = {};
    try {
        body = (await req.json()) as Record<string, unknown>;
    } catch {
        return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
    }

    // Simple honeypot against dumb form bots
    if (typeof body.companyFax === "string" && body.companyFax.trim().length > 0) {
        return NextResponse.json({ ok: true });
    }

    const brandName = cleanText(body.brandName, 80);
    const contact = cleanText(body.contact, 120);
    const website = cleanText(body.website, 160);
    const category = cleanText(body.category, 40) || "gifting";
    const tier = parseTier(body.tier);
    const notes = cleanText(body.notes, 600);
    const source = cleanText(body.source, 40) || "partner_page";
    const country = (req.headers.get("x-vercel-ip-country") || "").toUpperCase().slice(0, 4) || "IN";

    if (brandName.length < 2) {
        return NextResponse.json({ ok: false, error: "Please enter your Brand Name (at least 2 characters)." }, { status: 400 });
    }
    if (contact.length < 5) {
        return NextResponse.json({ ok: false, error: "Please enter a valid Work Email or WhatsApp number." }, { status: 400 });
    }

    const record: PartnerInquiryRecord = {
        id: crypto.randomBytes(5).toString("hex"),
        brandName,
        contact,
        website,
        category,
        tier,
        notes,
        source,
        country,
        createdAt: new Date().toISOString(),
    };

    try {
        await ensureAnalytics();
        const existing = await kvGet<{ items?: PartnerInquiryRecord[] }>("partner_inquiries");
        const prev = Array.isArray(existing?.v?.items) ? existing.v.items : [];
        const items = [record, ...prev].slice(0, 100);
        await kvSet("partner_inquiries", { items });

        await sql`
            INSERT INTO site_events (name, path, src, country, props)
            VALUES (
                'partner_inquiry',
                '/partner',
                ${source.slice(0, 30)},
                ${country},
                ${JSON.stringify({ tier, category })}::jsonb
            )
        `.catch(() => {});
    } catch (err) {
        console.error("[partner-inquiry] DB save failed:", err);
    }

    const isEmailContact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const istTime = new Date().toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
    });

    const tierLabel = TIER_LABELS[tier];
    const subject = `[Brand Sponsor Lead] ${brandName} — ${tierLabel}`;
    const text = [
        `New Cuppy AI Brand Sponsorship Inquiry on BirthdayWisher.fun!`,
        ``,
        `Brand Name: ${brandName}`,
        `Contact (Email / WhatsApp): ${contact}`,
        `Website / Instagram: ${website || "—"}`,
        `Category: ${category}`,
        `Selected Package: ${tierLabel}`,
        `Source: ${source} (${country})`,
        `Time: ${istTime} IST`,
        notes ? `\nCampaign Notes:\n${notes}` : ``,
    ]
        .filter(Boolean)
        .join("\n");

    const html = `
        <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#FFF8F0;border-radius:18px;border:1px solid #F2E2D4;color:#2B2240;">
            <div style="font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#FF5C8A;margin-bottom:6px;">
                Cuppy AI Brand Sponsorship Lead
            </div>
            <h2 style="margin:0 0 16px;font-size:22px;color:#2B2240;">${escapeHtml(brandName)}</h2>
            <table style="width:100%;border-collapse:collapse;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #EFE4DA;">
                <tbody>
                    <tr><td style="padding:10px 14px;font-weight:700;color:#6B6380;width:140px;border-bottom:1px solid #F5ECE4;">Package</td><td style="padding:10px 14px;font-weight:800;color:#2B2240;border-bottom:1px solid #F5ECE4;">${escapeHtml(tierLabel)}</td></tr>
                    <tr><td style="padding:10px 14px;font-weight:700;color:#6B6380;border-bottom:1px solid #F5ECE4;">Contact</td><td style="padding:10px 14px;font-weight:800;color:#7C5CFF;border-bottom:1px solid #F5ECE4;">${escapeHtml(contact)}</td></tr>
                    <tr><td style="padding:10px 14px;font-weight:700;color:#6B6380;border-bottom:1px solid #F5ECE4;">Website / IG</td><td style="padding:10px 14px;color:#2B2240;border-bottom:1px solid #F5ECE4;">${escapeHtml(website || "—")}</td></tr>
                    <tr><td style="padding:10px 14px;font-weight:700;color:#6B6380;border-bottom:1px solid #F5ECE4;">Category</td><td style="padding:10px 14px;color:#2B2240;border-bottom:1px solid #F5ECE4;">${escapeHtml(category)}</td></tr>
                    <tr><td style="padding:10px 14px;font-weight:700;color:#6B6380;">Source &amp; Time</td><td style="padding:10px 14px;color:#2B2240;">${escapeHtml(source)} (${escapeHtml(country)}) · ${escapeHtml(istTime)} IST</td></tr>
                </tbody>
            </table>
            ${
                notes
                    ? `<div style="margin-top:14px;padding:12px 14px;background:#FFFFFF;border-radius:12px;border:1px solid #EFE4DA;">
                        <div style="font-size:12px;font-weight:800;color:#6B6380;margin-bottom:4px;">Campaign Notes</div>
                        <div style="font-size:14px;line-height:1.5;color:#2B2240;white-space:pre-wrap;">${escapeHtml(notes)}</div>
                       </div>`
                    : ""
            }
        </div>
    `;

    await sendResendEmail({
        to: getAllowedAdminEmails(),
        subject,
        html,
        text,
        replyTo: isEmailContact ? contact : undefined,
    }).catch((err) => {
        console.warn("[partner-inquiry] Resend alert failed:", err);
    });

    return NextResponse.json({ ok: true, inquiryId: record.id });
}
