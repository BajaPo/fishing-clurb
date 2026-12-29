import { describe, expect, it } from "vitest";
import { outingIcs } from "@/lib/ics";
import { licenseInfo } from "@/lib/labels";
import { toPublic } from "@/lib/public-outings";
import { asks, cleanPerson, rsvpSchema } from "@/lib/rsvp-schema";
import { closedReasons, inSeason, overrideKey } from "@/lib/season";
import { publishBlockers } from "@/lib/outing-admin";
import { csvCell } from "@/lib/stats";
import { etToDate, formatRange } from "@/lib/time";
import type { Outing, Spot } from "@/db/schema";
import { fisher, party, socializer } from "./helpers";

const cash = { id: 1, name: "Secret Cove", address: "99 Hidden Way", seasonStart: "04-01", seasonEnd: "09-30", opensAt: "sunrise", closesAt: "sunset", published: true, parkingNotes: "Behind the secret barn", rules: "Hidden rule" } as Spot;
const at = (day: string, a = "10:00", b = "14:00") => ({ startsAt: etToDate(day, a), endsAt: etToDate(day, b) });
const outing = (over: Partial<Outing> = {}) => ({ id: "abc", title: "Covert carp", spotId: 1, status: "draft", audience: "public", groupName: "", inviteCode: "", closedOverrideFor: "", fishCapacity: 10, totalCapacity: 20, noticeVersion: 0, meetingNotes: "", ...at("2027-04-10"), ...over }) as Outing;

describe("RSVP questions", () => {
  it("skips license and gear for people who are only socializing", () => {
    expect(asks({ activity: "socialize", age: "adult" }, true)).toEqual({ license: false, gear: false });
    expect(cleanPerson(socializer({ license: "no", gear: "rent", rentals: [1], wantsHelp: true }), true))
      .toMatchObject({ license: null, gear: null, rentals: [], wantsHelp: false });
  });
  it("asks about a license only for people 16+ who fish where one is needed", () => {
    expect(asks({ activity: "fish", age: "adult" }, true).license).toBe(true);
    expect(asks({ activity: "fish", age: "teen" }, true).license).toBe(true);
    expect(asks({ activity: "fish", age: "child" }, true).license).toBe(false);
    expect(asks({ activity: "fish", age: "adult" }, false).license).toBe(false);
  });
  it("rejects missing answers", () => {
    expect(cleanPerson(fisher({ license: null }), true)).toHaveProperty("error");
    expect(cleanPerson(fisher({ gear: null }), true)).toHaveProperty("error");
    expect(cleanPerson(fisher({ gear: "rent" }), true)).toHaveProperty("error");
  });
  it("needs an adult and a sensible group size", () => {
    expect(rsvpSchema.safeParse({ ...party([fisher()]), isAdult: false }).success).toBe(false);
    expect(rsvpSchema.safeParse(party(Array(7).fill(fisher()))).success).toBe(false);
    expect(rsvpSchema.safeParse(party([fisher({ age: "teen" })])).success).toBe(false);
    expect(rsvpSchema.safeParse(party([])).success).toBe(false);
  });
  it("names the right license for the water, and mentions trout only when relevant", () => {
    const base = { licenseMode: "normal", troutTarget: false } as const;
    expect(licenseInfo({ ...base, waterType: "nontidal" }).text).toMatch(/nontidal fishing license/);
    expect(licenseInfo({ ...base, waterType: "tidal" }).text).toMatch(/Chesapeake Bay & Coastal Sport license/);
    expect(licenseInfo({ ...base, waterType: "nontidal" }).text).not.toMatch(/trout/);
    expect(licenseInfo({ ...base, waterType: "nontidal", troutTarget: true }).text).toMatch(/trout stamp/);
    expect(licenseInfo({ ...base, waterType: "tidal", licenseMode: "free_day" }).required).toBe(false);
    expect(licenseInfo({ ...base, waterType: "tidal", licenseMode: "license_free_area" }).text).toMatch(/registration/);
  });
});

describe("closed seasons", () => {
  it("knows open and closed dates, including the edges and seasons that cross New Year", () => {
    expect(closedReasons(cash, ...Object.values(at("2027-04-01")) as [Date, Date])).toEqual([]);
    expect(closedReasons(cash, ...Object.values(at("2027-09-30")) as [Date, Date])).toEqual([]);
    expect(closedReasons(cash, ...Object.values(at("2027-03-31")) as [Date, Date])).toHaveLength(1);
    expect(inSeason("01-15", "11-01", "02-28")).toBe(true);
    expect(inSeason("06-15", "11-01", "02-28")).toBe(false);
  });
  it("catches times outside sunrise to sunset or posted hours", () => {
    const early = at("2027-04-10", "05:00", "09:00"), late = at("2027-04-10", "17:00", "21:00");
    expect(closedReasons(cash, early.startsAt, early.endsAt)[0]).toMatch(/before the spot opens at sunrise/);
    expect(closedReasons(cash, late.startsAt, late.endsAt)[0]).toMatch(/after the spot closes at sunset/);
    const { startsAt, endsAt } = at("2027-04-10", "07:00", "09:00");
    expect(closedReasons({ ...cash, opensAt: "08:00", closesAt: "16:00" }, startsAt, endsAt)[0]).toMatch(/8 AM/);
  });
  it("blocks publishing until confirmed, and only for that exact time", () => {
    const now = new Date("2027-01-01");
    const closed = outing(at("2027-03-20"));
    expect(publishBlockers(closed, cash, now).closed).toHaveLength(1);
    const ok = { ...closed, closedOverrideFor: overrideKey(closed) };
    expect(publishBlockers(ok, cash, now).closed).toEqual([]);
    expect(publishBlockers({ ...ok, ...at("2027-03-21") }, cash, now).closed).toHaveLength(1);
  });
  it("blocks publishing at a spot that still needs review", () => {
    expect(publishBlockers(outing(), { ...cash, published: false }, new Date("2027-01-01")).blockers).toHaveLength(1);
  });
});

describe("private outings", () => {
  const priv = outing({ audience: "private", groupName: "Book club", inviteCode: "ABC234", status: "scheduled", meetingNotes: "By the oak" });
  it("reveals the date and badge and nothing else", () => {
    const seen = toPublic(priv, cash, false, { fishing: 0, total: 0 });
    expect(seen).toEqual({ locked: true, id: "abc", badge: "Private: Book club", day: "Saturday, April 10, 2027", status: "scheduled" });
  });
  it("never includes the code, even when unlocked", () => {
    expect(JSON.stringify(toPublic(priv, cash, true, { fishing: 0, total: 0 }))).not.toMatch(/ABC234/);
  });
});

describe("small helpers", () => {
  it("reads times as Maryland time all year", () => {
    expect(etToDate("2027-04-10", "10:00").toISOString()).toBe("2027-04-10T14:00:00.000Z");
    expect(etToDate("2027-12-10", "10:00").toISOString()).toBe("2027-12-10T15:00:00.000Z");
    expect(formatRange(at("2027-04-10").startsAt, at("2027-04-10").endsAt)).toBe("10 AM to 2 PM");
  });
  it("writes calendar files that escape text and mark cancellations", () => {
    const file = outingIcs(outing({ title: "Worms, hooks; fun", status: "canceled" }), cash);
    expect(file).toContain("SUMMARY:Canceled: Worms\\, hooks\\; fun");
    expect(file).toContain("STATUS:CANCELLED");
    expect(file.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
  it("stops spreadsheet formulas in exports", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });
});
