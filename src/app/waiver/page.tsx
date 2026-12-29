import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWaiver } from "@/lib/settings";

export const metadata: Metadata = { title: "Waiver", robots: { index: false } };
export default async function WaiverPage() {
  const w = await getWaiver();
  if (!w) notFound();
  return <><h1 className="pt-2">waiver</h1><p className="mt-6 whitespace-pre-line">{w.text}</p></>;
}
