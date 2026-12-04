// Every 5 minutes: WhatsApp the team about new, changed and cancelled bookings and tips received (through Respond).
// Off until LOTUS goes live (Settings > Business: team messages).
import { serviceDb } from "../../../../lib/server-db";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.RESPOND_API_TOKEN) return Response.json({ ok: true, note: "not set up" });
  const db = serviceDb();
  const { data: st } = await db.from("business_settings").select("team_notify_mode, team_notify_template, respond_channel_id").single();
  if (!st || st.team_notify_mode !== "on") return Response.json({ ok: true, mode: "off" });
  const { data: due } = await db.rpc("staff_notifications_due");
  const origin = new URL(req.url).origin;
  let sent = 0;
  for (const n of due || []) {
    if (!n.phone) { await db.from("staff_notifications").update({ status: "skipped", error: "no phone number" }).eq("id", n.id); continue; }
    const phone = n.phone.replace(/[^\d+]/g, "");
    const r = await fetch(`https://api.respond.io/v2/contact/phone:${encodeURIComponent(phone)}/message`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESPOND_API_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ channelId: st.respond_channel_id, message: { type: "whatsapp_template", template: {
        name: st.team_notify_template, languageCode: "en",
        components: [{ type: "body", parameters: [{ type: "text", text: n.name }, { type: "text", text: n.text }, { type: "text", text: `${origin}/me` }] }] } } }),
    });
    const ok = r.ok;
    await db.from("staff_notifications").update({ status: ok ? "sent" : "failed", sent_at: ok ? new Date().toISOString() : null, error: ok ? null : (await r.text()).slice(0, 300) }).eq("id", n.id);
    if (ok) sent++;
  }
  return Response.json({ ok: true, sent });
}
