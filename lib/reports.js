// Reports, payroll and exports. Money figures come from database functions that only owners and the VA can run.
import { supabase, isDemo } from "./supabase";

const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
};

// ---------- sample mode ----------
const DEMO = {
  summary: { invoices: 412, credit_notes: 3, treatments: 196450, discounts: 8120, surcharges: 9850, late_fees: 2250, packages_sold: 21400, gift_cards_sold: 3600, tips: 4120,
    total_incl_vat: 225430, vat: 10734.76, payments: { card_link: 168200, card_terminal: 12400, bank_transfer: 31800, cash: 9230, gift_card: 1920 }, gift_card_redeemed: 1920,
    package_sessions_used: 61, uber_costs: 1340 },
  liabilities: { gift_cards_open: 14629, gift_cards_count: 36, package_sessions_open: 214, package_value_open: 71250 },
  vat: [{ month: "2026-10", sales_incl_vat: 231200, vat: 11009.52, net: 220190.48, invoices: 431, credit_notes: 2 }, { month: "2026-11", sales_incl_vat: 225430, vat: 10734.76, net: 214695.24, invoices: 412, credit_notes: 3 }],
  payroll: [["Ni Made", 62, 24100, 10, 310, 100], ["Siti", 58, 22950, 10, 240, 0], ["Ari", 55, 23800, 10, 180, 200], ["Wina", 49, 19900, 10, 150, 0], ["Yuli", 51, 20400, 10, 205, 100],
    ["Putu", 60, 22200, 10, 260, 0], ["Dewi", 47, 18800, 10, 120, 0], ["Tini", 66, 26900, 10, 330, 300]].map(([name, bookings, earned, pct, tips, late], i) => ({
    staff_id: `t${i}`, name, role: "therapist", bookings, earned_aed: earned, commission_pct: pct, commission_aed: earned * pct / 100, tips_aed: tips, late_bonus_aed: late,
    holiday_bookings: 0, holiday_extra_aed: 0, salary_aed: 2500, total_aed: earned * pct / 100 + tips + late + 2500 }))
    .concat([["Abdelhameed", 88, 150], ["Idris", 74, 75], ["Osman", 69, 0], ["Murteda", 71, 75]].map(([name, bookings, late], i) => ({
      staff_id: `d${i}`, name, role: "driver", bookings, earned_aed: 0, commission_pct: 0, commission_aed: 0, tips_aed: 0, late_bonus_aed: late, holiday_bookings: 0,
      holiday_extra_aed: 0, salary_aed: 3000, total_aed: 3000 + late }))),
  therapists: [["Tini", 69, 168, 28321.66, 26, 71], ["Ni Made", 62, 141.8, 25338.39, 29, 67], ["Ari", 55, 130.5, 24435.25, 20, 65], ["Putu", 65, 143.3, 23678.88, 31, 61]]
    .map(([name, bookings, hours, value, nc, rb], i) => ({ staff_id: `t${i}`, name, bookings, hours, value_aed: value, avg_aed: value / bookings, new_clients: nc, rebooked_pct: rb })),
  ltv: [{ source: "Instagram ad", clients: 210, paying_clients: 162, revenue_aed: 151200, avg_ltv_aed: 933.33, avg_visits: 2.1 },
    { source: "Referral", clients: 140, paying_clients: 131, revenue_aed: 198400, avg_ltv_aed: 1514.5, avg_visits: 3.6 },
    { source: "Google", clients: 96, paying_clients: 80, revenue_aed: 88200, avg_ltv_aed: 1102.5, avg_visits: 2.6 }],
  segment: [{ client_id: "c2", name: "Sophie Bauer", phone: "+971500001010", detail: "Baby due 20 Mar 2027", last_visit: "2026-11-02", marketing_consent: false }],
};

export const salesSummary = (from, to) => (isDemo ? Promise.resolve(DEMO.summary) : rpc("sales_summary", { p_from: from, p_to: to }));
export const liabilities = () => (isDemo ? Promise.resolve(DEMO.liabilities) : rpc("liabilities"));
export const vatByMonth = (from, to) => (isDemo ? Promise.resolve(DEMO.vat) : rpc("vat_by_month", { p_from: from, p_to: to }));
export const payroll = (from, to) => (isDemo ? Promise.resolve(DEMO.payroll) : rpc("payroll", { p_from: from, p_to: to }));
export const therapistStats = (from, to) => (isDemo ? Promise.resolve(DEMO.therapists) : rpc("therapist_stats", { p_from: from, p_to: to }));
export const ltvBySource = () => (isDemo ? Promise.resolve(DEMO.ltv) : rpc("ltv_by_source"));
export const clientSegment = (seg) => (isDemo ? Promise.resolve(DEMO.segment) : rpc("client_segment", { p_segment: seg }));

// ---------- exports ----------
const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

export function downloadCsv(name, rows) {
  const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function salesInRange(from, to, kind) {
  if (isDemo) return [];
  const t0 = new Date(`${from}T00:00:00+04:00`).toISOString();
  const t1 = new Date(new Date(`${to}T00:00:00+04:00`).getTime() + 86400000).toISOString();
  const out = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase.from("sales")
      .select("id, number, kind, paid_at, total_aed, vat_aed, client:clients(first_name, last_name, email), lines:sale_lines(kind, description, amount_aed, position), original:sales!credit_note_for(number)")
      .eq("kind", kind).in("status", ["paid", "credited"]).gte("paid_at", t0).lt("paid_at", t1).order("paid_at").range(start, start + 499);
    if (error) throw error;
    out.push(...data);
    if (data.length < 500) break;
  }
  return out;
}

// Xero "Import invoices" / "Import credit notes" CSV. Amounts include VAT: choose "Tax inclusive" when importing.
// Tips are left out (they go to the team, not to sales).
export async function xeroCsv(from, to, kind, { salesAccount, tipsAccount, taxType }) {
  const rows = await salesInRange(from, to, kind);
  const head = kind === "invoice"
    ? ["*ContactName", "EmailAddress", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "*Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"]
    : ["*ContactName", "EmailAddress", "*CreditNoteNumber", "Reference", "*CreditNoteDate", "*Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"];
  const out = [head];
  for (const s of rows) {
    const date = new Date(s.paid_at).toLocaleDateString("en-GB", { timeZone: "Asia/Dubai" });
    const contact = [s.client?.first_name, s.client?.last_name].filter(Boolean).join(" ") || "Walk-in client";
    for (const l of s.lines.sort((a, b) => a.position - b.position)) {
      // credit notes store reversed amounts; Xero wants them as on the original invoice
      const unit = kind === "invoice" ? Number(l.amount_aed) : -Number(l.amount_aed);
      if (!unit && l.kind !== "service") continue;
      const isTip = l.kind === "tip";
      const account = isTip ? tipsAccount : salesAccount;
      const tax = isTip || l.kind === "gift_card" ? "No VAT" : taxType;
      if (kind === "invoice") out.push([contact, s.client?.email || "", s.number, "", date, date, l.description, 1, unit, account, tax, "AED"]);
      else out.push([contact, s.client?.email || "", s.number, s.original?.number || "", date, l.description, 1, unit, account, tax, "AED"]);
    }
  }
  return out;
}
