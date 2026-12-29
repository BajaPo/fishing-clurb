import { asc } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { db } from "@/db";
import { rentalItems, type RentalItem } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { submitGear } from "../../actions";

function GearForm({ item }: { item?: RentalItem }) {
  return (
    <section className="panel mt-6"><h2 className="mb-4 text-2xl!">{item?.name.toLowerCase() ?? "add an item"}</h2>
      <ActionForm action={submitGear.bind(null, item?.id ?? null)} submit={item ? "Save" : "Add item"}>
        <label className="block font-bold">Name<input className="field mt-1 font-normal" name="name" required defaultValue={item?.name} /></label>
        <label className="block font-bold">What&apos;s included<textarea className="field mt-1 font-normal" name="description" rows={3} defaultValue={item?.description} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block font-bold">Price each ($)<input className="field mt-1 font-normal" name="price" inputMode="decimal" defaultValue={item?.priceCents != null ? item.priceCents / 100 : ""} /></label>
          <label className="block font-bold">How many you have<input className="field mt-1 font-normal" name="quantity" type="number" inputMode="numeric" min={0} max={999} required defaultValue={item?.quantity ?? 0} /></label>
        </div>
        <label className="tick"><input type="checkbox" name="active" defaultChecked={item?.active} />Offer this to guests</label>
        <label className="tick"><input type="checkbox" name="buyMore" defaultChecked={item?.buyMore} /><span>Take requests when I run out, and email me to buy more<span className="hint block">You only hear from us once they&apos;ve paid. Renting closes in time to leave you a business day to shop.</span></span></label>
      </ActionForm></section>
  );
}
export default async function Gear() {
  await requireAdmin();
  const items = await db.select().from(rentalItems).orderBy(asc(rentalItems.id));
  return (<><h1 className="text-5xl!">rental gear</h1><p className="mt-4">Every outing on the same day shares this gear. Changing a price doesn&apos;t change what people already booked.</p>
    {items.map((i) => <GearForm key={i.id} item={i} />)}<GearForm key={`new-${items.length}`} /></>);
}
