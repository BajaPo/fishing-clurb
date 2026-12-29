import type { Metadata, Viewport } from "next";
import { Cabin, Fraunces, Red_Hat_Display } from "next/font/google";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { siteUrl } from "@/lib/env";
import { TAGLINE } from "@/lib/labels";
import "./globals.css";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["SOFT", "WONK", "opsz"] });
const cabin = Cabin({ subsets: ["latin"], variable: "--font-cabin", weight: ["700"] });
const redHat = Red_Hat_Display({ subsets: ["latin"], variable: "--font-red-hat" });

export const dynamic = "force-dynamic";
export const viewport: Viewport = { themeColor: "#ffffff" };
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "The Bait & Switch Fishing Club", template: "%s | Bait & Switch Fishing Club" },
  description: `${TAGLINE} Free outings from shore and pier in Maryland.`,
  appleWebApp: { title: "Bait & Switch", capable: true },
  openGraph: { siteName: "The Bait & Switch Fishing Club", type: "website" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${cabin.variable} ${redHat.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="btn sr-only focus:not-sr-only focus:absolute focus:z-10">Skip to content</a>
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-5 py-4">
          <Link href="/" aria-label="The Bait & Switch Fishing Club, home" className="text-logo"><Logo /></Link>
          <nav aria-label="Main" className="flex gap-1">
            {[["/outings", "Outings"], ["/join", "Join"]].map(([href, text]) => (
              <Link key={href} href={href!} className="label flex min-h-12 items-center rounded px-3 text-club hover:underline">{text}</Link>
            ))}
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-5 pb-16">{children}</main>
        <footer className="border-t-2 border-black">
          <div className="mx-auto max-w-3xl space-y-2 px-5 py-8">
            <p className="label text-tagline">{TAGLINE}</p>
            <p>Outings are free. The only thing you might pay for is renting gear.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
