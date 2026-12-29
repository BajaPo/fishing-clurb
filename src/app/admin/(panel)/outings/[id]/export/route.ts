import { db } from "@/db";
import { getAdmin } from "@/lib/auth";
import { loadOuting, loadRsvps } from "@/lib/booking";
import { toCsv } from "@/lib/stats";
import { etDay } from "@/lib/time";

export async function GET(_: Request, { params }: RouteContext<"/admin/outings/[id]/export">) {
  if (!(await getAdmin())) return new Response("Not allowed", { status: 401 });
  const { id } = await params;
  const found = await loadOuting(db, id);
  if (!found) return new Response("Not found", { status: 404 });
  const rows = (await loadRsvps(db, { outingId: id })).flatMap((r) => r.people.map((p) => [
    p.name, r.status, r.name, r.email, r.phone, p.activity, p.isAdult ? "18+" : p.is16Plus ? "16-17" : "under 16", p.license ?? "", p.gear ?? "",
    p.rentals.map((x) => x.name).join("; "), (p.rentals.reduce((n, x) => n + x.priceCents, 0) / 100).toFixed(2),
    p.wantsHelp ? "yes" : "no", p.checkedInAt ? "yes" : "no", p.signed ? "yes" : "no", p.signed?.signerName ?? "", p.signed ? `${p.signed.emergencyName}, ${p.signed.emergencyPhone}` : "", p.signed?.stayingAdult ?? "", p.signed ? (p.signed.photosOk ? "yes" : "no") : "", r.notes,
  ]));
  return new Response(toCsv([["Name", "RSVP status", "Booked by", "Email", "Phone", "Activity", "Age group", "License", "Gear", "Rentals", "Gear total ($)", "Wants help", "Checked in", "Waiver signed", "Signed by", "Emergency contact", "Adult staying with child", "Photos OK", "Notes"], ...rows]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="outing-${etDay(found.outing.startsAt)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
