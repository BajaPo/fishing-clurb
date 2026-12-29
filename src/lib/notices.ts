import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { db } from "@/db";
import { emails, loginTokens, outings, rateLimits, sessions } from "@/db/schema";
import { ACTIVE, alertStock, loadOuting, loadRsvps, processWaitlist, withBookingLock } from "./booking";
import { licenseInfo } from "./labels";
import { queueEmail } from "./mailer";
import { syncPayments } from "./payments";
import * as mail from "./templates";
import { buyDay, etDay } from "./time";

const DAY = 86_400_000;

export const noticeRecipients = async (outingId: string) =>
  (await loadRsvps(db, { outingId })).filter((r) => ACTIVE.includes(r.status));

/** Tells everyone who RSVP'd about a change or cancellation. A second tap sends nothing new. */
export async function sendNotice(outingId: string, version: number) {
  return db.transaction(async (tx) => {
    const found = await loadOuting(tx, outingId);
    if (!found || !found.outing.pendingNotice || found.outing.noticeVersion !== version) return 0;
    const { outing: o, spot: s } = found;
    let sent = 0;
    for (const r of (await loadRsvps(tx, { outingId })).filter((r) => ACTIVE.includes(r.status)))
      if (await queueEmail(tx, `notice:${o.id}:${version}:${r.id}`, mail.noticeEmail(o, s, r))) sent++;
    await tx.update(outings).set({ pendingNotice: null })
      .where(and(eq(outings.id, o.id), eq(outings.noticeVersion, version)));
    return sent;
  });
}

/** The once-a-day job: reminders, lapsed offers, finished outings and tidying up. */
export async function runDaily(now = new Date()) {
  await syncPayments({}, now); // before anyone loses a spot for not paying
  const upcoming = await db.select({ id: outings.id }).from(outings)
    .where(and(inArray(outings.status, ["scheduled", "changed"]), gt(outings.startsAt, now)));
  for (const { id } of upcoming) {
    await withBookingLock(async (tx) => {
      const { outing: o, spot: s } = (await loadOuting(tx, id))!;
      await processWaitlist(tx, o, now);
      const away = o.startsAt.getTime() - now.getTime();
      if (now.getTime() >= buyDay(o.startsAt).getTime() - DAY) await alertStock(tx, o, now, true); // last nudge if still short
      for (const r of (await loadRsvps(tx, { outingId: id })).filter((r) => r.status === "awaiting_payment"))
        if (r.paymentDue && r.paymentDue.getTime() - now.getTime() <= 2 * DAY && now.getTime() - r.createdAt.getTime() > DAY / 2)
          await queueEmail(tx, `pay-reminder:${r.id}:${r.paymentDue.getTime()}`, mail.payEmail(o, s, r, r.paymentDue, true));
      if (away > 7 * DAY) return;
      const day = etDay(o.startsAt); // a new date gets its own reminders
      for (const r of (await loadRsvps(tx, { outingId: id })).filter((r) => r.status === "confirmed")) {
        if (away <= 2 * DAY) await queueEmail(tx, `reminder:${r.id}:${day}`, mail.reminderEmail(o, s, r));
        else if (licenseInfo({ ...s, ...o }).required && r.people.some((p) => p.license === "no" || p.license === "unsure"))
          await queueEmail(tx, `license:${r.id}:${day}`, mail.licenseReminderEmail(o, s, r));
      }
    });
  }
  await db.update(outings).set({ status: "completed" })
    .where(and(inArray(outings.status, ["scheduled", "changed"]), lt(outings.endsAt, now)));
  await db.delete(rateLimits).where(lt(rateLimits.resetsAt, now));
  await db.delete(loginTokens).where(lt(loginTokens.expiresAt, now));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.update(emails).set({ html: "", text: "" }) // don't keep old message contents
    .where(and(inArray(emails.status, ["sent", "failed"]), lt(emails.createdAt, new Date(now.getTime() - 90 * DAY))));
}
