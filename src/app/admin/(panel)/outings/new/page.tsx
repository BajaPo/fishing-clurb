import { asc } from "drizzle-orm";
import { OutingForm } from "@/components/outing-form";
import { db } from "@/db";
import { spots } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { submitOuting } from "../../../actions";

export default async function NewOuting() {
  await requireAdmin();
  return (
    <><h1 className="mb-6 text-5xl!">new outing</h1>
      <OutingForm action={submitOuting.bind(null, null)} submit="Save draft" spots={await db.select().from(spots).orderBy(asc(spots.name)).then((l) => l.map(({ id, name, published }) => ({ id, name, published })))}
        values={{ title: "", day: "", start: "10:00", end: "14:00", spotId: "", audience: "public", groupName: "", inviteCode: "", hidden: false, fishCapacity: 10, totalCapacity: 20, waitlistEnabled: true, targetSpecies: "", troutTarget: false, whatToBring: "", meetingNotes: "", description: "", licenseMode: "normal" }} /></>
  );
}
