import { eq } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { settings } from "@/db/schema";
import { contactEmail } from "./env";

export type Waiver = { text: string; version: number };
/** null when there is no waiver text. RSVPs work either way. */
export async function getWaiver(tx: Tx = db): Promise<Waiver | null> {
  const [row] = await tx.select().from(settings).where(eq(settings.key, "waiver"));
  const w = row?.value as Waiver | undefined;
  return w?.text ? w : null;
}
export const fillWaiver = (text: string) => text.replaceAll("{{contact_email}}", contactEmail());
export async function saveWaiver(text: string, tx: Tx = db) {
  const [row] = await tx.select().from(settings).where(eq(settings.key, "waiver"));
  const old = row?.value as Waiver | undefined;
  if (old?.text === text) return;
  const value: Waiver = { text, version: (old?.version ?? 0) + 1 };
  await tx.insert(settings).values({ key: "waiver", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}
