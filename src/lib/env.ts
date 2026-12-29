export function siteUrl() {
  const { SITE_URL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL } = process.env;
  if (SITE_URL) return SITE_URL.replace(/\/+$/, "");
  if (VERCEL_ENV === "production" && VERCEL_PROJECT_PRODUCTION_URL) return `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
  if (VERCEL_URL) return `https://${VERCEL_URL}`;
  return "http://localhost:3000";
}
export const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
export const gmailReady = () => Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
export const emailReady = () => gmailReady() || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
export const paymentsReady = () => Boolean(process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_LOCATION_ID);
/** Shown in the waiver. */
export const contactEmail = () => process.env.EMAIL_REPLY_TO || process.env.GMAIL_USER || adminEmails()[0] || "the host";
