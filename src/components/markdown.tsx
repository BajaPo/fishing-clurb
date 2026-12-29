import { Fragment } from "react";

const inline = (text: string) => text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));

/** Just enough formatting for the waiver: # and ## headings, "- " lists and **bold**. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-4">
      {text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map((block, i) => {
        const lines = block.split("\n");
        const heading = /^(#{1,3}) (.+)$/.exec(block);
        if (heading) return <h3 key={i} className={`display ${heading[1] === "#" ? "text-3xl" : "pt-3 text-2xl"}`}>{inline(heading[2]!)}</h3>;
        if (lines.every((l) => /^\s*[-*] /.test(l))) return <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, n) => <li key={n}>{inline(l.replace(/^\s*[-*] /, ""))}</li>)}</ul>;
        return <p key={i} className="whitespace-pre-line">{inline(block)}</p>;
      })}
    </div>
  );
}
