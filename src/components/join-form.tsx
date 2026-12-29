import { joinList } from "@/app/actions";
import { TOPIC_LABELS } from "@/lib/labels";
import { ActionForm } from "./action-form";

export function TopicChoices({ chosen }: { chosen: readonly string[] }) {
  return (
    <fieldset>
      <legend className="mb-1 font-bold">What should we send you?</legend>
      {Object.entries(TOPIC_LABELS).map(([key, text]) => (
        <label key={key} className="tick"><input type="checkbox" name="topics" value={key} defaultChecked={chosen.includes(key)} />{text}</label>
      ))}
    </fieldset>
  );
}
export function JoinForm() {
  return (
    <ActionForm action={joinList} submit="Join the list">
      <label className="block font-bold">Email
        <input className="field mt-1 font-normal" type="email" name="email" autoComplete="email" required />
      </label>
      <TopicChoices chosen={["new_outings", "polls"]} />
      <p className="hint">We&apos;ll email you a link to confirm. Unsubscribe any time with one tap.</p>
    </ActionForm>
  );
}
