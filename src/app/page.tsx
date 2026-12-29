import Image from "next/image";
import Link from "next/link";
import { JoinForm } from "@/components/join-form";
import { Badges, canRsvp, OutingCard, spotsLeft } from "@/components/outing-bits";
import { getUpcoming } from "@/lib/public-outings";
import { formatRange } from "@/lib/time";

export default async function Home() {
  const all = await getUpcoming();
  const next = all.find((o) => o.status !== "canceled");
  const rest = all.filter((o) => o !== next);
  return (
    <>
      {next ? (
        <section aria-labelledby="next" className="pt-2 pb-10">
          <p className="label text-club">Next time we&apos;re fishing</p>
          <h1 id="next" className="mt-2">{next.day.split(",").slice(0, 2).join(",").toLowerCase()}</h1>
          {!next.locked && <p className="mt-3 text-2xl font-bold">{formatRange(next.startsAt, next.endsAt)}</p>}
          <p className="mt-1 text-xl">{next.locked ? "Private outing" : next.spot.name}</p>
          <div className="mt-4"><Badges o={next} /></div>
          {!next.locked && <p className="mt-4 font-bold">{spotsLeft(next)}</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            {canRsvp(next, new Date()) && <Link href={`/outings/${next.id}/rsvp`} className="btn">{!next.locked && !next.totalLeft ? "Join the waitlist" : "RSVP, it's free"}</Link>}
            <Link href={`/outings/${next.id}`} className="btn btn-quiet">{next.locked ? "I have an invite code" : "See the details"}</Link>
          </div>
          <Image src="/bass.svg" alt="" width={376} height={380} unoptimized priority className="mx-auto mt-8 w-56 sm:w-72" />
        </section>
      ) : (
        <section className="pt-2 pb-10">
          <Image src="/bass.svg" alt="" width={376} height={380} unoptimized priority className="mx-auto w-48" />
          <h1 className="mt-6">nothing on the calendar yet</h1>
          <p className="mt-4 text-xl">We&apos;re picking the next spot. Join the list and we&apos;ll tell you first.</p>
        </section>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="more" className="pb-10">
          <h2 id="more" className="mb-5">also coming up</h2>
          <ul>{rest.slice(0, 4).map((o) => <OutingCard key={o.id} o={o} />)}</ul>
          <Link href="/outings" className="btn btn-quiet">All outings</Link>
        </section>
      )}
      <section aria-labelledby="join" className="border-t-2 border-black pt-8">
        <h2 id="join">join the mailing list</h2>
        <p className="mt-3 mb-5">Get invites, hear where we&apos;re casting next, and vote on spots and times. Never held a rod? You&apos;re who we made this for.</p>
        <JoinForm />
      </section>
    </>
  );
}
