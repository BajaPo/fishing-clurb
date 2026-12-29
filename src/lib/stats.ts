import type { FullRsvp } from "./booking";

export function summarize(list: FullRsvp[]) {
  const people = list.filter((r) => r.status === "confirmed").flatMap((r) => r.people);
  const count = (fn: (p: (typeof people)[number]) => boolean) => people.filter(fn).length;
  const packing = new Map<string, { name: string; n: number; cents: number }>();
  for (const r of people.flatMap((p) => p.rentals)) {
    const row = packing.get(String(r.itemId)) ?? { name: r.name, n: 0, cents: 0 };
    row.n++; row.cents += r.priceCents; packing.set(String(r.itemId), row);
  }
  return {
    total: people.length, fishing: count((p) => p.activity === "fish"), socializing: count((p) => p.activity === "socialize"),
    licensed: count((p) => p.license === "yes"), needsLicense: count((p) => p.license === "no"), unsure: count((p) => p.license === "unsure"),
    ownGear: count((p) => p.gear === "own"), renting: count((p) => p.gear === "rent"), wantsHelp: count((p) => p.wantsHelp),
    under16: count((p) => !p.is16Plus), unsigned: list.filter((r) => r.status === "confirmed" && r.waiverOn).flatMap((r) => r.people).filter((p) => !p.signed).length,
    unpaid: list.filter((r) => r.status === "awaiting_payment").reduce((n, r) => n + r.people.length, 0),
    checkedIn: count((p) => Boolean(p.checkedInAt)),
    waiting: list.filter((r) => r.status === "waitlisted" || r.status === "offered").reduce((n, r) => n + r.people.length, 0),
    packing: [...packing.values()],
  };
}

/** Quotes every cell, and stops spreadsheets from running text that looks like a formula. */
export const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
export const toCsv = (rows: unknown[][]) => "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
