import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { getAdmin } from "@/lib/auth";
import { adminEmails, emailReady } from "@/lib/env";
import { askLogin } from "../actions";

export const metadata: Metadata = { title: "Admin login", robots: { index: false } };
export default async function Login() {
  if (await getAdmin()) redirect("/admin");
  const missing = [!adminEmails().length && "ADMIN_EMAILS", !emailReady() && "GMAIL_USER and GMAIL_APP_PASSWORD"].filter(Boolean);
  return (
    <>
      <h1 className="pt-2">admin login</h1>
      {process.env.NODE_ENV === "production" && missing.length > 0 && (
        <p className="mt-5 rounded-lg border-2 border-black p-4">Login won&apos;t work yet. Still to set in Vercel: {missing.join(", ")}. The README explains how.</p>
      )}
      <p className="my-5">We&apos;ll email you a link. No password needed.</p>
      <ActionForm action={askLogin} submit="Email me a link">
        <label className="block font-bold">Email<input className="field mt-1 font-normal" type="email" name="email" autoComplete="email" required /></label>
      </ActionForm>
    </>
  );
}
