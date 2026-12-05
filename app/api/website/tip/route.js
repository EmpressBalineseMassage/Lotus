// The website's side of online tips. Only the website (with the shared key) may use this.
// GET ?id=  -> what the Ziina payment must look like.   POST -> the payment id, or Ziina's answer about it.
import { serviceDb, websiteKeyOk, applyPaymentStatus } from "../../../../lib/server-db";

export const dynamic = "force-dynamic";

async function guard(req) {
  const db = serviceDb();
  return (await websiteKeyOk(db, req.headers.get("x-lotus-key"))) ? db : null;
}

export async function GET(req) {
  const db = await guard(req);
  if (!db) return Response.json({ error: "Not allowed" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const { data: t } = await db.from("tip_payments").select("id, amount_aed, status, pi_id, message, return_url").eq("id", id).maybeSingle();
  if (!t || !t.return_url) return Response.json({ error: "Tip not found" }, { status: 404 });
  return Response.json({
    id: t.id, status: t.status, pi_id: t.pi_id, amount: Math.round(Number(t.amount_aed) * 100), currency_code: "AED",
    message: t.message, success_url: `${t.return_url}?tip=${t.id}`, cancel_url: t.return_url, failure_url: `${t.return_url}?tipfail=1`,
  });
}

export async function POST(req) {
  const db = await guard(req);
  if (!db) return Response.json({ error: "Not allowed" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (!b.id) return Response.json({ error: "Bad request" }, { status: 400 });
  if (b.pi_id && !b.pi) {
    await db.rpc("tip_set_intent", { p_tip: b.id, p_pi: String(b.pi_id) });
    return Response.json({ ok: true });
  }
  if (b.pi) {
    const { data: t } = await db.from("tip_payments").select("pi_id").eq("id", b.id).maybeSingle();
    if (!t || t.pi_id !== b.pi.id) return Response.json({ error: "Payment does not match" }, { status: 400 });
    return Response.json(await applyPaymentStatus(db, b.id, b.pi));
  }
  return Response.json({ error: "Bad request" }, { status: 400 });
}
