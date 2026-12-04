// The website calls this right after a gift voucher is paid (Ziina or Tabby). LOTUS records the sale, the
// payment and the gift card with the website's own code. The database checks the shared key itself.
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const key = req.headers.get("x-lotus-key");
  if (!key) return Response.json({ ok: false, error: "Not allowed" }, { status: 401 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request" }, { status: 400 }); }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("import_website_gift_card", { p_secret: key, p: body });
  if (error) return Response.json({ ok: false, error: error.message }, { status: error.message.includes("Not allowed") ? 401 : 400 });
  return Response.json(data);
}
