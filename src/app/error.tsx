"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <><h1 className="pt-2">well, that snagged</h1><p className="my-5 text-xl">Something went wrong on our side. Try again in a moment.</p><button className="btn" onClick={reset}>Try again</button></>;
}
