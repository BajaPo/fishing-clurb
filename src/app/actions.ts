"use server";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { db } from "@/db";
import { outings, TOPICS } from "@/db/schema";
import { acceptOffer, cancelRsvp, createRsvp, updateRsvp } from "@/lib/booking";
import { flushEmails } from "@/lib/mailer";
import { getPublicOuting, inviteCookie } from "@/lib/public-outings";
import { hit, hitByVisitor, TOO_MANY } from "@/lib/rate-limit";
import { emailField, rsvpSchema } from "@/lib/rsvp-schema";
import { startPayment } from "@/lib/payments";
import { signSchema, signWaiver } from "@/lib/waiver";
import * as list from "@/lib/subscribe";
import { hash, normalizeCode } from "@/lib/tokens";

const firstError = (e: z.ZodError) => ({ error: e.issues[0]?.message ?? "Check the form and try again." });
const isBot = (data: FormData) => Boolean(data.get("club_nickname"));
const BOT = { error: "Something went wrong. Reload the page and try again." };
const topicsFrom = (data: FormData) => z.array(z.enum(TOPICS)).min(1, "Pick at least one thing to hear about.").safeParse(data.getAll("topics"));

export async function joinList(data: FormData): Promise<ActionState> {
  if (isBot(data)) return BOT;
  if (!(await hitByVisitor("join", 8, 60))) return { error: TOO_MANY };
  const email = emailField.safeParse(data.get("email") ?? "");
  if (!email.success) return firstError(email.error);
  const topics = topicsFrom(data);
  if (!topics.success) return firstError(topics.error);
  if (!(await hit(`join-email:${hash(email.data)}`, 4, 60 * 24))) return { error: TOO_MANY };
  await list.requestSubscription(email.data, topics.data);
  after(() => flushEmails());
  return { ok: "Almost there! Check your email and tap the link to confirm." };
}
export async function confirmList(token: string): Promise<ActionState> {
  await list.confirmSubscription(token);
  redirect(`/list/${token}?welcome=1`);
}
export async function saveTopics(token: string, data: FormData): Promise<ActionState> {
  const topics = topicsFrom(data);
  if (!topics.success) return firstError(topics.error);
  await list.setTopics(token, topics.data);
  return { ok: "Saved." };
}
export async function leaveList(token: string): Promise<ActionState> {
  await list.unsubscribe(token);
  redirect(`/list/${token}`);
}

export async function enterCode(outingId: string, data: FormData): Promise<ActionState> {
  if (!(await hitByVisitor("code", 10, 15))) return { error: TOO_MANY };
  if (!(await hit(`code-outing:${outingId}`, 200, 60))) return { error: TOO_MANY };
  const code = normalizeCode(String(data.get("code") ?? ""));
  const [o] = await db.select().from(outings).where(eq(outings.id, outingId));
  if (!o || o.audience !== "private" || o.status === "draft" || !code || normalizeCode(o.inviteCode) !== code)
    return { error: "That code didn't work. Check it and try again." };
  (await cookies()).set(inviteCookie(o.id), code, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 120,
  });
  redirect(`/outings/${o.id}`);
}

type RsvpReply = { error: string } | { token: string } | { existing: true };

export async function submitRsvp(outingId: string, raw: unknown, trap: string): Promise<RsvpReply> {
  if (trap) return BOT;
  if (!(await hitByVisitor("rsvp", 10, 60))) return { error: TOO_MANY };
  const input = rsvpSchema.safeParse(raw);
  if (!input.success) return firstError(input.error);
  const seen = await getPublicOuting(outingId); // a private outing needs its invite code here too
  if (!seen || seen.locked) return { error: "RSVPs are closed for this outing." };
  const result = await createRsvp(outingId, input.data);
  if (!result.ok) return { error: result.error };
  if (input.data.joinList) await list.requestSubscription(input.data.email, ["new_outings", "polls"]);
  after(() => flushEmails());
  return result.token ? { token: result.token } : { existing: true };
}
export async function editRsvp(token: string, raw: unknown): Promise<{ error: string } | { token: string }> {
  if (!(await hitByVisitor("rsvp-edit", 40, 60))) return { error: TOO_MANY };
  const input = rsvpSchema.omit({ email: true }).safeParse(raw);
  if (!input.success) return firstError(input.error);
  const result = await updateRsvp(token, input.data);
  after(() => flushEmails());
  return result.ok ? { token } : { error: result.error };
}
export async function cancelMyRsvp(token: string): Promise<ActionState> {
  const result = await cancelRsvp({ token });
  after(() => flushEmails());
  if (!result.ok) return { error: result.error };
  redirect(`/rsvp/${token}`);
}
export async function payNow(token: string): Promise<ActionState> {
  if (!(await hitByVisitor("pay", 20, 60))) return { error: TOO_MANY };
  const result = await startPayment(token);
  after(() => flushEmails());
  if (!result.ok) return { error: result.error };
  redirect(result.url);
}
export async function sign(token: string, data: FormData): Promise<ActionState> {
  if (isBot(data)) return BOT;
  if (!(await hitByVisitor("sign", 30, 60))) return { error: TOO_MANY };
  const input = signSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return firstError(input.error);
  const result = await signWaiver(token, input.data);
  if (!result.ok) return { error: result.error };
  after(() => flushEmails());
  redirect(`/sign/${token}`);
}
export async function claimOffer(token: string): Promise<ActionState> {
  const result = await acceptOffer(token);
  after(() => flushEmails());
  if (!result.ok) return { error: result.error };
  redirect(`/rsvp/${token}`);
}
