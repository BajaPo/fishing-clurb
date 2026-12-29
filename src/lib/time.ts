import { DateTime } from "luxon";

export const ZONE = "America/New_York";
const et = (d: Date) => DateTime.fromJSDate(d, { zone: ZONE }).setLocale("en-US");

/** "2027-04-10" + "10:00" in Maryland → an exact moment. */
export function etToDate(day: string, time: string): Date {
  const dt = DateTime.fromISO(`${day}T${time}`, { zone: ZONE });
  if (!dt.isValid) throw new Error("Invalid date or time");
  return dt.toJSDate();
}
export const etDay = (d: Date) => et(d).toFormat("yyyy-MM-dd");
export const etTime = (d: Date) => et(d).toFormat("HH:mm");
export const formatDay = (d: Date) => et(d).toFormat("cccc, LLLL d, yyyy");
export const formatShortDay = (d: Date) => et(d).toFormat("ccc, LLL d");
export const formatClock = (d: Date) => et(d).toFormat("h:mm a").replace(":00", "");
export const formatRange = (a: Date, b: Date) => `${formatClock(a)} to ${formatClock(b)}`;
export const formatStamp = (d: Date) => et(d).toFormat("ccc, LLL d 'at' h:mm a");
export const addWeeks = (d: Date, weeks: number) => et(d).plus({ weeks }).toJSDate();
/**
 * The last business day (Monday to Friday) before an outing. Gear requests that mean
 * buying more must come in before this day starts, which leaves the whole day to shop.
 */
export function buyDay(startsAt: Date): Date {
  let day = et(startsAt).startOf("day").minus({ days: 1 });
  while (day.weekday > 5) day = day.minus({ days: 1 });
  return day.toJSDate();
}
export const dayBounds = (d: Date) => ({ from: et(d).startOf("day").toJSDate(), to: et(d).endOf("day").toJSDate() });
