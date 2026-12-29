import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { AUDIENCES, LICENSE_MODES, outings, rsvps, SEATING, spots, WATER_TYPES, type Outing, type Spot } from "@/db/schema";
import { loadOuting, processWaitlist, withBookingLock } from "./booking";
import { flagRefund } from "./payments";
import { closedReasons, overrideKey } from "./season";
import { etToDate, gearDeadline } from "./time";
import { newId, newInviteCode, normalizeCode } from "./tokens";

const text = (max = 2000) => z.string().trim().max(max).default("");
const checkbox = z.string().optional().transform((v) => v === "on");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time.");

export const outingSchema = z.object({
  title: z.string().trim().min(1, "Give the outing a title.").max(120),
  day: z.iso.date("Pick a date."),
  start: clock, end: clock,
  spotId: z.coerce.number().int().positive("Pick a spot."),
  audience: z.enum(AUDIENCES),
  groupName: text(120),
  inviteCode: text(40),
  hidden: checkbox,
  fishCapacity: z.coerce.number().int().min(0).max(500),
  totalCapacity: z.coerce.number().int().min(1, "Set how many people can come.").max(1000),
  waitlistEnabled: checkbox,
  targetSpecies: text(300), troutTarget: checkbox, whatToBring: text(), meetingNotes: text(), description: text(),
  licenseMode: z.enum(LICENSE_MODES),
  confirmClosed: checkbox,
}).superRefine((v, ctx) => {
  if (v.end <= v.start) ctx.addIssue({ code: "custom", message: "The end time must be after the start time." });
  if (v.audience !== "public" && !v.groupName) ctx.addIssue({ code: "custom", message: "Add the group's name." });
  if (v.fishCapacity > v.totalCapacity) ctx.addIssue({ code: "custom", message: "The fishing limit can't be higher than the total limit." });
});
export type OutingForm = z.infer<typeof outingSchema>;

const mmdd = z.string().trim().regex(/^((0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))?$/, "Write season dates as MM-DD, like 04-01.").default("");
const hours = z.string().trim().toLowerCase().regex(/^(sunrise|sunset|([01]\d|2[0-3]):[0-5]\d)?$/, "Write hours as sunrise, sunset, or 24-hour time like 08:00.").default("");
const url = z.string().trim().max(500).refine((u) => !u || /^https?:\/\//.test(u), "Links must start with https://").default("");
export const spotSchema = z.object({
  name: z.string().trim().min(1, "Name the spot.").max(120), address: z.string().trim().min(1, "Add the address.").max(300),
  county: text(80), mapUrl: url, waterType: z.enum(WATER_TYPES), seating: z.enum(SEATING), seatingNotes: text(300),
  parkingNotes: text(), accessNotes: text(), seasonStart: mmdd, seasonEnd: mmdd, opensAt: hours, closesAt: hours,
  rules: text(4000), rulesUrl: url, adminNotes: text(4000), published: checkbox,
}).superRefine((v, ctx) => {
  if (Boolean(v.seasonStart) !== Boolean(v.seasonEnd)) ctx.addIssue({ code: "custom", message: "Fill in both season dates, or neither." });
});

type Saved = { ok: true; id: string } | { ok: false; error: string; closed?: string[] };
const isLive = (o: Outing) => o.status === "scheduled" || o.status === "changed";

/** Everything that stops an outing from going live, in plain words. */
export function publishBlockers(o: Outing, s: Spot, now = new Date()) {
  const blockers: string[] = [];
  if (o.startsAt <= now) blockers.push("The start time has already passed.");
  if (/to confirm/i.test(o.title)) blockers.push("The title still says \"to confirm\". Check the date and time, then change the title.");
  if (!s.published) blockers.push(`${s.name} still needs review. Check its details and rules, then mark it as checked.`);
  if (o.audience === "private" && !o.inviteCode) blockers.push("Private outings need an invite code.");
  const closed = o.closedOverrideFor === overrideKey(o) ? [] : closedReasons(s, o.startsAt, o.endsAt);
  return { blockers, closed };
}

export async function saveOuting(id: string | null, f: OutingForm): Promise<Saved> {
  const values = {
    title: f.title, description: f.description, startsAt: etToDate(f.day, f.start), endsAt: etToDate(f.day, f.end),
    spotId: f.spotId, audience: f.audience, groupName: f.audience === "public" ? "" : f.groupName,
    inviteCode: f.audience === "private" ? normalizeCode(f.inviteCode) || newInviteCode() : "",
    hidden: f.audience === "private" && f.hidden, fishCapacity: f.fishCapacity, totalCapacity: f.totalCapacity,
    waitlistEnabled: f.waitlistEnabled, targetSpecies: f.targetSpecies, troutTarget: f.troutTarget,
    whatToBring: f.whatToBring, meetingNotes: f.meetingNotes, licenseMode: f.licenseMode,
  };
  return withBookingLock(async (tx) => {
    const [spot] = await tx.select().from(spots).where(eq(spots.id, f.spotId));
    if (!spot) return { ok: false, error: "Pick a spot." };
    if (f.audience === "private" && normalizeCode(f.inviteCode) && normalizeCode(f.inviteCode).length < 6)
      return { ok: false, error: "Make the invite code at least 6 characters, or leave it blank for a random one." };
    const override = f.confirmClosed ? { closedOverrideFor: overrideKey(values) } : {};

    if (!id) {
      const [row] = await tx.insert(outings).values({ id: newId(), ...values, ...override }).returning();
      return { ok: true, id: row!.id };
    }
    const found = await loadOuting(tx, id);
    if (!found) return { ok: false, error: "That outing is gone." };
    const old = found.outing;
    if (old.status === "canceled" || old.status === "completed")
      return { ok: false, error: "This outing is finished. Duplicate it to make a new one." };
    let extra: Partial<Outing> = {};
    if (isLive(old)) {
      const moved = old.startsAt.getTime() !== values.startsAt.getTime() || old.endsAt.getTime() !== values.endsAt.getTime()
        || old.spotId !== values.spotId || old.meetingNotes !== values.meetingNotes;
      if (moved) {
        const { blockers, closed } = publishBlockers({ ...old, ...values, ...override }, spot);
        if (blockers.length) return { ok: false, error: blockers.join(" ") };
        if (closed.length) return { ok: false, error: "This spot is closed then.", closed };
        extra = { status: "changed", pendingNotice: "changed", noticeVersion: old.noticeVersion + 1 };
      }
    }
    const [row] = await tx.update(outings).set({ ...values, ...override, ...extra }).where(eq(outings.id, id)).returning();
    if (old.startsAt.getTime() !== values.startsAt.getTime()) { // a new date means a new deadline, with a day to act on it
      const due = Math.min(Math.max(gearDeadline(values.startsAt).getTime(), Date.now() + 86_400_000), values.startsAt.getTime());
      await tx.update(rsvps).set({ paymentDue: new Date(due) }).where(and(eq(rsvps.outingId, id), eq(rsvps.status, "awaiting_payment")));
    }
    await processWaitlist(tx, row!); // a higher limit may let people in
    return { ok: true, id };
  });
}

export async function publishOuting(id: string, confirmClosed = false): Promise<Saved> {
  return withBookingLock(async (tx) => {
    const found = await loadOuting(tx, id);
    if (!found || found.outing.status !== "draft") return { ok: false, error: "Only drafts can be published." };
    const key = overrideKey(found.outing);
    const o = confirmClosed ? { ...found.outing, closedOverrideFor: key } : found.outing;
    const { blockers, closed } = publishBlockers(o, found.spot);
    if (blockers.length) return { ok: false, error: blockers.join(" ") };
    if (closed.length) return { ok: false, error: "This spot is closed then.", closed };
    await tx.update(outings).set({ status: "scheduled", closedOverrideFor: o.closedOverrideFor }).where(eq(outings.id, id));
    return { ok: true, id };
  });
}

export async function cancelOuting(id: string) {
  await withBookingLock(async (tx) => {
    const found = await loadOuting(tx, id);
    if (!found || !isLive(found.outing)) return;
    await tx.update(outings).set({ status: "canceled", pendingNotice: "canceled", noticeVersion: found.outing.noticeVersion + 1 })
      .where(eq(outings.id, id));
    for (const r of await tx.select({ id: rsvps.id }).from(rsvps).where(and(eq(rsvps.outingId, id), eq(rsvps.status, "confirmed")))) await flagRefund(tx, r.id);
  });
}

export async function duplicateOuting(id: string) {
  const [o] = await db.select().from(outings).where(eq(outings.id, id));
  if (!o) return null;
  const copy = newId();
  await db.insert(outings).values({
    ...o, id: copy, title: o.title, status: "draft", closedOverrideFor: "", pendingNotice: null, noticeVersion: 0,
    inviteCode: o.audience === "private" ? newInviteCode() : "", createdAt: new Date(),
  });
  return copy;
}

export async function saveSpot(id: number | null, f: z.infer<typeof spotSchema>): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const verified = f.published ? { lastVerified: new Date().toISOString().slice(0, 10) } : {};
    if (!id) {
      const [row] = await tx.insert(spots).values({ ...f, ...verified }).returning();
      return { ok: true, id: row!.id };
    }
    const [old] = await tx.select().from(spots).where(eq(spots.id, id));
    if (!old) return { ok: false, error: "That spot is gone." };
    const using = (await tx.select().from(outings).where(eq(outings.spotId, id))).filter((o) => isLive(o) && o.endsAt > new Date());
    if (using.length && !f.published) return { ok: false, error: "A published outing uses this spot, so it has to stay checked." };
    await tx.update(spots).set({ ...f, ...verified }).where(eq(spots.id, id));
    if (old.address !== f.address || old.name !== f.name || old.parkingNotes !== f.parkingNotes)
      for (const o of using)
        await tx.update(outings).set({ status: "changed", pendingNotice: "changed", noticeVersion: o.noticeVersion + 1 }).where(eq(outings.id, o.id));
    return { ok: true, id };
  });
}
