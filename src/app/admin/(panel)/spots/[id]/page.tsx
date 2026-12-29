import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { db } from "@/db";
import { spots, type Spot } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { SEATING_LABELS, WATER_LABELS } from "@/lib/labels";
import { submitSpot } from "../../../actions";

export default async function EditSpot({ params }: PageProps<"/admin/spots/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const [s] = id === "new" ? [] : await db.select().from(spots).where(eq(spots.id, Number(id) || 0));
  if (id !== "new" && !s) notFound();
  const input = (name: keyof Spot, label: string, hint?: string, required = false) => (
    <label className="block font-bold">{label}{hint && <span className="hint block font-normal">{hint}</span>}
      <input className="field mt-1 font-normal" name={name} required={required} defaultValue={String(s?.[name] ?? "")} /></label>);
  const area = (name: keyof Spot, label: string, hint?: string, rows = 3) => (
    <label className="block font-bold">{label}{hint && <span className="hint block font-normal">{hint}</span>}
      <textarea className="field mt-1 font-normal" name={name} rows={rows} defaultValue={String(s?.[name] ?? "")} /></label>);
  const select = (name: "waterType" | "seating", label: string, options: Record<string, string>) => (
    <label className="block font-bold">{label}<select className="field mt-1 font-normal" name={name} defaultValue={s?.[name]}>{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>);
  return (
    <>
      <h1 className="mb-6 text-5xl!">{s ? "edit spot" : "new spot"}</h1>
      <ActionForm action={submitSpot.bind(null, s?.id ?? null)} submit="Save spot" className="space-y-6">
        {area("adminNotes", "Your private notes", "Guests never see these.", 7)}
        {input("name", "Name", undefined, true)}{input("address", "Address", undefined, true)}{input("county", "County")}
        {input("mapUrl", "Map link", "Leave blank to use the address.")}
        {select("waterType", "Water", WATER_LABELS)}{select("seating", "Seating and shelter", SEATING_LABELS)}{input("seatingNotes", "Seating details")}
        {area("parkingNotes", "Parking")}{area("accessNotes", "Bathrooms and accessibility")}
        <div className="grid grid-cols-2 gap-3">{input("seasonStart", "Season opens", "MM-DD. Blank if open all year.")}{input("seasonEnd", "Season closes", "MM-DD")}
          {input("opensAt", "Opens", "sunrise, or a time like 08:00")}{input("closesAt", "Closes", "sunset, or a time like 16:00")}</div>
        {area("rules", "House rules", "One per line.", 6)}{input("rulesUrl", "Link to the official rules")}
        <label className="tick font-bold"><input type="checkbox" name="published" defaultChecked={s?.published} />I&apos;ve checked these details. Outings here can be published.</label>
      </ActionForm>
    </>
  );
}
