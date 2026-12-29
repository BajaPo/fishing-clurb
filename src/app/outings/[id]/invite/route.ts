import { NextResponse } from "next/server";
import { enterCode } from "@/app/actions";

/** The shareable invite link: /outings/ID/invite?code=CODE */
export async function GET(req: Request, { params }: RouteContext<"/outings/[id]/invite">) {
  const { id } = await params;
  const data = new FormData();
  data.set("code", new URL(req.url).searchParams.get("code") ?? "");
  await enterCode(id, data); // redirects when the code is right
  return new NextResponse(null, { status: 303, headers: { Location: `/outings/${id}` } });
}
