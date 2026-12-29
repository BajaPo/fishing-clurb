import { db } from "@/db";
import { loadOuting, loadRsvp } from "@/lib/booking";
import { outingIcs } from "@/lib/ics";

export async function GET(_: Request, { params }: RouteContext<"/rsvp/[token]/calendar.ics">) {
  const r = await loadRsvp(db, { token: (await params).token });
  if (!r) return new Response("Not found", { status: 404 });
  const { outing, spot } = (await loadOuting(db, r.outingId))!;
  return new Response(outingIcs(outing, spot), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="outing.ics"', "Cache-Control": "private, no-store" },
  });
}
