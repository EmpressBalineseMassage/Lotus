// Every 15 minutes: tips paid on Ziina where the client closed the page before coming back.
import { serviceDb, confirmTip } from "../../../../lib/server-db";
import { ziina } from "../../../../lib/ziina";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not allowed", { status: 401 });
  if (!process.env.ZIINA_API_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ ok: true, note: "not switched on" });
  const db = serviceDb();
  const { data } = await db.rpc("tips_pending");
  const out = [];
  for (const t of data || []) out.push(await confirmTip(db, ziina, t.id).catch((e) => ({ ok: false, status: e.message })));
  return Response.json({ ok: true, checked: out.length, paid: out.filter((x) => x.ok).length });
}
