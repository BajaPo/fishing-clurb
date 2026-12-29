"use client";
import { useState } from "react";

/** Opens the phone's share menu, or copies the link where there isn't one. */
export function ShareLink({ path, title, label }: { path: string; title: string; label: string }) {
  const [note, setNote] = useState("");
  return (
    <span>
      <button type="button" className="btn btn-quiet px-4!" onClick={async () => {
        const url = window.location.origin + path;
        try {
          if (navigator.share) await navigator.share({ title, url });
          else { await navigator.clipboard.writeText(url); setNote("Link copied"); }
        } catch (e) { if ((e as Error).name !== "AbortError") setNote(url); }
      }}>{label}</button>
      <span role="status" className="hint ml-2 break-all">{note}</span>
    </span>
  );
}
