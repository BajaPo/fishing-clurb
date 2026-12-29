import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { sign } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Markdown } from "@/components/markdown";
import { fillWaiver, getWaiver } from "@/lib/settings";
import { formatDay, formatStamp } from "@/lib/time";
import { loadSigner } from "@/lib/waiver";

export const metadata: Metadata = { title: "Sign the waiver", robots: { index: false, follow: false } };

const Field = ({ label, name, hint, ...rest }: { label: string; name: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="block font-bold">{label}{hint && <span className="hint block font-normal">{hint}</span>}
    <input className="field mt-1 font-normal" name={name} required maxLength={120} {...rest} /></label>
);

export default async function SignPage({ params }: PageProps<"/sign/[token]">) {
  const { token } = await params;
  const [found, waiver] = [await loadSigner(token), await getWaiver()];
  if (!found || !waiver) notFound();
  const { person, rsvp, outing: o, signed } = found;
  const event = <p className="mt-4"><b>{o.title}</b><br />{formatDay(o.startsAt)}<br />For: {person.name}</p>;
  if (signed) return (
    <><h1 className="pt-2">signed, thank you</h1>{event}
      <p className="mt-4">Signed by {signed.signerName}, {formatStamp(signed.signedAt)}. We sent a copy to {signed.signerEmail}.</p></>
  );
  if (rsvp.status === "canceled" || rsvp.status === "expired" || o.status === "canceled")
    return <><h1 className="pt-2">nothing to sign</h1><p className="mt-4">This RSVP isn&apos;t active any more.</p></>;
  const minor = !person.isAdult;
  return (
    <>
      <h1 className="pt-2">{minor ? "sign for a guest under 18" : "sign the waiver"}</h1>
      {event}
      <div className="my-8 border-y-2 border-black py-6"><Markdown text={fillWaiver(waiver.text)} /></div>
      <ActionForm action={sign.bind(null, token)} submit="Sign">
        <h2>{minor ? "parent or guardian" : "adult guest"}</h2>
        {minor ? <>
          <Field label="Child's full name" name="childName" autoComplete="off" />
          <Field label="Adult staying with the child at the event" name="stayingAdult" autoComplete="off" />
        </> : null}
        <Field label={minor ? "Parent or guardian's full legal name" : "Full legal name"} name="signerName" autoComplete="name" />
        <Field label="Email" name="email" type="email" autoComplete="email" hint="We'll send you a copy." maxLength={200} />
        <Field label="Emergency contact name" name="emergencyName" autoComplete="off" />
        <Field label="Emergency contact phone" name="emergencyPhone" type="tel" autoComplete="off" maxLength={40} />
        <label className="tick"><input type="checkbox" name="agree" required />
          <span>{minor ? "I am this child's parent or legal guardian, and I agree to this Participation Agreement and Liability Waiver for myself and on the child's behalf." : "I am 18 or older, and I agree to this Participation Agreement and Liability Waiver."}</span></label>
        <label className="tick"><input type="checkbox" name="release" required />
          <span>I have read Section 6 and understand that it releases the B&amp;S Fishing Club from claims for its own negligence.</span></label>
        <fieldset className="rounded-lg bg-wash p-4"><legend className="sr-only">Photos (optional)</legend>
          <p className="font-bold">Photos (optional)</p><p className="hint">You can attend whether or not you check this box.</p>
          <label className="tick"><input type="checkbox" name="photos" />
            <span>The B&amp;S Fishing Club may use photos or video of {minor ? "the child I'm signing for" : "me"} on its website and social media. I can change my mind later by emailing {fillWaiver("{{contact_email}}")}.</span></label></fieldset>
        <Field label="Signature" name="signature" autoComplete="off" hint="Type your full legal name, the same as above." />
        <p>Date: {formatDay(new Date())}</p>
      </ActionForm>
    </>
  );
}
