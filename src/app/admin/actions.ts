"use server";
import { and, eq, isNull, ne, notLike } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { db } from "@/db";
import { attendees, emails, outings, rentalItems } from "@/db/schema";
import { endSession, redeemLogin, requestLogin, requireAdmin, setSessionCookie } from "@/lib/auth";
import { cancelRsvp, refreshWaitlist } from "@/lib/booking";
import { flushEmails } from "@/lib/mailer";
import { sendNotice } from "@/lib/notices";
import { markPaidByHand, markRefunded, syncPayments } from "@/lib/payments";
import { cancelOuting, duplicateOuting, outingSchema, publishOuting, saveOuting, saveSpot, spotSchema } from "@/lib/outing-admin";
import { hitByVisitor, TOO_MANY } from "@/lib/rate-limit";
import { emailField } from "@/lib/rsvp-schema";
import { saveWaiver } from "@/lib/settings";

const problems = (e: z.ZodError) => ({ error: e.issues.map((i) => i.message).join(" ") });
const send = () => after(() => flushEmails(100));

export async function askLogin(data: FormData): Promise<ActionState> {
  if (data.get("club_nickname")) return { error: "Something went wrong. Reload and try again." };
  if (!(await hitByVisitor("login", 6, 15))) return { error: TOO_MANY };
  const email = emailField.safeParse(data.get("email") ?? "");
  if (!email.success) return problems(email.error);
  await requestLogin(email.data);
  send();
  return { ok: "If that address has admin access, a login link is on its way." };
}
export async function redeemLink(token: string): Promise<ActionState> {
  if (!(await hitByVisitor("login-use", 20, 15))) return { error: TOO_MANY };
  const session = await redeemLogin(token);
  if (!session) return { error: "This link has expired or was already used. Ask for a new one." };
  await setSessionCookie(session);
  redirect("/admin");
}
export async function logOut() {
  await endSession();
  redirect("/admin/login");
}

export async function submitOuting(id: string | null, data: FormData): Promise<ActionState> {
  await requireAdmin();
  const form = outingSchema.safeParse(Object.fromEntries(data));
  if (!form.success) return problems(form.error);
  const saved = await saveOuting(id, form.data);
  if (!saved.ok) return { error: saved.error, closed: saved.closed };
  send();
  revalidatePath("/admin", "layout");
  redirect(`/admin/outings/${saved.id}`);
}
export async function publish(id: string, data: FormData): Promise<ActionState> {
  await requireAdmin();
  const r = await publishOuting(id, data.get("confirmClosed") === "on");
  if (!r.ok) return { error: r.error, closed: r.closed };
  revalidatePath("/admin", "layout");
  return { ok: "Published. It's live." };
}
export async function callOff(id: string): Promise<ActionState> {
  await requireAdmin();
  await cancelOuting(id);
  revalidatePath("/admin", "layout");
}
export async function duplicate(id: string): Promise<ActionState> {
  await requireAdmin();
  const copy = await duplicateOuting(id);
  if (!copy) return { error: "That outing is gone." };
  redirect(`/admin/outings/${copy}/edit`);
}
export async function deleteDraft(id: string): Promise<ActionState> {
  await requireAdmin();
  await db.delete(outings).where(and(eq(outings.id, id), eq(outings.status, "draft")));
  redirect("/admin");
}
export async function notifyGuests(id: string, version: number): Promise<ActionState> {
  await requireAdmin();
  const n = await sendNotice(id, version);
  send();
  revalidatePath("/admin", "layout");
  return { ok: `Emailing ${n} ${n === 1 ? "group" : "groups"}.` };
}
export async function skipNotice(id: string, version: number): Promise<ActionState> {
  await requireAdmin();
  await db.update(outings).set({ pendingNotice: null }).where(and(eq(outings.id, id), eq(outings.noticeVersion, version)));
  revalidatePath("/admin", "layout");
}
export async function checkIn(attendeeId: number, here: boolean): Promise<ActionState> {
  await requireAdmin();
  await db.update(attendees).set({ checkedInAt: here ? new Date() : null })
    .where(here ? and(eq(attendees.id, attendeeId), isNull(attendees.checkedInAt)) : eq(attendees.id, attendeeId));
  revalidatePath("/admin", "layout");
}
export async function paidByHand(rsvpId: number): Promise<ActionState> {
  await requireAdmin();
  await syncPayments({ rsvpId }); // they may have paid through Square after all
  await markPaidByHand(rsvpId);
  send();
  revalidatePath("/admin", "layout");
}
export async function refunded(rsvpId: number): Promise<ActionState> {
  await requireAdmin();
  await markRefunded(rsvpId);
  revalidatePath("/admin", "layout");
}
export async function removeRsvp(id: number): Promise<ActionState> {
  await requireAdmin();
  const r = await cancelRsvp({ id });
  send();
  revalidatePath("/admin", "layout");
  if (!r.ok) return { error: r.error };
}

export async function submitSpot(id: number | null, data: FormData): Promise<ActionState> {
  await requireAdmin();
  const form = spotSchema.safeParse(Object.fromEntries(data));
  if (!form.success) return problems(form.error);
  const saved = await saveSpot(id, form.data);
  if (!saved.ok) return { error: saved.error };
  revalidatePath("/admin", "layout");
  redirect("/admin/spots");
}

const gearSchema = z.object({
  name: z.string().trim().min(1, "Name the item.").max(100),
  description: z.string().trim().max(500).default(""),
  price: z.string().trim().regex(/^(\$?\d{1,4}(\.\d{1,2})?)?$/, "Write the price like 15 or 15.50."),
  quantity: z.coerce.number().int().min(0).max(999),
  active: z.string().optional().transform((v) => v === "on"),
  buyMore: z.string().optional().transform((v) => v === "on"),
}).refine((v) => !v.active || v.price !== "", "Set a price before offering this to guests.");

export async function submitGear(id: number | null, data: FormData): Promise<ActionState> {
  await requireAdmin();
  const form = gearSchema.safeParse(Object.fromEntries(data));
  if (!form.success) return problems(form.error);
  const { price, ...rest } = form.data;
  const values = { ...rest, priceCents: price ? Math.round(Number(price.replace("$", "")) * 100) : null };
  if (id) await db.update(rentalItems).set(values).where(eq(rentalItems.id, id));
  else await db.insert(rentalItems).values(values);
  for (const o of await db.select({ id: outings.id }).from(outings).where(eq(outings.waitlistEnabled, true))) await refreshWaitlist(o.id);
  send();
  revalidatePath("/admin", "layout");
  return { ok: "Saved." };
}

export async function submitWaiver(data: FormData): Promise<ActionState> {
  await requireAdmin();
  const text = z.string().trim().max(50_000).safeParse(data.get("text"));
  if (!text.success) return problems(text.error);
  await saveWaiver(text.data);
  revalidatePath("/", "layout");
  return { ok: text.data ? "Saved. Anyone who signs from now on signs this version." : "Removed. Nobody is asked to sign a waiver." };
}
export async function retryEmails(): Promise<ActionState> {
  await requireAdmin();
  await db.update(emails).set({ status: "pending", attempts: 0, createdAt: new Date() })
    .where(and(eq(emails.status, "failed"), ne(emails.html, ""), notLike(emails.dedupeKey, "login:%")));
  send();
  return { ok: "Trying again." };
}
