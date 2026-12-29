import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db";
import { emails, outings, rentalItems, rsvps, subscribers, waiverSignatures, type Spot } from "@/db/schema";
import { acceptOffer, cancelRsvp, createRsvp, getGear, getUsage, loadRsvp, refreshWaitlist, updateRsvp } from "@/lib/booking";
import { requestSubscription, confirmSubscription } from "@/lib/subscribe";
import { runDaily, sendNotice } from "@/lib/notices";
import { cancelOuting, outingSchema, publishOuting, saveOuting, saveSpot, spotSchema } from "@/lib/outing-admin";
import { addStarterContent, installWaiver } from "@/db/starter";
import { markPaidByHand, markRefunded, orderIsPaid, refundsDue, startPayment, syncPayments } from "@/lib/payments";
import { fillWaiver, getWaiver, saveWaiver } from "@/lib/settings";
import { signSchema, signWaiver } from "@/lib/waiver";
import { fakeSquare } from "./fake-square";
import { buyDay, endOfDayBefore, etDay, etToDate, gearDeadline } from "@/lib/time";
import { fisher, makeKit, makeOuting, makeSpot, NOW, party, reset, socializer } from "./helpers";

let spot: Spot;
vi.useFakeTimers({ toFake: ["Date"], now: NOW }); // so these tests don't expire
let square: ReturnType<typeof fakeSquare>;
beforeEach(async () => {
  await reset(); spot = await makeSpot();
  square = fakeSquare();
  vi.stubEnv("SQUARE_ACCESS_TOKEN", "test"); vi.stubEnv("SQUARE_LOCATION_ID", "LOC"); vi.stubEnv("ADMIN_EMAILS", "owner@example.com");
  vi.stubEnv("EMAIL_REPLY_TO", ""); vi.stubEnv("GMAIL_USER", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(closeDb);

const book = async (outingId: string, input: ReturnType<typeof party>, now = NOW) => {
  const r = await createRsvp(outingId, input, now);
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
    const more = await createRsvp(o.id, party([fisher()]), NOW);
    expect(more).toMatchObject({ ok: false, error: expect.stringContaining("0 fishing spots left") });
    await book(o.id, party(Array(6).fill(socializer())));
    await book(o.id, party(Array(4).fill(socializer())));
    expect(await getUsage(db, o.id, NOW)).toEqual({ fishing: 10, total: 20 });
    expect((await createRsvp(o.id, party([socializer()]), NOW)).ok).toBe(false);
  });
  it("never overbooks when people tap at the same moment", async () => {
    const o = await makeOuting(spot, { fishCapacity: 3, waitlistEnabled: false });
    const kit = await makeKit(2);
    const results = await Promise.all(Array.from({ length: 12 }, () =>
      createRsvp(o.id, party([fisher({ gear: "rent", rentals: [kit.id] })]), NOW)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
  });
  it("won't take RSVPs for drafts, canceled or past outings", async () => {
    for (const over of [{ status: "draft" }, { status: "canceled" }, { startsAt: new Date("2027-04-30"), endsAt: new Date("2027-05-30") }] as const) {
      const o = await makeOuting(spot, over);
      expect((await createRsvp(o.id, party([fisher()]), NOW)).ok).toBe(false);
    }
  });
  it("sends an existing guest their link instead of booking twice", async () => {
    const o = await makeOuting(spot);
    const input = party([fisher()]);
    await book(o.id, input);
    const again = await createRsvp(o.id, input, NOW);
    expect(again).toMatchObject({ ok: true, existing: true });
    expect(again).not.toHaveProperty("token");
    expect((await getUsage(db, o.id, NOW)).total).toBe(1);
  });
});

describe("waitlist", () => {
  it("offers a freed spot to the first party that fits, and holds it", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 });
    const first = await book(o.id, party([fisher()]));
    const big = await createRsvp(o.id, party([fisher(), fisher()]), NOW);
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
    expect(await createRsvp(evening.id, rent(), NOW)).toMatchObject({ ok: false, error: expect.stringContaining("0 left") });
    expect((await createRsvp(nextDay.id, rent(), NOW)).ok).toBe(true);
    await cancelRsvp({ token: r.token }, NOW);
    expect((await createRsvp(evening.id, rent(), NOW)).ok).toBe(true);
  });
  it("is never offered without a price, and keeps the booked price", async () => {
    const o = await makeOuting(spot);
    const kit = await makeKit(3, 1500);
    const r = await book(o.id, party([fisher({ gear: "rent", rentals: [kit.id] })]));
    await db.update(rentalItems).set({ priceCents: 9900 }).where(eq(rentalItems.id, kit.id));
    await updateRsvp(r.token, party([fisher({ name: "Sammy", gear: "rent", rentals: [kit.id] })]), NOW);
    expect((await loadRsvp(db, { token: r.token }))!.people[0]).toMatchObject({ name: "Sammy", rentals: [{ priceCents: 1500 }] });
    await db.update(rentalItems).set({ priceCents: null });
    expect(await getGear(db, o, NOW)).toEqual([]);
  });
  it("lets a guest edit without tripping over their own booking", async () => {
    const kit = await makeKit(1);
    const o = await makeOuting(spot, { fishCapacity: 1, totalCapacity: 1 });
    const input = party([fisher({ gear: "rent", rentals: [kit.id] })]);
    const r = await book(o.id, input);
    expect((await updateRsvp(r.token, input, NOW)).ok).toBe(true);
    expect((await updateRsvp(r.token, { ...input, people: [fisher(), fisher()] }, NOW)).ok).toBe(false);
  });
});

describe("buying more gear", () => {
  const thursday = new Date("2027-06-04T03:59:00Z"), friday = new Date("2027-06-04T04:01:00Z");
  const rent = (id: number) => party([fisher({ gear: "rent", rentals: [id] })]);
  const alerts = async () => (await db.select().from(emails).orderBy(emails.id)).filter((e) => e.dedupeKey.startsWith("stock"));

  it("finds the last business day and the gear deadline", () => {
    const day = (d: string) => etDay(buyDay(etToDate(d, "10:00")));
    expect([day("2027-06-05"), day("2027-06-06"), day("2027-06-07"), day("2027-06-08")]).toEqual(["2027-06-04", "2027-06-04", "2027-06-04", "2027-06-07"]);
    const due = (d: string) => endOfDayBefore(gearDeadline(etToDate(d, "10:00")));
    expect(due("2027-02-27")).toBe("the end of Thursday, February 25, 2027"); // Saturday: two days before
    expect(due("2027-02-28")).toBe("the end of Thursday, February 25, 2027"); // Sunday: early, to leave Friday for shopping
    expect(due("2027-03-03")).toBe("the end of Monday, March 1, 2027");
  });
  it("keeps renting past stock until the deadline, then stops", async () => {
    const kit = await makeKit(1, 1500, true), o = await makeOuting(spot);
    await book(o.id, rent(kit.id), thursday);
    const input = rent(kit.id), second = await book(o.id, input, thursday);
    await markPaidByHand(second.id, thursday);
    expect(await createRsvp(o.id, rent(kit.id), friday)).toMatchObject({ ok: false, error: expect.stringContaining("closed") });
    expect((await createRsvp(o.id, party([fisher()]), friday)).ok).toBe(true); // own gear is still fine
    // Someone who already has a kit coming can still fix their details.
    expect((await updateRsvp(second.token, { ...input, phone: "555" }, friday)).ok).toBe(true);
  });
  it("tells the owner to buy only once guests have paid, and once for each kit", async () => {
    const kit = await makeKit(1, 1500, true), o = await makeOuting(spot);
    const a = await book(o.id, rent(kit.id)), b = await book(o.id, rent(kit.id));
    expect(await alerts()).toHaveLength(0);
    await markPaidByHand(a.id); await markPaidByHand(b.id); await markPaidByHand(b.id);
    const sent = await alerts();
    expect(sent.map((e) => [e.to, e.subject])).toEqual([
      ["owner@example.com", "All rented: Test kit, Saturday, June 5, 2027"],
      ["owner@example.com", "Buy 1 more: Test kit, Saturday, June 5, 2027"],
    ]);
    expect(sent[1]!.text).toContain("Friday, June 4, 2027");
  });
  it("sends one last reminder if still short, and none once restocked", async () => {
    const kit = await makeKit(0, 1500, true), o = await makeOuting(spot);
    await markPaidByHand((await book(o.id, rent(kit.id))).id);
    const reminders = async () => (await alerts()).filter((e) => e.dedupeKey.startsWith("stock-reminder")).length;
    await runDaily(new Date("2027-06-01T13:00:00Z"));
    expect(await reminders()).toBe(0);
    await runDaily(new Date("2027-06-03T13:00:00Z")); await runDaily(new Date("2027-06-04T13:00:00Z"));
    expect(await reminders()).toBe(1);
    await db.update(rentalItems).set({ quantity: 1 });
    await runDaily(new Date("2027-06-04T14:00:00Z"));
    expect(await reminders()).toBe(1);
  });
});

describe("paying for gear", () => {
  const before = new Date("2027-06-03T20:00:00Z"), after = new Date("2027-06-04T13:00:00Z");
  const rent = async (o: { id: string }, over = {}) => book(o.id, party([fisher({ gear: "rent", rentals: [(await makeKit(5)).id] })], over));
  const keys = async (start: string) => (await mailKeys()).filter((k) => k.startsWith(start));

  it("confirms people who owe nothing right away, and holds the spot for renters", async () => {
    const o = await makeOuting(spot, { fishCapacity: 2, waitlistEnabled: false });
    expect((await book(o.id, party([fisher()]))).status).toBe("confirmed");
    expect(await rent(o)).toMatchObject({ status: "awaiting_payment", paymentDue: new Date("2027-06-04T04:00:00Z") });
    expect((await createRsvp(o.id, party([fisher()]), NOW)).ok).toBe(false); // the unpaid spot is held
  });
  it("won't rent gear until Square is connected", async () => {
    vi.stubEnv("SQUARE_ACCESS_TOKEN", "");
    const o = await makeOuting(spot), kit = await makeKit(5);
    expect(await createRsvp(o.id, party([fisher({ gear: "rent", rentals: [kit.id] })]), NOW)).toMatchObject({ ok: false, error: expect.stringContaining("isn't open yet") });
    expect((await createRsvp(o.id, party([fisher()]), NOW)).ok).toBe(true);
  });
  it("charges the right amount, and confirms only when Square says it's paid", async () => {
    const o = await makeOuting(spot), r = await rent(o);
    expect(await startPayment(r.token, NOW)).toEqual({ ok: true, url: "https://square.link/u/order1" });
    expect(await startPayment(r.token, NOW)).toEqual({ ok: true, url: "https://square.link/u/order1" }); // same link, not a second charge
    expect(square.calls.filter((c) => c.method === "POST")).toMatchObject([{ body: { quick_pay: { price_money: { amount: 1500, currency: "USD" }, location_id: "LOC" } } }]);
    await syncPayments({ rsvpId: r.id }, NOW);
    expect(await status(r.token)).toBe("awaiting_payment");
    square.pay();
    await Promise.all([syncPayments({ rsvpId: r.id }, NOW), syncPayments({ rsvpId: r.id }, NOW)]);
    expect(await status(r.token)).toBe("confirmed");
    expect(await keys(`rsvp-paid:${r.id}`)).toHaveLength(1);
  });
  it("reads Square's answer carefully", () => {
    const paid = { total_money: { amount: 1500 }, net_amount_due_money: { amount: 0 }, tenders: [{ card_details: { status: "CAPTURED" } }] };
    expect(orderIsPaid(paid)).toBe(true);
    expect(orderIsPaid({ ...paid, tenders: [] })).toBe(false);
    expect(orderIsPaid({ ...paid, net_amount_due_money: { amount: 500 } })).toBe(false);
    expect(orderIsPaid({ ...paid, tenders: [{ card_details: { status: "AUTHORIZED" } }] })).toBe(false);
    expect(orderIsPaid(undefined)).toBe(false);
  });
  it("switches off the old link when the amount changes", async () => {
    const kit = await makeKit(5), o = await makeOuting(spot);
    const input = party([fisher({ gear: "rent", rentals: [kit.id] })]), r = await book(o.id, input);
    await startPayment(r.token, NOW);
    await updateRsvp(r.token, { ...input, people: [...input.people, fisher({ name: "Pal", gear: "rent", rentals: [kit.id] })] }, NOW);
    expect(await startPayment(r.token, NOW)).toEqual({ ok: true, url: "https://square.link/u/order2" });
    expect(square.orders.get("order1")!.deleted).toBe(true);
    expect(square.orders.get("order2")!.amount).toBe(3000);
  });
  it("confirms someone who switches to their own gear, and asks for payment if they add some", async () => {
    const kit = await makeKit(5), o = await makeOuting(spot);
    const input = party([fisher({ gear: "rent", rentals: [kit.id] })]), r = await book(o.id, input);
    await updateRsvp(r.token, { ...input, people: [fisher()] }, NOW);
    expect(await status(r.token)).toBe("confirmed");
    await updateRsvp(r.token, input, NOW);
    expect(await status(r.token)).toBe("awaiting_payment");
  });
  it("locks gear once it's paid for", async () => {
    const o = await makeOuting(spot), r = await rent(o);
    await markPaidByHand(r.id, NOW);
    expect(await updateRsvp(r.token, party([fisher()]), NOW)).toMatchObject({ ok: false, error: expect.stringContaining("already paid") });
  });
  it("reminds once, then releases the spot to the waitlist after the deadline", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 }), r = await rent(o), next = await book(o.id, party([fisher()]));
    await startPayment(r.token, NOW);
    await runDaily(before); await runDaily(before);
    expect(await keys("pay-reminder")).toHaveLength(1);
    expect(await status(r.token)).toBe("awaiting_payment");
    await runDaily(after);
    expect([await status(r.token), await status(next.token)]).toEqual(["expired", "offered"]);
    expect(await keys("unpaid")).toHaveLength(1);
    await syncPayments({}, after);
    expect(square.orders.get("order1")!.deleted).toBe(true); // nobody can pay for a released spot
  });
  it("never releases a spot that was paid in time, or while Square can't be reached", async () => {
    const o = await makeOuting(spot), a = await rent(o), b = await rent(o);
    await startPayment(a.token, NOW); square.pay("order1");
    await startPayment(b.token, NOW);
    await refreshWaitlist(o.id, after); // Square hasn't been asked since the deadline
    expect([await status(a.token), await status(b.token)]).toEqual(["awaiting_payment", "awaiting_payment"]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    square.state.down = true;
    await runDaily(after);
    expect(await status(b.token)).toBe("awaiting_payment");
    square.state.down = false;
    await runDaily(after);
    expect([await status(a.token), await status(b.token)]).toEqual(["confirmed", "expired"]);
  });
  it("flags a refund when a paid guest cancels, or pays after canceling", async () => {
    const o = await makeOuting(spot), a = await rent(o), b = await rent(o);
    await markPaidByHand(a.id, NOW); await cancelRsvp({ token: a.token }, NOW);
    await startPayment(b.token, NOW); await cancelRsvp({ token: b.token }, NOW);
    square.pay(); await syncPayments({}, NOW);
    expect(await status(b.token)).toBe("canceled");
    expect((await refundsDue()).map((r) => [r.id, r.cents]).sort()).toEqual([[a.id, 1500], [b.id, 1500]]);
    expect(await keys("refund")).toHaveLength(2);
    await markRefunded(a.id);
    expect(await refundsDue()).toHaveLength(1);
  });
  it("flags refunds for everyone who paid when the outing is canceled", async () => {
    const o = await makeOuting(spot), a = await rent(o);
    await book(o.id, party([fisher()]));
    await markPaidByHand(a.id, NOW); await cancelOuting(o.id);
    expect((await refundsDue()).map((r) => r.id)).toEqual([a.id]);
  });
  it("asks for payment after a waitlist offer is claimed", async () => {
    const o = await makeOuting(spot, { fishCapacity: 1 }), first = await book(o.id, party([fisher()])), r = await rent(o);
    await cancelRsvp({ token: first.token }, NOW);
    await acceptOffer(r.token, NOW);
    expect(await status(r.token)).toBe("awaiting_payment");
  });
});

describe("waivers", () => {
  const answers = (over = {}) => signSchema.parse({ agree: "on", release: "on", signerName: "Sam Q. Fisher", email: "sam@example.com", emergencyName: "Pat", emergencyPhone: "555-0100", signature: "sam q.  fisher", ...over });
  beforeEach(() => db.transaction(installWaiver));

  it("installs the owner's text once, with the club's name filled in", async () => {
    const w = (await getWaiver())!;
    expect(w.text).not.toMatch(/\bthe Club\b|"The Club"/);
    expect(fillWaiver(w.text)).toContain("email owner@example.com.");
    await saveWaiver("Edited"); await db.transaction(installWaiver);
    expect((await getWaiver())!.text).toBe("Edited");
  });
  it("is signed per person, and stays with them through edits", async () => {
    const o = await makeOuting(spot), input = party([fisher(), socializer({ name: "Kid", age: "child" })]), r = await book(o.id, input);
    const [adult, kid] = r.people;
    expect((await signWaiver(adult!.signToken, answers(), NOW)).ok).toBe(true);
    expect(await signWaiver(kid!.signToken, answers(), NOW)).toMatchObject({ ok: false }); // needs the child's details
    expect((await signWaiver(kid!.signToken, answers({ childName: "Kid Fisher", stayingAdult: "Sam" }), NOW)).ok).toBe(true);
    await signWaiver(adult!.signToken, answers({ signerName: "Someone Else", signature: "Someone Else" }), NOW); // the first signature stands
    await updateRsvp(r.token, { ...input, people: [...input.people, socializer({ name: "New" })] }, NOW);
    const people = (await loadRsvp(db, { token: r.token }))!.people;
    expect(people.map((p) => p.signed?.signerName ?? null)).toEqual(["Sam Q. Fisher", "Sam Q. Fisher", null]);
    expect(people[1]!.signed).toMatchObject({ role: "guardian", guestName: "Kid Fisher", photosOk: false });
    expect(people[0]!.signed!.waiverText).toContain("Release of liability");
    expect((await mailKeys()).filter((k) => k.startsWith("signed"))).toHaveLength(2);
  });
  it("keeps the signed record after a guest is removed", async () => {
    const o = await makeOuting(spot), input = party([fisher(), fisher({ name: "Gone" })]), r = await book(o.id, input);
    await signWaiver(r.people[1]!.signToken, answers(), NOW);
    await updateRsvp(r.token, { ...input, people: [fisher()] }, NOW);
    expect(await db.select().from(waiverSignatures)).toMatchObject([{ attendeeId: null, signerName: "Sam Q. Fisher" }]);
  });
  it("needs both boxes and a signature that matches the name", () => {
    expect(() => answers({ signature: "Nope" })).toThrow();
    expect(() => answers({ release: undefined })).toThrow();
    expect(() => answers({ agree: undefined })).toThrow();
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
    const [feb] = await db.select().from(outings).where(eq(outings.title, "Lake Artemesia winter outing"));
    expect(feb).toMatchObject({ status: "draft", startsAt: etToDate("2027-02-27", "10:00") });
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
