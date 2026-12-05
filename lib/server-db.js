// Database access for server routes that must not depend on a login (service key, never sent to a browser).
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { ziina, direct, viaWebsite } from "./ziina";

export function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set in Vercel");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false } });
}

// Is this the website's shared key? (Only its sha256 is stored in LOTUS.)
export async function websiteKeyOk(db, key) {
  if (!key) return false;
  const { data } = await db.from("business_settings").select("website_secret_hash").limit(1).maybeSingle();
  const h = createHash("sha256").update(key, "utf8").digest("hex");
  return !!data?.website_secret_hash && data.website_secret_hash === h;
}

// Make the Ziina payment for a new tip and return the page the client pays on.
export async function startTip(db, t) {
  if (!direct()) {
    const r = await viaWebsite(t.id);
    if (!r.redirect_url) throw new Error("The payment page could not be made.");
    return r.redirect_url;
  }
  const { data: tp } = await db.from("tip_payments").select("amount_aed, message, return_url").eq("id", t.id).single();
  const pi = await ziina("POST", "/payment_intent", {
    amount: Math.round(Number(tp.amount_aed) * 100), currency_code: "AED", message: tp.message,
    success_url: `${tp.return_url}?tip=${t.id}`, cancel_url: tp.return_url, failure_url: `${tp.return_url}?tipfail=1`,
  });
  await db.rpc("tip_set_intent", { p_tip: t.id, p_pi: pi.id });
  return pi.redirect_url;
}

// Ziina's answer about a payment: record the tip if it is paid.
export async function applyPaymentStatus(db, tipId, pi) {
  if (pi.status === "completed" && String(pi.currency_code).toUpperCase() === "AED") {
    const { data, error } = await db.rpc("tip_record", { p_tip: tipId, p_paid: Number(pi.amount) / 100 });
    if (error) return { ok: false, status: error.message };
    return data;
  }
  if (["failed", "canceled", "cancelled"].includes(pi.status)) await db.from("tip_payments").update({ status: "failed" }).eq("id", tipId);
  return { ok: false, status: pi.status };
}

// Record a tip once Ziina confirms it. Returns { ok, for } or { ok: false, status }.
export async function confirmTip(db, tipId) {
  const { data: t } = await db.from("tip_payments").select("id, pi_id, amount_aed, status").eq("id", tipId).maybeSingle();
  if (!t) return { ok: false, status: "unknown" };
  if (t.status === "paid") return { ok: true, already: true };
  if (!t.pi_id) return { ok: false, status: "not started" };
  if (!direct()) return viaWebsite(t.id);
  const pi = await ziina("GET", `/payment_intent/${encodeURIComponent(t.pi_id)}`);
  return applyPaymentStatus(db, t.id, pi);
}
