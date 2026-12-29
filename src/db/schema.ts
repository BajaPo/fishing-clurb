import { sql } from "drizzle-orm";
import {
  boolean, date, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const WATER_TYPES = ["nontidal", "tidal"] as const;
export const SEATING = ["covered_at_water", "covered_nearby", "open_pier_benches", "bring_chair"] as const;
export const AUDIENCES = ["public", "group", "private"] as const;
export const OUTING_STATUSES = ["draft", "scheduled", "changed", "canceled", "completed"] as const;
export const LICENSE_MODES = ["normal", "free_day", "license_free_area"] as const;
export const RSVP_STATUSES = ["confirmed", "awaiting_payment", "waitlisted", "offered", "canceled", "expired"] as const;
export const TOPICS = ["new_outings", "polls", "stocked_waters"] as const;

export const spots = pgTable("spots", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  county: text("county").notNull().default(""),
  mapUrl: text("map_url").notNull().default(""),
  waterType: text("water_type", { enum: WATER_TYPES }).notNull(),
  seating: text("seating", { enum: SEATING }).notNull(),
  seatingNotes: text("seating_notes").notNull().default(""),
  parkingNotes: text("parking_notes").notNull().default(""),
  accessNotes: text("access_notes").notNull().default(""),
  /** "MM-DD". Both empty means open all year. */
  seasonStart: text("season_start").notNull().default(""),
  seasonEnd: text("season_end").notNull().default(""),
  /** "sunrise" / "sunset" / "HH:MM" / "" when unknown. */
  opensAt: text("opens_at").notNull().default(""),
  closesAt: text("closes_at").notNull().default(""),
  /** One rule per line. */
  rules: text("rules").notNull().default(""),
  rulesUrl: text("rules_url").notNull().default(""),
  /** Admin only. Never sent to the public site. */
  adminNotes: text("admin_notes").notNull().default(""),
  /** False means NEEDS REVIEW: outings here can't be published. */
  published: boolean("published").notNull().default(false),
  lastVerified: date("last_verified", { mode: "string" }),
  createdAt: createdAt(),
});

export const outings = pgTable("outings", {
  /** Random, so a private outing's web address gives nothing away. */
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  spotId: integer("spot_id").notNull().references(() => spots.id),
  audience: text("audience", { enum: AUDIENCES }).notNull().default("public"),
  groupName: text("group_name").notNull().default(""),
  inviteCode: text("invite_code").notNull().default(""),
  hidden: boolean("hidden").notNull().default(false),
  targetSpecies: text("target_species").notNull().default(""),
  troutTarget: boolean("trout_target").notNull().default(false),
  whatToBring: text("what_to_bring").notNull().default(""),
  meetingNotes: text("meeting_notes").notNull().default(""),
  /** Most people who can fish, and most people overall (fishing + socializing). */
  fishCapacity: integer("fish_capacity").notNull(),
  totalCapacity: integer("total_capacity").notNull(),
  waitlistEnabled: boolean("waitlist_enabled").notNull().default(true),
  licenseMode: text("license_mode", { enum: LICENSE_MODES }).notNull().default("normal"),
  status: text("status", { enum: OUTING_STATUSES }).notNull().default("draft"),
  /** Which exact spot + time a closed-season override was confirmed for. */
  closedOverrideFor: text("closed_override_for").notNull().default(""),
  /** Set when a published outing moves or is canceled, until guests are told. */
  pendingNotice: text("pending_notice", { enum: ["changed", "canceled"] }),
  noticeVersion: integer("notice_version").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("outings_starts_at").on(t.startsAt)]);

export const rsvps = pgTable("rsvps", {
  id: serial("id").primaryKey(),
  outingId: text("outing_id").notNull().references(() => outings.id, { onDelete: "cascade" }),
  /** The guest's private link. */
  token: text("token").notNull().unique(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  notes: text("notes").notNull().default(""),
  status: text("status", { enum: RSVP_STATUSES }).notNull(),
  offerExpiresAt: ts("offer_expires_at"),
  /** When an unpaid gear rental gives up its spot. */
  paymentDue: ts("payment_due"),
  /** No longer used: replaced by waiver_signatures. */
  waiverVersion: integer("waiver_version"),
  waiverAcceptedAt: ts("waiver_accepted_at"),
  createdAt: createdAt(),
}, (t) => [
  index("rsvps_outing").on(t.outingId),
  uniqueIndex("rsvps_one_active_per_email").on(t.outingId, t.email)
    .where(sql`status in ('confirmed','awaiting_payment','waitlisted','offered')`),
]);

export const attendees = pgTable("attendees", {
  id: serial("id").primaryKey(),
  rsvpId: integer("rsvp_id").notNull().references(() => rsvps.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  activity: text("activity", { enum: ["fish", "socialize"] }).notNull(),
  is16Plus: boolean("is_16_plus").notNull(),
  isAdult: boolean("is_adult").notNull().default(true),
  /** The private link this person (or their guardian) signs the waiver with. */
  signToken: text("sign_token").notNull().unique().default(sql`gen_random_uuid()::text`),
  /** null when the question doesn't apply. */
  license: text("license", { enum: ["yes", "no", "unsure"] }),
  gear: text("gear", { enum: ["own", "rent"] }),
  wantsHelp: boolean("wants_help").notNull().default(false),
  checkedInAt: ts("checked_in_at"),
}, (t) => [index("attendees_rsvp").on(t.rsvpId)]);

export const rentalItems = pgTable("rental_items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** null until a price is set. Items without a price are never offered. */
  priceCents: integer("price_cents"),
  quantity: integer("quantity").notNull().default(0),
  active: boolean("active").notNull().default(false),
  /** Keep taking requests when stock runs out, while there's a business day to buy more. */
  buyMore: boolean("buy_more").notNull().default(false),
  createdAt: createdAt(),
});

export const attendeeRentals = pgTable("attendee_rentals", {
  attendeeId: integer("attendee_id").notNull().references(() => attendees.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => rentalItems.id),
  /** Price when they booked, so later price changes don't surprise anyone. */
  priceCents: integer("price_cents").notNull(),
}, (t) => [primaryKey({ columns: [t.attendeeId, t.itemId] })]);

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  rsvpId: integer("rsvp_id").notNull().references(() => rsvps.id, { onDelete: "cascade" }),
  method: text("method", { enum: ["square", "manual"] }).notNull(),
  orderId: text("order_id").unique(),
  linkId: text("link_id"),
  url: text("url"),
  amountCents: integer("amount_cents").notNull(),
  status: text("status", { enum: ["pending", "paid", "void"] }).notNull().default("pending"),
  /** When we last asked Square about it. */
  checkedAt: ts("checked_at"),
  paidAt: ts("paid_at"),
  refundedAt: ts("refunded_at"),
  createdAt: createdAt(),
}, (t) => [index("payments_rsvp").on(t.rsvpId)]);

/** Signed waivers. They outlive the RSVP, and keep the exact text that was signed. */
export const waiverSignatures = pgTable("waiver_signatures", {
  id: serial("id").primaryKey(),
  attendeeId: integer("attendee_id").unique().references(() => attendees.id, { onDelete: "set null" }),
  outingId: text("outing_id").references(() => outings.id, { onDelete: "set null" }),
  event: text("event").notNull(),
  role: text("role", { enum: ["adult", "guardian"] }).notNull(),
  guestName: text("guest_name").notNull(),
  signerName: text("signer_name").notNull(),
  signerEmail: text("signer_email").notNull(),
  emergencyName: text("emergency_name").notNull(),
  emergencyPhone: text("emergency_phone").notNull(),
  stayingAdult: text("staying_adult").notNull().default(""),
  signature: text("signature").notNull(),
  photosOk: boolean("photos_ok").notNull(),
  waiverVersion: integer("waiver_version").notNull(),
  waiverText: text("waiver_text").notNull(),
  signedAt: ts("signed_at").notNull(),
});

export const subscribers = pgTable("subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  token: text("token").notNull().unique(),
  status: text("status", { enum: ["pending", "confirmed", "unsubscribed"] }).notNull().default("pending"),
  topics: text("topics").array().notNull(),
  confirmedAt: ts("confirmed_at"),
  createdAt: createdAt(),
});

export type EmailAttachment = { filename: string; content: string };

/** Every email is written here first. The unique key is what prevents duplicates. */
export const emails = pgTable("emails", {
  id: serial("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  text: text("text").notNull(),
  attachments: jsonb("attachments").$type<EmailAttachment[]>().notNull().default([]),
  unsubscribeUrl: text("unsubscribe_url"),
  status: text("status", { enum: ["pending", "sending", "sent", "failed"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  claimedAt: ts("claimed_at"),
  sentAt: ts("sent_at"),
  createdAt: createdAt(),
}, (t) => [index("emails_status").on(t.status)]);

export const loginTokens = pgTable("login_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetsAt: ts("resets_at").notNull(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export type Spot = typeof spots.$inferSelect;
export type Outing = typeof outings.$inferSelect;
export type Rsvp = typeof rsvps.$inferSelect;
export type Attendee = typeof attendees.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type WaiverSignature = typeof waiverSignatures.$inferSelect;
export type RentalItem = typeof rentalItems.$inferSelect;
