import { db } from "@/db";
import { loadOuting } from "@/lib/booking";
import { outingIcs } from "@/lib/ics";
import { getPublicOuting } from "@/lib/public-outings";

export async function GET(_: Request, { params }: RouteContext<"/outings/[id]/calendar.ics">) {
  const { id } = await params;
  const seen = await getPublicOuting(id);
  const full = seen && !seen.locked ? await loadOuting(db, id) : null;
  if (!full) return new Response("Not found", { status: 404 });
  return new Response(outingIcs(full.outing, full.spot), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="outing.ics"', "Cache-Control": "private, no-store" },
  });
}
