import Link from "next/link";
import type { PublicOuting } from "@/lib/public-outings";
import { SEATING_LABELS, STATUS_LABELS } from "@/lib/labels";
import { formatRange } from "@/lib/time";

export function Badges({ o }: { o: Pick<PublicOuting, "badge" | "status"> }) {
  return (
    <p className="flex flex-wrap gap-2">
      <span className="label rounded-full bg-club px-3 py-1.5 text-white">{o.badge}</span>
      {o.status !== "scheduled" && (
        <span className={`label rounded-full border-2 px-3 py-1 ${o.status === "canceled" ? "border-stop text-stop" : "border-black"}`}>
          {o.status === "changed" ? "Time or place changed" : STATUS_LABELS[o.status]}
        </span>
      )}
    </p>
  );
}

export function spotsLeft(o: { fishLeft: number; totalLeft: number; waitlistEnabled: boolean }) {
  if (!o.totalLeft) return o.waitlistEnabled ? "Full. Join the waitlist." : "Full";
  if (!o.fishLeft) return `Fishing spots are full. Room for ${o.totalLeft} more to hang out.`;
  const social = o.totalLeft > o.fishLeft ? ` Room for ${o.totalLeft} people in all.` : "";
  return `${o.fishLeft} fishing ${o.fishLeft === 1 ? "spot" : "spots"} left.${social}`;
}

export const canRsvp = (o: PublicOuting, now: Date) =>
  !o.locked && (o.status === "scheduled" || o.status === "changed") && o.startsAt > now && (o.totalLeft > 0 || o.waitlistEnabled);

export function OutingCard({ o }: { o: PublicOuting }) {
  return (
    <li className="relative space-y-2 border-t-2 border-black py-6">
      <Badges o={o} />
      <h3 className="display text-[1.7rem]">
        <Link href={`/outings/${o.id}`} className="after:absolute after:inset-0 hover:underline">{o.locked ? "private outing" : o.title.toLowerCase()}</Link>
      </h3>
      <p className="font-bold">{o.day}{!o.locked && `, ${formatRange(o.startsAt, o.endsAt)}`}</p>
      {o.locked ? <p>Got an invite code? Open this outing to enter it.</p> : (
        <>
          <p>{o.spot.name}</p>
          <p className="hint">Seating: {SEATING_LABELS[o.spot.seating]}{o.status !== "canceled" && ` · ${spotsLeft(o)}`}</p>
        </>
      )}
    </li>
  );
}
