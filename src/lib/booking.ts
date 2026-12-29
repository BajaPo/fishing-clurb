import { and, asc, eq, gt, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import {
  attendeeRentals, attendees, outings, rentalItems, rsvps, spots,
  type Outing, type RentalItem, type Rsvp, type Spot,
} from "@/db/schema";
import { licenseInfo } from "./labels";
import { queueEmail } from "./mailer";
import { cleanPerson, type PersonInput, type RsvpInput } from "./rsvp-schema";
import * as mail from "./templates";
import { adminEmails } from "./env";
import { buyDay, dayBounds, etDay } from "./time";
import { newToken } from "./tokens";

const HOUR = 3_600_000;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

/** Runs one booking change at a time, so two people can't take the last spot or rod. */
export const withBookingLock = <T>(fn: (tx: Tx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7202)`);
    return fn(tx);
  });

export const isOpen = (o: Outing, now = new Date()) =>
  (o.status === "scheduled" || o.status === "changed") && o.startsAt > now;

/** RSVPs that are using up room: confirmed ones, plus offers still inside their window. */
const holding = (now: Date) =>
  or(eq(rsvps.status, "confirmed"), and(eq(rsvps.status, "offered"), gt(rsvps.offerExpiresAt, now)));

export async function getUsage(tx: Tx, outingId: string, now = new Date(), exceptRsvp = -1) {
  const [row] = await tx.select({
    fishing: sql<number>`count(*) filter (where ${attendees.activity} = 'fish')::int`,
    total: sql<number>`count(*)::int`,
  }).from(attendees).innerJoin(rsvps, eq(rsvps.id, attendees.rsvpId))
    .where(and(eq(rsvps.outingId, outingId), ne(rsvps.id, exceptRsvp), holding(now)));
  return row!;
}

export type GearLeft = Pick<RentalItem, "id" | "name" | "description" | "quantity"> & {
  priceCents: number; left: number;
  /** Out of stock is fine right now: there's still time to buy more. */
  canOrder: boolean;
};

/** Gear is shared by every outing on the same calendar day. `left` goes negative when overbooked. */
export async function getGear(tx: Tx, outing: Pick<Outing, "startsAt">, now = new Date(), exceptRsvp = -1, only: "holding" | "confirmed" = "holding"): Promise<GearLeft[]> {
  const { from, to } = dayBounds(outing.startsAt);
  const used = await tx.select({ itemId: attendeeRentals.itemId, n: sql<number>`count(*)::int` })
    .from(attendeeRentals)
    .innerJoin(attendees, eq(attendees.id, attendeeRentals.attendeeId))
    .innerJoin(rsvps, eq(rsvps.id, attendees.rsvpId))
    .innerJoin(outings, eq(outings.id, rsvps.outingId))
    .where(and(
      ne(rsvps.id, exceptRsvp), only === "confirmed" ? eq(rsvps.status, "confirmed") : holding(now), ne(outings.status, "canceled"),
      sql`${outings.startsAt} between ${from} and ${to}`,
    ))
    .groupBy(attendeeRentals.itemId);
  const items = await tx.select().from(rentalItems)
    .where(and(eq(rentalItems.active, true), isNotNull(rentalItems.priceCents))).orderBy(asc(rentalItems.id));
  return items.map((i) => ({
    id: i.id, name: i.name, description: i.description, priceCents: i.priceCents!,
    quantity: i.quantity, left: i.quantity - (used.find((u) => u.itemId === i.id)?.n ?? 0),
    canOrder: i.buyMore && now < buyDay(outing.startsAt),
  }));
}

/** Tells the owner when gear runs out or more must be bought. Counts confirmed guests only. */
export async function alertStock(tx: Tx, o: Outing, now = new Date(), reminder = false) {
  for (const g of await getGear(tx, o, now, -1, "confirmed")) {
    if (g.left > 0 || (reminder && g.left === 0) || g.quantity - g.left === 0) continue;
    const key = `${reminder ? "stock-reminder" : "stock"}:${etDay(o.startsAt)}:${g.id}:${g.quantity}:${-g.left}`;
    for (const to of adminEmails()) await queueEmail(tx, `${key}:${to}`, mail.stockEmail(to, o, g, now));
  }
}

export async function loadOuting(tx: Tx, id: string): Promise<{ outing: Outing; spot: Spot } | null> {
  const [row] = await tx.select({ outing: outings, spot: spots }).from(outings)
    .innerJoin(spots, eq(spots.id, outings.spotId)).where(eq(outings.id, id));
  return row ?? null;
}

export type FullPerson = typeof attendees.$inferSelect & { rentals: { itemId: number; name: string; priceCents: number }[] };
export type FullRsvp = Rsvp & { people: FullPerson[] };

export async function loadRsvps(tx: Tx, where: { outingId: string } | { token: string } | { id: number }): Promise<FullRsvp[]> {
  const cond = "outingId" in where ? eq(rsvps.outingId, where.outingId)
    : "token" in where ? eq(rsvps.token, where.token) : eq(rsvps.id, where.id);
  const list = await tx.select().from(rsvps).where(cond).orderBy(asc(rsvps.createdAt), asc(rsvps.id));
  if (!list.length) return [];
  const people = await tx.select().from(attendees)
    .where(inArray(attendees.rsvpId, list.map((r) => r.id))).orderBy(asc(attendees.position));
  const rentals = people.length
    ? await tx.select({ attendeeId: attendeeRentals.attendeeId, itemId: attendeeRentals.itemId, priceCents: attendeeRentals.priceCents, name: rentalItems.name })
      .from(attendeeRentals).innerJoin(rentalItems, eq(rentalItems.id, attendeeRentals.itemId))
      .where(inArray(attendeeRentals.attendeeId, people.map((p) => p.id)))
    : [];
  return list.map((r) => ({
    ...r,
    people: people.filter((p) => p.rsvpId === r.id).map((p) => ({ ...p, rentals: rentals.filter((x) => x.attendeeId === p.id) })),
  }));
}
export const loadRsvp = async (tx: Tx, where: { token: string } | { id: number }) => (await loadRsvps(tx, where))[0] ?? null;

type Need = { activity: string; rentals: number[] }[];
/**
 * null when the party fits, otherwise what is in the way. `had` is what the party already
 * holds: keeping it is always fine, even if limits or stock have dropped since.
 */
async function whyNot(tx: Tx, o: Outing, need: Need, now: Date, exceptRsvp = -1, had: Need = []): Promise<{ kind: "room" | "gear"; error: string } | null> {
  const used = await getUsage(tx, o.id, now, exceptRsvp);
  const fishing = need.filter((p) => p.activity === "fish").length;
  const fishLeft = Math.max(0, o.fishCapacity - used.fishing), totalLeft = Math.max(0, o.totalCapacity - used.total);
  if (need.length > totalLeft && need.length > had.length) return { kind: "room", error: `There are ${totalLeft} spots left, and your group needs ${need.length}.` };
  if (fishing > fishLeft && fishing > had.filter((p) => p.activity === "fish").length) return { kind: "room", error: `There are ${fishLeft} fishing spots left, and your group needs ${fishing}. There's still room to come and socialize.` };
  const wanted = need.flatMap((p) => p.rentals);
  if (wanted.length) {
    const gear = await getGear(tx, o, now, exceptRsvp);
    for (const id of new Set(wanted)) {
      const item = gear.find((g) => g.id === id);
      const n = wanted.filter((w) => w === id).length;
      if (!item) return { kind: "gear", error: "One of the rental items is no longer available. Choose again." };
      const kept = had.flatMap((p) => p.rentals).filter((w) => w === id).length;
      if (n > item.left && n > kept && !item.canOrder) return { kind: "gear", error: `${item.name}: ${Math.max(0, item.left)} left, and your group asked for ${n}.` };
    }
  }
  return null;
}

/** Drops lapsed offers, then offers open room to the first waiting party that fits. */
export async function processWaitlist(tx: Tx, o: Outing, now = new Date()) {
  if (!isOpen(o, now)) return;
  await tx.update(rsvps).set({ status: "expired" })
    .where(and(eq(rsvps.outingId, o.id), eq(rsvps.status, "offered"), sql`${rsvps.offerExpiresAt} <= ${now}`));
  const waiting = (await loadRsvps(tx, { outingId: o.id })).filter((r) => r.status === "waitlisted");
  for (const r of waiting) {
    const need = r.people.map((p) => ({ activity: p.activity, rentals: p.rentals.map((x) => x.itemId) }));
    if (await whyNot(tx, o, need, now)) continue;
    const soon = o.startsAt.getTime() - now.getTime() < 48 * HOUR;
    // If their gear still has to be bought, they must claim it while there's time to shop.
    const gear = await getGear(tx, o, now);
    const wanted = need.flatMap((p) => p.rentals);
    const mustBuy = gear.some((g) => wanted.filter((id) => id === g.id).length > g.left);
    const deadline = mustBuy ? buyDay(o.startsAt) : o.startsAt;
    const expires = new Date(Math.min(now.getTime() + (soon ? 3 : 24) * HOUR, deadline.getTime()));
    await tx.update(rsvps).set({ status: "offered", offerExpiresAt: expires }).where(eq(rsvps.id, r.id));
    await queueEmail(tx, `offer:${r.id}:${expires.getTime()}`, mail.offerEmail(o, r, expires));
  }
}

/** Checks for lapsed offers outside of a booking (page views, daily job, admin edits). */
export const refreshWaitlist = (outingId: string, now = new Date()) =>
  withBookingLock(async (tx) => {
    const found = await loadOuting(tx, outingId);
    if (found) await processWaitlist(tx, found.outing, now);
  });

function cleanPeople(people: PersonInput[], o: Outing, s: Spot) {
  const required = licenseInfo({ ...s, ...o }).required;
  const out: PersonInput[] = [];
  for (const p of people) {
    const c = cleanPerson(p, required);
    if ("error" in c) return c;
    out.push(c);
  }
  return out;
}

async function savePeople(tx: Tx, rsvpId: number, people: PersonInput[], priceOf: (itemId: number) => number) {
  await tx.delete(attendees).where(eq(attendees.rsvpId, rsvpId));
  const rows = await tx.insert(attendees).values(people.map((p, position) => ({
    rsvpId, position, name: p.name, activity: p.activity, is16Plus: p.is16Plus,
    license: p.license, gear: p.gear, wantsHelp: p.wantsHelp,
  }))).returning();
  const rentals = rows.flatMap((row) =>
    people[row.position]!.rentals.map((itemId) => ({ attendeeId: row.id, itemId, priceCents: priceOf(itemId) })));
  if (rentals.length) await tx.insert(attendeeRentals).values(rentals);
}

export type WaiverState = { version: number } | null;

export async function createRsvp(outingId: string, input: RsvpInput, waiver: WaiverState, now = new Date()): Promise<Result<{ token?: string; existing?: boolean }>> {
  return withBookingLock(async (tx) => {
    const found = await loadOuting(tx, outingId);
    if (!found || !isOpen(found.outing, now)) return fail("RSVPs are closed for this outing.");
    const { outing: o, spot: s } = found;
    if (waiver && !input.waiver) return fail("You need to agree to the waiver to come along.");
    const people = cleanPeople(input.people, o, s);
    if ("error" in people) return fail(people.error);

    await processWaitlist(tx, o, now);

    const [dupe] = await tx.select().from(rsvps).where(and(
      eq(rsvps.outingId, o.id), eq(rsvps.email, input.email), inArray(rsvps.status, ["confirmed", "waitlisted", "offered"])));
    if (dupe) {
      const full = (await loadRsvp(tx, { id: dupe.id }))!;
      await queueEmail(tx, `resend:${dupe.id}:${Math.floor(now.getTime() / HOUR)}`, mail.resendLinkEmail(o, full));
      return { ok: true as const, existing: true };
    }

    const problem = await whyNot(tx, o, people, now);
    if (problem && !(problem.kind === "room" && o.waitlistEnabled)) return fail(problem.error);
    if (people.length > o.totalCapacity || people.filter((p) => p.activity === "fish").length > o.fishCapacity)
      return fail("Your group is bigger than this outing can take.");
    const gear = await getGear(tx, o, now);
    if (people.some((p) => p.rentals.some((id) => !gear.some((g) => g.id === id))))
      return fail("One of the rental items is no longer available. Choose again.");

    const [row] = await tx.insert(rsvps).values({
      outingId: o.id, token: newToken(), name: people[0]!.name, email: input.email, phone: input.phone, notes: input.notes,
      status: problem ? "waitlisted" : "confirmed",
      waiverVersion: waiver?.version ?? null, waiverAcceptedAt: waiver ? now : null, createdAt: now,
    }).returning();
    await savePeople(tx, row!.id, people, (id) => gear.find((g) => g.id === id)!.priceCents);
    const full = (await loadRsvp(tx, { id: row!.id }))!;
    if (!problem) await alertStock(tx, o, now);
    await queueEmail(tx, `rsvp:${row!.id}`, problem ? mail.waitlistedEmail(o, full) : mail.confirmedEmail(o, s, full));
    return { ok: true as const, token: row!.token };
  });
}

const ACTIVE = ["confirmed", "waitlisted", "offered"];

export async function updateRsvp(token: string, input: Omit<RsvpInput, "email">, waiver: WaiverState, now = new Date()): Promise<Result> {
  return withBookingLock(async (tx) => {
    const r = await loadRsvp(tx, { token });
    const found = r && await loadOuting(tx, r.outingId);
    if (!r || !found) return fail("We couldn't find that RSVP.");
    const { outing: o, spot: s } = found;
    if (!isOpen(o, now)) return fail("This outing can't be changed any more.");
    await processWaitlist(tx, o, now);
    const status = (await loadRsvp(tx, { token }))!.status;
    if (!ACTIVE.includes(status)) return fail("This RSVP isn't active any more. You can RSVP again from the outing page.");
    const needsWaiver = waiver && r.waiverVersion !== waiver.version;
    if (needsWaiver && !input.waiver) return fail("You need to agree to the waiver to come along.");
    const people = cleanPeople(input.people, o, s);
    if ("error" in people) return fail(people.error);

    const gear = await getGear(tx, o, now, r.id);
    if (people.some((p) => p.rentals.some((id) => !gear.some((g) => g.id === id))))
      return fail("One of the rental items is no longer available. Choose again.");
    if (status !== "waitlisted") {
      const problem = await whyNot(tx, o, people, now, r.id,
        r.people.map((p) => ({ activity: p.activity, rentals: p.rentals.map((x) => x.itemId) })));
      if (problem) return fail(problem.error);
    }
    const booked = new Map(r.people.flatMap((p) => p.rentals.map((x) => [x.itemId, x.priceCents] as const)));
    await tx.update(rsvps).set({
      name: people[0]!.name, phone: input.phone, notes: input.notes,
      ...(needsWaiver ? { waiverVersion: waiver.version, waiverAcceptedAt: now } : {}),
    }).where(eq(rsvps.id, r.id));
    await savePeople(tx, r.id, people, (id) => booked.get(id) ?? gear.find((g) => g.id === id)!.priceCents);
    if (status === "confirmed") await alertStock(tx, o, now);
    await processWaitlist(tx, o, now); // a smaller party may have freed room
    return { ok: true as const };
  });
}

export async function cancelRsvp(where: { token: string } | { id: number }, now = new Date()): Promise<Result> {
  return withBookingLock(async (tx) => {
    const r = await loadRsvp(tx, where);
    const found = r && await loadOuting(tx, r.outingId);
    if (!r || !found) return fail("We couldn't find that RSVP.");
    if (!ACTIVE.includes(r.status)) return { ok: true as const };
    await tx.update(rsvps).set({ status: "canceled", offerExpiresAt: null }).where(eq(rsvps.id, r.id));
    await queueEmail(tx, `rsvp-canceled:${r.id}`, mail.rsvpCanceledEmail(found.outing, r));
    await processWaitlist(tx, found.outing, now);
    return { ok: true as const };
  });
}

export async function acceptOffer(token: string, now = new Date()): Promise<Result> {
  return withBookingLock(async (tx) => {
    const r = await loadRsvp(tx, { token });
    const found = r && await loadOuting(tx, r.outingId);
    if (!r || !found) return fail("We couldn't find that RSVP.");
    if (r.status === "confirmed") return { ok: true as const };
    if (!isOpen(found.outing, now)) return fail("This outing can't be changed any more.");
    if (r.status !== "offered" || !r.offerExpiresAt || r.offerExpiresAt <= now)
      return fail("This offer has run out. You can RSVP again to rejoin the waitlist.");
    await tx.update(rsvps).set({ status: "confirmed", offerExpiresAt: null }).where(eq(rsvps.id, r.id));
    await alertStock(tx, found.outing, now);
    await queueEmail(tx, `rsvp-claimed:${r.id}`, mail.confirmedEmail(found.outing, found.spot, r));
    return { ok: true as const };
  });
}
