import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import {
  attendeeRentals, attendees, outings, payments, rentalItems, rsvps, spots, waiverSignatures,
  type Outing, type RentalItem, type Rsvp, type Spot, type WaiverSignature,
} from "@/db/schema";
import { licenseInfo } from "./labels";
import { queueEmail } from "./mailer";
import { cleanPerson, type PersonInput, type RsvpInput } from "./rsvp-schema";
import * as mail from "./templates";
import { adminEmails, paymentsReady } from "./env";
import { getWaiver } from "./settings";
import { dayBounds, etDay, gearDeadline } from "./time";
import { newToken } from "./tokens";

const HOUR = 3_600_000;
/** Statuses that still count as having an RSVP. */
export const ACTIVE: Rsvp["status"][] = ["confirmed", "awaiting_payment", "waitlisted", "offered"];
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

/** Why nobody can rent right now, or null when they can. */
export function rentalsClosed(o: Pick<Outing, "startsAt">, now = new Date()) {
  if (!paymentsReady()) return "Gear rental isn't open yet.";
  return now < gearDeadline(o.startsAt) ? null : "Gear rental has closed for this outing.";
}

/** RSVPs that are using up room: confirmed, waiting to pay, or offered and still inside the window. */
const holding = (now: Date) =>
  or(inArray(rsvps.status, ["confirmed", "awaiting_payment"]), and(eq(rsvps.status, "offered"), gt(rsvps.offerExpiresAt, now)));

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
    canOrder: i.buyMore && now < gearDeadline(outing.startsAt),
  }));
}

/** Tells the owner when gear runs out or more must be bought. Counts only guests who have paid. */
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

export type FullPerson = typeof attendees.$inferSelect & { rentals: { itemId: number; name: string; priceCents: number }[]; signed: WaiverSignature | null };
export type FullRsvp = Rsvp & { people: FullPerson[]; waiverOn: boolean };

export const owedCents = (r: { people: { rentals: { priceCents: number }[] }[] }) =>
  r.people.flatMap((p) => p.rentals).reduce((n, x) => n + x.priceCents, 0);
export async function paidCents(tx: Tx, rsvpId: number) {
  const [row] = await tx.select({ n: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` }).from(payments)
    .where(and(eq(payments.rsvpId, rsvpId), eq(payments.status, "paid"), isNull(payments.refundedAt)));
  return row!.n;
}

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
  const signed = people.length
    ? await tx.select().from(waiverSignatures).where(inArray(waiverSignatures.attendeeId, people.map((p) => p.id))) : [];
  const waiverOn = Boolean(await getWaiver(tx));
  return list.map((r) => ({
    ...r, waiverOn,
    people: people.filter((p) => p.rsvpId === r.id).map((p) => ({ ...p, rentals: rentals.filter((x) => x.attendeeId === p.id), signed: signed.find((x) => x.attendeeId === p.id) ?? null })),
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
    const closed = rentalsClosed(o, now);
    for (const id of new Set(wanted)) {
      const item = gear.find((g) => g.id === id);
      const n = wanted.filter((w) => w === id).length;
      if (!item) return { kind: "gear", error: "One of the rental items is no longer available. Choose again." };
      const kept = had.flatMap((p) => p.rentals).filter((w) => w === id).length;
      if (closed && n > kept) return { kind: "gear", error: `${closed} You can still come with your own gear, or to socialize.` };
      if (n > item.left && n > kept && !item.canOrder) return { kind: "gear", error: `${item.name}: ${Math.max(0, item.left)} left, and your group asked for ${n}.` };
    }
  }
  return null;
}

/** Lets go of spots whose gear wasn't paid for in time. Waits until Square has been asked after the deadline. */
async function releaseUnpaid(tx: Tx, o: Outing, now: Date) {
  const late = await tx.select().from(rsvps)
    .where(and(eq(rsvps.outingId, o.id), eq(rsvps.status, "awaiting_payment"), lte(rsvps.paymentDue, now)));
  for (const r of late) {
    const open = await tx.select().from(payments).where(and(eq(payments.rsvpId, r.id), eq(payments.status, "pending")));
    if (open.some((p) => !p.checkedAt || p.checkedAt < r.paymentDue!)) continue;
    await tx.update(rsvps).set({ status: "expired" }).where(eq(rsvps.id, r.id));
    await queueEmail(tx, `unpaid:${r.id}`, mail.releasedEmail(o, (await loadRsvp(tx, { id: r.id }))!));
  }
}

/** Drops unpaid RSVPs and lapsed offers, then offers open room to the first waiting party that fits. */
export async function processWaitlist(tx: Tx, o: Outing, now = new Date()) {
  if (!isOpen(o, now)) return;
  await releaseUnpaid(tx, o, now);
  await tx.update(rsvps).set({ status: "expired" })
    .where(and(eq(rsvps.outingId, o.id), eq(rsvps.status, "offered"), sql`${rsvps.offerExpiresAt} <= ${now}`));
  const waiting = (await loadRsvps(tx, { outingId: o.id })).filter((r) => r.status === "waitlisted");
  for (const r of waiting) {
    const need = r.people.map((p) => ({ activity: p.activity, rentals: p.rentals.map((x) => x.itemId) }));
    if (await whyNot(tx, o, need, now)) continue;
    const soon = o.startsAt.getTime() - now.getTime() < 48 * HOUR;
    // Renters have to claim while they can still pay.
    const deadline = need.some((p) => p.rentals.length) ? gearDeadline(o.startsAt) : o.startsAt;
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

/** Keeps each person's row when their name and age group match, so a signed waiver stays with them. */
async function savePeople(tx: Tx, rsvpId: number, people: PersonInput[], priceOf: (itemId: number) => number) {
  const old = await tx.select().from(attendees).where(eq(attendees.rsvpId, rsvpId)).orderBy(asc(attendees.position));
  const rows: (typeof attendees.$inferSelect)[] = [];
  for (const [position, p] of people.entries()) {
    const values = {
      rsvpId, position, name: p.name, activity: p.activity, is16Plus: p.age !== "child", isAdult: p.age === "adult",
      license: p.license, gear: p.gear, wantsHelp: p.wantsHelp,
    };
    const at = old.findIndex((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.isAdult === values.isAdult);
    const match = at >= 0 ? old.splice(at, 1)[0] : undefined;
    const [row] = match
      ? await tx.update(attendees).set(values).where(eq(attendees.id, match.id)).returning()
      : await tx.insert(attendees).values(values).returning();
    rows.push(row!);
  }
  if (old.length) await tx.delete(attendees).where(inArray(attendees.id, old.map((x) => x.id)));
  await tx.delete(attendeeRentals).where(inArray(attendeeRentals.attendeeId, rows.map((x) => x.id)));
  const rentals = rows.flatMap((row) =>
    people[row.position]!.rentals.map((itemId) => ({ attendeeId: row.id, itemId, priceCents: priceOf(itemId) })));
  if (rentals.length) await tx.insert(attendeeRentals).values(rentals);
}

/** Confirmed when nothing is owed. Otherwise the spot is held until the gear deadline. */
const placeFor = (o: Outing, owed: number, paid = 0) => owed > paid
  ? { status: "awaiting_payment" as const, paymentDue: gearDeadline(o.startsAt) } : { status: "confirmed" as const, paymentDue: null };

export async function createRsvp(outingId: string, input: RsvpInput, now = new Date()): Promise<Result<{ token?: string; existing?: boolean }>> {
  return withBookingLock(async (tx) => {
    const found = await loadOuting(tx, outingId);
    if (!found || !isOpen(found.outing, now)) return fail("RSVPs are closed for this outing.");
    const { outing: o, spot: s } = found;
    const people = cleanPeople(input.people, o, s);
    if ("error" in people) return fail(people.error);
    const closed = rentalsClosed(o, now);
    if (closed && people.some((p) => p.rentals.length)) return fail(`${closed} You can still come with your own gear, or to socialize.`);

    await processWaitlist(tx, o, now);

    const [dupe] = await tx.select().from(rsvps).where(and(
      eq(rsvps.outingId, o.id), eq(rsvps.email, input.email), inArray(rsvps.status, ACTIVE)));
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
      ...(problem ? { status: "waitlisted" as const }
        : placeFor(o, people.flatMap((p) => p.rentals).reduce((n, id) => n + gear.find((g) => g.id === id)!.priceCents, 0))),
      createdAt: now,
    }).returning();
    await savePeople(tx, row!.id, people, (id) => gear.find((g) => g.id === id)!.priceCents);
    const full = (await loadRsvp(tx, { id: row!.id }))!;
    await queueEmail(tx, `rsvp:${row!.id}`, problem ? mail.waitlistedEmail(o, full)
      : full.status === "awaiting_payment" ? mail.payEmail(o, s, full, full.paymentDue!) : mail.confirmedEmail(o, s, full));
    return { ok: true as const, token: row!.token };
  });
}

export async function updateRsvp(token: string, input: Omit<RsvpInput, "email">, now = new Date()): Promise<Result> {
  return withBookingLock(async (tx) => {
    const r = await loadRsvp(tx, { token });
    const found = r && await loadOuting(tx, r.outingId);
    if (!r || !found) return fail("We couldn't find that RSVP.");
    const { outing: o, spot: s } = found;
    if (!isOpen(o, now)) return fail("This outing can't be changed any more.");
    await processWaitlist(tx, o, now);
    const status = (await loadRsvp(tx, { token }))!.status;
    if (!ACTIVE.includes(status)) return fail("This RSVP isn't active any more. You can RSVP again from the outing page.");
    const people = cleanPeople(input.people, o, s);
    if ("error" in people) return fail(people.error);

    const paid = await paidCents(tx, r.id);
    const kit = (list: number[]) => [...list].sort().join();
    if (paid > 0 && kit(people.flatMap((p) => p.rentals)) !== kit(r.people.flatMap((p) => p.rentals.map((x) => x.itemId))))
      return fail("You've already paid for gear, so it can't be changed here. Reply to your confirmation email and we'll sort it out.");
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
    }).where(eq(rsvps.id, r.id));
    await savePeople(tx, r.id, people, (id) => booked.get(id) ?? gear.find((g) => g.id === id)!.priceCents);
    if (status === "confirmed" || status === "awaiting_payment") {
      const full = (await loadRsvp(tx, { id: r.id }))!;
      const place = placeFor(o, owedCents(full), paid);
      if (place.status !== status) {
        await tx.update(rsvps).set(place).where(eq(rsvps.id, r.id));
        await queueEmail(tx, `rsvp-${place.status}:${r.id}:${now.getTime()}`,
          place.status === "confirmed" ? mail.confirmedEmail(o, s, full) : mail.payEmail(o, s, full, place.paymentDue!));
      }
    }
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
    await tx.update(rsvps).set({ status: "canceled", offerExpiresAt: null, paymentDue: null }).where(eq(rsvps.id, r.id));
    const paid = await paidCents(tx, r.id);
    if (paid > 0) for (const to of adminEmails())
      await queueEmail(tx, `refund:${r.id}:${paid}:${to}`, mail.refundEmail(to, found.outing, r, paid));
    await queueEmail(tx, `rsvp-canceled:${r.id}`, mail.rsvpCanceledEmail(found.outing, r, paid));
    await processWaitlist(tx, found.outing, now);
    return { ok: true as const };
  });
}

export async function acceptOffer(token: string, now = new Date()): Promise<Result> {
  return withBookingLock(async (tx) => {
    const r = await loadRsvp(tx, { token });
    const found = r && await loadOuting(tx, r.outingId);
    if (!r || !found) return fail("We couldn't find that RSVP.");
    if (r.status === "confirmed" || r.status === "awaiting_payment") return { ok: true as const };
    if (!isOpen(found.outing, now)) return fail("This outing can't be changed any more.");
    if (r.status !== "offered" || !r.offerExpiresAt || r.offerExpiresAt <= now)
      return fail("This offer has run out. You can RSVP again to rejoin the waitlist.");
    const place = placeFor(found.outing, owedCents(r));
    await tx.update(rsvps).set({ ...place, offerExpiresAt: null }).where(eq(rsvps.id, r.id));
    await queueEmail(tx, `rsvp-claimed:${r.id}`, place.status === "confirmed"
      ? mail.confirmedEmail(found.outing, found.spot, r) : mail.payEmail(found.outing, found.spot, r, place.paymentDue!));
    return { ok: true as const };
  });
}
