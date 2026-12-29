import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { outings, rentalItems, spots, type Outing, type Spot } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { getGear, getUsage } from "@/lib/booking";
import { emailReady, paymentsReady } from "@/lib/env";
import { refundsDue } from "@/lib/payments";
import { audienceLabel, money, STATUS_LABELS } from "@/lib/labels";
import { getWaiver } from "@/lib/settings";
import { buyDay, formatRange, formatShortDay } from "@/lib/time";

export default async function AdminHome() {
  await requireAdmin();
  const now = new Date();
  const rows = await db.select().from(outings).innerJoin(spots, eq(spots.id, outings.spotId)).orderBy(desc(outings.startsAt));
  const items = await Promise.all(rows.map(async (r) => ({ o: r.outings, s: r.spots, used: await getUsage(db, r.outings.id) })));
  const gear = await db.select().from(rentalItems);
  const shortages = new Map<string, { text: string; href: string }>(); // outings on one day share gear
  for (const { o } of items) {
    if ((o.status !== "scheduled" && o.status !== "changed") || o.startsAt <= now) continue;
    for (const g of await getGear(db, o, now, -1, "confirmed"))
      if (g.left < 0) shortages.set(`${formatShortDay(o.startsAt)}:${g.id}`, { text: `Buy ${-g.left} more × ${g.name} for ${formatShortDay(o.startsAt)}. Last business day: ${formatShortDay(buyDay(o.startsAt))}.`, href: "/admin/gear" });
  }
  const todo = [
    ...shortages.values(),
    ...(await refundsDue()).map((r) => ({ text: `${r.name} paid ${money(r.cents)} and isn't coming. Decide on a refund.`, href: `/admin/outings/${r.outingId}` })),
    !paymentsReady() && { text: "Square isn't connected, so guests can't rent gear yet.", href: "/admin/settings" },
    !emailReady() && { text: "Email isn't set up, so guests get no confirmations or reminders.", href: "/admin/settings" },
    !(await getWaiver()) && { text: "No waiver yet. RSVPs work, but guests aren't asked to sign one.", href: "/admin/settings" },
    !gear.some((g) => g.active && g.priceCents != null && g.quantity > 0) && { text: "No rental gear is on offer. Add a price and how many you have.", href: "/admin/gear" },
  ].filter((t) => t !== false);
  const live = items.filter((i) => i.o.status !== "draft" && i.o.status !== "completed" && i.o.endsAt > now).reverse();
  const drafts = items.filter((i) => i.o.status === "draft");
  const past = items.filter((i) => i.o.status !== "draft" && (i.o.endsAt <= now || i.o.status === "completed"));
  const section = (title: string, list: typeof items, empty: string) => (
    <section className="mt-10"><h2>{title}</h2>
      <ul className="mt-3">{list.length ? list.map((i) => <Item key={i.o.id} {...i} />) : <li className="py-3">{empty}</li>}</ul></section>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-5xl!">outings</h1><Link href="/admin/outings/new" className="btn">New outing</Link></div>
      {todo.length > 0 && (
        <section className="panel mt-6"><h2 className="text-2xl!">to do</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">{todo.map((t) => <li key={t.text}>{t.text} <Link href={t.href}>Fix it</Link></li>)}</ul></section>
      )}
      {section("coming up", live, "Nothing published.")}
      {section("drafts", drafts, "No drafts.")}
      {past.length > 0 && section("past", past, "")}
    </>
  );
}

function Item({ o, s, used }: { o: Outing; s: Spot; used: { fishing: number; total: number } }) {
  return (
    <li className="relative border-t border-line py-4">
      <Link href={`/admin/outings/${o.id}`} className="text-xl font-bold after:absolute after:inset-0">{o.title}</Link>
      <p>{formatShortDay(o.startsAt)}, {formatRange(o.startsAt, o.endsAt)} · {s.name}</p>
      <p className="hint">{STATUS_LABELS[o.status]} · {audienceLabel(o)} · {used.fishing}/{o.fishCapacity} fishing, {used.total}/{o.totalCapacity} total</p>
      {o.pendingNotice && <p className="font-bold text-stop">Guests haven&apos;t been told about the latest change.</p>}
    </li>
  );
}
