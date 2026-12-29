import { asc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { OutingForm } from "@/components/outing-form";
import { db } from "@/db";
import { spots } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { loadOuting } from "@/lib/booking";
import { etDay, etTime } from "@/lib/time";
import { submitOuting } from "../../../../actions";

export default async function EditOuting({ params }: PageProps<"/admin/outings/[id]/edit">) {
  await requireAdmin();
  const found = await loadOuting(db, (await params).id);
  if (!found) notFound();
  const o = found.outing;
  const list = await db.select().from(spots).orderBy(asc(spots.name));
  return (
    <><h1 className="mb-6 text-5xl!">edit outing</h1>
      <OutingForm action={submitOuting.bind(null, o.id)} submit="Save" spots={list.map(({ id, name, published }) => ({ id, name, published }))}
        values={{ title: o.title, day: etDay(o.startsAt), start: etTime(o.startsAt), end: etTime(o.endsAt), spotId: o.spotId, audience: o.audience, groupName: o.groupName, inviteCode: o.inviteCode, hidden: o.hidden, fishCapacity: o.fishCapacity, totalCapacity: o.totalCapacity, waitlistEnabled: o.waitlistEnabled, targetSpecies: o.targetSpecies, troutTarget: o.troutTarget, whatToBring: o.whatToBring, meetingNotes: o.meetingNotes, description: o.description, licenseMode: o.licenseMode }} /></>
  );
}
