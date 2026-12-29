import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { outings, spots, type Outing, type Spot } from "@/db/schema";
import { getUsage } from "./booking";
import { audienceLabel } from "./labels";
import { etDay, formatDay } from "./time";
import { normalizeCode } from "./tokens";

export type LockedOuting = { locked: true; id: string; badge: string; day: string; status: Outing["status"] };
export type OpenOuting = {
  locked: false; id: string; badge: string; day: string; isoDay: string; status: Outing["status"]; title: string; description: string;
  startsAt: Date; endsAt: Date; audience: Outing["audience"]; targetSpecies: string; troutTarget: boolean;
  whatToBring: string; meetingNotes: string; waitlistEnabled: boolean; licenseMode: Outing["licenseMode"];
  fishLeft: number; totalLeft: number;
  spot: Pick<Spot, "name" | "address" | "county" | "mapUrl" | "waterType" | "seating" | "seatingNotes" | "parkingNotes" | "accessNotes" | "seasonStart" | "seasonEnd" | "opensAt" | "closesAt" | "rules" | "rulesUrl">;
};
export type PublicOuting = LockedOuting | OpenOuting;

/**
 * The only way outing data reaches a public page. A locked private outing carries
 * its date and badge and nothing else, so there is nothing to leak.
 */
export function toPublic(o: Outing, s: Spot, unlocked: boolean, used: { fishing: number; total: number }): PublicOuting {
  const base = { id: o.id, badge: audienceLabel(o), day: formatDay(o.startsAt), status: o.status };
  if (o.audience === "private" && !unlocked) return { locked: true, ...base };
  return {
    locked: false, ...base, isoDay: etDay(o.startsAt), title: o.title, description: o.description,
    startsAt: o.startsAt, endsAt: o.endsAt, audience: o.audience, targetSpecies: o.targetSpecies, troutTarget: o.troutTarget,
    whatToBring: o.whatToBring, meetingNotes: o.meetingNotes, waitlistEnabled: o.waitlistEnabled, licenseMode: o.licenseMode,
    fishLeft: Math.max(0, Math.min(o.fishCapacity - used.fishing, o.totalCapacity - used.total)),
    totalLeft: Math.max(0, o.totalCapacity - used.total),
    spot: {
      name: s.name, address: s.address, county: s.county, mapUrl: s.mapUrl, waterType: s.waterType, seating: s.seating,
      seatingNotes: s.seatingNotes, parkingNotes: s.parkingNotes, accessNotes: s.accessNotes, seasonStart: s.seasonStart,
      seasonEnd: s.seasonEnd, opensAt: s.opensAt, closesAt: s.closesAt, rules: s.rules, rulesUrl: s.rulesUrl,
    },
  };
}

export const inviteCookie = (id: string) => `invite_${id}`;
export async function isUnlocked(o: Outing) {
  if (o.audience !== "private") return true;
  const given = (await cookies()).get(inviteCookie(o.id))?.value;
  return Boolean(o.inviteCode && given && normalizeCode(given) === normalizeCode(o.inviteCode));
}

const PUBLIC_STATUSES: Outing["status"][] = ["scheduled", "changed", "canceled", "completed"];

/** Soonest first. Hidden outings only appear to people who entered the code. */
export async function getUpcoming(): Promise<PublicOuting[]> {
  const rows = await db.select().from(outings).innerJoin(spots, eq(spots.id, outings.spotId))
    .where(and(inArray(outings.status, ["scheduled", "changed", "canceled"]), gt(outings.endsAt, new Date())))
    .orderBy(asc(outings.startsAt));
  const out: PublicOuting[] = [];
  for (const { outings: o, spots: s } of rows) {
    const unlocked = await isUnlocked(o);
    if (o.audience === "private" && o.hidden && !unlocked) continue;
    out.push(toPublic(o, s, unlocked, await getUsage(db, o.id)));
  }
  return out;
}

export async function getPublicOuting(id: string): Promise<PublicOuting | null> {
  const [row] = await db.select().from(outings).innerJoin(spots, eq(spots.id, outings.spotId)).where(eq(outings.id, id));
  if (!row || !PUBLIC_STATUSES.includes(row.outings.status)) return null;
  const unlocked = await isUnlocked(row.outings);
  if (row.outings.audience === "private" && row.outings.hidden && !unlocked) return null;
  return toPublic(row.outings, row.spots, unlocked, await getUsage(db, id));
}
