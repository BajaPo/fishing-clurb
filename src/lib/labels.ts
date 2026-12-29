import type { Outing, Spot } from "@/db/schema";

export const TAGLINE = "Beginner-friendly fishing with men to do the gross bits.";
export const LICENSE_URL = "https://dnr.maryland.gov/pages/service_fishing_license.aspx";

export const SEATING_LABELS: Record<Spot["seating"], string> = {
  covered_at_water: "Covered at the water",
  covered_nearby: "Covered nearby",
  open_pier_benches: "Open pier with benches",
  bring_chair: "Bring a chair",
};
export const WATER_LABELS: Record<Spot["waterType"], string> = { nontidal: "Nontidal (fresh water)", tidal: "Tidal" };
export const STATUS_LABELS: Record<Outing["status"], string> = {
  draft: "Draft", scheduled: "Scheduled", changed: "Changed", canceled: "Canceled", completed: "Completed",
};
export const TOPIC_LABELS = {
  new_outings: "Invites to new outings",
  polls: "Votes on locations and times",
  stocked_waters: "Stocked waters news",
} as const;

export const audienceLabel = (o: Pick<Outing, "audience" | "groupName">) =>
  o.audience === "public" ? "Open to the public"
    : o.audience === "group" ? `With ${o.groupName}, open to guests`
      : `Private: ${o.groupName}`;

export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

export const mapLink = (s: Pick<Spot, "mapUrl" | "name" | "address">) =>
  s.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name}, ${s.address}`)}`;

/** License wording. Deliberately plain, and no fees: those live on DNR's site. */
export function licenseInfo(o: { waterType: Spot["waterType"]; licenseMode: Outing["licenseMode"]; troutTarget: boolean }) {
  const name = o.waterType === "nontidal" ? "nontidal fishing license" : "Chesapeake Bay & Coastal Sport license";
  if (o.licenseMode === "free_day")
    return { required: false, name, text: "This outing is on a Maryland free fishing day, so you don't need a fishing license to fish with us that day." };
  if (o.licenseMode === "license_free_area")
    return { required: false, name, text: "This outing is in a license-free fishing area, so you don't need a fishing license to fish here. You may still need a free saltwater angler registration. Check with Maryland DNR before you come." };
  const trout = o.troutTarget ? " We're targeting trout, so you may also need a trout stamp." : "";
  return { required: true, name, text: `Everyone 16 or older who fishes needs a Maryland ${name}.${trout}` };
}
