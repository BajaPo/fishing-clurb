import * as SunCalc from "suncalc";
import type { Outing, Spot } from "@/db/schema";
import { etDay, etTime, formatClock } from "./time";

type SpotHours = Pick<Spot, "seasonStart" | "seasonEnd" | "opensAt" | "closesAt">;
/** Middle of Maryland. Sunrise varies by only a few minutes across the state. */
const MARYLAND = { lat: 39.05, lng: -76.8 };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const prettyDay = (mmdd: string) => `${MONTHS[Number(mmdd.slice(0, 2)) - 1]} ${Number(mmdd.slice(3))}`;

export function inSeason(mmdd: string, start: string, end: string) {
  if (!start || !end) return true;
  return start <= end ? mmdd >= start && mmdd <= end : mmdd >= start || mmdd <= end;
}

function prettyTime(value: string) {
  if (value === "sunrise" || value === "sunset") return value;
  const [h = 0, m = 0] = value.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}
export const seasonText = (s: SpotHours) =>
  s.seasonStart && s.seasonEnd ? `${prettyDay(s.seasonStart)} through ${prettyDay(s.seasonEnd)}` : "";
export const hoursText = (s: SpotHours) =>
  s.opensAt && s.closesAt ? `${prettyTime(s.opensAt)} to ${prettyTime(s.closesAt)}` : "";

/** Plain-language reasons the spot is closed at this time. Empty means it's open. */
export function closedReasons(spot: SpotHours, startsAt: Date, endsAt: Date): string[] {
  const reasons: string[] = [];
  const outside = [startsAt, endsAt].some((d) => !inSeason(etDay(d).slice(5), spot.seasonStart, spot.seasonEnd));
  if (outside) reasons.push(`This spot is only open for fishing ${seasonText(spot)}.`);

  const noon = new Date(startsAt); noon.setUTCHours(17, 0, 0, 0);
  const sun = SunCalc.getTimes(noon, MARYLAND.lat, MARYLAND.lng);
  const limit = (value: string) => {
    if (!value) return null;
    if (value !== "sunrise" && value !== "sunset") return { time: value, label: prettyTime(value) };
    const at = sun[value];
    return at ? { time: etTime(at), label: `${value} (about ${formatClock(at)})` } : null;
  };
  const opens = limit(spot.opensAt), closes = limit(spot.closesAt);
  if (opens && etTime(startsAt) < opens.time) reasons.push(`The outing starts before the spot opens at ${opens.label}.`);
  if (closes && (etTime(endsAt) > closes.time || etDay(startsAt) !== etDay(endsAt)))
    reasons.push(`The outing ends after the spot closes at ${closes.label}.`);
  return reasons;
}

/** An override only counts for the exact spot and time it was confirmed for. */
export const overrideKey = (o: Pick<Outing, "spotId" | "startsAt" | "endsAt">) =>
  `${o.spotId}|${o.startsAt.toISOString()}|${o.endsAt.toISOString()}`;
