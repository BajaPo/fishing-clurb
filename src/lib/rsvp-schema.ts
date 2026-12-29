import { z } from "zod";

export const MAX_PARTY = 6;
const line = (max: number) => z.string().trim().max(max).refine((s) => !/[\r\n]/.test(s), "Use a single line.");
export const emailField = z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email address."));

export const personSchema = z.object({
  name: line(80).pipe(z.string().min(1, "Enter a name.")),
  activity: z.enum(["fish", "socialize"], "Choose fishing or socializing."),
  is16Plus: z.boolean("Tell us if this person is 16 or older."),
  license: z.enum(["yes", "no", "unsure"]).nullable().default(null),
  gear: z.enum(["own", "rent"]).nullable().default(null),
  rentals: z.array(z.number().int().positive()).max(20).default([]),
  wantsHelp: z.boolean().default(false),
});

export const rsvpSchema = z.object({
  email: emailField,
  phone: line(40).default(""),
  people: z.array(personSchema).min(1).max(MAX_PARTY, `One RSVP can cover up to ${MAX_PARTY} people.`),
  notes: z.string().trim().max(1000).default(""),
  isAdult: z.literal(true, "An adult (18 or older) must make the RSVP."),
  waiver: z.boolean().default(false),
  joinList: z.boolean().default(false),
});
export type RsvpInput = z.infer<typeof rsvpSchema>;
export type PersonInput = z.infer<typeof personSchema>;

/** Which follow-up questions apply to a person. The form and the server share this. */
export const asks = (p: { activity?: string | null; is16Plus?: boolean | null }, licenseRequired: boolean) => ({
  license: p.activity === "fish" && p.is16Plus === true && licenseRequired,
  gear: p.activity === "fish",
});

/** Drops answers to questions that don't apply and rejects missing ones. */
export function cleanPerson(p: PersonInput, licenseRequired: boolean): PersonInput | { error: string } {
  const q = asks(p, licenseRequired);
  if (q.license && !p.license) return { error: `Answer the fishing license question for ${p.name}.` };
  if (q.gear && !p.gear) return { error: `Tell us if ${p.name} has gear or needs to rent.` };
  const rentals = q.gear && p.gear === "rent" ? [...new Set(p.rentals)] : [];
  if (q.gear && p.gear === "rent" && !rentals.length) return { error: `Choose what ${p.name} wants to rent.` };
  return { ...p, license: q.license ? p.license : null, gear: q.gear ? p.gear : null, rentals, wantsHelp: q.gear && p.wantsHelp };
}
