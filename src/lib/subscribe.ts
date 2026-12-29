import { eq } from "drizzle-orm";
import { db } from "@/db";
import { subscribers, TOPICS } from "@/db/schema";
import { queueEmail } from "./mailer";
import { subscribeEmail } from "./templates";
import { newToken } from "./tokens";

export type Topic = (typeof TOPICS)[number];

/** Starts double opt-in. Nobody is on the list until they tap the button in the email. */
export async function requestSubscription(email: string, topics: Topic[], now = new Date()) {
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(subscribers).values({ email, topics, token: newToken() })
      .onConflictDoUpdate({ target: subscribers.email, set: { email } }).returning();
    const s = row!;
    // Only an unconfirmed address picks up new choices, so a stranger can't change yours.
    if (s.status !== "confirmed")
      await tx.update(subscribers).set({ status: "pending", topics }).where(eq(subscribers.id, s.id));
    await queueEmail(tx, `subscribe:${s.id}:${Math.floor(now.getTime() / 600_000)}`, subscribeEmail(s.email, s.token, s.status === "confirmed"));
  });
}
export const confirmSubscription = (token: string) => db.update(subscribers)
  .set({ status: "confirmed", confirmedAt: new Date() }).where(eq(subscribers.token, token)).returning();
export const setTopics = (token: string, topics: Topic[]) => db.update(subscribers)
  .set({ topics }).where(eq(subscribers.token, token)).returning();
export const unsubscribe = (token: string) => db.update(subscribers)
  .set({ status: "unsubscribed" }).where(eq(subscribers.token, token)).returning();
export const findSubscriber = async (token: string) =>
  (await db.select().from(subscribers).where(eq(subscribers.token, token)))[0] ?? null;
