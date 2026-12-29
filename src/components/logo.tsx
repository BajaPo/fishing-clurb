/** The logo as live text, so it stays sharp at any size. Size it with font-size. */
export function Logo({ className = "text-[1.75rem]" }: { className?: string }) {
  return (
    <span className={`inline-flex flex-col items-center leading-none ${className}`} aria-hidden="true">
      <span className="font-label text-[0.24em] font-bold tracking-[0.1em]">THE</span>
      <span className="display text-center text-[1em] leading-[0.88]!">Bait &amp;<br />Switch</span>
      <span className="font-label mt-[0.55em] text-[0.29em] font-bold tracking-[0.14em]">FISHING CLUB</span>
    </span>
  );
}
