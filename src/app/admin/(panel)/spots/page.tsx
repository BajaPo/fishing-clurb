import { asc } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { spots } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { SEATING_LABELS, WATER_LABELS } from "@/lib/labels";

export default async function Spots() {
  await requireAdmin();
  const list = await db.select().from(spots).orderBy(asc(spots.name));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-5xl!">spots</h1><Link href="/admin/spots/new" className="btn">New spot</Link></div>
      <ul className="mt-6">{list.map((s) => (
        <li key={s.id} className="relative border-t border-line py-4"><Link href={`/admin/spots/${s.id}`} className="text-xl font-bold after:absolute after:inset-0">{s.name}</Link>
          <p className={s.published ? "" : "font-bold text-stop"}>{s.published ? `Checked ${s.lastVerified ?? ""}` : "NEEDS REVIEW: hidden from guests"}</p>
          <p className="hint">{s.county} · {WATER_LABELS[s.waterType]} · {SEATING_LABELS[s.seating]}</p></li>))}</ul>
    </>
  );
}
