import type { Outing, Spot } from "@/db/schema";
import { siteUrl } from "./env";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Calendar files limit lines to 75 bytes. */
function fold(line: string) {
  const out: string[] = []; let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = " "; }
    cur += ch;
  }
  return [...out, cur].join("\r\n");
}

export function outingIcs(o: Outing, spot: Spot) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bait and Switch Fishing Club//EN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${o.id}@bait-and-switch-fishing-club`,
    `SEQUENCE:${o.noticeVersion}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(o.startsAt)}`,
    `DTEND:${stamp(o.endsAt)}`,
    `SUMMARY:${esc(`${o.status === "canceled" ? "Canceled: " : ""}${o.title}`)}`,
    `LOCATION:${esc(`${spot.name}, ${spot.address}`)}`,
    `DESCRIPTION:${esc([o.meetingNotes, `${siteUrl()}/outings/${o.id}`].filter(Boolean).join("\n"))}`,
    `STATUS:${o.status === "canceled" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
