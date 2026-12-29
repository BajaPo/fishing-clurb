import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { emails, type EmailAttachment } from "@/db/schema";
import nodemailer from "nodemailer";
import { emailReady, gmailReady } from "./env";

export type Message = {
  to: string; subject: string; html: string; text: string;
  attachments?: EmailAttachment[]; unsubscribeUrl?: string;
};

/** Saves an email to send. The same key is only ever saved once, so nobody gets it twice. */
export async function queueEmail(tx: Tx, dedupeKey: string, m: Message) {
  const rows = await tx.insert(emails).values({ dedupeKey, ...m }).onConflictDoNothing().returning({ id: emails.id });
  return rows.length > 0;
}

const MAX_ATTEMPTS = 5;

type Email = typeof emails.$inferSelect;
const unsubscribeHeaders = (e: Email): Record<string, string> | undefined => e.unsubscribeUrl
  ? { "List-Unsubscribe": `<${e.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined;

/** Gmail is the stopgap until the club has its own domain for Resend. */
const gmail = () => nodemailer.createTransport({
  host: "smtp.gmail.com", port: 465, secure: true, pool: true, maxConnections: 1,
  auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s/g, "") },
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
});
const sendWithGmail = (transport: ReturnType<typeof gmail>, e: Email) => transport.sendMail({
  from: { name: "The Bait & Switch Fishing Club", address: process.env.GMAIL_USER! },
  replyTo: process.env.EMAIL_REPLY_TO || undefined, to: e.to, subject: e.subject, html: e.html, text: e.text,
  headers: unsubscribeHeaders(e), attachments: e.attachments.map((a) => ({ ...a, contentType: "text/calendar; charset=utf-8" })),
});

async function sendWithResend(e: Email) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `club-email-${e.id}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM, to: [e.to], subject: e.subject, html: e.html, text: e.text,
      reply_to: process.env.EMAIL_REPLY_TO || undefined,
      attachments: e.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })),
      headers: unsubscribeHeaders(e),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** Sends waiting emails. Safe to run at the same time from several places. */
export async function flushEmails(limit = 40) {
  const live = emailReady();
  if (!live && process.env.NODE_ENV === "production") return; // stays queued until email is set up

  await db.update(emails).set({ status: "failed", lastError: "Too old to send" })
    .where(and(eq(emails.status, "pending"), lt(emails.createdAt, sql`now() - interval '2 days'`)));

  const due = db.select({ id: emails.id }).from(emails)
    .where(or(
      eq(emails.status, "pending"),
      and(eq(emails.status, "sending"), lt(emails.claimedAt, sql`now() - interval '10 minutes'`)),
    ))
    .orderBy(emails.id).limit(limit).for("update", { skipLocked: true });
  const claimed = await db.update(emails)
    .set({ status: "sending", claimedAt: new Date(), attempts: sql`${emails.attempts} + 1` })
    .where(inArray(emails.id, due)).returning();

  const transport = gmailReady() && claimed.length ? gmail() : null;
  for (const e of claimed.sort((a, b) => a.id - b.id)) {
    try {
      if (transport) await sendWithGmail(transport, e);
      else if (live) {
        await sendWithResend(e);
        await new Promise((r) => setTimeout(r, 250)); // stay under Resend's rate limit
      } else console.log(`\n--- DEV EMAIL to ${e.to}: ${e.subject}\n${e.text}\n---`);
      // Login links shouldn't sit in the database after sending.
      const scrub = e.dedupeKey.startsWith("login:") ? { html: "", text: "" } : {};
      await db.update(emails).set({ status: "sent", sentAt: new Date(), lastError: null, ...scrub }).where(eq(emails.id, e.id));
    } catch (err) {
      await db.update(emails)
        .set({ status: e.attempts >= MAX_ATTEMPTS ? "failed" : "pending", lastError: String(err).slice(0, 400) })
        .where(eq(emails.id, e.id));
    }
  }
  transport?.close();
}
