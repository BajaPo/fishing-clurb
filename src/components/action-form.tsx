"use client";
import { useRef, useState, useTransition } from "react";

export type ActionState = { ok?: string; error?: string; closed?: string[] } | void;

/** A form that keeps what you typed if something needs fixing. */
export function ActionForm({ action, submit, children, className = "space-y-5", buttonClass = "btn", confirm: ask }: {
  action: (data: FormData) => Promise<ActionState>;
  submit: string; children?: React.ReactNode; className?: string; buttonClass?: string; confirm?: string;
}) {
  const [state, setState] = useState<ActionState>();
  const [pending, start] = useTransition();
  const message = useRef<HTMLDivElement>(null);
  return (
    <form className={className} onSubmit={(e) => {
      e.preventDefault();
      if (ask && !window.confirm(ask)) return;
      const data = new FormData(e.currentTarget);
      start(async () => {
        const next = await action(data);
        setState(next);
        requestAnimationFrame(() => message.current?.focus());
      });
    }}>
      {children}
      {/* Hidden from people; bots fill it in. */}
      <div className="absolute -left-[9999px]" aria-hidden="true"><input name="club_nickname" tabIndex={-1} autoComplete="off" /></div>
      <div ref={message} tabIndex={-1} role={state?.error ? "alert" : "status"} className="outline-none">
        {state?.error && <p className="rounded-lg border-2 border-stop p-3 font-bold text-stop">{state.error}</p>}
        {state?.ok && <p className="rounded-lg border-2 border-club bg-wash p-3 font-bold">{state.ok}</p>}
        {state?.closed && (
          <div className="mt-3 space-y-2">
            {state.closed.map((r) => <p key={r}>{r}</p>)}
            <label className="tick font-bold"><input type="checkbox" name="confirmClosed" />I&apos;ve checked, and we&apos;re allowed to fish then anyway</label>
          </div>
        )}
      </div>
      <button className={buttonClass} disabled={pending}>{pending ? "One moment…" : submit}</button>
    </form>
  );
}
