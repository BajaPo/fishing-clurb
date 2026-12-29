import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { logOut } from "../actions";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <nav aria-label="Admin" className="-mx-1 mb-6 flex flex-wrap gap-x-1 border-b-2 border-black">
        {[["/admin", "Outings"], ["/admin/spots", "Spots"], ["/admin/gear", "Gear"], ["/admin/settings", "Settings"]].map(([href, text]) => (
          <Link key={href} href={href!} className="label flex min-h-12 items-center px-2 text-club hover:underline">{text}</Link>
        ))}
        <form action={logOut} className="ml-auto"><button className="label min-h-12 px-2 text-club hover:underline">Log out</button></form>
      </nav>
      {children}
    </>
  );
}
