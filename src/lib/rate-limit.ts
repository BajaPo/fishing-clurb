import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { hash } from "./tokens";

/** Counts a hit. Returns false when the key has gone over its limit. */
export async function hit(key: string, max: number, minutes: number) {
  const resetsAt = new Date(Date.now() + minutes * 60_000);
  const [row] = await db.insert(rateLimits).values({ key, count: 1, resetsAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetsAt} < now() then 1 else ${rateLimits.count} + 1 end`,
        resetsAt: sql`case when ${rateLimits.resetsAt} < now() then excluded.resets_at else ${rateLimits.resetsAt} end`,
      },
    }).returning({ count: rateLimits.count });
  return row!.count <= max;
}

export async function hitByVisitor(action: string, max: number, minutes: number) {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return hit(`${action}:${hash(ip).slice(0, 24)}`, max, minutes); // no raw addresses stored
}
export const TOO_MANY = "Too many tries. Wait a few minutes, then try again.";
