import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { loginTokens, sessions } from "@/db/schema";
import { adminEmails } from "./env";
import { queueEmail } from "./mailer";
import { loginEmail } from "./templates";
import { hash, newToken } from "./tokens";

const COOKIE = "club_admin";
const DAYS = 30;

/** Does nothing for addresses that aren't on the allowlist. */
export async function requestLogin(email: string) {
  if (!adminEmails().includes(email)) return;
  const token = newToken();
  await db.insert(loginTokens).values({ tokenHash: hash(token), email, expiresAt: new Date(Date.now() + 15 * 60_000) });
  await queueEmail(db, `login:${hash(token)}`, loginEmail(email, token));
}

/** Uses up a login link. Returns a session token, or null if the link is no good. */
export async function redeemLogin(token: string): Promise<string | null> {
  const [row] = await db.delete(loginTokens).where(eq(loginTokens.tokenHash, hash(token))).returning();
  if (!row || row.expiresAt < new Date() || !adminEmails().includes(row.email)) return null;
  const session = newToken();
  await db.insert(sessions).values({ tokenHash: hash(session), email: row.email, expiresAt: new Date(Date.now() + DAYS * 86_400_000) });
  return session;
}
export async function setSessionCookie(session: string) {
  (await cookies()).set(COOKIE, session, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: DAYS * 86_400,
  });
}
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
  jar.delete(COOKIE);
}
export const getAdmin = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [s] = await db.select().from(sessions).where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date())));
  return s && adminEmails().includes(s.email) ? s.email : null; // removing someone from the list locks them out at once
});
/** Every admin page and every admin action calls this first. */
export async function requireAdmin() {
  const email = await getAdmin();
  if (!email) redirect("/admin/login");
  return email;
}
