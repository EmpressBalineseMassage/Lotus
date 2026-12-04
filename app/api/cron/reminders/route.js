// Every 15 minutes (Vercel Cron): send the WhatsApp reminders that are due, through Respond.
// Mode is set in LOTUS Settings: off, test (only to the test phone) or on. Needs the approved template.
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const TZ = "Asia/Dubai";
const API = "https://api.respond.io/v2";

async function respond(path, body) {
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESPOND_API_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  return { ok: r.ok, status: r.status, text };
}

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.RESPOND_API_TOKEN) {
    return Response.json({ ok: false, note: "SUPABASE_SERVICE_ROLE_KEY or RESPOND_API_TOKEN is not set in Vercel yet" });
  }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data: st } = await db.from("business_settings").select("reminders_mode, reminders_test_phone, reminders_template, respond_channel_id").single();
  if (!st || st.reminders_mode === "off") return Response.json({ ok: true, mode: "off", sent: 0 });
  const test = st.reminders_mode === "test";
  if (test && !st.reminders_test_phone) return Response.json({ ok: false, note: "Test mode needs a test phone in Settings" });

  const { data: due, error } = await db.rpc("reminders_due");
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  const results = [];
  for (const b of due || []) {
    const to = test ? st.reminders_test_phone : b.phone;
    if (!to) {
      await db.from("booking_reminders").upsert({ booking_id: b.booking_id, send_at: new Date().toISOString(), status: "skipped", error: "no phone number" });
      continue;
    }
    const time = new Date(b.starts_at).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: TZ });
    // no therapist name: the therapist is sometimes changed
    const params = [b.first_name || "there", time, b.services || "your treatment", b.address || "the address we have on file"];
    const message = {
      channelId: st.respond_channel_id,
      message: { type: "whatsapp_template", template: { name: st.reminders_template, languageCode: "en",
        components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text: String(text).slice(0, 300) })) }] } },
    };
    let r = await respond(`/contact/phone:${encodeURIComponent(to)}/message`, message);
    if (r.status === 404) { // not a Respond contact yet: create, then send again
      await respond(`/contact/phone:${encodeURIComponent(to)}`, { firstName: b.first_name || "Client", phone: to });
      r = await respond(`/contact/phone:${encodeURIComponent(to)}/message`, message);
    }
    await db.from("booking_reminders").upsert({
      booking_id: b.booking_id, send_at: new Date().toISOString(), sent_at: r.ok ? new Date().toISOString() : null,
      to_phone: to, status: r.ok ? "sent" : "failed", error: r.ok ? null : `${r.status} ${r.text.slice(0, 300)}`, test,
    });
    if (r.ok) await db.from("booking_events").insert({ booking_id: b.booking_id, kind: "reminder", detail: test ? `test, sent to ${to}` : "WhatsApp reminder sent" });
    results.push({ booking: b.booking_id, ok: r.ok, status: r.status });
  }
  return Response.json({ ok: true, mode: st.reminders_mode, sent: results.filter((x) => x.ok).length, failed: results.filter((x) => !x.ok).length });
}
