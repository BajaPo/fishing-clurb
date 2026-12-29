import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: ["/admin", "/api", "/rsvp", "/list", "/sign"] }, sitemap: `${siteUrl()}/sitemap.xml` };
}
