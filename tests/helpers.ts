import { sql } from "drizzle-orm";
import { db } from "@/db";
import { outings, rentalItems, spots, type Outing, type Spot } from "@/db/schema";
import type { PersonInput, RsvpInput } from "@/lib/rsvp-schema";
import { etToDate } from "@/lib/time";
import { newId } from "@/lib/tokens";

export const NOW = new Date("2027-05-01T12:00:00Z");
export const reset = () => db.execute(sql`truncate spots, outings, rsvps, attendees, attendee_rentals, rental_items, subscribers, emails, settings, payments, waiver_signatures, rate_limits, login_tokens, sessions restart identity cascade`);

export async function makeSpot(over: Partial<Spot> = {}) {
  const [s] = await db.insert(spots).values({ name: "Test Pond", address: "1 Test Rd", waterType: "nontidal", seating: "bring_chair", published: true, ...over }).returning();
  return s!;
}
export async function makeOuting(spot: Spot, over: Partial<Outing> = {}) {
  const [o] = await db.insert(outings).values({
    id: newId(), title: "Test outing", spotId: spot.id, startsAt: etToDate("2027-06-05", "10:00"), endsAt: etToDate("2027-06-05", "14:00"),
    fishCapacity: 10, totalCapacity: 20, status: "scheduled", ...over,
  }).returning();
  return o!;
}
export async function makeKit(quantity: number, priceCents = 1500, buyMore = false) {
  const [i] = await db.insert(rentalItems).values({ name: "Test kit", quantity, priceCents, active: true, buyMore }).returning();
  return i!;
}
export const fisher = (over: Partial<PersonInput> = {}): PersonInput =>
  ({ name: "Sam", activity: "fish", age: "adult", license: "yes", gear: "own", rentals: [], wantsHelp: false, ...over });
export const socializer = (over: Partial<PersonInput> = {}): PersonInput => fisher({ activity: "socialize", license: null, gear: null, ...over });
let n = 0;
export const party = (people: PersonInput[], over: Partial<RsvpInput> = {}): RsvpInput =>
  ({ email: `guest${++n}@example.com`, phone: "", people, notes: "", isAdult: true, joinList: false, ...over });
