"use client";
import { useState } from "react";
import { ActionForm, type ActionState } from "./action-form";

type Values = {
  title: string; day: string; start: string; end: string; spotId: number | ""; audience: string; groupName: string; inviteCode: string;
  hidden: boolean; fishCapacity: number; totalCapacity: number; waitlistEnabled: boolean; targetSpecies: string; troutTarget: boolean;
  whatToBring: string; meetingNotes: string; description: string; licenseMode: string;
};
export function OutingForm({ action, values: v, spots, submit }: {
  action: (data: FormData) => Promise<ActionState>; values: Values; submit: string; spots: { id: number; name: string; published: boolean }[];
}) {
  const [audience, setAudience] = useState(v.audience);
  const area = (name: keyof Values, label: string, hint?: string) => (
    <label className="block font-bold">{label}{hint && <span className="hint block font-normal">{hint}</span>}
      <textarea className="field mt-1 font-normal" name={name} rows={3} maxLength={2000} defaultValue={String(v[name])} /></label>
  );
  return (
    <ActionForm action={action} submit={submit} className="space-y-6">
      <label className="block font-bold">Title<input className="field mt-1 font-normal" name="title" required maxLength={120} defaultValue={v.title} /></label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="col-span-2 block font-bold sm:col-span-1">Date<input className="field mt-1 font-normal" type="date" name="day" required defaultValue={v.day} /></label>
        <label className="block font-bold">Start<input className="field mt-1 font-normal" type="time" name="start" required defaultValue={v.start} /></label>
        <label className="block font-bold">End<input className="field mt-1 font-normal" type="time" name="end" required defaultValue={v.end} /></label>
      </div>
      <label className="block font-bold">Spot
        <select className="field mt-1 font-normal" name="spotId" required defaultValue={v.spotId}>
          <option value="">Pick a spot</option>
          {spots.map((s) => <option key={s.id} value={s.id}>{s.name}{s.published ? "" : " (needs review)"}</option>)}
        </select></label>
      <fieldset><legend className="mb-2 font-bold">Who is it for?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {[["public", "Open to the public"], ["group", "With a group, guests welcome"], ["private", "Private group"]].map(([key, text]) => (
            <label key={key} className="choice"><input type="radio" name="audience" value={key} checked={audience === key} onChange={() => setAudience(key!)} />{text}</label>
          ))}
        </div></fieldset>
      {audience !== "public" && <label className="block font-bold">Group name<span className="hint block font-normal">Everyone can see this on the badge.</span>
        <input className="field mt-1 font-normal" name="groupName" required maxLength={120} defaultValue={v.groupName} /></label>}
      {audience === "private" && (
        <div className="space-y-2">
          <label className="block font-bold">Invite code<span className="hint block font-normal">Leave blank and we&apos;ll make one.</span>
            <input className="field mt-1 font-normal uppercase" name="inviteCode" maxLength={40} defaultValue={v.inviteCode} /></label>
          <label className="tick"><input type="checkbox" name="hidden" defaultChecked={v.hidden} />Hide it completely from the site</label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="block font-bold">Most people fishing<input className="field mt-1 font-normal" type="number" inputMode="numeric" min={0} max={500} name="fishCapacity" required defaultValue={v.fishCapacity} /></label>
        <label className="block font-bold">Most people overall<input className="field mt-1 font-normal" type="number" inputMode="numeric" min={1} max={1000} name="totalCapacity" required defaultValue={v.totalCapacity} /></label>
      </div>
      <label className="tick"><input type="checkbox" name="waitlistEnabled" defaultChecked={v.waitlistEnabled} />Start a waitlist when it&apos;s full</label>
      {area("meetingNotes", "Meeting spot", "Where to find you when they arrive.")}
      {/* Stays in the page when closed, so its answers are always saved. */}
      <details className="panel"><summary className="min-h-8 font-bold">More details (optional)</summary>
        <div className="mt-5 space-y-5">
          <label className="block font-bold">Fishing for<input className="field mt-1 font-normal" name="targetSpecies" maxLength={300} defaultValue={v.targetSpecies} /></label>
          <label className="tick"><input type="checkbox" name="troutTarget" defaultChecked={v.troutTarget} />Trout is a target (mentions the trout stamp)</label>
          {area("whatToBring", "What to bring")}
          {area("description", "Description")}
          <label className="block font-bold">License rules<select className="field mt-1 font-normal" name="licenseMode" defaultValue={v.licenseMode}>
            <option value="normal">Normal: license needed</option><option value="free_day">Maryland free fishing day</option><option value="license_free_area">License-free area</option></select></label>
        </div></details>
    </ActionForm>
  );
}
