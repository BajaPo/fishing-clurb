import type { Metadata } from "next";
import Link from "next/link";
import { OutingCard } from "@/components/outing-bits";
import { SEATING, type Spot } from "@/db/schema";
import { SEATING_LABELS } from "@/lib/labels";
import { getUpcoming } from "@/lib/public-outings";

export const metadata: Metadata = { title: "Upcoming outings", description: "Free, beginner-friendly fishing outings from shore and pier in Maryland." };

export default async function Outings({ searchParams }: PageProps<"/outings">) {
  const { seating } = await searchParams;
  const pick = SEATING.find((s) => s === seating);
  const all = await getUpcoming();
  // Locked outings drop out of filtered lists. Matching them would hint at where they are.
  const list = pick ? all.filter((o) => !o.locked && o.spot.seating === pick) : all;
  const chip = (key: Spot["seating"] | undefined, text: string) => (
    <Link key={text} href={key ? `/outings?seating=${key}` : "/outings"} aria-current={key === pick ? "true" : undefined}
      className={`flex min-h-12 items-center rounded-full border-2 px-4 font-bold ${key === pick ? "border-club bg-club text-white" : "border-line"}`}>{text}</Link>
  );
  return (
    <>
      <h1 className="pt-2">upcoming outings</h1>
      <nav aria-label="Filter by seating and shelter" className="my-6">
        <p className="label mb-2">Seating and shelter</p>
        <div className="flex flex-wrap gap-2">{chip(undefined, "Any")}{SEATING.map((s) => chip(s, SEATING_LABELS[s]))}</div>
      </nav>
      {list.length ? <ul>{list.map((o) => <OutingCard key={o.id} o={o} />)}</ul> : (
        <p className="border-t-2 border-black py-6 text-xl">
          {pick ? "No upcoming outings with that seating." : "Nothing on the calendar yet."} <Link href="/join">Join the mailing list</Link> and we&apos;ll tell you when there is.
        </p>
      )}
    </>
  );
}
