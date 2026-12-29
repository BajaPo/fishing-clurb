import type { Metadata } from "next";
import Image from "next/image";
import { JoinForm } from "@/components/join-form";
import { TAGLINE } from "@/lib/labels";

export const metadata: Metadata = { title: "Join the mailing list", description: `${TAGLINE} Get invites, updates and votes on where we fish next.` };

export default function Join() {
  return (
    <>
      <Image src="/bass.svg" alt="" width={376} height={380} unoptimized priority className="mx-auto w-36" />
      <h1 className="mt-4">come fish with us</h1>
      <ul className="my-6 list-disc space-y-1 pl-5 text-xl">
        <li>Invites to free fishing meetups</li>
        <li>News on where we&apos;re casting next</li>
        <li>A vote on locations and times</li>
      </ul>
      <JoinForm />
    </>
  );
}
