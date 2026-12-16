import { NextResponse } from "next/server";
import { fulfillPaidVaultOrder, getVaultOrderByOrderId } from "@/lib/db";
import {
    fetchRazorpayPaymentSettlement,
    getRazorpayKeyMode,
    isRazorpayConfigured,
    verifyRazorpayPaymentSignature,
} from "@/lib/razorpay";
import {
    checkPersistentRateLimit,
    getTrustedIp,
    isSameOriginRequest,
} from "@/lib/security";
import { getVaultRegionConfig } from "@/lib/vaultPricing";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
};

export async function POST(req: Request) {
    if (!isSameOriginRequest(req)) {
        return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE_HEADERS });
    }

    if (!isRazorpayConfigured()) {
        return NextResponse.json({ error: "Payment gateway unavailable" }, { status: 503, headers: NO_STORE_HEADERS });
    }

    const ip = getTrustedIp(req);
    const rl = await checkPersistentRateLimit("rzp_verify", ip, 25, 10 * 60 * 1000);
    if (!rl.allowed) {
        return NextResponse.json(
            { error: "Too many verification attempts. Please wait a minute." },
            { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSec) } },
        );
    }

    try {
        const raw = await req.text();
        if (raw.length > 2048) {
            return NextResponse.json({ error: "Payload too large" }, { status: 413, headers: NO_STORE_HEADERS });
        }

        const body = JSON.parse(raw) as {
            wishId?: unknown;
            razorpay_order_id?: unknown;
            razorpay_payment_id?: unknown;
            razorpay_signature?: unknown;
        };

        const wishId = typeof body.wishId === "string" ? body.wishId.trim() : "";
        const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
        const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
        const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";

        if (
            !/^[a-f0-9]{6,10}$/.test(wishId) ||
            !/^order_[A-Za-z0-9]+$/.test(orderId) ||
            !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
            !/^[a-f0-9]{64}$/i.test(signature)
        ) {
            return NextResponse.json({ error: "Invalid payment verification details" }, { status: 400, headers: NO_STORE_HEADERS });
        }

        // 1. Constant-time HMAC-SHA256 verification against RAZORPAY_KEY_SECRET
        const signatureValid = verifyRazorpayPaymentSignature({
            orderId,
            paymentId,
            signature,
        });

        if (!signatureValid) {
            return NextResponse.json(
                { error: "Payment signature could not be verified." },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        // 2. Verify order exists in our DB and belongs strictly to this wishId
        const orderRecord = await getVaultOrderByOrderId(orderId);
        if (!orderRecord || orderRecord.wishId !== wishId) {
            return NextResponse.json(
                { error: "Order mismatch for this wish." },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        // 3. Fetch exact Razorpay settlement (payment method + exact fee + 18% GST + net bank payout ₹47.84)
        const settlement = await fetchRazorpayPaymentSettlement(paymentId);

        // 4. Idempotent fulfillment
        const fulfilled = await fulfillPaidVaultOrder({
            orderId,
            paymentId,
            paymentMethod: settlement?.method ?? null,
            settlement,
        });

        if (fulfilled.status === "order_not_found") {
            return NextResponse.json({ error: "Order record not found" }, { status: 404, headers: NO_STORE_HEADERS });
        }

        const config = getVaultRegionConfig(orderRecord.region);
        return NextResponse.json(
            {
                ...fulfilled,
                status: "claimed",
                checkoutMode: "razorpay",
                razorpayMode: getRazorpayKeyMode(),
                isTestMode: orderRecord.isTest,
                region: orderRecord.region,
                country: orderRecord.country || orderRecord.region,
                config,
            },
            { headers: NO_STORE_HEADERS },
        );
    } catch (error) {
        console.error("[razorpay/verify] error:", error);
        return NextResponse.json(
            { error: "Payment received, verifying unlock — please refresh in a moment." },
            { status: 500, headers: NO_STORE_HEADERS },
        );
    }
}
