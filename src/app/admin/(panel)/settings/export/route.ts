import { eq } from "drizzle-orm";
import { db } from "@/db";
import { subscribers } from "@/db/schema";
import { getAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/stats";

export async function GET() {
  if (!(await getAdmin())) return new Response("Not allowed", { status: 401 });
  const list = await db.select().from(subscribers).where(eq(subscribers.status, "confirmed"));
  return new Response(toCsv([["Email", "Topics", "Confirmed"], ...list.map((s) => [s.email, s.topics.join("; "), s.confirmedAt?.toISOString()])]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="mailing-list.csv"', "Cache-Control": "private, no-store" },
  });
}
