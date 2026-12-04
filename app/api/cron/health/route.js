// Hourly health check (Vercel Cron). Checks the database, Kyra's AI key and the e-mail service.
// When something is broken it e-mails the office, at most once every 6 hours per problem,
// and never between 23:00 and 08:00 Dubai time (the morning check picks it up).
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

async function check(name, fn) {
  try { const r = await fn(); return { name, ok: r === true, info: r === true ? "" : String(r) }; }
  catch (e) { return { name, ok: false, info: e.message }; }
}

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });

  const results = await Promise.all([
    check("LOTUS database", async () => {
      const { data, error } = await db.rpc("lotus_health");
      if (error) return error.message;
      return data?.ok === true || "no answer";
    }),
    check("Kyra (Anthropic key)", async () => {
      if (!process.env.ANTHROPIC_API_KEY) return "key missing";
      const r = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" } });
      return r.ok || (r.status === 401 ? "the key is not accepted (401): paste it again in Vercel" : `HTTP ${r.status}`);
    }),
    check("Invoice e-mail (Brevo)", async () => {
      if (!process.env.BREVO_API_KEY) return "key missing";
      // 401 = wrong key. 403 = the key works but may only send e-mails (no account access), which is all LOTUS needs.
      const r = await fetch("https://api.brevo.com/v3/account", { headers: { "api-key": process.env.BREVO_API_KEY, accept: "application/json" } });
      return r.ok || r.status === 403 || (r.status === 401 ? "the key is not accepted (401)" : `HTTP ${r.status}`);
    }),
  ]);
  const broken = results.filter((r) => !r.ok);

  const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Dubai" }));
  let alerted = false;
  if (broken.length && hour >= 8 && hour < 23 && process.env.BREVO_API_KEY) {
    const key = "lotus-health"; // one e-mail with every problem, at most every 6 hours
    const { data: send } = await db.rpc("health_should_alert", { p_key: key.slice(0, 120) });
    if (send) {
      const to = (process.env.ALERT_EMAILS || "manager@empress-balinese-massage.com,amnaibrahim@hotmail.com").split(",").map((email) => ({ email: email.trim() }));
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { email: "invoice@empress-balinese-massage.com", name: "LOTUS monitor" },
          to,
          subject: `LOTUS check: ${broken.length} problem${broken.length > 1 ? "s" : ""} found`,
          htmlContent: `<p>The hourly LOTUS check found a problem:</p><ul>${broken.map((b) => `<li><b>${b.name}</b>: ${b.info}</li>`).join("")}</ul><p>Copy this whole e-mail into a chat with Claude to have it fixed.</p><p>Checked: ${results.map((r) => `${r.name} ${r.ok ? "OK" : "PROBLEM"}`).join(", ")}</p>`,
        }),
      });
      alerted = r.ok;
    }
  }
  return Response.json({ ok: !broken.length, checked_at: new Date().toISOString(), results, alerted });
}
