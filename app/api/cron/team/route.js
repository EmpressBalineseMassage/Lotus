// Every 5 minutes: tell the team about new, changed and cancelled bookings and tips received.
// First a free phone notification (LOTUS phone page). WhatsApp (paid, through Respond) only when the mode is "on"
// and she has no phone notifications turned on. Several updates for one person go out as one message.
// Off until LOTUS goes live (Settings > Business: team messages).
import { serviceDb } from "../../../../lib/server-db";
import { pushTo } from "../../../../lib/push";

export const dynamic = "force-dynamic";

async function whatsapp(st, phone, name, text, link) {
  if (!process.env.RESPOND_API_TOKEN) return { ok: false, error: "no Respond token" };
  const r = await fetch(`https://api.respond.io/v2/contact/phone:${encodeURIComponent(phone.replace(/[^\d+]/g, ""))}/message`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESPOND_API_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ channelId: st.respond_channel_id, message: { type: "whatsapp_template", template: {
      name: st.team_notify_template, languageCode: "en",
      components: [{ type: "body", parameters: [{ type: "text", text: name }, { type: "text", text }, { type: "text", text: link }] }] } } }),
  });
  return r.ok ? { ok: true } : { ok: false, error: (await r.text()).slice(0, 300) };
}

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ ok: true, note: "not set up" });
  const db = serviceDb();
  const { data: st } = await db.from("business_settings").select("team_notify_mode, team_notify_template, respond_channel_id").single();
  if (!st || !["push", "on"].includes(st.team_notify_mode)) return Response.json({ ok: true, mode: "off" });
  const { data: due } = await db.rpc("staff_notifications_due");
  const origin = new URL(req.url).origin;

  const byStaff = new Map();
  for (const n of due || []) {
    if (!byStaff.has(n.staff_id)) byStaff.set(n.staff_id, { ...n, ids: [], texts: [] });
    const g = byStaff.get(n.staff_id);
    g.ids.push(n.id); g.texts.push(n.text);
  }
  const out = { push: 0, whatsapp: 0, skipped: 0 };
  for (const g of byStaff.values()) {
    const link = `${origin}${g.role === "driver" ? "/driver" : "/me"}`;
    const body = g.texts.length === 1 ? g.texts[0] : `${g.texts.length} updates: ${g.texts.join("; ")}`;
    const mark = (status, error = null) => db.from("staff_notifications")
      .update({ status, sent_at: status === "sent" ? new Date().toISOString() : null, error }).in("id", g.ids);
    const pushed = await pushTo(db, g.staff_id, { title: g.texts.length === 1 ? "LOTUS" : `LOTUS: ${g.texts.length} updates`, body, url: link, tag: `lotus-${g.staff_id}` });
    if (pushed > 0) { await mark("sent", "phone notification"); out.push++; continue; }
    if (st.team_notify_mode === "on" && g.phone) {
      const r = await whatsapp(st, g.phone, g.name, body.slice(0, 900), link);
      await mark(r.ok ? "sent" : "failed", r.ok ? "whatsapp" : r.error);
      if (r.ok) out.whatsapp++;
      continue;
    }
    await mark("skipped", "no phone notifications turned on"); out.skipped++;
  }
  return Response.json({ ok: true, ...out });
}
