import QRCode from "qrcode";
import { siteUrl } from "@/lib/env";

/** /join/qr is a sharp SVG for print. /join/qr?format=png is a 2400-pixel image. */
export async function GET(req: Request) {
  const url = `${siteUrl()}/join`;
  const options = { errorCorrectionLevel: "Q", margin: 4 } as const;
  const png = new URL(req.url).searchParams.get("format") === "png";
  const body = png ? new Uint8Array(await QRCode.toBuffer(url, { ...options, width: 2400 })) : await QRCode.toString(url, { ...options, type: "svg" });
  const name = `bait-and-switch-join.${png ? "png" : "svg"}`;
  return new Response(body, { headers: { "Content-Type": png ? "image/png" : "image/svg+xml", "Content-Disposition": `inline; filename="${name}"` } });
}
