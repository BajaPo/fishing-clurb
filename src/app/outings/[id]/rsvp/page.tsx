import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { submitRsvp } from "@/app/actions";
import { canRsvp, spotsLeft } from "@/components/outing-bits";
import { RsvpForm } from "@/components/rsvp-form";
import { db } from "@/db";
import { getGear, rentalsClosed } from "@/lib/booking";
import { licenseInfo } from "@/lib/labels";
import { getPublicOuting } from "@/lib/public-outings";
import { endOfDayBefore, formatRange, gearDeadline } from "@/lib/time";

export const metadata: Metadata = { title: "RSVP", robots: { index: false } };

export default async function RsvpPage({ params }: PageProps<"/outings/[id]/rsvp">) {
  const { id } = await params;
  const o = await getPublicOuting(id);
  if (!o) notFound();
  if (o.locked || !canRsvp(o, new Date())) redirect(`/outings/${id}`);
  const gear = (await getGear(db, o)).map((g) => ({ id: g.id, name: g.name, description: g.description, priceCents: g.priceCents, canOrder: g.canOrder, left: Math.max(0, g.left) }));
  return (
    <>
      <h1 className="pt-2">count me in</h1>
      <p className="mt-4 text-xl font-bold">{o.title}</p>
      <p>{o.day}, {formatRange(o.startsAt, o.endsAt)}<br />{o.spot.name}</p>
      <p className="mt-2 mb-8">{spotsLeft(o)} The outing itself is free. <Link href={`/outings/${id}`}>See the details</Link></p>
      <RsvpForm mode="new" submit={submitRsvp.bind(null, id)} license={licenseInfo({ ...o.spot, ...o })} gear={gear} rentalsClosed={rentalsClosed(o)} payBy={endOfDayBefore(gearDeadline(o.startsAt))} />
    </>
  );
}
