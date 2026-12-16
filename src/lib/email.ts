import "@/lib/netFix";

const DEFAULT_FROM = "BirthdayWisher.fun <hello@birthdaywisher.fun>";
const REPLY_TO = "hello@birthdaywisher.fun";

export interface SendEmailResult {
    ok: boolean;
    id?: string;
    status: number;
    error?: string;
}

export async function sendResendEmail(params: {
    to: string | string[];
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
    unsubUrl?: string;
}): Promise<SendEmailResult> {
    const apiKey = (process.env.RESEND_API_KEY || "").trim();
    if (!apiKey) {
        return { ok: false, status: 0, error: "RESEND_API_KEY is not configured in environment variables." };
    }
    const from = (process.env.RESEND_FROM_EMAIL || process.env.GIVEAWAY_FROM_EMAIL || DEFAULT_FROM).trim();
    const recipients = (Array.isArray(params.to) ? params.to : [params.to]).map((e) => e.trim()).filter(Boolean);
    if (recipients.length === 0) {
        return { ok: false, status: 0, error: "No recipient email specified." };
    }

    try {
        const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                from,
                to: recipients,
                reply_to: (params.replyTo || "").trim() || REPLY_TO,
                subject: params.subject,
                html: params.html,
                text: params.text,
                ...(params.unsubUrl
                    ? {
                          headers: {
                              "List-Unsubscribe": `<${params.unsubUrl}>`,
                          },
                      }
                    : {}),
            }),
            signal: AbortSignal.timeout(9000),
        });

        const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
        if (!res.ok) {
            return {
                ok: false,
                status: res.status,
                error: data?.message || `Resend error (${res.status})`,
            };
        }
        return { ok: true, id: data?.id, status: res.status };
    } catch (err) {
        return {
            ok: false,
            status: 0,
            error: err instanceof Error ? err.message : "Failed to send email via Resend",
        };
    }
}
