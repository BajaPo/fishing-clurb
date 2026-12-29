import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/markdown";
import { fillWaiver, getWaiver } from "@/lib/settings";

export const metadata: Metadata = { title: "Waiver", robots: { index: false } };
export default async function WaiverPage() {
  const w = await getWaiver();
  if (!w) notFound();
  return <><h1 className="pt-2">waiver</h1><div className="mt-6"><Markdown text={fillWaiver(w.text)} /></div></>;
}
