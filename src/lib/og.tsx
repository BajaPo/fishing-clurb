import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/** The picture shown when a link is shared. */
export async function shareImage(label: string, title: string, lines: string[]) {
  const root = process.cwd();
  const [font, bass] = await Promise.all([
    readFile(path.join(root, "assets/fonts/Fraunces-SemiBold.ttf")), readFile(path.join(root, "public/bass.svg")),
  ]);
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#fff", padding: 64, fontFamily: "Fraunces", alignItems: "center", gap: 40 }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ fontSize: 34, color: "#4D934D" }}>The Bait &amp; Switch Fishing Club</div>
        <div style={{ fontSize: title.length > 28 ? 68 : 88, lineHeight: 1.05, marginTop: 28 }}>{title.toLowerCase()}</div>
        {lines.map((l) => <div key={l} style={{ fontSize: 36, marginTop: 18 }}>{l}</div>)}
        <div style={{ display: "flex", marginTop: 32 }}><div style={{ background: "#21693D", color: "#fff", fontSize: 30, padding: "12px 26px", borderRadius: 40 }}>{label}</div></div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" width={340} height={344} src={`data:image/svg+xml;base64,${bass.toString("base64")}`} />
    </div>,
    { width: 1200, height: 630, fonts: [{ name: "Fraunces", data: font, weight: 600 }] },
  );
}
