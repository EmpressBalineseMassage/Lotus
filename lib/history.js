// Change history (owners only) and a full download of LOTUS data.
import { supabase, isDemo } from "./supabase";

export const TABLE_NAMES = {
  clients: "Client", client_addresses: "Address", client_phones: "Phone", bookings: "Booking", booking_items: "Treatment in booking",
  rides: "Ride", sales: "Invoice", payments: "Payment", staff: "Team member", staff_pay: "Pay", services: "Price",
  gift_cards: "Gift card", client_packages: "Package", client_package_items: "Package sessions", package_templates: "Package on sale",
  package_template_items: "Package on sale", package_redemptions: "Package session used", areas: "Area",
};

const SKIP = new Set(["created_at", "updated_at", "id"]);

export function changedFields(row) {
  if (row.action !== "update") return [];
  const o = row.old_data || {}, n = row.new_data || {};
  return Object.keys(n).filter((k) => !SKIP.has(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    .map((k) => ({ field: k, from: o[k], to: n[k] }));
}

export async function loadHistory({ table = "", before = null } = {}) {
  if (isDemo) {
    return [
      { id: 3, table_name: "bookings", record_id: "b1", action: "update", changed_at: new Date().toISOString(), who: "Kim",
        old_data: { status: "booked_unpaid", notes: null }, new_data: { status: "confirmed", notes: null } },
      { id: 2, table_name: "services", record_id: "s1", action: "update", changed_at: new Date(Date.now() - 3600000).toISOString(), who: "Amna",
        old_data: { name: "Balinese Massage", price_aed: 390 }, new_data: { name: "Balinese Massage", price_aed: 400 } },
      { id: 1, table_name: "clients", record_id: "c1", action: "insert", changed_at: new Date(Date.now() - 7200000).toISOString(), who: "Online booking",
        old_data: null, new_data: { first_name: "Sara", last_name: "K." } },
    ];
  }
  let q = supabase.from("activity_log").select("id, table_name, record_id, action, changed_by, changed_at, old_data, new_data")
    .order("changed_at", { ascending: false }).limit(200);
  if (table) q = q.eq("table_name", table);
  if (before) q = q.lt("changed_at", before);
  const [{ data, error }, staffRes] = await Promise.all([q, supabase.from("staff").select("auth_user_id, display_name").not("auth_user_id", "is", null)]);
  if (error) throw error;
  const names = Object.fromEntries((staffRes.data || []).map((s) => [s.auth_user_id, s.display_name]));
  return data.map((r) => ({ ...r, who: r.changed_by ? names[r.changed_by] || "Someone" : "LOTUS (online booking, import or automatic)" }));
}

const EXPORT_TABLES = ["clients", "client_phones", "client_addresses", "households", "bookings", "booking_items", "services", "staff", "staff_pay",
  "vehicles", "staff_absences", "rides", "ride_passengers", "uber_rides", "sales", "sale_lines", "payments", "gift_cards", "package_templates",
  "package_template_items", "client_packages", "client_package_items", "package_redemptions", "areas", "public_holidays", "business_settings",
  "booking_rules", "requests"];

// Everything in one JSON file, table by table. onProgress(tableName, rows) is called as it goes.
export async function exportAll(onProgress) {
  if (isDemo) throw new Error("Sample mode has no data to download.");
  const out = { exported_at: new Date().toISOString(), tables: {} };
  for (const t of EXPORT_TABLES) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(t).select("*").range(from, from + 999);
      if (error) { out.tables[t] = { error: error.message }; break; }
      rows.push(...data);
      if (data.length < 1000) break;
    }
    if (!out.tables[t]) out.tables[t] = rows;
    onProgress?.(t, rows.length);
  }
  const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lotus-export-${out.exported_at.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
