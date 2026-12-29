import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { payments, rsvps, type Payment } from "@/db/schema";
import { alertStock, loadOuting, loadRsvp, owedCents, paidCents, withBookingLock, type Result } from "./booking";
import { adminEmails, siteUrl } from "./env";
import { queueEmail } from "./mailer";
import * as mail from "./templates";

const fail = (error: string) => ({ ok: false as const, error });

async function square(method: string, path: string, body?: object) {
  const base = process.env.SQUARE_API_URL
    ?? (process.env.SQUARE_ENV === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com");
  const res = await fetch(base + path, {
    method, cache: "no-store", signal: AbortSignal.timeout(10_000), body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`, "Content-Type": "application/json", "Square-Version": "2026-12-16" },
  });
  if (!res.ok) throw new Error(`Square ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

type Order = {
  total_money?: { amount?: number }; net_amount_due_money?: { amount?: number };
  tenders?: { card_details?: { status?: string } }[];
};
/** An order's "state" doesn't say whether it was paid. A captured payment with nothing left due does. */
export const orderIsPaid = (o: Order | undefined) => Boolean(
  o?.tenders?.length && (o.total_money?.amount ?? 0) > 0 && o.net_amount_due_money?.amount === 0
  && o.tenders.every((t) => !t.card_details?.status || t.card_details.status === "CAPTURED"));
const checkOrder = async (id: string) => orderIsPaid((await square("GET", `/v2/orders/${encodeURIComponent(id)}`)).order);

/** Confirms the RSVP once everything owed is paid, or flags a refund if the RSVP is already gone. */
async function settle(tx: Tx, rsvpId: number, now: Date) {
  const r = (await loadRsvp(tx, { id: rsvpId }))!;
  const { outing: o, spot: s } = (await loadOuting(tx, r.outingId))!;
  if (r.status === "awaiting_payment" && o.status !== "canceled" && await paidCents(tx, r.id) >= owedCents(r)) {
    await tx.update(rsvps).set({ status: "confirmed", paymentDue: null }).where(eq(rsvps.id, r.id));
    await queueEmail(tx, `rsvp-paid:${r.id}:${now.getTime()}`, mail.confirmedEmail(o, s, r));
    await alertStock(tx, o, now);
  } else if (r.status === "canceled" || r.status === "expired" || o.status === "canceled") await flagRefund(tx, r.id);
}

/** Tells the owner that someone who paid no longer has a place. */
export async function flagRefund(tx: Tx, rsvpId: number) {
  const r = (await loadRsvp(tx, { id: rsvpId }))!;
  const { outing: o } = (await loadOuting(tx, r.outingId))!;
  const cents = await paidCents(tx, rsvpId);
  if (cents > 0) for (const to of adminEmails()) await queueEmail(tx, `refund:${rsvpId}:${cents}:${to}`, mail.refundEmail(to, o, r, cents));
}

const recordPaid = (p: Payment, now: Date) => withBookingLock(async (tx) => {
  const [row] = await tx.update(payments).set({ status: "paid", paidAt: now, checkedAt: now })
    .where(and(eq(payments.id, p.id), sql`${payments.status} <> 'paid'`)).returning();
  if (row) await settle(tx, p.rsvpId, now);
});

/** Asks Square about unpaid links. Links whose RSVP has gone are switched off. */
export async function syncPayments(scope: { rsvpId?: number; outingId?: string } = {}, now = new Date(), minAgeSeconds = 0) {
  const rows = await db.select({ p: payments, status: rsvps.status }).from(payments).innerJoin(rsvps, eq(rsvps.id, payments.rsvpId))
    .where(and(
      eq(payments.status, "pending"), eq(payments.method, "square"),
      scope.rsvpId ? eq(rsvps.id, scope.rsvpId) : undefined, scope.outingId ? eq(rsvps.outingId, scope.outingId) : undefined,
      minAgeSeconds ? or(isNull(payments.checkedAt), lt(payments.checkedAt, new Date(now.getTime() - minAgeSeconds * 1000))) : undefined,
    )).limit(50);
  for (const { p, status } of rows) {
    try {
      if (await checkOrder(p.orderId!)) { await recordPaid(p, now); continue; }
      if (status === "canceled" || status === "expired") { await closeLink(p, now); continue; }
      await db.update(payments).set({ checkedAt: now }).where(eq(payments.id, p.id));
    } catch (e) { console.error("Couldn't check a payment with Square:", e); } // stays pending, so nobody loses a spot over it
  }
}

/** Switches a link off, then looks once more in case it was paid a moment earlier. */
async function closeLink(p: Payment, now: Date) {
  await square("DELETE", `/v2/online-checkout/payment-links/${encodeURIComponent(p.linkId!)}`);
  if (await checkOrder(p.orderId!)) return recordPaid(p, now);
  await db.update(payments).set({ status: "void", checkedAt: now }).where(and(eq(payments.id, p.id), eq(payments.status, "pending")));
}

/** Gets the Square page where this guest pays what they still owe. */
export async function startPayment(token: string, now = new Date()): Promise<Result<{ url: string }>> {
  const before = await loadRsvp(db, { token });
  if (!before) return fail("We couldn't find that RSVP.");
  await syncPayments({ rsvpId: before.id }, now);
  const r = (await loadRsvp(db, { token }))!;
  if (r.status === "confirmed") return { ok: true, url: `${siteUrl()}/rsvp/${token}` };
  if (r.status !== "awaiting_payment" || !r.paymentDue || r.paymentDue <= now) return fail("The time to pay for this RSVP has passed.");
  const due = owedCents(r) - await paidCents(db, r.id);
  const all = await db.select().from(payments).where(eq(payments.rsvpId, r.id));
  const open = all.filter((p) => p.status === "pending");
  const same = open.find((p) => p.amountCents === due);
  if (same) return { ok: true, url: same.url! };
  try {
    for (const p of open) await closeLink(p, now); // the amount changed, so the old link must not work
    const { outing: o } = (await loadOuting(db, r.outingId))!;
    const { payment_link: link } = await square("POST", "/v2/online-checkout/payment-links", {
      idempotency_key: `club-${r.id}-${due}-${all.length}`,
      quick_pay: { name: `Gear rental: ${o.title}`.slice(0, 200), price_money: { amount: due, currency: "USD" }, location_id: process.env.SQUARE_LOCATION_ID },
      checkout_options: { redirect_url: `${siteUrl()}/rsvp/${token}?paid=1`, allow_tipping: false, ask_for_shipping_address: false },
      pre_populated_data: { buyer_email: r.email },
      payment_note: `RSVP ${r.id}`,
    });
    if (!link?.order_id || !/^https:\/\//.test(link.url) && !process.env.SQUARE_API_URL) throw new Error("Square sent back an unexpected answer");
    await db.insert(payments).values({ rsvpId: r.id, method: "square", orderId: link.order_id, linkId: link.id, url: link.url, amountCents: due }).onConflictDoNothing();
    return { ok: true, url: link.url };
  } catch (e) {
    console.error("Couldn't start a payment:", e);
    return fail("We couldn't open the payment page. Nothing was charged. Try again in a few minutes.");
  }
}

/** For guests who paid the owner some other way. */
export const markPaidByHand = (rsvpId: number, now = new Date()) => withBookingLock(async (tx) => {
  const r = await loadRsvp(tx, { id: rsvpId });
  if (r?.status !== "awaiting_payment") return;
  await tx.insert(payments).values({ rsvpId, method: "manual", status: "paid", paidAt: now, amountCents: owedCents(r) - await paidCents(tx, rsvpId) });
  await settle(tx, rsvpId, now);
});
/** Only records it. The money itself goes back through Square. */
export const markRefunded = (rsvpId: number) => db.update(payments).set({ refundedAt: new Date() })
  .where(and(eq(payments.rsvpId, rsvpId), eq(payments.status, "paid"), isNull(payments.refundedAt)));

/** People who paid but no longer have a place. */
export async function refundsDue(tx: Tx = db) {
  const rows = await tx.selectDistinct({ id: payments.rsvpId }).from(payments).innerJoin(rsvps, eq(rsvps.id, payments.rsvpId))
    .where(and(eq(payments.status, "paid"), isNull(payments.refundedAt),
      or(inArray(rsvps.status, ["canceled", "expired"]), sql`exists (select 1 from outings where outings.id = ${rsvps.outingId} and outings.status = 'canceled')`)));
  return Promise.all(rows.map(async ({ id }) => {
    const r = (await loadRsvp(tx, { id }))!;
    return { id, outingId: r.outingId, name: r.name, email: r.email, cents: await paidCents(tx, id) };
  }));
}
