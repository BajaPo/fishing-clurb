/** Local development only: clearly labeled fake outings to click around in. */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
import { closeDb, db } from "../src/db";
import { outings, rentalItems, spots } from "../src/db/schema";
import { addWeeks, etDay, etToDate } from "../src/lib/time";
import { newId } from "../src/lib/tokens";

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? "postgres://none").hostname;
  if (host !== "localhost" && host !== "127.0.0.1") throw new Error("Sample data only goes into a database on this computer.");
  const [pond, pier] = await db.insert(spots).values([
    { name: "SAMPLE Pond", address: "1 Sample Rd, Nowhere, MD", county: "Sample", waterType: "nontidal", seating: "covered_at_water", published: true, rules: "SAMPLE rule: no wading.\nSAMPLE rule: pack out your trash.", parkingNotes: "SAMPLE: gravel lot" },
    { name: "SAMPLE Pier", address: "2 Sample Rd, Nowhere, MD", county: "Sample", waterType: "tidal", seating: "open_pier_benches", published: true },
  ]).returning();
  const day = (weeks: number) => etDay(addWeeks(new Date(), weeks));
  const at = (w: number) => ({ startsAt: etToDate(day(w), "10:00"), endsAt: etToDate(day(w), "14:00"), fishCapacity: 10, totalCapacity: 20, status: "scheduled" as const });
  await db.insert(outings).values([
    { id: newId(), title: "SAMPLE pond day", spotId: pond!.id, ...at(2), meetingNotes: "SAMPLE: by the gazebo" },
    { id: newId(), title: "SAMPLE pier day", spotId: pier!.id, ...at(4), audience: "group", groupName: "SAMPLE Knitters" },
    { id: "samplepr", title: "SAMPLE private day", spotId: pier!.id, ...at(6), audience: "private", groupName: "SAMPLE Book Club", inviteCode: "SAMPLE1" },
  ]);
  await db.insert(rentalItems).values({ name: "SAMPLE kit", description: "SAMPLE description.", priceCents: 1500, quantity: 3, active: true });
  console.log("Added sample outings. The private one's code is SAMPLE1.");
}
main().catch((e) => { console.error(String(e)); process.exitCode = 1; }).finally(closeDb);
