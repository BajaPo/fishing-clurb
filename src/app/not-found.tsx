import Link from "next/link";
export default function NotFound() {
  return <><h1 className="pt-2">that one got away</h1><p className="my-5 text-xl">We couldn&apos;t find that page.</p><Link href="/" className="btn">See the next outing</Link></>;
}
