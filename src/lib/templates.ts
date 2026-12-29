import type { Outing, Spot, WaiverSignature } from "@/db/schema";
import type { Message } from "./mailer";
import { siteUrl } from "./env";
import { outingIcs } from "./ics";
import { LICENSE_URL, licenseInfo, mapLink, money } from "./labels";
import { buyDay, endOfDayBefore, formatDay, formatRange, formatStamp } from "./time";

export type Party = {
  id: number; token: string; name: string; email: string; waiverOn: boolean;
  people: { name: string; activity: string; license: string | null; rentals: { name: string; priceCents: number }[]; signed: object | null }[];
};
type Block = string | { button: string; url: string } | { link: string; url: string } | { list: string[] };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function compose(to: string, subject: string, heading: string, blocks: Block[]): Message {
  const html = blocks.map((b) => {
    if (typeof b === "string") return `<p style="margin:0 0 16px">${esc(b).replace(/\n/g, "<br>")}</p>`;
    if ("button" in b) return `<p style="margin:24px 0"><a href="${esc(b.url)}" style="background:#21693D;color:#fff;padding:14px 24px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block">${esc(b.button)}</a></p>`;
    if ("link" in b) return `<p style="margin:0 0 16px"><a href="${esc(b.url)}" style="color:#21693D">${esc(b.link)}</a></p>`;
    return `<ul style="margin:0 0 16px;padding-left:20px">${b.list.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  }).join("");
  const text = blocks.map((b) =>
    typeof b === "string" ? b : "button" in b ? `${b.button}: ${b.url}` : "link" in b ? `${b.link}: ${b.url}` : b.list.map((i) => `- ${i}`).join("\n"),
  ).join("\n\n");
  return {
    to, subject: subject.replace(/[\r\n]+/g, " "),
    text: `${heading}\n\n${text}\n\nThe Bait & Switch Fishing Club`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#fff;color:#000;font:16px/1.5 Helvetica,Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:32px 20px"><p style="color:#21693D;font:700 20px Georgia,serif;margin:0 0 24px">The Bait &amp; Switch Fishing Club</p><h1 style="font:700 28px/1.2 Georgia,serif;margin:0 0 20px">${esc(heading)}</h1>${html}</div></body></html>`,
  };
}

const manageUrl = (p: Party) => `${siteUrl()}/rsvp/${p.token}`;
const when = (o: Outing) => `${formatDay(o.startsAt)}, ${formatRange(o.startsAt, o.endsAt)}`;
const whereWhen = (o: Outing, s: Spot): Block[] => [
  `When: ${when(o)}\nWhere: ${s.name}, ${s.address}`,
  { link: "Open the map", url: mapLink(s) },
  ...(o.meetingNotes ? [`Meeting spot: ${o.meetingNotes}`] : []),
  ...(s.parkingNotes ? [`Parking: ${s.parkingNotes}`] : []),
];
const ics = (o: Outing, s: Spot) => [{ filename: "outing.ics", content: outingIcs(o, s) }];

function licenseBlocks(o: Outing, s: Spot, p: Party): Block[] {
  const info = licenseInfo({ ...s, ...o });
  if (!p.people.some((x) => x.activity === "fish")) return [];
  if (!info.required) return [info.text];
  const missing = p.people.filter((x) => x.license === "no" || x.license === "unsure").map((x) => x.name);
  if (!missing.length) return [`${info.text} Bring it with you.`];
  return [
    `${info.text} These people need to buy one, or check that they have the right one, before the outing: ${missing.join(", ")}.`,
    { link: "Get a license from Maryland DNR", url: LICENSE_URL },
  ];
}

function waiverBlocks(p: Party): Block[] {
  const unsigned = p.people.filter((x) => !x.signed).map((x) => x.name);
  if (!p.waiverOn || !unsigned.length) return [];
  return [
    `Everyone who comes needs a signed waiver. Still to sign: ${unsigned.join(", ")}. Each adult signs for themselves, and a parent or legal guardian signs for anyone under 18.`,
    { button: "Sign the waivers", url: manageUrl(p) },
  ];
}

function gearBlocks(p: Party): Block[] {
  const lines = p.people.flatMap((x) => x.rentals.map((r) => `${r.name} for ${x.name}: ${money(r.priceCents)}`));
  const total = p.people.flatMap((x) => x.rentals).reduce((n, r) => n + r.priceCents, 0);
  return [
    "The outing itself is free.",
    ...(lines.length ? [{ list: lines }, `Gear rental paid: ${money(total)}`] : []),
  ];
}

export const confirmedEmail = (o: Outing, s: Spot, p: Party): Message => ({
  ...compose(p.email, `You're in: ${o.title}`, "You're on the list!", [
    `Hi ${p.name}, we saved ${p.people.length === 1 ? "your spot" : `${p.people.length} spots`} for ${o.title}.`,
    ...whereWhen(o, s), ...gearBlocks(p), ...licenseBlocks(o, s, p),
    ...waiverBlocks(p),
    ...(o.whatToBring ? [`What to bring: ${o.whatToBring}`] : []),
    { button: "Change or cancel my RSVP", url: manageUrl(p) },
    "That link is private. Anyone who has it can change your RSVP.",
  ]),
  attachments: ics(o, s),
});
const totalOf = (p: Party) => p.people.flatMap((x) => x.rentals).reduce((n, r) => n + r.priceCents, 0);
export const payEmail = (o: Outing, s: Spot, p: Party, due: Date, reminder = false) => compose(p.email,
  `${reminder ? "Reminder: pay" : "Pay"} for your gear to confirm: ${o.title}`, reminder ? "Your spot isn't confirmed yet" : "One more step: pay for your gear", [
    `Hi ${p.name}, we're holding your place at ${o.title}. It isn't confirmed until you pay ${money(totalOf(p))} for your rental gear.`,
    `Pay by ${endOfDayBefore(due)}. After that, we'll give the spot and the gear to someone else.`,
    { button: `Pay ${money(totalOf(p))}`, url: manageUrl(p) },
    ...whereWhen(o, s),
    "The outing itself is free. If you'd rather bring your own gear, change your RSVP at the link above and you won't owe anything.",
  ]);
export const releasedEmail = (o: Outing, p: Party) => compose(p.email, `Your spot was released: ${o.title}`, "Your spot was released", [
  `Hi ${p.name}, we didn't receive payment for your rental gear in time, so your spot at ${o.title} on ${when(o)} was released.`,
  "You can still RSVP again with your own gear, or to socialize, if there's room.",
  { button: "See the outing", url: `${siteUrl()}/outings/${o.id}` },
]);
export const refundEmail = (to: string, o: Outing, p: { name: string; email: string }, cents: number) => compose(to,
  `Refund to decide: ${p.name}, ${money(cents)}`, "Someone who paid isn't coming", [
    `${p.name} (${p.email}) paid ${money(cents)} for gear at ${o.title} on ${formatDay(o.startsAt)}, and no longer has a place.`,
    "If you're refunding them, do it in Square. Then mark it as handled in admin.",
    { button: "Open the outing", url: `${siteUrl()}/admin/outings/${o.id}` },
  ]);
export const signedEmail = (s: WaiverSignature) => compose(s.signerEmail, `Your signed waiver: ${s.event}`, "Your signed waiver", [
  `Event: ${s.event}\n${s.role === "guardian" ? `Child: ${s.guestName}\nAdult staying with the child: ${s.stayingAdult}\nParent or guardian: ${s.signerName}` : `Guest: ${s.signerName}`}\nEmergency contact: ${s.emergencyName}, ${s.emergencyPhone}\nPhotos and video: ${s.photosOk ? "OK" : "Not OK"}\nSigned: ${s.signature}, ${formatStamp(s.signedAt)}`,
  "Here's the agreement you signed. Keep this email for your records.",
  ...s.waiverText.replace(/\*\*/g, "").replace(/^#+ /gm, "").split(/\n{2,}/),
]);
export const waitlistedEmail = (o: Outing, p: Party) => compose(p.email, `You're on the waitlist: ${o.title}`, "You're on the waitlist", [
  `Hi ${p.name}, ${o.title} on ${when(o)} is full right now. If enough room opens up for your group, we'll email you an offer.`,
  "You don't have a spot yet, so please don't come unless you hear from us.",
  { button: "Change or cancel my request", url: manageUrl(p) },
]);
export const offerEmail = (o: Outing, p: Party, expires: Date) => compose(p.email, `A spot opened up: ${o.title}`, "A spot opened up!", [
  `Hi ${p.name}, there's room for your group at ${o.title} on ${when(o)}.`,
  `Claim it by ${formatStamp(expires)}. After that, it goes to the next group.`,
  { button: "Claim or decline my spot", url: manageUrl(p) },
]);
export const rsvpCanceledEmail = (o: Outing, p: Party, paid = 0) => compose(p.email, `RSVP canceled: ${o.title}`, "Your RSVP is canceled", [
  `Hi ${p.name}, you're no longer on the list for ${o.title} on ${when(o)}. Any gear you reserved has been released.`,
  ...(paid ? [`You paid ${money(paid)} for gear. We'll email you about that payment.`] : []),
  { link: "See upcoming outings", url: `${siteUrl()}/outings` },
]);
export const resendLinkEmail = (o: Outing, p: Party) => compose(p.email, `Your RSVP link: ${o.title}`, "Here's your RSVP link", [
  `Hi ${p.name}, you already have an RSVP for ${o.title} on ${when(o)}.`,
  { button: "See or change my RSVP", url: manageUrl(p) },
]);
export const licenseReminderEmail = (o: Outing, s: Spot, p: Party) => compose(p.email, `Fishing license reminder: ${o.title}`, "Check your fishing license", [
  `Hi ${p.name}, ${o.title} is coming up: ${when(o)}.`,
  ...licenseBlocks(o, s, p),
  { button: "Update my RSVP", url: manageUrl(p) },
]);
export const reminderEmail = (o: Outing, s: Spot, p: Party): Message => ({
  ...compose(p.email, `See you soon: ${o.title}`, "We're fishing soon!", [
    `Hi ${p.name}, here's everything you need for ${o.title}.`,
    ...whereWhen(o, s), ...licenseBlocks(o, s, p), ...waiverBlocks(p), ...gearBlocks(p),
    ...(o.whatToBring ? [`What to bring: ${o.whatToBring}`] : []),
    "Can't make it? Cancel so someone else can have the spot.",
    { button: "Change or cancel my RSVP", url: manageUrl(p) },
  ]),
  attachments: ics(o, s),
});
export const noticeEmail = (o: Outing, s: Spot, p: Party): Message => ({
  ...(o.status === "canceled"
    ? compose(p.email, `Canceled: ${o.title}`, "This outing is canceled", [
      `Hi ${p.name}, ${o.title} on ${when(o)} is canceled. You don't need to do anything.`,
      { link: "See upcoming outings", url: `${siteUrl()}/outings` },
    ])
    : compose(p.email, `Updated time or place: ${o.title}`, "The plan changed", [
      `Hi ${p.name}, the time or place for ${o.title} has changed. Here are the new details.`,
      ...whereWhen(o, s),
      { button: "Change or cancel my RSVP", url: manageUrl(p) },
    ])),
  attachments: ics(o, s),
});

export const subscribeEmail = (email: string, token: string, already: boolean) => already
  ? compose(email, "You're already on the list", "You're already on the list", [
    "Good news: you're already signed up. You can change what we send you any time.",
    { button: "Manage my emails", url: `${siteUrl()}/list/${token}` },
  ])
  : compose(email, "Confirm your email for The Bait & Switch Fishing Club", "One quick tap", [
    "Tap the button to join the mailing list. If you didn't ask for this, ignore this email and we won't write again.",
    { button: "Yes, sign me up", url: `${siteUrl()}/list/${token}` },
  ]);
export function stockEmail(to: string, o: Outing, g: { name: string; left: number; quantity: number; priceCents: number; canOrder: boolean }, now: Date) {
  const short = -g.left, day = formatDay(o.startsAt), canStillBuy = now < new Date(buyDay(o.startsAt).getTime() + 86_400_000);
  const end: Block[] = [
    "When you have more, raise the number under Gear in admin.",
    { button: "Update my gear", url: `${siteUrl()}/admin/gear` },
  ];
  if (!short) return compose(to, `All rented: ${g.name}, ${day}`, `Every ${g.name.toLowerCase()} is taken`, [
    `Guests have reserved all ${g.quantity} for ${day}. You have enough for everyone so far.`,
    g.canOrder ? `Guests can keep renting until renting closes, and we'll email you each time you need to buy one.` : "Guests can't request any more.",
    ...end,
  ]);
  return compose(to, `Buy ${short} more: ${g.name}, ${day}`, `Time to buy ${short} more`, [
    `Guests have reserved ${g.quantity + short} for ${day}, and you have ${g.quantity}.`,
    `They've already paid, so you have ${money(g.priceCents * short)} in rental fees for the ${short} you're short.`,
    canStillBuy ? `Your last business day to buy is ${formatDay(buyDay(o.startsAt))}.` : "Your last business day to buy has passed, so check this now.",
    ...end,
  ]);
}
export const loginEmail = (email: string, token: string) => compose(email, "Your admin login link", "Log in to admin", [
  "This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.",
  { button: "Log in", url: `${siteUrl()}/admin/login/${token}` },
]);
