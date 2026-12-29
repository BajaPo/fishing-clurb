import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { db } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { getGear, loadOuting, loadRsvps, owedCents, type FullPerson } from "@/lib/booking";
import { siteUrl } from "@/lib/env";
import { refundsDue, syncPayments } from "@/lib/payments";
import { audienceLabel, money, STATUS_LABELS } from "@/lib/labels";
import { noticeRecipients } from "@/lib/notices";
import { publishBlockers } from "@/lib/outing-admin";
import { closedReasons } from "@/lib/season";
import { summarize } from "@/lib/stats";
import { buyDay, formatDay, formatRange, endOfDayBefore, formatStamp } from "@/lib/time";
import { callOff, checkIn, deleteDraft, duplicate, notifyGuests, paidByHand, publish, refunded, removeRsvp, skipNotice } from "../../../actions";

const Stat = ({ n, label }: { n: number | string; label: string }) => (
  <div className="rounded-lg border-2 border-black p-3"><dt className="hint">{label}</dt><dd className="text-3xl font-bold">{n}</dd></div>
);
const describe = (p: FullPerson) => [
  p.activity === "fish" ? "Fishing" : "Socializing", !p.is16Plus && "under 16",
  p.license && { yes: "has license", no: "NEEDS LICENSE", unsure: "license not sure" }[p.license],
  p.gear === "own" && "own gear", ...p.rentals.map((r) => `rents ${r.name} (${money(r.priceCents)})`), p.wantsHelp && "wants help",
].filter(Boolean).join(" · ");

export default async function AdminOuting({ params }: PageProps<"/admin/outings/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const found = await loadOuting(db, id);
  if (!found) notFound();
  const { outing: o, spot: s } = found;
  await syncPayments({ outingId: id }, new Date(), 60);
  const list = await loadRsvps(db, { outingId: id });
  const refunds = (await refundsDue()).filter((r) => r.outingId === id);
  const unpaid = list.filter((r) => r.status === "awaiting_payment");
  const t = summarize(list);
  const going = list.filter((r) => r.status === "confirmed"), waiting = list.filter((r) => r.status === "waitlisted" || r.status === "offered");
  const short = (await getGear(db, o, new Date(), -1, "confirmed")).filter((g) => g.left < 0);
  const live = o.status === "scheduled" || o.status === "changed";
  const { blockers } = publishBlockers(o, s);
  const closed = closedReasons(s, o.startsAt, o.endsAt);
  const invite = `${siteUrl()}/outings/${o.id}/invite?code=${encodeURIComponent(o.inviteCode)}`;
  const warnings = [
    ...closed.map((c) => `Closed-season warning: ${c}`),
    ...short.map((g) => `Buy ${-g.left} more × ${g.name}. Last business day before the outing: ${formatDay(buyDay(o.startsAt))}.`),
    ...(t.fishing > o.fishCapacity || t.total > o.totalCapacity ? ["More people are booked than your limits allow."] : []),
  ];
  return (
    <>
      <h1 className="text-5xl!">{o.title.toLowerCase()}</h1>
      <p className="mt-3 font-bold">{formatDay(o.startsAt)}, {formatRange(o.startsAt, o.endsAt)}</p>
      <p>{s.name} · {audienceLabel(o)}{o.hidden && " (hidden)"}</p>
      <p className="font-bold">Status: {STATUS_LABELS[o.status]}</p>
      {warnings.length > 0 && <ul className="mt-4 space-y-1 rounded-lg border-2 border-stop p-4 font-bold text-stop">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

      {refunds.length > 0 && (
        <section className="panel mt-6"><h2 className="text-2xl!">refunds to decide</h2><p className="mt-3">These guests paid and no longer have a place. Send any refund from your Square dashboard, then mark it handled.</p>
          <ul>{refunds.map((r) => <li key={r.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3"><span><b>{r.name}</b>, {money(r.cents)}<br /><span className="hint">{r.email}</span></span>
            <ActionForm action={refunded.bind(null, r.id)} submit="Handled" className="" buttonClass="btn btn-quiet px-3!" confirm={`Mark ${r.name}'s ${money(r.cents)} as handled?`} /></li>)}</ul></section>
      )}
      {o.pendingNotice && (
        <section className="panel mt-6"><h2 className="text-2xl!">tell your guests?</h2>
          <p className="my-3">{o.pendingNotice === "canceled" ? "You canceled this outing." : "The time or place changed."} Groups to email, waitlist included: {(await noticeRecipients(id)).length}.</p>
          <div className="flex flex-wrap gap-3">
            <ActionForm action={notifyGuests.bind(null, id, o.noticeVersion)} submit="Email everyone" className="" />
            <ActionForm action={skipNotice.bind(null, id, o.noticeVersion)} submit="Don't send" className="" buttonClass="btn btn-quiet" />
          </div></section>
      )}
      {o.status === "draft" && (
        <section className="panel mt-6"><h2 className="text-2xl!">ready to publish?</h2>
          {blockers.length ? (<><p className="mt-3">Fix these first:</p><ul className="my-3 list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            {!s.published && <Link href={`/admin/spots/${s.id}`} className="btn btn-quiet">Review {s.name}</Link>}</>)
            : <div className="mt-3"><ActionForm action={publish.bind(null, id)} submit="Publish" /></div>}
        </section>
      )}
      {o.audience === "private" && <section className="mt-6"><p className="font-bold">Invite code: {o.inviteCode}</p><p className="break-all">Invite link: <a href={invite}>{invite}</a></p></section>}

      <section className="mt-8"><h2>at a glance</h2>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat n={`${t.fishing}/${o.fishCapacity}`} label="Fishing" /><Stat n={t.socializing} label="Socializing" /><Stat n={`${t.total}/${o.totalCapacity}`} label="Total" /><Stat n={t.waiting} label="On waitlist" /><Stat n={t.unpaid} label="Waiting to pay" /><Stat n={t.unsigned} label="Waiver not signed" />
          <Stat n={t.licensed} label="Has license" /><Stat n={t.needsLicense} label="Needs license" /><Stat n={t.unsure} label="License not sure" /><Stat n={t.under16} label="Under 16" />
          <Stat n={t.ownGear} label="Own gear" /><Stat n={t.renting} label="Renting" /><Stat n={t.wantsHelp} label="Wants help" /><Stat n={`${t.checkedIn}/${t.total}`} label="Checked in" />
        </dl></section>
      <section className="mt-8"><h2>packing list</h2>
        {t.packing.length ? <ul className="mt-3 list-disc pl-5">{t.packing.map((p) => <li key={p.name}><b>{p.n} × {p.name}</b>, {money(p.cents)} paid</li>)}</ul> : <p className="mt-3">No rentals yet.</p>}</section>

      <section className="mt-8"><h2>check-in list</h2>
        {!going.length && <p className="mt-3">No RSVPs yet.</p>}
        {going.map((r) => (
          <article key={r.id} className="border-t border-line py-4">
            <ul className="space-y-3">{r.people.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3">
                <div><p className="font-bold">{p.checkedInAt && "✓ "}{p.name}</p><p className="hint">{describe(p)}</p>
                  {r.waiverOn && !p.signed && <p className="font-bold text-stop">Waiver not signed. <a href={`/sign/${p.signToken}`}>Sign now</a></p>}</div>
                <ActionForm action={checkIn.bind(null, p.id, !p.checkedInAt)} className="shrink-0" submit={p.checkedInAt ? "Undo" : "Check in"} buttonClass={p.checkedInAt ? "btn btn-quiet px-3!" : "btn px-3!"} />
              </li>))}</ul>
            <details className="mt-2"><summary className="min-h-10 py-2">Contact and notes</summary>
              <p>{r.email}{r.phone && ` · ${r.phone}`}</p>{r.notes && <p className="whitespace-pre-line">{r.notes}</p>}
              {r.people.map((p) => p.signed && <p key={p.id} className="mt-2"><b>{p.name}:</b> emergency contact {p.signed.emergencyName}, {p.signed.emergencyPhone}. {p.signed.role === "guardian" && `Guardian ${p.signed.signerName}. Staying with them: ${p.signed.stayingAdult}. `}{p.signed.photosOk ? "Photos OK." : "No photos."}</p>)}
              {live && <div className="mt-3"><ActionForm action={removeRsvp.bind(null, r.id)} submit="Cancel this RSVP" buttonClass="btn btn-stop" confirm={`Cancel ${r.name}'s RSVP? They'll get an email.`} /></div>}</details>
          </article>))}
        {unpaid.length > 0 && <><h3 className="label mt-6">Waiting to pay</h3><ul className="mt-2">{unpaid.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3">
          <span>{r.name}, {r.people.length} {r.people.length === 1 ? "person" : "people"}, owes {money(owedCents(r))}<br /><span className="hint">{r.email}. Due by {endOfDayBefore(r.paymentDue!)}</span></span>
          <ActionForm action={paidByHand.bind(null, r.id)} submit="Mark as paid" className="" buttonClass="btn btn-quiet px-3!" confirm={`Did ${r.name} pay you ${money(owedCents(r))} another way?`} /></li>)}</ul></>}
        {waiting.length > 0 && <><h3 className="label mt-6">Waitlist</h3><ul className="mt-2">{waiting.map((r) => <li key={r.id} className="border-t border-line py-3">{r.name}, {r.people.length} {r.people.length === 1 ? "person" : "people"} ({r.email}){r.status === "offered" && `. Offered a spot until ${formatStamp(r.offerExpiresAt!)}`}</li>)}</ul></>}
      </section>

      <section className="mt-8 flex flex-wrap gap-3 border-t-2 border-black pt-6">
        {(live || o.status === "draft") && <Link href={`/admin/outings/${id}/edit`} className="btn">Edit</Link>}
        <ActionForm action={duplicate.bind(null, id)} submit="Duplicate" className="" buttonClass="btn btn-quiet" />
        <a href={`/admin/outings/${id}/export`} className="btn btn-quiet">Download CSV</a>
        {o.status !== "draft" && <Link href={`/outings/${id}`} className="btn btn-quiet">See public page</Link>}
        {live && <ActionForm action={callOff.bind(null, id)} submit="Cancel outing" className="" buttonClass="btn btn-stop" confirm="Cancel this outing? You can't undo this." />}
        {o.status === "draft" && <ActionForm action={deleteDraft.bind(null, id)} submit="Delete draft" className="" buttonClass="btn btn-stop" confirm="Delete this draft for good?" />}
      </section>
    </>
  );
}
