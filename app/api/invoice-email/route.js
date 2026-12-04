// E-mails a tax invoice or credit note to the client through Brevo, from the invoice address.
// The caller's own login is used to read the invoice, so only the office can send one.
import { createClient } from "@supabase/supabase-js";
import { invoiceHtml } from "../../../lib/invoice-html";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const key = process.env.BREVO_API_KEY;
  if (!key) return Response.json({ error: "Invoice e-mail is not set up yet (Brevo key missing)." }, { status: 503 });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (!token) return Response.json({ error: "Please log in." }, { status: 401 });
  const { saleId, to } = await req.json().catch(() => ({}));
  if (!saleId) return Response.json({ error: "No invoice chosen." }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
  });
  const [{ data: sale, error }, { data: settings }] = await Promise.all([
    db.from("sales").select("*, lines:sale_lines(*), payments(*), client:clients(first_name, last_name, email)").eq("id", saleId).single(),
    db.from("business_settings").select("*").maybeSingle(),
  ]);
  if (error || !sale) return Response.json({ error: "Invoice not found, or you may not send it." }, { status: 404 });
  if (!sale.number) return Response.json({ error: "This checkout is not paid yet." }, { status: 400 });
  const email = String(to || sale.client?.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ error: "There is no valid e-mail address for this client." }, { status: 400 });
  let original = null;
  if (sale.credit_note_for) original = (await db.from("sales").select("number").eq("id", sale.credit_note_for).maybeSingle()).data;

  let thanksUrl = null;
  if (sale.booking_id) {
    const { data: bk } = await db.from("bookings").select("public_token").eq("id", sale.booking_id).maybeSingle();
    if (bk?.public_token) thanksUrl = `${new URL(req.url).origin}/thanks/${bk.public_token}`;
  }
  const name = [sale.client?.first_name, sale.client?.last_name].filter(Boolean).join(" ");
  const from = settings?.invoice_from_email || "invoice@empress-balinese-massage.com";
  const trading = settings?.trading_name || "Empress Balinese Massage";
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: from, name: trading },
      replyTo: { email: settings?.email || "manager@empress-balinese-massage.com", name: trading },
      to: [{ email, name: name || undefined }],
      subject: `${sale.kind === "credit_note" ? "Tax credit note" : "Tax invoice"} ${sale.number} from ${trading}`,
      htmlContent: invoiceHtml({ sale, client: { name }, settings: settings || {}, original, thanksUrl }),
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return Response.json({ error: `The e-mail service refused it: ${detail.slice(0, 200)}` }, { status: 502 });
  }
  await db.rpc("mark_sale_emailed", { p_sale: saleId, p_to: email });
  return Response.json({ sent: email });
}
