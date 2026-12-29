import type { Tx } from ".";
import { outings, rentalItems, settings, spots } from "./schema";
import { etToDate } from "@/lib/time";
import { newId } from "@/lib/tokens";
import { saveWaiver } from "@/lib/settings";
import { WAIVER_TEXT } from "@/content/waiver";

/** Puts the owner's December 29, 2026 waiver on the site, once. Later edits in admin are left alone. */
export async function installWaiver(tx: Tx) {
  const claimed = await tx.insert(settings).values({ key: "waiver_2026_12_29", value: 1 }).onConflictDoNothing().returning();
  if (claimed.length) await saveWaiver(WAIVER_TEXT, tx);
}

/**
 * The real starter content, added once to an empty database. Everything here is
 * unpublished: the owner checks it in admin before anyone can see it.
 */
export async function addStarterContent(tx: Tx) {
  const claimed = await tx.insert(settings).values({ key: "starter_content", value: 1 })
    .onConflictDoNothing().returning();
  if (!claimed.length) return false;

  const [cash] = await tx.insert(spots).values({
    name: "Cash Lake, Patuxent Research Refuge",
    address: "10901 Scarlet Tanager Loop, Laurel, MD 20708",
    county: "Prince George's",
    waterType: "nontidal",
    seating: "bring_chair",
    seasonStart: "04-01", seasonEnd: "09-30", opensAt: "sunrise", closesAt: "sunset",
    rules: [
      "Fish from the shore or the pier only. No wading.",
      "No fishing from the floating bridges.",
      "Store-bought worms and lures only.",
      "No lead sinkers.",
    ].join("\n"),
    rulesUrl: "https://www.fws.gov/refuge/patuxent-research/visit-us/activities/fishing",
    adminNotes: [
      "NEEDS REVIEW before publishing:",
      "- Read the refuge's current rules at the link above.",
      "- Done: the refuge cleared the club for April 2027, and the owner confirmed April 10.",
      "- Bait: refuge material says earthworms are the only live bait allowed.",
      "- Lead: check whether the ban now covers more than sinkers.",
      "- The address is the refuge visitor center. Confirm where to park and meet.",
      "- Seating and shelter is a guess. Confirm it on a visit.",
    ].join("\n"),
  }).returning();

  const others = await tx.insert(spots).values([
    { name: "Lake Artemesia", address: "8200 55th Ave, College Park, MD", county: "Prince George's", waterType: "nontidal", seating: "covered_at_water", seatingNotes: "Covered gazebo on a pier over the lake" },
    { name: "Guilford Park", address: "9900 Guilford Rd, Jessup, MD", county: "Howard", waterType: "nontidal", seating: "covered_nearby", seatingNotes: "Gazebo, fishing pier and picnic pavilion by a half-acre pond" },
    { name: "Fort Smallwood Park", address: "9500 Fort Smallwood Rd, Pasadena, MD", county: "Anne Arundel", waterType: "tidal", seating: "bring_chair", seatingNotes: "380-foot open pier. Bring chairs. Rentable pavilion in the park" },
  ].map((s) => ({ ...s, adminNotes: "NEEDS REVIEW: visit first, then check season, hours, rules and parking." }) as typeof spots.$inferInsert)).returning();

  await tx.insert(outings).values({
    id: newId(),
    title: "Cash Lake kickoff",
    startsAt: etToDate("2027-04-10", "10:00"),
    endsAt: etToDate("2027-04-10", "14:00"),
    spotId: cash!.id,
    audience: "public",
    fishCapacity: 10,
    totalCapacity: 20,
    status: "draft",
  });
  await tx.insert(outings).values({
    id: newId(),
    title: "Lake Artemesia winter outing",
    startsAt: etToDate("2027-02-27", "10:00"),
    endsAt: etToDate("2027-02-27", "14:00"),
    spotId: others.find((s) => s.name === "Lake Artemesia")!.id,
    audience: "public",
    fishCapacity: 10,
    totalCapacity: 20,
    status: "draft",
  });

  // The owner expects 5 to 10 kits. Starts at 5 so we never promise one that isn't there.
  await tx.insert(rentalItems).values({
    name: "Fishing kit",
    description: "Rod, live bait, plastic bait, hooks and bobbers, plus help putting it together. Yours for the whole fishing day.",
    priceCents: 1500, quantity: 5, active: true, buyMore: true,
  });
  return true;
}
