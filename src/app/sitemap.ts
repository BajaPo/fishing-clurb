import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";
import { getUpcoming } from "@/lib/public-outings";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const open = (await getUpcoming()).filter((o) => !o.locked && o.audience !== "private");
  return ["", "/outings", "/join", ...open.map((o) => `/outings/${o.id}`)].map((path) => ({ url: siteUrl() + path }));
}
