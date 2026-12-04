// Team, pay rates, prices, business details and public holidays.
import { supabase, isDemo } from "./supabase";

export const ROLES = { owner: "Owner", ops_coordinator: "Ops coordinator", va: "Operations executive", therapist: "Therapist", driver: "Driver" };
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const demo = {
  staff: [
    ["Ni Made", "therapist", [2]], ["Siti", "therapist", [3]], ["Ari", "therapist", [2]], ["Wina", "therapist", [3]], ["Yuli", "therapist", [2]],
    ["Putu", "therapist", [4], "Ni Luh Putu Kertiningsih"], ["Dewi", "therapist", [1]], ["Tini", "therapist", [4], "Ni Putu Kartini"],
    ["Abdelhameed", "driver", [3]], ["Idris", "driver", [4]], ["Osman", "driver", [2]], ["Murteda", "driver", [3]], ["Bilal", "driver", []],
    ["Amna", "owner", []], ["Mohamed", "owner", []], ["Kim", "va", []],
  ].map(([display_name, role, days, full], i) => ({ id: `st${i}`, display_name, full_name: full || display_name, role, weekly_day_off: days, email: null, phone: null,
    preferred_language: role === "driver" ? "ar" : "en", active: true, auth_user_id: null })),
  pay: {},
  vehicles: [{ id: "v1", name: "Van 1", therapist_capacity: 4, default_driver_id: "st8", active: true }, { id: "v2", name: "Van 2", therapist_capacity: 4, default_driver_id: "st9", active: true },
    { id: "v3", name: "CMC", therapist_capacity: 3, default_driver_id: "st10", active: true }, { id: "v4", name: "Small car", therapist_capacity: 2, default_driver_id: "st11", active: true }],
  settings: { legal_name: "Derko Empire FZC", trading_name: "Empress Balinese Massage", trn: "104458129400003", address: "Business Centre, Sharjah Publishing City Free Zone\nSharjah, United Arab Emirates", email: "", phone: "", invoice_footer: "", show_commission_to_therapists: false, base_address: "Jumeirah Village Circle (JVC), Dubai", invoice_from_email: "invoice@empress-balinese-massage.com" },
  holidays: [["2027-01-01", "New Year's Day"], ["2027-03-09", "Eid al-Fitr"], ["2027-12-02", "National Day"]].map(([day, name]) => ({ day, name })),
};
let seq = 100;

export async function loadTeam() {
  if (isDemo) return { staff: demo.staff, pay: demo.pay, vehicles: demo.vehicles };
  const [staffRes, vehRes, payRes] = await Promise.all([
    supabase.from("staff").select("*").order("active", { ascending: false }).order("role").order("display_name"),
    supabase.from("vehicles").select("*").order("name"),
    supabase.from("staff_pay").select("*"),
  ]);
  if (staffRes.error) throw staffRes.error;
  if (vehRes.error) throw vehRes.error;
  const pay = Object.fromEntries((payRes.data || []).map((p) => [p.staff_id, p]));
  return { staff: staffRes.data, vehicles: vehRes.data, pay };
}

const STAFF_FIELDS = ["full_name", "display_name", "role", "email", "phone", "preferred_language", "weekly_day_off", "active"];

export async function saveStaff(m) {
  const row = Object.fromEntries(Object.entries(m).filter(([k]) => STAFF_FIELDS.includes(k)));
  if (row.email !== undefined) row.email = row.email?.trim().toLowerCase() || null;
  if (isDemo) {
    if (m.id) Object.assign(demo.staff.find((x) => x.id === m.id), row);
    else demo.staff.push({ id: `st${++seq}`, auth_user_id: null, ...row });
    return;
  }
  const { error } = m.id ? await supabase.from("staff").update(row).eq("id", m.id) : await supabase.from("staff").insert(row);
  if (error) throw error.code === "23505" ? new Error("This email is already used by another team member.") : error;
}

export async function savePay(staffId, p) {
  const row = { staff_id: staffId, commission_pct: Number(p.commission_pct) || 0, monthly_salary_aed: Number(p.monthly_salary_aed) || 0,
    holiday_overtime_aed: Number(p.holiday_overtime_aed) || 0, notes: p.notes || null, updated_at: new Date().toISOString() };
  if (isDemo) { demo.pay[staffId] = row; return; }
  const { error } = await supabase.from("staff_pay").upsert(row);
  if (error) throw error;
}

export async function saveVehicle(v) {
  const row = { name: v.name, therapist_capacity: Number(v.therapist_capacity) || 1, default_driver_id: v.default_driver_id || null, active: v.active !== false };
  if (isDemo) {
    if (v.id) Object.assign(demo.vehicles.find((x) => x.id === v.id), row);
    else demo.vehicles.push({ id: `v${++seq}`, ...row });
    return;
  }
  const { error } = v.id ? await supabase.from("vehicles").update(row).eq("id", v.id) : await supabase.from("vehicles").insert(row);
  if (error) throw error;
}

// ---------- prices ----------
export async function loadAllServices() {
  if (isDemo) {
    const { demoServices } = await import("./demo");
    return demoServices().map((s) => ({ ...s, active: true, min_notice_hours: 0, valid_from: "2027-01-01" }));
  }
  const { data, error } = await supabase.from("services").select("*").order("category").order("name").order("duration_min");
  if (error) throw error;
  return data.map((s) => ({ ...s, price_aed: Number(s.price_aed) }));
}

export async function saveService(s) {
  const row = { name: s.name, category: s.category, duration_min: Number(s.duration_min), price_aed: Number(s.price_aed), min_notice_hours: Number(s.min_notice_hours) || 0, active: s.active !== false };
  if (isDemo) return;
  const { error } = s.id ? await supabase.from("services").update(row).eq("id", s.id) : await supabase.from("services").insert(row);
  if (error) throw error;
}

// ---------- business details ----------
export async function loadBusiness() {
  if (isDemo) return demo.settings;
  const { data, error } = await supabase.from("business_settings").select("*").maybeSingle();
  if (error) throw error;
  return data || {};
}

export async function saveBusiness(b) {
  const row = { legal_name: b.legal_name, trading_name: b.trading_name, trn: b.trn || null, address: b.address || null, email: b.email || null, phone: b.phone || null,
    invoice_footer: b.invoice_footer || null, show_commission_to_therapists: !!b.show_commission_to_therapists, base_address: b.base_address || null,
    invoice_from_email: b.invoice_from_email || null,
    reminders_mode: b.reminders_mode || 'off', reminders_test_phone: b.reminders_test_phone || null, reminders_template: b.reminders_template || 'lotus_reminder_3h',
    payment_fee_pct: b.payment_fee_pct || {}, google_review_url: b.google_review_url || null, tripadvisor_review_url: b.tripadvisor_review_url || null, tripadvisor_reward: b.tripadvisor_reward || '15-minute head massage', team_notify_mode: b.team_notify_mode || 'off' };
  if (isDemo) { Object.assign(demo.settings, row); return; }
  const { error } = await supabase.from("business_settings").update(row).eq("id", true);
  if (error) throw error;
}

// ---------- public holidays ----------
export async function loadHolidays() {
  if (isDemo) return demo.holidays;
  const { data, error } = await supabase.from("public_holidays").select("*").order("day");
  if (error) throw error;
  return data;
}

export async function addHoliday(day, name) {
  if (isDemo) { demo.holidays.push({ day, name }); demo.holidays.sort((a, b) => a.day.localeCompare(b.day)); return; }
  const { error } = await supabase.from("public_holidays").upsert({ day, name });
  if (error) throw error;
}

export async function removeHoliday(day) {
  if (isDemo) { demo.holidays = demo.holidays.filter((h) => h.day !== day); return; }
  const { error } = await supabase.from("public_holidays").delete().eq("day", day);
  if (error) throw error;
}
