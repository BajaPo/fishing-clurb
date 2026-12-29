import { eq, sql } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { db } from "@/db";
import { emails, subscribers } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { emailReady, siteUrl } from "@/lib/env";
import { getWaiver } from "@/lib/settings";
import { retryEmails, submitWaiver } from "../../actions";

const count = sql<number>`count(*)::int`;
export default async function Settings() {
  await requireAdmin();
  const waiver = await getWaiver();
  const [subs] = await db.select({ n: count }).from(subscribers).where(eq(subscribers.status, "confirmed"));
  const counts = await db.select({ status: emails.status, n: count }).from(emails).groupBy(emails.status);
  const n = (status: string) => counts.find((c) => c.status === status)?.n ?? 0;
  const [lastFail] = await db.select({ e: emails.lastError }).from(emails).where(eq(emails.status, "failed")).orderBy(sql`${emails.id} desc`).limit(1);
  return (
    <div className="space-y-10">
      <h1 className="text-5xl!">settings</h1>
      <section><h2>waiver</h2><p className="my-4">Paste your waiver here. Guests must agree to it when they RSVP. While this is empty, RSVPs still work and don&apos;t mention a waiver.</p>
        <ActionForm action={submitWaiver} submit="Save waiver"><label className="block font-bold">Waiver text<textarea className="field mt-1 font-normal" name="text" rows={10} defaultValue={waiver?.text} /></label></ActionForm></section>
      <section><h2>mailing list</h2><p className="my-4"><b>{subs!.n}</b> confirmed {subs!.n === 1 ? "person" : "people"}.</p><a className="btn btn-quiet" href="/admin/settings/export">Download the list</a></section>
      <section><h2>qr code</h2>
        <p className="my-4">Opens <b>{siteUrl()}/join</b>. {siteUrl().includes("localhost") ? "This is a test copy. Don't print it." : siteUrl().includes("vercel.app") ? "You can print this if that's your main Vercel address. It keeps working after you add your own domain, as long as you don't rename or delete the Vercel project." : "Safe to print."}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/join/qr" alt="QR code for the mailing list page" className="w-56" />
        <div className="mt-3 flex flex-wrap gap-3"><a className="btn btn-quiet" href="/join/qr" download>SVG for print</a><a className="btn btn-quiet" href="/join/qr?format=png" download>PNG image</a></div></section>
      <section><h2>email</h2>
        <p className="my-4">{emailReady() ? "Email is on." : "Email is off. Set RESEND_API_KEY and EMAIL_FROM in Vercel."} Sent: {n("sent")}. Waiting: {n("pending") + n("sending")}. Failed: {n("failed")}.</p>
        {lastFail && <><p className="hint mb-3 break-words">Latest problem: {lastFail.e}</p><ActionForm action={retryEmails} submit="Try failed emails again" buttonClass="btn btn-quiet" /></>}</section>
    </div>
  );
}
