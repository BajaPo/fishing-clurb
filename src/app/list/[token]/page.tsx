import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { confirmList, leaveList, saveTopics } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { TopicChoices } from "@/components/join-form";
import { findSubscriber } from "@/lib/subscribe";

export const metadata: Metadata = { title: "Your emails", robots: { index: false, follow: false } };

export default async function ListPage({ params, searchParams }: PageProps<"/list/[token]">) {
  const { token } = await params;
  const s = await findSubscriber(token);
  if (!s) notFound();
  if (s.status !== "confirmed") return (
    <>
      <h1 className="pt-2">{s.status === "pending" ? "one last tap" : "you're unsubscribed"}</h1>
      <p className="my-5 text-xl">{s.status === "pending" ? `Confirm that ${s.email} should get our emails.` : "We won't email you about news any more. Changed your mind?"}</p>
      {/* A button, not an automatic confirm, because some email apps open links by themselves. */}
      <ActionForm action={confirmList.bind(null, token)} submit={s.status === "pending" ? "Yes, sign me up" : "Sign me up again"} />
    </>
  );
  return (
    <>
      <h1 className="pt-2">{(await searchParams).welcome ? "you're in!" : "your emails"}</h1>
      <p className="my-5">Signed up as {s.email}.</p>
      <ActionForm action={saveTopics.bind(null, token)} submit="Save"><TopicChoices chosen={s.topics} /></ActionForm>
      <div className="mt-10 border-t-2 border-black pt-6"><ActionForm action={leaveList.bind(null, token)} submit="Unsubscribe from everything" buttonClass="btn btn-stop" /></div>
    </>
  );
}
