import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendees, outings, rsvps, waiverSignatures } from "@/db/schema";
import type { Result } from "./booking";
import { queueEmail } from "./mailer";
import { emailField } from "./rsvp-schema";
import { fillWaiver, getWaiver } from "./settings";
import { signedEmail } from "./templates";
import { formatDay } from "./time";

const field = (message: string, max = 120) => z.string().trim().min(1, message).max(max);
const ticked = (message: string) => z.literal("on", message);
const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ") === b.toLowerCase().replace(/\s+/g, " ");

export const signSchema = z.object({
  agree: ticked("Tick the box to agree to the waiver."),
  release: ticked("Tick the box to confirm you've read Section 6."),
  childName: z.string().trim().max(120).default(""),
  stayingAdult: z.string().trim().max(120).default(""),
  signerName: field("Enter your full legal name."),
  email: emailField,
  emergencyName: field("Enter an emergency contact name."),
  emergencyPhone: field("Enter an emergency contact phone number.", 40),
  signature: field("Type your full legal name to sign."),
  photos: z.string().optional().transform((v) => v === "on"),
}).refine((v) => same(v.signature, v.signerName), "Your signature has to match your full legal name.");

export async function loadSigner(token: string) {
  const [row] = await db.select({ person: attendees, rsvp: rsvps, outing: outings, signed: waiverSignatures }).from(attendees)
    .innerJoin(rsvps, eq(rsvps.id, attendees.rsvpId)).innerJoin(outings, eq(outings.id, rsvps.outingId))
    .leftJoin(waiverSignatures, eq(waiverSignatures.attendeeId, attendees.id)).where(eq(attendees.signToken, token));
  return row ?? null;
}

export async function signWaiver(token: string, f: z.infer<typeof signSchema>, now = new Date()): Promise<Result> {
  const [found, waiver] = [await loadSigner(token), await getWaiver()];
  if (!found || !waiver) return { ok: false, error: "This signing link doesn't work any more." };
  const { person, rsvp, outing: o } = found;
  if (rsvp.status === "canceled" || rsvp.status === "expired" || o.status === "canceled") return { ok: false, error: "This RSVP isn't active any more." };
  const minor = !person.isAdult;
  if (minor && !f.childName) return { ok: false, error: "Enter the child's full name." };
  if (minor && !f.stayingAdult) return { ok: false, error: "Enter the adult who's staying with the child." };
  return db.transaction(async (tx) => {
    // A second tap changes nothing: the first signature stands.
    const [row] = await tx.insert(waiverSignatures).values({
      attendeeId: person.id, outingId: o.id, event: `${o.title}, ${formatDay(o.startsAt)}`, role: minor ? "guardian" : "adult",
      guestName: minor ? f.childName : f.signerName, signerName: f.signerName, signerEmail: f.email,
      emergencyName: f.emergencyName, emergencyPhone: f.emergencyPhone, stayingAdult: minor ? f.stayingAdult : "",
      signature: f.signature, photosOk: f.photos, waiverVersion: waiver.version, waiverText: fillWaiver(waiver.text), signedAt: now,
    }).onConflictDoNothing().returning();
    if (row) await queueEmail(tx, `signed:${row.id}`, signedEmail(row));
    return { ok: true as const };
  });
}

