import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import { outings } from "@/db/schema";
import { etToDate } from "@/lib/time";
import { makeOuting, makeSpot, reset } from "../helpers";

const PORT = 3987, BASE = `http://localhost:${PORT}`;
const SECRETS = ["Zanzibar Cove", "77 Quixotic Way", "Xylophone", "Marmalade", "Kumquat", "OPENSESAME", "10 AM", "T14:00", "T140000"];
let server: ChildProcess;
let shown = "", hidden = "", open = "";

beforeAll(async () => {
  await reset();
  const spot = await makeSpot({ name: "Zanzibar Cove", address: "77 Quixotic Way", parkingNotes: "Xylophone lot", rules: "Marmalade rule" });
  const next = new Date().getUTCFullYear() + 1;
  const base = { startsAt: etToDate(`${next}-06-05`, "10:00"), endsAt: etToDate(`${next}-06-05`, "14:00"), title: "Kumquat day", audience: "private", groupName: "Book club", inviteCode: "OPENSESAME" } as const;
  shown = (await makeOuting(spot, base)).id;
  hidden = (await makeOuting(spot, { ...base, hidden: true })).id;
  open = (await makeOuting(await makeSpot({ name: "Plain Pond" }), { ...base, startsAt: etToDate(`${next}-07-05`, "09:00"), title: "Open day", audience: "public", inviteCode: "" })).id;
  server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env: { ...process.env, NODE_ENV: "production", SITE_URL: BASE, ADMIN_EMAILS: "" } });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${BASE}/robots.txt`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("The site didn't start. Run npm run build first.");
});
afterAll(async () => { server?.kill(); await db.delete(outings); await closeDb(); });

const get = (path: string, headers: Record<string, string> = {}) => fetch(BASE + path, { headers, redirect: "manual" });
const everything = async (r: Response) => `${[...r.headers].join("\n")}\n${await r.text()}`;
const paths = (id: string) => [
  "/", "/outings", "/outings?seating=bring_chair", "/sitemap.xml", `/outings/${id}`, `/outings/${id}/rsvp`,
  `/outings/${id}/calendar.ics`, `/outings/${id}/invite?code=WRONGCODE`, `/admin/outings/${id}`, `/admin/outings/${id}/export`,
];

describe("without the invite code", () => {
  it.each(["page", "app data"])("no %s response gives the private outing away", async (kind) => {
    for (const id of [shown, hidden]) for (const path of paths(id)) {
      const body = await everything(await get(path, kind === "page" ? {} : { RSC: "1" }));
      for (const secret of SECRETS) expect(body.includes(secret), `${path} shows "${secret}"`).toBe(false);
    }
  });
  it("shows only the date and badge, and drops it from the sitemap and filters", async () => {
    const page = await (await get(`/outings/${shown}`)).text();
    expect(page).toContain("Private: Book club");
    expect(page).toContain("June 5");
    const map = await (await get("/sitemap.xml")).text();
    expect(map).toContain(open);
    expect(map).not.toContain(shown);
    expect(await (await get("/outings?seating=bring_chair")).text()).not.toContain(shown);
  });
  it("gives no sign a hidden outing exists", async () => {
    for (const path of ["/", "/outings", "/sitemap.xml"]) expect(await (await get(path)).text()).not.toContain(hidden);
    expect((await get(`/outings/${hidden}`)).status).toBe(404);
  });
});

describe("with the invite code", () => {
  it("opens the outing", async () => {
    for (const id of [shown, hidden]) {
      const res = await get(`/outings/${id}/invite?code=opensesame`);
      const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
      const page = await (await get(`/outings/${id}`, { cookie })).text();
      expect(page).toContain("77 Quixotic Way");
      expect(page).toContain("noindex");
      expect(page).not.toMatch(/<meta[^>]*Zanzibar/); // link previews stay private even then
    }
  });
});
