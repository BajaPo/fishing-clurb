import { unsubscribe } from "@/lib/subscribe";

/** Email apps call this when someone taps their built-in Unsubscribe button. */
export async function POST(_: Request, { params }: RouteContext<"/api/unsubscribe/[token]">) {
  await unsubscribe((await params).token);
  return new Response(null, { status: 204 });
}
export async function GET(req: Request, { params }: RouteContext<"/api/unsubscribe/[token]">) {
  return Response.redirect(new URL(`/list/${(await params).token}`, req.url), 303);
}
