import { NextResponse } from "next/server";
import { createB2UploadTicket, isB2Configured } from "@/lib/b2Storage";
import { checkPersistentRateLimit, getTrustedIp, isSameOriginRequest } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Mints a single-file Backblaze B2 direct-upload slot + 7-day signed playback URL.
 * If B2 env vars are absent or B2 encounters a transient outage, returns 503 so
 * `uploads.ts` automatically & transparently fails over to Cloudinary in <150ms.
 */
export async function GET(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
    }
    if (!isB2Configured()) {
        return NextResponse.json({ error: "B2 not configured", fallback: "cloudinary" }, { status: 503 });
    }

    const ip = getTrustedIp(req);
    const rl = await checkPersistentRateLimit("b2_sign", ip, 25, 5 * 60 * 1000);
    if (!rl.allowed) {
        return NextResponse.json(
            { error: "Too many uploads right now. Please wait a minute and try again." },
            { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
        );
    }

    try {
        const { searchParams } = new URL(req.url);
        const ext = (searchParams.get("ext") || "").slice(0, 12);
        const contentType = (searchParams.get("type") || "application/octet-stream").slice(0, 80);

        const ticket = await createB2UploadTicket({ ext, contentType });
        return NextResponse.json(ticket, {
            headers: { "Cache-Control": "private, no-store, no-cache, must-revalidate" },
        });
    } catch (error) {
        console.error("[b2-sign] Ticket error (failing over to Cloudinary):", error);
        return NextResponse.json(
            { error: "Storage slot unavailable", fallback: "cloudinary" },
            { status: 503 },
        );
    }
}
