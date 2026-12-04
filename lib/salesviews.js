// Read-only lists for the Sales section (like Fresha's Sales menu). Office only, through the normal access rules.
import { supabase, isDemo } from "./supabase";
import { atHour, shiftDate } from "./time";

const range = (from, to) => [atHour(from, 0).toISOString(), atHour(shiftDate(to, 1), 0).toISOString()];
const name = (c) => [c?.first_name, c?.last_name].filter(Boolean).join(" ");

export const METHOD = { card_link: "Payment link (Ziina)", card_terminal: "Card machine", bank_transfer: "Bank transfer", cash: "Cash", gift_card: "Gift card", package: "Package", other: "Other" };
export const LINE_KIND = { service: "Services", couple: "Couple price", discount: "Discounts", surcharge: "Evening surcharge", late_fee: "Late-start fee", tip: "Tips", package: "Packages", gift_card: "Gift cards", product: "Products", other: "Other" };

export async function dailySummary(date) {
  if (isDemo) return { lines: [], payments: [], sales: 0 };
  const [a, b] = range(date, date);
  const [{ data: sales, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase.from("sales").select("id, kind, total_aed, tips_aed, lines:sale_lines(kind, amount_aed)").gte("paid_at", a).lt("paid_at", b),
    supabase.from("payments").select("method, amount_aed").gte("received_at", a).lt("received_at", b),
  ]);
  if (e1 || e2) throw e1 || e2;
  const lines = {};
  for (const s of sales) for (const l of s.lines) {
    const k = l.kind;
    lines[k] ??= { qty: 0, refunds: 0, total: 0 };
    if (s.kind === "credit_note") lines[k].refunds += 1; else lines[k].qty += 1;
    lines[k].total += Number(l.amount_aed);
  }
  const payments = {};
  for (const p of pays) {
    payments[p.method] ??= { collected: 0, refunded: 0 };
    if (Number(p.amount_aed) >= 0) payments[p.method].collected += Number(p.amount_aed); else payments[p.method].refunded += -Number(p.amount_aed);
  }
  return { lines, payments, sales: sales.length };
}

export async function appointmentsList(from, to, q = "") {
  if (isDemo) return [];
  const [a, b] = range(from, to);
  const { data, error } = await supabase.from("booking_items")
    .select("id, starts_at, ends_at, service_name, price_aed, kind, service:services(name), therapist:staff(display_name), booking:bookings!inner(id, reference, status, created_at, created_by_name, creator:staff!bookings_created_by_fkey(display_name), client:clients(first_name, last_name))")
    .eq("kind", "service").gte("starts_at", a).lt("starts_at", b).order("starts_at", { ascending: false }).limit(500);
  if (error) throw error;
  const rows = data.map((r) => ({
    id: r.id, bookingId: r.booking.id, ref: r.booking.reference, client: name(r.booking.client), service: r.service?.name || r.service_name,
    therapist: r.therapist?.display_name, createdBy: r.booking.creator?.display_name || r.booking.created_by_name || "",
    createdAt: r.booking.created_at, start: r.starts_at, minutes: Math.round((new Date(r.ends_at) - new Date(r.starts_at)) / 60000),
    price: r.price_aed != null ? Number(r.price_aed) : null, status: r.booking.status,
  }));
  const s = q.trim().toLowerCase();
  return s ? rows.filter((r) => `${r.ref} ${r.client}`.toLowerCase().includes(s)) : rows;
}

export async function salesList(from, to, q = "") {
  if (isDemo) return [];
  const [a, b] = range(from, to);
  const { data, error } = await supabase.from("sales")
    .select("id, number, kind, status, created_at, paid_at, total_aed, tips_aed, client:clients(first_name, last_name)")
    .gte("created_at", a).lt("created_at", b).order("created_at", { ascending: false }).limit(500);
  if (error) throw error;
  const rows = data.map((r) => ({ ...r, client: name(r.client) }));
  const s = q.trim().toLowerCase();
  return s ? rows.filter((r) => `${r.number || ""} ${r.client}`.toLowerCase().includes(s)) : rows;
}

export async function paymentsList(from, to) {
  if (isDemo) return [];
  const [a, b] = range(from, to);
  const { data, error } = await supabase.from("payments")
    .select("id, method, amount_aed, reference, received_at, recorder:staff(display_name), sale:sales(id, number, client:clients(first_name, last_name))")
    .gte("received_at", a).lt("received_at", b).order("received_at", { ascending: false }).limit(500);
  if (error) throw error;
  return data.map((r) => ({ ...r, client: name(r.sale?.client), number: r.sale?.number, saleId: r.sale?.id, by: r.recorder?.display_name }));
}

export async function serviceMenu() {
  if (isDemo) return [];
  const { data, error } = await supabase.from("services").select("id, name, category, duration_min, price_aed, active").order("category").order("name").order("duration_min");
  if (error) throw error;
  return data;
}
