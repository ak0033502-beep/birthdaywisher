"use server";

import { revalidatePath } from "next/cache";
import { sql } from "@vercel/postgres";
import { isSameOriginAdmin } from "@/lib/adminAuth";
import { cleanupExpiredWishes, cleanupOrphanCloudinaryMedia, deleteWishNow, fulfillPaidVaultOrder } from "@/lib/db";
import { kvSet, rollupAndPrune } from "@/lib/analytics";
import { submitAllToIndexNow } from "@/lib/indexNow";
import {
    fetchRazorpayPaymentSettlement,
    isRazorpayConfigured,
    reconcileRazorpayOrderPayment,
    setInternationalPaidEnabled,
    updateVaultCheckoutPolicy,
} from "@/lib/razorpay";

export type ActionResult = { ok: boolean; msg: string };

export async function toggleInternationalVaultAction(form: FormData): Promise<void> {
    if (!(await isSameOriginAdmin())) return;
    const enable = String(form.get("enable")) === "1";
    await setInternationalPaidEnabled(enable);
    revalidatePath("/admin");
}

export async function toggleIndiaVaultAction(form: FormData): Promise<void> {
    if (!(await isSameOriginAdmin())) return;
    const enable = String(form.get("enable")) === "1";
    await updateVaultCheckoutPolicy({ indiaPaidEnabled: enable });
    revalidatePath("/admin");
}

export async function toggleVaultOrderModeAction(form: FormData): Promise<void> {
    if (!(await isSameOriginAdmin())) return;
    const orderId = String(form.get("orderId") || "").trim();
    const makeTest = String(form.get("makeTest")) === "1";
    if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return;
    await sql`UPDATE vault_orders SET is_test = ${makeTest} WHERE order_id = ${orderId}`;
    revalidatePath("/admin");
}

export async function reconcilePendingVaultOrdersAction(): Promise<void> {
    if (!(await isSameOriginAdmin()) || !isRazorpayConfigured()) return;
    const { rows } = await sql`
        SELECT order_id, amount_subunits
        FROM vault_orders
        WHERE status = 'created'
          AND created_at >= NOW() - INTERVAL '7 days'
        ORDER BY id DESC
        LIMIT 25
    `;
    for (const r of rows) {
        const orderId = String(r.order_id || "");
        const expected = Number(r.amount_subunits || 0);
        if (!orderId || expected <= 0) continue;
        const check = await reconcileRazorpayOrderPayment(orderId, expected);
        if (check.paid) {
            await fulfillPaidVaultOrder({
                orderId,
                paymentId: check.paymentId,
                paymentMethod: check.method,
                settlement: check.settlement,
            });
        }
    }

    // Also sync exact Razorpay fee, GST, and net bank profit for any paid rows missing exact settlement figures
    const missingNet = await sql`
        SELECT order_id, payment_id
        FROM vault_orders
        WHERE status = 'paid'
          AND payment_id IS NOT NULL
          AND net_profit_inr IS NULL
        ORDER BY id DESC
        LIMIT 30
    `;
    for (const r of missingNet.rows) {
        const pid = String(r.payment_id || "");
        const oid = String(r.order_id || "");
        if (!pid || !oid) continue;
        const settlement = await fetchRazorpayPaymentSettlement(pid);
        if (settlement) {
            await sql`
                UPDATE vault_orders
                SET gross_inr = ${settlement.grossInr},
                    gateway_fee_inr = ${settlement.totalFeeInr},
                    gateway_tax_inr = ${settlement.gstTaxInr},
                    net_profit_inr = ${settlement.netProfitInr},
                    payment_method = COALESCE(payment_method, ${settlement.method})
                WHERE order_id = ${oid}
            `;
        }
    }

    revalidatePath("/admin");
}

export async function deleteWishAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
    if (!(await isSameOriginAdmin())) return { ok: false, msg: "Not authorized" };
    const key = String(form.get("key") || "").trim();
    if (!key) return { ok: false, msg: "Enter a wish link, id or custom slug" };
    if (String(form.get("confirm") || "") !== "DELETE") return { ok: false, msg: "Type DELETE to confirm" };
    const r = await deleteWishNow(key);
    revalidatePath("/admin");
    return r.ok ? { ok: true, msg: `Deleted wish ${r.id} and its photos/voice notes.` } : { ok: false, msg: "No wish found with that link / id / slug (it may already be deleted)." };
}

export async function toggleReviewAction(form: FormData): Promise<void> {
    if (!(await isSameOriginAdmin())) return;
    const id = Number(form.get("id"));
    const show = String(form.get("show")) === "1";
    if (!Number.isInteger(id)) return;
    await sql`UPDATE reviews SET approved = ${show}, hidden_by_admin = ${!show} WHERE id = ${id}`;
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath("/llms.txt");
}

export async function runCleanupAction(): Promise<ActionResult> {
    if (!(await isSameOriginAdmin())) return { ok: false, msg: "Not authorized" };
    try {
        const deleted = await cleanupExpiredWishes();
        const orph = await cleanupOrphanCloudinaryMedia().catch(() => ({ deletedOrphans: 0, freedMb: 0 }));
        const prunedEvents = await rollupAndPrune().catch(() => 0);
        await kvSet("last_cleanup", {
            deleted,
            orphanMedia: orph.deletedOrphans,
            freedMb: orph.freedMb,
            prunedEvents,
            at: new Date().toISOString(),
            manual: true,
        });
        revalidatePath("/admin");
        return {
            ok: true,
            msg: `Cleanup done: ${deleted} expired wishes + ${orph.deletedOrphans} orphan uploads deleted (${orph.freedMb} MB freed).`,
        };
    } catch (e) {
        return { ok: false, msg: `Cleanup failed: ${String(e).slice(0, 120)}` };
    }
}

export async function pingIndexNowAction(): Promise<ActionResult> {
    if (!(await isSameOriginAdmin())) return { ok: false, msg: "Not authorized" };
    try {
        const res = await submitAllToIndexNow();
        await kvSet("last_indexnow", {
            ok: res.ok,
            status: res.status,
            count: res.submittedCount,
            msg: res.message,
            at: new Date().toISOString(),
        });
        revalidatePath("/admin");
        return { ok: res.ok, msg: res.message };
    } catch (e) {
        return { ok: false, msg: `IndexNow ping failed: ${String(e).slice(0, 120)}` };
    }
}
