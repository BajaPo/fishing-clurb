"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { LICENSE_URL, money } from "@/lib/labels";
import { asks, MAX_PARTY } from "@/lib/rsvp-schema";

type Person = {
  name: string; activity: "fish" | "socialize" | null; age: "adult" | "teen" | "child" | null;
  license: "yes" | "no" | "unsure" | null; gear: "own" | "rent" | null; rentals: number[]; wantsHelp: boolean;
};
type Gear = { id: number; name: string; description: string; priceCents: number; left: number; canOrder: boolean };
type Props = {
  license: { required: boolean; name: string; text: string }; gear: Gear[];
  /** Why nobody can rent right now. */
  rentalsClosed: string | null;
  /** "the end of Thursday, ..." */
  payBy: string;
} & (
  | { mode: "new"; submit: (raw: unknown, trap: string) => Promise<{ error: string } | { token: string } | { existing: true }>; initial?: undefined }
  | { mode: "edit"; submit: (raw: unknown) => Promise<{ error: string } | { token: string }>; initial: { people: Person[]; phone: string; notes: string } }
);
const blank = (age: Person["age"] = null): Person => ({ name: "", activity: null, age, license: null, gear: null, rentals: [], wantsHelp: false });

function Choices<T extends string>({ legend, name, value, options, onPick }: {
  legend: string; name: string; value: T | null; options: [T, string][]; onPick: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 font-bold">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {options.map(([v, text]) => (
          <label key={text} className="choice"><input type="radio" name={name} checked={value === v} onChange={() => onPick(v)} required />{text}</label>
        ))}
      </div>
    </fieldset>
  );
}

export function RsvpForm(props: Props) {
  const { license, gear, rentalsClosed, payBy, initial } = props;
  const editing = props.mode === "edit";
  const [people, setPeople] = useState<Person[]>(initial?.people ?? [blank("adult")]);
  const [error, setError] = useState("");
  const [existing, setExisting] = useState(false);
  const [pending, start] = useTransition();
  const message = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const update = (i: number, change: Partial<Person>) => setPeople((list) => list.map((p, n) => (n === i ? { ...p, ...change } : p)));
  const renting = (p: Person) => (p.activity === "fish" && p.gear === "rent" ? p.rentals : []);
  const asked = (id: number) => people.reduce((n, p) => n + (renting(p).includes(id) ? 1 : 0), 0);
  const total = people.flatMap(renting).reduce((n, id) => n + (gear.find((g) => g.id === id)?.priceCents ?? 0), 0);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const raw = {
      email: f.get("email") ?? "", phone: f.get("phone"), notes: f.get("notes"), people,
      isAdult: f.get("isAdult") === "on", joinList: f.get("joinList") === "on",
    };
    start(async () => {
      let result;
      try {
        result = props.mode === "new" ? await props.submit(raw, String(f.get("club_nickname") ?? "")) : await props.submit(raw);
      } catch { result = { error: "We couldn't reach the site. Check your signal and try again." }; }
      if ("token" in result) { router.push(`/rsvp/${result.token}?saved=1`); router.refresh(); return; }
      if ("existing" in result) setExisting(true); else setError(result.error);
      requestAnimationFrame(() => message.current?.focus());
    });
  }

  if (existing) return (
    <div ref={message} tabIndex={-1} role="status" className="panel outline-none">
      <h2>you&apos;re already on the list</h2>
      <p className="mt-3">There&apos;s already an RSVP with that email. We sent you the link to see or change it.</p>
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      <section className="space-y-5">
        <div>
          <p id="party-size" className="mb-2 font-bold">How many people, counting you?</p>
          <div className="flex items-center gap-4" role="group" aria-labelledby="party-size">
            <button type="button" className="btn btn-quiet w-14 px-0! text-2xl" aria-label="One fewer person" aria-disabled={people.length === 1}
              onClick={() => people.length > 1 && setPeople((l) => l.slice(0, -1))}>−</button>
            <output className="min-w-8 text-center text-2xl font-bold" aria-live="polite">{people.length}</output>
            <button type="button" className="btn btn-quiet w-14 px-0! text-2xl" aria-label="One more person" aria-disabled={people.length === MAX_PARTY}
              onClick={() => people.length < MAX_PARTY && setPeople((l) => [...l, blank()])}>+</button>
          </div>
        </div>
        {!editing && <label className="block font-bold">Your email<input className="field mt-1 font-normal" type="email" name="email" autoComplete="email" required /></label>}
        <label className="block font-bold">Your phone <span className="font-normal">(optional)</span>
          <input className="field mt-1 font-normal" type="tel" name="phone" autoComplete="tel" maxLength={40} defaultValue={initial?.phone} /></label>
      </section>

      {people.map((p, i) => {
        const q = asks(p, license.required);
        const who = i === 0 ? "you" : p.name || `person ${i + 1}`;
        return (
          <section key={i} className="panel space-y-6" aria-label={i === 0 ? "You" : `Person ${i + 1}`}>
            <h2>{i === 0 ? "you" : `person ${i + 1}`}</h2>
            <label className="block font-bold">{i === 0 ? "Your name" : "Their name"}
              <input className="field mt-1 font-normal" autoComplete={i === 0 ? "name" : "off"} maxLength={80} required value={p.name} onChange={(e) => update(i, { name: e.target.value })} /></label>
            <Choices legend={i === 0 ? "Are you coming to fish or to socialize?" : `Is ${who} coming to fish or to socialize?`} name={`activity-${i}`} value={p.activity}
              options={[["fish", "Fish"], ["socialize", "Just socialize"]]} onPick={(activity) => update(i, { activity })} />
            {i > 0 && <Choices legend="How old is this person?" name={`age-${i}`} value={p.age}
              options={[["adult", "18 or older"], ["teen", "16 or 17"], ["child", "Under 16"]]} onPick={(age) => update(i, { age })} />}
            {p.activity === "fish" && p.age !== "child" && !license.required && <p>{license.text}</p>}
            {q.license && (
              <div className="space-y-3">
                <Choices legend={i === 0 ? "Do you already have a Maryland fishing license?" : `Does ${who} already have a Maryland fishing license?`} name={`license-${i}`} value={p.license}
                  options={[["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]]} onPick={(v) => update(i, { license: v })} />
                <p className="hint">{license.text}</p>
                {(p.license === "no" || p.license === "unsure") && (
                  <p className="rounded-lg border-2 border-black p-3">
                    {p.license === "no" ? "A license needs to be bought before the outing." : "Check before the outing, and buy one if it's missing or the wrong kind."} The one that fits this water is the {license.name}.{" "}
                    <a href={LICENSE_URL} target="_blank" rel="noopener">Get a license from Maryland DNR (opens a new tab)</a>. We&apos;ll email you a reminder.
                  </p>
                )}
              </div>
            )}
            {q.gear && (
              <>
                <Choices legend={i === 0 ? "Do you have your own gear, or do you need to rent?" : `Does ${who} have gear, or need to rent?`} name={`gear-${i}`} value={p.gear}
                  options={[["own", "Has gear"], ["rent", "Needs to rent"]].map(([v, t]) => [v, i === 0 ? (v === "own" ? "I have gear" : "I need to rent") : t] as ["own" | "rent", string])}
                  onPick={(v) => update(i, { gear: v, rentals: v === "rent" && !rentalsClosed && gear.length === 1 && (gear[0]!.canOrder || gear[0]!.left > asked(gear[0]!.id)) ? [gear[0]!.id] : [] })} />
                {p.gear === "rent" && rentalsClosed && <p className="rounded-lg border-2 border-black p-3"><b>{rentalsClosed}</b> Choose “{i === 0 ? "I have gear" : "Has gear"}” if you can borrow some, or come to socialize.</p>}
                {p.gear === "rent" && (gear.length ? (!rentalsClosed || p.rentals.length > 0) && (
                  <div className="space-y-2" role="group" aria-label="Rental gear">
                    {gear.map((g) => {
                      const on = p.rentals.includes(g.id), left = g.left - asked(g.id);
                      return (
                        <label key={g.id} className="choice items-start!">
                          <input type="checkbox" className="mt-0.5" checked={on} disabled={!on && (Boolean(rentalsClosed) || (left < 1 && !g.canOrder))}
                            onChange={() => update(i, { rentals: on ? p.rentals.filter((x) => x !== g.id) : [...p.rentals, g.id] })} />
                          <span>{g.name}, {money(g.priceCents)}<span className="hint block font-normal">{g.description} {left > 0 ? `${left} left.` : on ? "This one's yours." : g.canOrder ? "All taken, but we'll get another one for you." : "None left."}</span></span>
                        </label>
                      );
                    })}
                  </div>
                ) : !rentalsClosed && <p className="rounded-lg border-2 border-black p-3">We don&apos;t have rental gear for this outing yet. Choose “{i === 0 ? "I have gear" : "Has gear"}” if you can borrow some, or come to socialize.</p>)}
                <label className="tick"><input type="checkbox" checked={p.wantsHelp} onChange={(e) => update(i, { wantsHelp: e.target.checked })} />
                  <span><b>Want help with the gross bits?</b> Baiting, unhooking, cleaning. We&apos;re on it.</span></label>
              </>
            )}
          </section>
        );
      })}

      <section className="space-y-4">
        <label className="block font-bold">Anything we should know? <span className="font-normal">(optional)</span>
          <textarea className="field mt-1 font-normal" name="notes" rows={3} maxLength={1000} defaultValue={initial?.notes} /></label>
        <p className="rounded-lg bg-wash p-4" aria-live="polite">
          The outing is free. {total > 0
            ? <><b>Gear rental: {money(total)}, paid online by card.</b> {editing ? "If you haven't paid yet, your" : "You'll pay on the next page. Your"} spot isn&apos;t confirmed until you do. Pay by {payBy}, or it goes to someone else.</>
            : "You don't owe anything."}
        </p>
        <label className="tick"><input type="checkbox" name="isAdult" required defaultChecked={editing} />
          <span>I&apos;m 18 or older, and I&apos;m responsible for anyone under 18 in my group.</span></label>
        {!editing && <label className="tick"><input type="checkbox" name="joinList" /><span>Also add me to the mailing list for new outings and votes.</span></label>}
        <div className="absolute -left-[9999px]" aria-hidden="true"><input name="club_nickname" tabIndex={-1} autoComplete="off" /></div>
        <div ref={message} tabIndex={-1} role="alert" className="outline-none">
          {error && <p className="rounded-lg border-2 border-stop p-3 font-bold text-stop">{error}</p>}
        </div>
        <button className="btn w-full sm:w-auto" disabled={pending}>{pending ? "One moment…" : editing ? "Save changes" : "Send my RSVP"}</button>
      </section>
    </form>
  );
}
