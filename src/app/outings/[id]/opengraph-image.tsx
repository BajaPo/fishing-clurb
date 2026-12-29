import { shareImage } from "@/lib/og";
import { getPublicOuting } from "@/lib/public-outings";
import { formatRange } from "@/lib/time";

export const alt = "Outing details";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const o = await getPublicOuting((await params).id);
  if (!o) return shareImage("Free outings in Maryland", "Come fish with us", []);
  // Private outings share only the date and badge, even for someone who has the code.
  if (o.locked || o.audience === "private") return shareImage(o.badge, "Private outing", [o.day]);
  return shareImage(o.status === "canceled" ? "Canceled" : o.badge, o.title, [`${o.day}, ${formatRange(o.startsAt, o.endsAt)}`, o.spot.name]);
}
