// Checkout, payments, invoices and credit notes.
import { supabase, isDemo } from "./supabase";
import * as demo from "./demo";
import { demoUseGiftCard, demoUseSession } from "./packages";

export const METHODS = {
  card_link: "Card (payment link)", card_terminal: "Card (tap to pay)", bank_transfer: "Bank transfer", cash: "Cash",
  gift_card: "Gift card", package: "Package", other: "Other",
};

// ---------- sample mode ----------
// kept for this browser tab so the sample invoice can be opened after checkout
function demoLoad() {
  try { return JSON.parse(sessionStorage.getItem("lotus-demo-sales") || "[]"); } catch { return []; }
}
function demoKeep() {
  try { sessionStorage.setItem("lotus-demo-sales", JSON.stringify(demoSales)); } catch { /* storage not available */ }
}
const demoSales = typeof window !== "undefined" ? demoLoad() : [];
let demoNo = demoSales.filter((x) => x.kind === "invoice" && x.number).length;
let demoCn = demoSales.filter((x) => x.kind === "credit_note").length;

function demoBooking(bookingId) {
  for (let i = -3; i <= 7; i++) {
    const d = new Date(Date.now() + i * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
    const day = demo.demoDay(d);
    const a = day.appts.find((x) => x.id === bookingId || x.reference === bookingId);
    if (a) {
      const svc = demo.demoServices().find((s) => a.service.startsWith(s.name.split(" ")[0])) || { name: a.service, duration_min: Math.round((a.end - a.start) / 60000) };
      const name = day.therapists.find((t) => t.id === a.therapistId)?.name;
      return {
        id: a.id, reference: a.reference, status: demoSales.some((s) => s.booking_id === a.id && s.status === "paid") ? "checked_out" : a.status, start: a.start,
        client: { id: "c1", name: a.client }, address: a.area,
        items: [{ id: a.id, serviceId: svc.id || null, therapistId: a.therapistId, therapist: name, name: svc.name, service: a.service, durationMin: Math.round((a.end - a.start) / 60000), price: a.price || 0 }],
      };
    }
  }
  return null;
}

// ---------- reading ----------
export async function loadCheckout(bookingId) {
  if (isDemo) {
    const booking = demoBooking(bookingId);
    const sales = demoSales.filter((s) => s.booking_id === booking?.id);
    return { booking, sales };
  }
  const { data: b, error } = await supabase.from("bookings")
    .select(`id, reference, status, address_id, client:clients(id, first_name, last_name, email), address:client_addresses(area),
      items:booking_items(id, starts_at, ends_at, kind, service_name, price_aed, therapist:staff(id, display_name), service:services(id, name, duration_min, price_aed))`)
    .eq("id", bookingId).single();
  if (error) throw error;
  const items = b.items.filter((i) => i.kind !== "fee").sort((x, y) => x.starts_at.localeCompare(y.starts_at));
  const booking = {
    id: b.id, reference: b.reference, status: b.status, addressId: b.address_id,
    start: new Date(items[0]?.starts_at || Date.now()),
    client: { id: b.client?.id, email: b.client?.email || "", name: [b.client?.first_name, b.client?.last_name].filter(Boolean).join(" ") }, address: b.address?.area || "",
    items: items.map((i) => ({
      id: i.id, serviceId: i.service?.id || null, therapistId: i.therapist?.id, therapist: i.therapist?.display_name, name: i.service?.name || i.service_name || "Treatment",
      service: i.service ? `${i.service.name} ${i.service.duration_min}` : i.service_name || "Treatment",
      durationMin: i.service?.duration_min || Math.round((new Date(i.ends_at) - new Date(i.starts_at)) / 60000),
      price: Number(i.service?.price_aed ?? i.price_aed ?? 0),
    })),
  };
  const { data: sales, error: se } = await supabase.from("sales")
    .select("*, lines:sale_lines(*), payments(*)").eq("booking_id", bookingId).order("created_at");
  if (se) throw se;
  return { booking, sales };
}

export async function loadSale(id) {
  if (isDemo) {
    const s = demoSales.find((x) => x.id === id);
    if (!s) return null;
    const b = demoBooking(s.booking_id);
    return { sale: s, client: { name: b?.client.name || "Client" }, settings: { legal_name: "Derko Empire FZC", trading_name: "Empress Balinese Massage", trn: null, address: "Dubai, United Arab Emirates" }, original: demoSales.find((x) => x.id === s.credit_note_for) || null };
  }
  const [{ data: sale, error }, { data: settings, error: e2 }] = await Promise.all([
    supabase.from("sales").select("*, lines:sale_lines(*), payments(*), client:clients(first_name, last_name, email)").eq("id", id).single(),
    supabase.from("business_settings").select("*").maybeSingle(),
  ]);
  if (error) throw error;
  if (e2) throw e2;
  let original = null;
  if (sale.credit_note_for) {
    const { data } = await supabase.from("sales").select("number, paid_at").eq("id", sale.credit_note_for).maybeSingle();
    original = data;
  }
  return { sale, client: { name: [sale.client?.first_name, sale.client?.last_name].filter(Boolean).join(" "), email: sale.client?.email }, settings: settings || {}, original };
}

// ---------- writing ----------
export async function checkout({ sale, lines, payments, finish, redemptions = [] }) {
  if (isDemo) {
    payments.filter((p) => p.method === "gift_card" && p.amount_aed).forEach((p) => demoUseGiftCard(p.reference || "", p.amount_aed));
    let s = demoSales.find((x) => x.booking_id === sale.booking_id && x.status === "open");
    if (!s) { s = { id: `sale-${demoSales.length + 1}`, kind: "invoice", status: "open", booking_id: sale.booking_id, lines: [], payments: [], created_at: new Date().toISOString() }; demoSales.push(s); }
    s.payments.push(...payments.filter((p) => p.amount_aed).map((p, i) => ({ id: `${s.id}-p${s.payments.length + i}`, ...p, received_at: new Date().toISOString() })));
    if (!finish) { demoKeep(); return s.id; }
    const paid = s.payments.reduce((t, p) => t + Number(p.amount_aed), 0);
    const due = sale.total_aed + (sale.tips_aed || 0);
    if (paid + 0.001 < due && !sale.part_payment_approved) throw new Error(`AED ${(due - paid).toFixed(2)} is still open. Part payments need an owner's approval.`);
    redemptions.forEach((r) => demoUseSession(r.item_id));
    Object.assign(s, sale, { status: "paid", number: `INV-${String(++demoNo).padStart(6, "0")}`, paid_at: new Date().toISOString(), lines: lines.map((l, i) => ({ id: `${s.id}-l${i}`, position: i, ...l })) });
    demoKeep();
    return s.id;
  }
  const { data, error } = await supabase.rpc("checkout_booking", { p_sale: sale, p_lines: lines, p_payments: payments, p_finish: finish, p_redemptions: redemptions });
  if (error) throw error;
  return data;
}

export async function creditSale(saleId, reason) {
  if (isDemo) {
    const s = demoSales.find((x) => x.id === saleId);
    const neg = (n) => -Number(n || 0);
    demoSales.push({ ...s, id: `cn-${saleId}`, kind: "credit_note", status: "paid", number: `CN-${String(++demoCn).padStart(6, "0")}`, credit_note_for: s.id, notes: reason,
      total_aed: neg(s.total_aed), vat_aed: neg(s.vat_aed), tips_aed: neg(s.tips_aed), lines: s.lines.map((l) => ({ ...l, amount_aed: neg(l.amount_aed) })),
      payments: s.payments.map((p) => ({ ...p, amount_aed: neg(p.amount_aed) })), paid_at: new Date().toISOString() });
    demoSales.push({ id: `sale-${demoSales.length + 1}`, kind: "invoice", status: "open", booking_id: s.booking_id, lines: [], payments: s.payments.map((p) => ({ ...p })), created_at: new Date().toISOString() });
    s.status = "credited";
    demoKeep();
    return;
  }
  const { error } = await supabase.rpc("credit_sale", { p_sale: saleId, p_reason: reason });
  if (error) throw error;
}

// E-mail the tax invoice (or credit note) to the client. `to` overrides the address on the client card.
export async function emailInvoice(saleId, to = null) {
  if (isDemo) return { sent: to || "the client (sample mode: nothing sent)" };
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch("/api/invoice-email", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token || ""}` },
    body: JSON.stringify({ saleId, to }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || "The invoice could not be e-mailed.");
  return out;
}
