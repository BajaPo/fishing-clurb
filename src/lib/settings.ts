import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";

export type Waiver = { text: string; version: number };
/** null until the owner adds waiver text. RSVPs work either way. */
export async function getWaiver(): Promise<Waiver | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "waiver"));
  const w = row?.value as Waiver | undefined;
  return w?.text ? w : null;
}
export async function saveWaiver(text: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, "waiver"));
  const old = row?.value as Waiver | undefined;
  if (old?.text === text) return;
  const value: Waiver = { text, version: (old?.version ?? 0) + 1 };
  await db.insert(settings).values({ key: "waiver", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}
