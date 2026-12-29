import { timingSafeEqual } from "node:crypto";
import { flushEmails } from "@/lib/mailer";
import { runDaily } from "@/lib/notices";
import { hash } from "@/lib/tokens";

export const maxDuration = 60;
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(hash(req.headers.get("authorization") ?? ""));
  if (!secret || !timingSafeEqual(given, Buffer.from(hash(`Bearer ${secret}`)))) return new Response("Not allowed", { status: 401 });
  await runDaily();
  await flushEmails(100);
  return Response.json({ ok: true });
}
