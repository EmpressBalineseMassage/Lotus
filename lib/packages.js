// Packages, monthly memberships and gift cards.
import { supabase, isDemo } from "./supabase";
import { dubaiToday, shiftDate } from "./time";

// ---------- sample mode ----------
const demo = {
  templates: [
    { id: "pt1", name: "5+1 Balinese Massage 60 min", price_aed: 1575, validity_days: 180, period: "once", auto_renew_default: false, active: true,
      items: [{ id: "pti1", label: "Balinese Massage 60 min", kind: "service", service_ids: ["s1"], sessions: 6, list_value_aed: 400 }] },
    { id: "pt2", name: "6x Prenatal or Postnatal 60 min", price_aed: 2000, validity_days: 180, period: "once", auto_renew_default: false, active: true,
      items: [{ id: "pti2", label: "Prenatal or Postnatal 60 min", kind: "service", service_ids: ["s8"], sessions: 6, list_value_aed: 425 }] },
    { id: "pt3", name: "10x Evening surcharge", price_aed: 500, validity_days: 365, period: "once", auto_renew_default: false, active: true,
      items: [{ id: "pti3", label: "Evening surcharge", kind: "surcharge", service_ids: [], sessions: 10, list_value_aed: 50 }] },
    { id: "pt4", name: "Monthly: 4x Balinese 60 min", price_aed: 1450, validity_days: 31, period: "monthly", auto_renew_default: true, active: true,
      items: [{ id: "pti4", label: "Balinese Massage 60 min", kind: "service", service_ids: ["s1"], sessions: 4, list_value_aed: 400 }] },
  ],
  owned: [
    { id: "cp1", client_id: "c1", owner_name: "Lina Morris", template_id: "pt1", name: "5+1 Balinese Massage 60 min", price_aed: 1575, starts_on: "2026-10-01", expires_on: "2027-03-30",
      paused_on: null, status: "active", auto_renew: false, share_household: true, notes: null,
      items: [{ id: "cpi1", label: "Balinese Massage 60 min", kind: "service", service_ids: ["s1"], sessions_total: 6, sessions_used: 2, list_value_aed: 400, paid_per_session_aed: 262.5 }] },
    { id: "cp2", client_id: "c3", owner_name: "Aisha Malik", template_id: "pt4", name: "Monthly: 4x Balinese 60 min", price_aed: 1450, starts_on: "2026-11-20", expires_on: "2026-12-21",
      paused_on: null, status: "active", auto_renew: true, share_household: true, notes: null,
      items: [{ id: "cpi2", label: "Balinese Massage 60 min", kind: "service", service_ids: ["s1"], sessions_total: 4, sessions_used: 3, list_value_aed: 400, paid_per_session_aed: 362.5 }] },
  ],
  giftCards: [
    { id: "g1", code: "MAYA4321", issued_value_aed: 400, balance_aed: 400, issued_on: "2026-11-30", expires_on: "2027-05-30", recipient_name: "Maya", status: "active", source: "website", purchaser: "Sophie Bauer" },
    { id: "g2", code: "HB7QK2ZP", issued_value_aed: 680, balance_aed: 180, issued_on: "2026-09-02", expires_on: "2027-03-02", recipient_name: "Rania", status: "active", source: "lotus", purchaser: null },
  ],
};
let seq = 10;
const code8 = () => Array.from({ length: 8 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");

// ---------- catalogue ----------
export async function loadTemplates() {
  if (isDemo) return demo.templates;
  const { data, error } = await supabase.from("package_templates").select("*, items:package_template_items(*)").order("active", { ascending: false }).order("name");
  if (error) throw error;
  return data;
}

export async function saveTemplate(t) {
  const row = { name: t.name, price_aed: Number(t.price_aed), validity_days: Number(t.validity_days) || 365, period: t.period, auto_renew_default: !!t.auto_renew_default, active: t.active !== false };
  const items = t.items.map((i) => ({ label: i.label, kind: i.kind || "service", service_ids: i.service_ids || [], sessions: Number(i.sessions), list_value_aed: Number(i.list_value_aed) }));
  if (isDemo) {
    if (t.id) Object.assign(demo.templates.find((x) => x.id === t.id), row, { items });
    else demo.templates.push({ id: `pt${++seq}`, ...row, items });
    return;
  }
  let id = t.id;
  if (id) {
    const { error } = await supabase.from("package_templates").update(row).eq("id", id);
    if (error) throw error;
    const { error: de } = await supabase.from("package_template_items").delete().eq("template_id", id);
    if (de) throw de;
  } else {
    const { data, error } = await supabase.from("package_templates").insert(row).select("id").single();
    if (error) throw error;
    id = data.id;
  }
  const { error: ie } = await supabase.from("package_template_items").insert(items.map((i) => ({ ...i, template_id: id })));
  if (ie) throw ie;
}

// ---------- owned packages ----------
const OWNED_SELECT = "*, client:clients(first_name, last_name), items:client_package_items(*)";
const withOwner = (p) => ({ ...p, owner_name: [p.client?.first_name, p.client?.last_name].filter(Boolean).join(" ") });

export async function loadClientPackages(clientId) {
  if (isDemo) return demo.owned.filter((p) => p.client_id === clientId);
  const { data, error } = await supabase.from("client_packages").select(OWNED_SELECT).eq("client_id", clientId).order("created_at", { ascending: false });
  if (error) throw error;
  return data.map(withOwner);
}

// filter: active, expiring (30 days), paused, renew (auto-renew and nearly used or ending), all
export async function loadOwnedPackages(filter = "active") {
  const today = dubaiToday();
  const soon = shiftDate(today, 30);
  if (isDemo) {
    return demo.owned.filter((p) => filter === "all" || (filter === "active" && p.status === "active") || (filter === "paused" && p.status === "paused")
      || (filter === "expiring" && p.status === "active" && p.expires_on <= soon)
      || (filter === "renew" && p.auto_renew && p.status === "active" && (p.expires_on <= shiftDate(today, 7) || p.items.every((i) => i.sessions_total - i.sessions_used <= 1))));
  }
  let q = supabase.from("client_packages").select(OWNED_SELECT).order("expires_on");
  if (filter === "active") q = q.eq("status", "active");
  if (filter === "paused") q = q.eq("status", "paused");
  if (filter === "expiring") q = q.eq("status", "active").lte("expires_on", soon);
  if (filter === "renew") q = q.eq("status", "active").eq("auto_renew", true);
  const { data, error } = await q.limit(500);
  if (error) throw error;
  let rows = data.map(withOwner);
  if (filter === "renew") rows = rows.filter((p) => p.expires_on <= shiftDate(today, 7) || p.items.every((i) => i.sessions_total - i.sessions_used <= 1));
  return rows;
}

export async function sellPackage({ clientId, templateId, custom, payments, price, autoRenew }) {
  if (isDemo) {
    const t = demo.templates.find((x) => x.id === templateId) || custom;
    const p = Number(price ?? t.price_aed);
    const listTotal = t.items.reduce((s, i) => s + i.sessions * i.list_value_aed, 0);
    demo.owned.unshift({ id: `cp${++seq}`, client_id: clientId, owner_name: "", template_id: templateId, name: t.name, price_aed: p, starts_on: dubaiToday(),
      expires_on: shiftDate(dubaiToday(), t.period === "monthly" ? 31 : t.validity_days), paused_on: null, status: "active", auto_renew: autoRenew ?? t.auto_renew_default, share_household: true, notes: null,
      items: t.items.map((i, k) => ({ id: `cpi${seq}-${k}`, label: i.label, kind: i.kind, service_ids: i.service_ids, sessions_total: i.sessions, sessions_used: 0, list_value_aed: i.list_value_aed,
        paid_per_session_aed: Math.round(p * i.list_value_aed / listTotal * 100) / 100 })) });
    return;
  }
  const { error } = await supabase.rpc("sell_package", { p_client: clientId, p_template: templateId || null, p_custom: custom || null, p_payments: payments,
    p_price: price ?? null, p_auto_renew: autoRenew ?? null, p_starts: null });
  if (error) throw error;
}

export async function updatePackage(id, action, date = null, note = null) {
  if (isDemo) {
    const p = demo.owned.find((x) => x.id === id);
    const today = dubaiToday();
    if (action === "pause") Object.assign(p, { status: "paused", paused_on: today });
    if (action === "resume") { const days = Math.round((new Date(today) - new Date(p.paused_on)) / 86400000); Object.assign(p, { status: "active", paused_on: null, expires_on: shiftDate(p.expires_on, days) }); }
    if (action === "set_expiry") p.expires_on = date;
    if (action === "cancel") p.status = "cancelled";
    if (action === "auto_renew_on") p.auto_renew = true;
    if (action === "auto_renew_off") p.auto_renew = false;
    return;
  }
  const { error } = await supabase.rpc("update_client_package", { p_id: id, p_action: action, p_date: date, p_note: note });
  if (error) throw error;
}

// Sessions this client can use for a booking: her own and household ones (same address only).
export async function usablePackages(clientId, addressId = null) {
  if (isDemo) {
    return demo.owned.filter((p) => p.status === "active").flatMap((p) => p.items.filter((i) => i.sessions_used < i.sessions_total).map((i) => ({
      client_package_id: p.id, item_id: i.id, owner_client_id: p.client_id, owner_name: p.owner_name, package_name: p.name, label: i.label, kind: i.kind,
      service_ids: i.service_ids, sessions_left: i.sessions_total - i.sessions_used, list_value_aed: i.list_value_aed, paid_per_session_aed: i.paid_per_session_aed,
      expires_on: p.expires_on, same_address: true,
    })));
  }
  const { data, error } = await supabase.rpc("usable_packages", { p_client: clientId, p_address: addressId });
  if (error) throw error;
  return data;
}

// ---------- gift cards ----------
export async function loadGiftCards(q = "", filter = "active") {
  if (isDemo) {
    const s = q.trim().toUpperCase();
    return demo.giftCards.filter((g) => (filter === "all" || g.status === filter) && (!s || g.code.includes(s) || (g.recipient_name || "").toUpperCase().includes(s)));
  }
  let query = supabase.from("gift_cards").select("*, purchaser:clients(first_name, last_name)").order("issued_on", { ascending: false }).limit(300);
  if (filter !== "all") query = query.eq("status", filter);
  if (q.trim()) query = query.or(`code.ilike.%${q.trim().replace(/[%,()]/g, "")}%,recipient_name.ilike.%${q.trim().replace(/[%,()]/g, "")}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data.map((g) => ({ ...g, purchaser: [g.purchaser?.first_name, g.purchaser?.last_name].filter(Boolean).join(" ") || null }));
}

export async function findGiftCard(code) {
  const c = code.trim().toUpperCase();
  if (!c) return null;
  if (isDemo) return demo.giftCards.find((g) => g.code === c) || null;
  const { data, error } = await supabase.from("gift_cards").select("id, code, balance_aed, status, expires_on").ilike("code", c).maybeSingle();
  if (error) throw error;
  return data;
}

export async function sellGiftCard({ purchaserId, value, recipient, message, payments, validMonths = 6 }) {
  if (isDemo) {
    const code = code8();
    demo.giftCards.unshift({ id: `g${++seq}`, code, issued_value_aed: Number(value), balance_aed: Number(value), issued_on: dubaiToday(), expires_on: shiftDate(dubaiToday(), validMonths * 30),
      recipient_name: recipient, status: "active", source: "lotus", purchaser: null });
    return code;
  }
  const { data, error } = await supabase.rpc("sell_gift_card", { p_purchaser: purchaserId || null, p_value: Number(value), p_recipient: recipient || null,
    p_message: message || null, p_payments: payments, p_valid_months: validMonths });
  if (error) throw error;
  return data;
}

// for sample-mode checkout
export function demoUseGiftCard(code, amount) {
  const g = demo.giftCards.find((x) => x.code === code.toUpperCase());
  if (!g) throw new Error(`Gift card ${code} not found.`);
  if (g.balance_aed < amount) throw new Error(`Gift card ${g.code} has only AED ${g.balance_aed} left.`);
  g.balance_aed -= amount;
  if (!g.balance_aed) g.status = "used";
}
export function demoUseSession(itemId) {
  for (const p of demo.owned) {
    const i = p.items.find((x) => x.id === itemId);
    if (i) { i.sessions_used += 1; if (p.items.every((x) => x.sessions_used >= x.sessions_total)) p.status = "used"; }
  }
}
