import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db";
import { emails } from "@/db/schema";
import { flushEmails, queueEmail } from "@/lib/mailer";
import { reset } from "./helpers";

const sendMail = vi.fn();
const createTransport = vi.fn((options: object) => ({ sendMail, close: () => options }));
vi.mock("nodemailer", () => ({ default: { createTransport: (o: object) => createTransport(o) } }));

beforeEach(async () => {
  await reset(); sendMail.mockReset();
  vi.stubEnv("GMAIL_USER", "club@example.com"); vi.stubEnv("GMAIL_APP_PASSWORD", "abcd efgh ijkl mnop");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(closeDb);
const message = { to: "guest@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

it("sends through Gmail once, and clears login links afterwards", async () => {
  await queueEmail(db, "login:x", message); await queueEmail(db, "login:x", message);
  await Promise.all([flushEmails(), flushEmails()]);
  expect(sendMail).toHaveBeenCalledTimes(1);
  expect(sendMail.mock.calls[0]![0]).toMatchObject({ to: "guest@example.com", from: { address: "club@example.com" } });
  expect(createTransport.mock.calls[0]![0]).toMatchObject({ host: "smtp.gmail.com", secure: true, auth: { pass: "abcdefghijklmnop" } });
  expect((await db.select().from(emails))[0]).toMatchObject({ status: "sent", html: "", text: "" });
});
it("tries again after a failure", async () => {
  sendMail.mockRejectedValueOnce(new Error("busy"));
  await queueEmail(db, "a", message);
  await flushEmails();
  expect((await db.select().from(emails))[0]).toMatchObject({ status: "pending", lastError: "Error: busy" });
  await flushEmails();
  expect((await db.select().from(emails))[0]!.status).toBe("sent");
});
