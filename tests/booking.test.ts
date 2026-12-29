import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db";
import { emails, outings, rentalItems, rsvps, spots, subscribers, type Spot } from "@/db/schema";
import { acceptOffer, cancelRsvp, createRsvp, getGear, getUsage, loadRsvp, refreshWaitlist, updateRsvp } from "@/lib/booking";
import { requestSubscription, confirmSubscription } from "@/lib/subscribe";
import { runDaily, sendNotice } from "@/lib/notices";
import { cancelOuting, outingSchema, publishOuting, saveOuting, saveSpot, spotSchema } from "@/lib/outing-admin";
import { addStarterContent } from "@/db/starter";
import { buyDay, etDay, etToDate } from "@/lib/time";
import { fisher, makeKit, makeOuting, makeSpot, NOW, party, reset, socializer } from "./helpers";

let spot: Spot;
vi.useFakeTimers({ toFake: ["Date"], now: NOW }); // so these tests don't expire
beforeEach(async () => { await reset(); spot = await makeSpot(); });
afterAll(closeDb);

const book = async (outingId: string, input: ReturnType<typeof party>, now = NOW) => {
  const r = await createRsvp(outingId, input, null, now);
  if (!r.ok || !r.token) throw new Error(r.ok ? "no token" : r.error);
  return (await loadRsvp(db, { token: r.token }))!;
};
const status = async (token: string) => (await loadRsvp(db, { token }))!.status;
const mailKeys = async () => (await db.select().from(emails)).map((e) => e.dedupeKey);

describe("capacity", () => {
  it("counts fishing and total separately: 10 fishing, 20 overall", async () => {
    const o = await makeOuting(spot, { waitlistEnabled: false });
    await book(o.id, party(Array(6).fill(fisher())));
    await book(o.id, party(Array(4).fill(fisher())));
    const more = await createRsvp(o.id, party([fisher()]), null, NOW);
    expect(more).toMatchObject({ ok: false, error: expect.stringContaining("0 fishing spots left") });
    await book(o.id, party(Array(6).fill(socializer())));
    await book(o.id, party(Array(4).fill(socializer())));
    expect(await getUsage(db, o.id, NOW)).toEqual({ fishing: 10, total: 20 });
    expect((await createRsvp(o.id, party([socializer()]), null, NOW)).ok).toBe(false);
  });
  it("never overbooks when people tap at the same moment", async () => {
    const o = await makeOuting(spot, { fishCapacity: 3, waitlistEnabled: false });
    const kit = await makeKit(2);
    const results = await Promise.all(Array.from({ length: 12 }, () =>
      createRsvp(o.id, party([fisher({ gear: "rent", rentals: [kit.id] })]), null, NOW)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
  });
  it("won't take RSVPs for drafts, canceled or past outings", async () => {
    for (const over of [{ status: "draft" }, { status: "canceled" }, { startsAt: new Date("2027-04-30"), endsAt: new Date("2027-05-30") }] as const) {
      const o = await makeOuting(spot, over);
      expect((await createRsvp(o.id, party([fisher()]), null, NOW)).ok).toBe(false);
    }
  });
  it("sends an existing guest their link instead of booking twice", async () => {
    const o = await makeOuting(spot);
    const input = party([fisher()]);
    await book(o.id, input);
    const again = await createRsvp(o.id, input, null, NOW);
    expect(again).toMatchObject({ ok: true, existing: true });
    expect(again).not.toHaveProperty("token");
    expect((await getUsage(db, o.id, NOW)).total).toBe(1);
  });
});

describe("waiver", () => {
  it("lets people RSVP before there is a waiver, and requires agreement once there is", async () => {
    const o = await makeOuting(spot);
    expect((await createRsvp(o.id, party([fisher()]), null, NOW)).ok).toBe(true);
    expect((await createRsvp(o.id, party([fisher()]), { version: 1 }, NOW)).ok).toBe(false);
    expect((await createRsvp(o.id, party([fisher()], { waiver: true }), { version: 1 }, NOW)).ok).toBe(true);
  });
});

describe("waitlist", () => {
  it("offers a freed spot to the first party that fits, and holds it", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 });
    const first = await book(o.id, party([fisher()]));
    const big = await createRsvp(o.id, party([fisher(), fisher()]), null, NOW);
    expect(big).toMatchObject({ ok: false }); // could never fit
    const a = await book(o.id, party([fisher()])), b = await book(o.id, party([fisher()]));
    expect([a.status, b.status]).toEqual(["waitlisted", "waitlisted"]);

    await cancelRsvp({ token: first.token }, NOW);
    expect([await status(a.token), await status(b.token)]).toEqual(["offered", "waitlisted"]);
    expect((await book(o.id, party([fisher()]))).status).toBe("waitlisted"); // nobody jumps the hold
    expect((await acceptOffer(a.token, NOW)).ok).toBe(true);
    expect(await status(a.token)).toBe("confirmed");
  });
  it("moves on when an offer runs out", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 });
    const first = await book(o.id, party([fisher()]));
    const a = await book(o.id, party([fisher()])), b = await book(o.id, party([fisher()]));
    await cancelRsvp({ token: first.token }, NOW);
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    expect((await acceptOffer(a.token, later)).ok).toBe(false);
    await refreshWaitlist(o.id, later);
    expect([await status(a.token), await status(b.token)]).toEqual(["expired", "offered"]);
  });
  it("skips a party that doesn't fit yet", async () => {
    const o = await makeOuting(spot, { fishCapacity: 2 });
    const one = await book(o.id, party([fisher()]));
    await book(o.id, party([fisher()]));
    const pair = await book(o.id, party([fisher(), fisher()])), solo = await book(o.id, party([fisher()]));
    await cancelRsvp({ token: one.token }, NOW);
    expect([await status(pair.token), await status(solo.token)]).toEqual(["waitlisted", "offered"]);
  });
  it("uses a 3 hour hold close to the outing", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 });
    const now = new Date(o.startsAt.getTime() - 24 * 3_600_000);
    const first = await book(o.id, party([fisher()]), now), a = await book(o.id, party([fisher()]), now);
    await cancelRsvp({ token: first.token }, now);
    expect((await loadRsvp(db, { token: a.token }))!.offerExpiresAt!.getTime() - now.getTime()).toBe(3 * 3_600_000);
  });
});

describe("gear", () => {
  it("is shared by outings on the same day, and freed by canceling", async () => {
    const kit = await makeKit(1);
    const rent = () => party([fisher({ gear: "rent", rentals: [kit.id] })]);
    const morning = await makeOuting(spot);
    const evening = await makeOuting(spot, { startsAt: etToDate("2027-06-05", "16:00"), endsAt: etToDate("2027-06-05", "20:00") });
    const nextDay = await makeOuting(spot, { startsAt: etToDate("2027-06-06", "10:00"), endsAt: etToDate("2027-06-06", "14:00") });
    const r = await book(morning.id, rent());
    expect(await createRsvp(evening.id, rent(), null, NOW)).toMatchObject({ ok: false, error: expect.stringContaining("0 left") });
    expect((await createRsvp(nextDay.id, rent(), null, NOW)).ok).toBe(true);
    await cancelRsvp({ token: r.token }, NOW);
    expect((await createRsvp(evening.id, rent(), null, NOW)).ok).toBe(true);
  });
  it("is never offered without a price, and keeps the booked price", async () => {
    const o = await makeOuting(spot);
    const kit = await makeKit(3, 1500);
    const r = await book(o.id, party([fisher({ gear: "rent", rentals: [kit.id] })]));
    await db.update(rentalItems).set({ priceCents: 9900 }).where(eq(rentalItems.id, kit.id));
    await updateRsvp(r.token, party([fisher({ name: "Sammy", gear: "rent", rentals: [kit.id] })]), null, NOW);
    expect((await loadRsvp(db, { token: r.token }))!.people[0]).toMatchObject({ name: "Sammy", rentals: [{ priceCents: 1500 }] });
    await db.update(rentalItems).set({ priceCents: null });
    expect(await getGear(db, o, NOW)).toEqual([]);
  });
  it("lets a guest edit without tripping over their own booking", async () => {
    const kit = await makeKit(1);
    const o = await makeOuting(spot, { fishCapacity: 1, totalCapacity: 1 });
    const input = party([fisher({ gear: "rent", rentals: [kit.id] })]);
    const r = await book(o.id, input);
    expect((await updateRsvp(r.token, input, null, NOW)).ok).toBe(true);
    expect((await updateRsvp(r.token, { ...input, people: [fisher(), fisher()] }, null, NOW)).ok).toBe(false);
  });
});

describe("buying more gear", () => {
  // The outing is Saturday, June 5, 2027, so Friday the 4th is the last business day to shop.
  const thursday = new Date("2027-06-04T03:59:00Z"), friday = new Date("2027-06-04T04:01:00Z");
  const rent = (id: number) => party([fisher({ gear: "rent", rentals: [id] })]);
  const alerts = async () => (await db.select().from(emails).orderBy(emails.id)).filter((e) => e.dedupeKey.startsWith("stock"));
  beforeEach(() => vi.stubEnv("ADMIN_EMAILS", "owner@example.com"));
  afterEach(() => vi.unstubAllEnvs());

  it("finds the last business day, skipping weekends", () => {
    const day = (d: string) => etDay(buyDay(etToDate(d, "10:00")));
    expect([day("2027-06-05"), day("2027-06-06"), day("2027-06-07"), day("2027-06-08")]).toEqual(["2027-06-04", "2027-06-04", "2027-06-04", "2027-06-07"]);
  });
  it("keeps renting past stock while there's a full business day left, then stops", async () => {
    const kit = await makeKit(1, 1500, true), o = await makeOuting(spot);
    const [a, b] = [rent(kit.id), rent(kit.id)];
    await book(o.id, a, thursday);
    const second = await book(o.id, b, thursday);
    expect(second.status).toBe("confirmed");
    expect(await createRsvp(o.id, rent(kit.id), null, friday)).toMatchObject({ ok: false, error: expect.stringContaining("0 left") });
    // Someone who already has a kit coming can still fix their details.
    expect((await updateRsvp(second.token, { ...b, phone: "555" }, null, friday)).ok).toBe(true);
    expect((await updateRsvp(second.token, { ...b, people: [...b.people, ...rent(kit.id).people] }, null, friday)).ok).toBe(false);
  });
  it("emails the owner at sell-out and at each kit to buy, once each", async () => {
    const kit = await makeKit(1, 1500, true), o = await makeOuting(spot);
    await book(o.id, party([fisher()]));
    expect(await alerts()).toHaveLength(0);
    await book(o.id, rent(kit.id));
    const r = rent(kit.id), second = await book(o.id, r);
    await updateRsvp(second.token, r, null, NOW);
    const sent = await alerts();
    expect(sent.map((e) => [e.to, e.subject])).toEqual([
      ["owner@example.com", "All rented: Test kit, Saturday, June 5, 2027"],
      ["owner@example.com", "Buy 1 more: Test kit, Saturday, June 5, 2027"],
    ]);
    expect(sent[1]!.text).toContain("Friday, June 4, 2027");
  });
  it("sends one last reminder if still short, and none once restocked", async () => {
    const kit = await makeKit(0, 1500, true), o = await makeOuting(spot);
    await book(o.id, rent(kit.id));
    const reminders = async () => (await alerts()).filter((e) => e.dedupeKey.startsWith("stock-reminder")).length;
    await runDaily(new Date("2027-06-01T13:00:00Z"));
    expect(await reminders()).toBe(0);
    await runDaily(new Date("2027-06-03T13:00:00Z")); await runDaily(new Date("2027-06-04T13:00:00Z"));
    expect(await reminders()).toBe(1);
    await db.update(rentalItems).set({ quantity: 1 });
    await runDaily(new Date("2027-06-04T14:00:00Z"));
    expect(await reminders()).toBe(1);
  });
  it("doesn't tell the owner to buy for a waitlist offer nobody has claimed", async () => {
    const kit = await makeKit(0, 1500, true), o = await makeOuting(spot, { fishCapacity: 1 });
    const first = await book(o.id, party([fisher()])), waiting = await book(o.id, rent(kit.id));
    const wed = new Date("2027-06-03T10:00:00Z");
    await cancelRsvp({ token: first.token }, wed);
    expect(await alerts()).toHaveLength(0);
    // The offer ends when Friday starts, so a claim always leaves time to shop.
    expect((await loadRsvp(db, { token: waiting.token }))!.offerExpiresAt).toEqual(new Date("2027-06-04T04:00:00Z"));
    await acceptOffer(waiting.token, wed);
    expect(await alerts()).toHaveLength(1);
  });
});

const form = (over: Record<string, unknown> = {}) => outingSchema.parse({
  title: "Test outing", day: "2027-06-05", start: "10:00", end: "14:00", spotId: spot.id, audience: "public",
  fishCapacity: "10", totalCapacity: "20", waitlistEnabled: "on", licenseMode: "normal", ...over,
});

describe("notifications", () => {
  it("sends one notice per guest per change, however often it's tapped", async () => {
    const o = await makeOuting(spot);
    await book(o.id, party([fisher()])); await book(o.id, party([socializer()]));
    expect((await saveOuting(o.id, form({ start: "11:00" }))).ok).toBe(true);
    const [now] = await db.select().from(outings);
    expect(now).toMatchObject({ status: "changed", pendingNotice: "changed", noticeVersion: 1 });
    const sent = await Promise.all([sendNotice(o.id, 1), sendNotice(o.id, 1)]);
    expect(sent.reduce((a, b) => a + b)).toBe(2);
    expect(await sendNotice(o.id, 1)).toBe(0);
    await cancelOuting(o.id);
    expect(await sendNotice(o.id, 2)).toBe(2);
  });
  it("doesn't prompt when only the wording changes", async () => {
    const o = await makeOuting(spot);
    await saveOuting(o.id, form({ title: "New name" }));
    expect((await db.select().from(outings))[0]).toMatchObject({ status: "scheduled", pendingNotice: null });
  });
  it("prompts when the spot's address changes under a published outing", async () => {
    const o = await makeOuting(spot);
    await saveSpot(spot.id, spotSchema.parse({ ...spot, address: "2 New Rd", published: "on" }));
    expect((await db.select().from(outings).where(eq(outings.id, o.id)))[0]!.pendingNotice).toBe("changed");
  });
  it("reminds each guest once, with a license nudge for those who need one", async () => {
    const o = await makeOuting(spot);
    const has = await book(o.id, party([fisher()])), needs = await book(o.id, party([fisher({ license: "unsure" })]));
    const daysBefore = (d: number) => new Date(o.startsAt.getTime() - d * 86_400_000);
    await runDaily(daysBefore(8));
    expect((await mailKeys()).filter((k) => /^(license|reminder)/.test(k))).toEqual([]);
    await runDaily(daysBefore(5)); await runDaily(daysBefore(4));
    expect((await mailKeys()).filter((k) => k.startsWith("license"))).toEqual([`license:${needs.id}:2027-06-05`]);
    await runDaily(daysBefore(1)); await runDaily(daysBefore(1));
    expect((await mailKeys()).filter((k) => k.startsWith("reminder")).sort()).toEqual([`reminder:${has.id}:2027-06-05`, `reminder:${needs.id}:2027-06-05`]);
  });
});

describe("publishing", () => {
  it("blocks a closed date until it's confirmed", async () => {
    const closed = await makeSpot({ seasonStart: "04-01", seasonEnd: "09-30" });
    const saved = await saveOuting(null, form({ day: "2028-03-04", spotId: closed.id }));
    if (!saved.ok) throw new Error(saved.error);
    expect(await publishOuting(saved.id)).toMatchObject({ ok: false, closed: [expect.stringContaining("April 1 through September 30")] });
    expect((await publishOuting(saved.id, true)).ok).toBe(true);
  });
  it("blocks moving a published outing to a closed date", async () => {
    const closed = await makeSpot({ seasonStart: "04-01", seasonEnd: "09-30" });
    const o = await makeOuting(closed);
    expect(await saveOuting(o.id, form({ day: "2027-11-06", spotId: closed.id }))).toMatchObject({ ok: false, closed: expect.any(Array) });
    expect((await saveOuting(o.id, form({ day: "2027-11-06", spotId: closed.id, confirmClosed: "on" }))).ok).toBe(true);
  });
  it("adds starter content once, with outings and spots unpublished", async () => {
    await reset();
    expect(await db.transaction(addStarterContent)).toBe(true);
    expect(await db.transaction(addStarterContent)).toBe(false);
    const [first] = await db.select().from(outings).where(eq(outings.title, "Cash Lake kickoff"));
    vi.setSystemTime(new Date("2027-01-01"));
    expect(first).toMatchObject({ status: "draft", fishCapacity: 10, totalCapacity: 20 });
    const [feb] = await db.select().from(outings).where(eq(outings.title, "Lake Artemesia (DATE TO CONFIRM)"));
    await db.update(spots).set({ published: true }).where(eq(spots.id, feb!.spotId));
    expect(await publishOuting(feb!.id)).toMatchObject({ ok: false, error: expect.stringContaining("to confirm") });
    expect((await publishOuting(first!.id)).ok).toBe(false); // spot still needs review
    vi.setSystemTime(NOW);
    expect(await db.select().from(rentalItems)).toMatchObject([{ priceCents: 1500, quantity: 5, active: true }]);
    expect(await db.select().from(rsvps)).toEqual([]);
  });
});

describe("mailing list", () => {
  it("needs confirmation, and a stranger can't change a confirmed person's choices", async () => {
    await requestSubscription("a@example.com", ["polls"]);
    let [s] = await db.select().from(subscribers);
    expect(s!.status).toBe("pending");
    await confirmSubscription(s!.token);
    await requestSubscription("a@example.com", ["new_outings"]);
    [s] = await db.select().from(subscribers);
    expect(s).toMatchObject({ status: "confirmed", topics: ["polls"] });
  });
});
