/**
 * Minimal transactional email. Uses Resend's HTTP API when RESEND_API_KEY is set;
 * otherwise (local development only) the message is printed to the server console.
 * In production without a provider, features that need email are disabled (see env.emailEnabled).
 */
export async function sendEmail(msg: { to: string; subject: string; text: string }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "Roomora <no-reply@roomora.local>";
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      // Never print message bodies (they contain one-time links) to production logs.
      throw new Error(`Email is not configured; "${msg.subject}" was not sent.`);
    }
    console.info(`\n[mailer] ── email to ${msg.to} ──\nSubject: ${msg.subject}\n\n${msg.text}\n`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: msg.to, subject: msg.subject, text: msg.text }),
  });
  if (!res.ok) {
    console.error(`[mailer] failed to send email: ${res.status} ${await res.text()}`);
    throw new Error("Email could not be sent.");
  }
}
