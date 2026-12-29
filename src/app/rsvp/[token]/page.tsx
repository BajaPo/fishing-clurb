import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cancelMyRsvp, claimOffer, editRsvp, payNow } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { RsvpForm } from "@/components/rsvp-form";
import { ShareLink } from "@/components/share-link";
import { db } from "@/db";
import { ACTIVE, getGear, isOpen, loadOuting, loadRsvp, owedCents, paidCents, refreshWaitlist, rentalsClosed, type FullRsvp } from "@/lib/booking";
import { emailReady } from "@/lib/env";
import { LICENSE_URL, licenseInfo, mapLink, money } from "@/lib/labels";
import { flushEmails } from "@/lib/mailer";
import { syncPayments } from "@/lib/payments";
import { endOfDayBefore, formatDay, formatRange, formatStamp, gearDeadline } from "@/lib/time";

export const metadata: Metadata = { title: "Your RSVP", robots: { index: false, follow: false } };

/** Checks payments and lapsed offers first, so the page shows where things really stand. */
async function current(token: string, justPaid: boolean) {
  const r = await loadRsvp(db, { token });
  if (r?.status !== "offered" && r?.status !== "awaiting_payment") return r;
  if (r.status === "awaiting_payment") await syncPayments({ rsvpId: r.id }, new Date(), justPaid ? 0 : 10);
  await refreshWaitlist(r.outingId);
  after(() => flushEmails());
  return loadRsvp(db, { token });
}

function Waivers({ r }: { r: FullRsvp }) {
  const left = r.people.filter((p) => !p.signed);
  return (
    <section className="panel mt-6" aria-labelledby="waivers">
      <h2 id="waivers">{left.length ? "sign the waiver" : "waivers are done"}</h2>
      {left.length > 0 && <p className="mt-3">Everyone who comes needs one. Each adult signs for themselves, so share their link with them. A parent or legal guardian signs for anyone under 18.</p>}
      <ul className="mt-3">{r.people.map((p, i) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3">
          <span className="font-bold">{p.name}{!p.isAdult && " (under 18)"}</span>
          {p.signed ? <span>✓ Signed</span> : (
            <span className="flex flex-wrap gap-2">
              {(i === 0 || !p.isAdult) && <Link href={`/sign/${p.signToken}`} className="btn px-4!">{i === 0 ? "Sign mine" : "Sign as guardian"}</Link>}
              {i > 0 && <ShareLink path={`/sign/${p.signToken}`} title={`Waiver for ${p.name}`} label="Share link" />}
            </span>)}
        </li>))}</ul>
    </section>
  );
}

export default async function ManageRsvp({ params, searchParams }: PageProps<"/rsvp/[token]">) {
  const { token } = await params;
  const query = await searchParams;
  const r = await current(token, query.paid === "1");
  if (!r) notFound();
  const { outing: o, spot: s } = (await loadOuting(db, r.outingId))!;
  const open = isOpen(o), active = ACTIVE.includes(r.status);
  const license = licenseInfo({ ...s, ...o });
  const total = owedCents(r), paid = await paidCents(db, r.id);
  const closed = rentalsClosed(o);
  const needs = r.people.filter((p) => p.license === "no" || p.license === "unsure").map((p) => p.name);
  const title = o.status === "canceled" ? "this outing is canceled" : {
    confirmed: "you're on the list!", awaiting_payment: "almost there", waitlisted: "you're on the waitlist",
    offered: "a spot opened up!", canceled: "your RSVP is canceled", expired: "your spot was released",
  }[r.status];
  return (
    <>
      <h1 className="pt-2">{title}</h1>
      <p className="mt-4 text-xl font-bold">{o.title}</p>
      <p>{formatDay(o.startsAt)}, {formatRange(o.startsAt, o.endsAt)}<br />{s.name}, {s.address}<br /><a href={mapLink(s)}>Open the map</a></p>

      {r.status === "awaiting_payment" && open && (
        <section className="panel mt-6 space-y-4">
          <h2>pay for your gear</h2>
          {query.paid === "1" && <p role="status"><b>We&apos;re still waiting for Square to confirm your payment.</b> If you just paid, don&apos;t pay again. <a href={`/rsvp/${token}?paid=1`}>Check again</a></p>}
          <p>Your spot isn&apos;t confirmed until you pay <b>{money(total - paid)}</b> for rental gear. Pay by <b>{endOfDayBefore(r.paymentDue!)}</b>, or your spot goes to someone else.</p>
          <ActionForm action={payNow.bind(null, token)} submit={`Pay ${money(total - paid)}`} />
          <p className="hint">You&apos;ll pay on Square&apos;s secure page. The outing itself is free.</p>
        </section>
      )}
      {query.saved === "1" && active && <p role="status" className="mt-5 rounded-lg border-2 border-club bg-wash p-4">
        <b>Saved.</b> {emailReady() ? `We're emailing the details to ${r.email}.` : "Email isn't switched on yet, so bookmark this page to get back to your RSVP."}</p>}

      {r.status === "waitlisted" && open && <p className="mt-5">You don&apos;t have a spot yet. If room opens up for your group, we&apos;ll email you an offer.{total > 0 && !closed && " You'd pay for your gear after claiming it."}{total > 0 && closed && <b> {closed} Change your RSVP to your own gear to stay in line.</b>}</p>}
      {(r.status === "expired" || r.status === "canceled") && <>
        {paid > 0 && <p className="mt-5">You paid {money(paid)} for gear. We&apos;ll email you about that payment.</p>}
        {open && <p className="mt-5"><Link href={`/outings/${o.id}`} className="btn">Back to the outing</Link></p>}</>}
      {r.status === "offered" && open && (
        <div className="panel mt-6"><p className="mb-4">There&apos;s room for your group. Claim it by <b>{formatStamp(r.offerExpiresAt!)}</b>.{total > 0 && ` You'll then pay ${money(total)} for your gear to confirm.`}</p>
          <ActionForm action={claimOffer.bind(null, token)} submit="Claim my spot" /></div>
      )}
      {r.waiverOn && open && (r.status === "confirmed" || r.status === "awaiting_payment") && <Waivers r={r} />}
      {r.status === "confirmed" && open && (
        <div className="panel mt-6 space-y-3">
          <p>{r.people.length === 1 ? "1 person" : `${r.people.length} people`}: {r.people.map((p) => p.name).join(", ")}</p>
          <p>The outing is free.{paid > 0 && <> <b>Gear rental paid: {money(paid)}.</b></>}</p>
          {needs.length > 0 && <p><b>Still needs a fishing license:</b> {needs.join(", ")}. {license.text} <a href={LICENSE_URL}>Get one from Maryland DNR</a>, then update your answer below.</p>}
          <a href={`/rsvp/${token}/calendar.ics`} className="btn btn-quiet">Add to calendar</a>
        </div>
      )}
      {open && active && (
        <section className="mt-10 space-y-8 border-t-2 border-black pt-8">
          <details><summary className="display min-h-12 text-3xl">change my RSVP</summary>
            <div className="mt-6 space-y-5">
              {paid > 0 && <p>You&apos;ve paid for your gear, so it can&apos;t be changed here. Reply to your confirmation email if you need to change it.</p>}
              <RsvpForm mode="edit" submit={editRsvp.bind(null, token)} license={license} rentalsClosed={closed} payBy={endOfDayBefore(gearDeadline(o.startsAt))}
                gear={(await getGear(db, o, new Date(), r.id)).map((g) => ({ id: g.id, name: g.name, description: g.description, priceCents: g.priceCents, canOrder: g.canOrder, left: Math.max(0, g.left) }))}
                initial={{ phone: r.phone, notes: r.notes, people: r.people.map((p) => ({ name: p.name, activity: p.activity, age: p.isAdult ? "adult" as const : p.is16Plus ? "teen" as const : "child" as const, license: p.license, gear: p.gear, rentals: p.rentals.map((x) => x.itemId), wantsHelp: p.wantsHelp })) }} />
            </div>
          </details>
          <div><h2>can&apos;t make it?</h2><p className="my-4">Canceling frees your spot and any gear for someone else.</p>
            <ActionForm action={cancelMyRsvp.bind(null, token)} submit={r.status === "offered" ? "Decline the spot" : r.status === "waitlisted" ? "Leave the waitlist" : "Cancel my RSVP"} buttonClass="btn btn-stop" confirm="Cancel for everyone in your group?" /></div>
        </section>
      )}
    </>
  );
}
