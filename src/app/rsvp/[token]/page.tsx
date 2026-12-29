import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cancelMyRsvp, claimOffer, editRsvp } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { RsvpForm } from "@/components/rsvp-form";
import { db } from "@/db";
import { getGear, isOpen, loadOuting, loadRsvp, refreshWaitlist } from "@/lib/booking";
import { emailReady } from "@/lib/env";
import { LICENSE_URL, licenseInfo, mapLink, money } from "@/lib/labels";
import { flushEmails } from "@/lib/mailer";
import { getWaiver } from "@/lib/settings";
import { formatDay, formatRange, formatStamp } from "@/lib/time";

export const metadata: Metadata = { title: "Your RSVP", robots: { index: false, follow: false } };

export default async function ManageRsvp({ params, searchParams }: PageProps<"/rsvp/[token]">) {
  const { token } = await params;
  const first = await loadRsvp(db, { token });
  if (!first) notFound();
  if (first.status === "offered") await refreshWaitlist(first.outingId); // drop the offer if its time is up
  const r = first.status === "offered" ? (await loadRsvp(db, { token }))! : first;
  if (first.status === "offered") after(() => flushEmails());
  const { outing: o, spot: s } = (await loadOuting(db, r.outingId))!;
  const saved = (await searchParams).saved === "1";
  const open = isOpen(o), active = ["confirmed", "waitlisted", "offered"].includes(r.status);
  const license = licenseInfo({ ...s, ...o });
  const waiver = await getWaiver();
  const total = r.people.flatMap((p) => p.rentals).reduce((n, x) => n + x.priceCents, 0);
  const needs = r.people.filter((p) => p.license === "no" || p.license === "unsure").map((p) => p.name);
  const title = o.status === "canceled" ? "this outing is canceled"
    : { confirmed: "you're on the list!", waitlisted: "you're on the waitlist", offered: "a spot opened up!", canceled: "your RSVP is canceled", expired: "this offer ran out" }[r.status];
  return (
    <>
      <h1 className="pt-2">{title}</h1>
      <p className="mt-4 text-xl font-bold">{o.title}</p>
      <p>{formatDay(o.startsAt)}, {formatRange(o.startsAt, o.endsAt)}<br />{s.name}, {s.address}<br /><a href={mapLink(s)}>Open the map</a></p>
      {saved && active && <p role="status" className="mt-5 rounded-lg border-2 border-club bg-wash p-4">
        <b>Saved.</b> {emailReady() ? `We're emailing the details to ${r.email}.` : "Email isn't switched on yet, so bookmark this page to change your RSVP later."}</p>}

      {r.status === "waitlisted" && open && <p className="mt-5">You don&apos;t have a spot yet. If room opens up for your group, we&apos;ll email you an offer.</p>}
      {(r.status === "expired" || r.status === "canceled") && open && <p className="mt-5"><Link href={`/outings/${o.id}`} className="btn">Back to the outing</Link></p>}
      {r.status === "offered" && open && (
        <div className="panel mt-6"><p className="mb-4">There&apos;s room for your group. Claim it by <b>{formatStamp(r.offerExpiresAt!)}</b>.</p>
          <ActionForm action={claimOffer.bind(null, token)} submit="Claim my spot" /></div>
      )}
      {r.status === "confirmed" && open && (
        <div className="panel mt-6 space-y-3">
          <p>{r.people.length === 1 ? "1 person" : `${r.people.length} people`}: {r.people.map((p) => p.name).join(", ")}</p>
          <p>The outing is free.{total > 0 && <> <b>Gear to pay for in person: {money(total)}.</b></>}</p>
          {needs.length > 0 && <p><b>Still needs a fishing license:</b> {needs.join(", ")}. {license.text} <a href={LICENSE_URL}>Get one from Maryland DNR</a>, then update your answer below.</p>}
          <a href={`/rsvp/${token}/calendar.ics`} className="btn btn-quiet">Add to calendar</a>
        </div>
      )}
      {open && active && (
        <section className="mt-10 space-y-8 border-t-2 border-black pt-8">
          <details><summary className="display min-h-12 text-3xl">change my RSVP</summary>
            <div className="mt-6">
              <RsvpForm mode="edit" submit={editRsvp.bind(null, token)} license={license} askWaiver={Boolean(waiver && waiver.version !== r.waiverVersion)}
                gear={(await getGear(db, o, new Date(), r.id)).map((g) => ({ id: g.id, name: g.name, description: g.description, priceCents: g.priceCents, canOrder: g.canOrder, left: Math.max(0, g.left) }))}
                initial={{ phone: r.phone, notes: r.notes, people: r.people.map((p) => ({ name: p.name, activity: p.activity, is16Plus: p.is16Plus, license: p.license, gear: p.gear, rentals: p.rentals.map((x) => x.itemId), wantsHelp: p.wantsHelp })) }} />
            </div>
          </details>
          <div><h2>can&apos;t make it?</h2><p className="my-4">Canceling frees your spot and any gear for someone else.</p>
            <ActionForm action={cancelMyRsvp.bind(null, token)} submit={r.status === "confirmed" ? "Cancel my RSVP" : r.status === "offered" ? "Decline the spot" : "Leave the waitlist"} buttonClass="btn btn-stop" confirm="Cancel for everyone in your group?" /></div>
        </section>
      )}
    </>
  );
}
