import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { redeemLink } from "../../actions";

export const metadata: Metadata = { title: "Admin login", robots: { index: false } };
export default async function UseLogin({ params }: PageProps<"/admin/login/[token]">) {
  const { token } = await params;
  return (
    <>
      <h1 className="pt-2">welcome back</h1>
      <div className="my-6"><ActionForm action={redeemLink.bind(null, token)} submit="Log in" /></div>
      <Link href="/admin/login">Get a new link</Link>
    </>
  );
}
