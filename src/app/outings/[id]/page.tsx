import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { enterCode } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Badges, canRsvp, spotsLeft } from "@/components/outing-bits";
import { refreshWaitlist } from "@/lib/booking";
import { LICENSE_URL, licenseInfo, mapLink, SEATING_LABELS, WATER_LABELS } from "@/lib/labels";
import { flushEmails } from "@/lib/mailer";
import { syncPayments } from "@/lib/payments";
import { getPublicOuting } from "@/lib/public-outings";
import { hoursText, seasonText } from "@/lib/season";
import { endOfDayBefore, formatRange, gearDeadline } from "@/lib/time";

const load = cache(getPublicOuting);

export async function generateMetadata({ params }: PageProps<"/outings/[id]">): Promise<Metadata> {
  const o = await load((await params).id);
  if (!o) return { title: "Not found" };
  if (o.locked || o.audience === "private")
    return { title: "Private outing", description: `${o.badge}. ${o.day}.`, robots: { index: false } };
  const description = `${o.day}, ${formatRange(o.startsAt, o.endsAt)} at ${o.spot.name}. ${o.badge}. Free and beginner-friendly.`;
  return { title: o.title, description, openGraph: { title: o.title, description } };
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="border-t border-line py-4 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-4">
    <dt className="label mb-1 pt-0.5 text-club">{label}</dt><dd className="whitespace-pre-line">{children}</dd>
  </div>
);

export default async function OutingPage({ params }: PageProps<"/outings/[id]">) {
  const o = await load((await params).id);
  if (!o) notFound();
  if (o.locked) return (
    <>
      <div className="pt-2"><Badges o={o} /></div>
      <h1 className="mt-4">{o.day.toLowerCase()}</h1>
      {o.status !== "canceled" && (
        <section className="mt-8 max-w-md">
          <h2>got an invite code?</h2>
          <p className="my-4">Enter it to see where we&apos;re meeting and to RSVP.</p>
          <ActionForm action={enterCode.bind(null, o.id)} submit="Unlock">
            <label className="block font-bold">Invite code<input className="field mt-1 uppercase" name="code" autoComplete="off" autoCapitalize="characters" required /></label>
          </ActionForm>
        </section>
      )}
    </>
  );

  after(async () => { await syncPayments({ outingId: o.id }, new Date(), 300); await refreshWaitlist(o.id); await flushEmails(); });
  const s = o.spot;
  const license = licenseInfo({ ...s, ...o });
  const season = seasonText(s), hours = hoursText(s);
  const rules = s.rules.split("\n").map((r) => r.trim()).filter(Boolean);
  return (
    <article>
      <div className="pt-2"><Badges o={o} /></div>
      <h1 className="mt-4">{o.title.toLowerCase()}</h1>
      <p className="mt-4 text-2xl font-bold">{o.day}</p>
      <p className="text-2xl font-bold">{formatRange(o.startsAt, o.endsAt)}</p>
      <p className="mt-2 text-xl">{s.name}</p>
      {o.status === "canceled" ? <p className="mt-4 font-bold text-stop">This outing is canceled.</p>
        : o.status === "completed" || o.endsAt < new Date() ? <p className="mt-4 font-bold">This outing has finished.</p> : (
          <>
            <p className="mt-4 font-bold">{spotsLeft(o)}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              {canRsvp(o, new Date()) && <Link href={`/outings/${o.id}/rsvp`} className="btn">{o.totalLeft ? "RSVP, it's free" : "Join the waitlist"}</Link>}
              <a href={`/outings/${o.id}/calendar.ics`} className="btn btn-quiet">Add to calendar</a>
            </div>
          </>
        )}
      {o.description && <p className="mt-6 whitespace-pre-line">{o.description}</p>}
      <dl className="mt-8">
        <Row label="Where">{s.name}{"\n"}{s.address}{"\n"}<a href={mapLink(s)}>Open the map</a></Row>
        {o.meetingNotes && <Row label="Meeting spot">{o.meetingNotes}</Row>}
        {s.parkingNotes && <Row label="Parking">{s.parkingNotes}</Row>}
        <Row label="Seating and shelter">{SEATING_LABELS[s.seating]}{s.seatingNotes && `\n${s.seatingNotes}`}</Row>
        {s.accessNotes && <Row label="Bathrooms and access">{s.accessNotes}</Row>}
        {o.targetSpecies && <Row label="Fishing for">{o.targetSpecies}</Row>}
        {o.whatToBring && <Row label="What to bring">{o.whatToBring}</Row>}
        <Row label="Water">{WATER_LABELS[s.waterType]}</Row>
        <Row label="Fishing license">{license.text}{"\n"}<a href={LICENSE_URL}>Licenses from Maryland DNR</a></Row>
        <Row label="Cost">The outing is free. If you rent gear, you pay for it online to confirm your spot, by {endOfDayBefore(gearDeadline(o.startsAt))}.</Row>
      </dl>
      {(rules.length > 0 || season || hours) && (
        <section className="panel mt-6" aria-labelledby="rules">
          <h2 id="rules" className="text-3xl!">rules at this spot</h2>
          <ul className="mt-4 list-disc space-y-1 pl-5">
            {season && <li>Open for fishing {season}{hours && `, ${hours}`}.</li>}
            {!season && hours && <li>Open {hours}.</li>}
            {rules.map((r) => <li key={r}>{r}</li>)}
          </ul>
          {s.rulesUrl && <p className="mt-4"><a href={s.rulesUrl}>Read the official rules</a></p>}
        </section>
      )}
    </article>
  );
}
