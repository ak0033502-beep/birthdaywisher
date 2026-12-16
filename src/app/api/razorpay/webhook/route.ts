import { NextResponse } from "next/server";
import { fulfillPaidVaultOrder } from "@/lib/db";
import { computeRazorpaySettlementFromEntity, verifyRazorpayWebhookSignature } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
    const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
    if (!webhookSecret) {
        // Return 200 if webhook isn't configured yet so accidental pings don't retry-storm
        return NextResponse.json({ ok: false, reason: "webhook_secret_unset" }, { status: 200 });
    }

    const signature = req.headers.get("x-razorpay-signature") || "";
    const rawBody = await req.text();
    if (rawBody.length > 65_536) {
        return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    if (!verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret })) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    try {
        const event = JSON.parse(rawBody) as {
            event?: string;
            payload?: {
                payment?: {
                    entity?: {
                        id?: string;
                        order_id?: string;
                        status?: string;
                        method?: string;
                        amount?: number;
                        currency?: string;
                        base_amount?: number;
                        fee?: number;
                        tax?: number;
                    };
                };
                order?: {
                    entity?: {
                        id?: string;
                    };
                };
            };
        };

        const eventName = event.event || "";
        if (eventName === "order.paid" || eventName === "payment.captured") {
            const paymentEntity = event.payload?.payment?.entity;
            const orderId = (paymentEntity?.order_id || event.payload?.order?.entity?.id || "").trim();
            const paymentId = (paymentEntity?.id || "").trim();
            const method = typeof paymentEntity?.method === "string" ? paymentEntity.method : null;

            if (/^order_[A-Za-z0-9]+$/.test(orderId) && /^pay_[A-Za-z0-9]+$/.test(paymentId)) {
                const settlement = paymentEntity ? computeRazorpaySettlementFromEntity(paymentEntity) : null;
                await fulfillPaidVaultOrder({
                    orderId,
                    paymentId,
                    paymentMethod: method,
                    settlement,
                });
            }
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error("[razorpay/webhook] error:", error);
        return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
    }
}
