// Areas (near JVC, rush hour) and the booking rules: short notice, rush hour, 3-hour change limit.
import { supabase, isDemo } from "./supabase";

const DEMO_AREAS = [
  ["JVC", true, false], ["JVT", true, false], ["Al Barsha South", true, false], ["Arjan", true, false], ["Motor City", true, false], ["Sports City", true, false],
  ["Dubai Hills", true, false], ["Al Barsha", true, false], ["Barsha Heights", true, false], ["The Greens", true, false], ["Emirates Hills", true, false],
  ["Jumeirah Golf Estates", true, false], ["Arabian Ranches", true, false], ["Damac Hills", true, false], ["JLT", true, false], ["Dubai Marina", true, false],
  ["JBR", true, false], ["Al Sufouh", true, false], ["Al Quoz", true, false], ["Palm Jumeirah", false, false], ["Umm Suqeim", false, false], ["Jumeirah", false, false],
  ["Jumeirah 2", false, false], ["Downtown Dubai", false, false], ["Business Bay", false, false], ["DIFC", false, false], ["Mirdif", false, true], ["Al Khawaneej", false, true],
  ["Al Warqa", false, true], ["Muhaisnah", false, true], ["Al Qusais", false, true], ["Rashidiya", false, true], ["Deira", false, true],
  ["Dubai Silicon Oasis", false, true], ["Abu Dhabi", false, false, true], ["Sharjah", false, true, true], ["Ras Al Khaimah", false, false, true],
].map(([name, near_jvc, rush_hour_avoid, outside_dubai = false], i) => ({ id: `ar${i}`, name, near_jvc, rush_hour_avoid, outside_dubai, approved: false, notes: null }));
const DEMO_RULES = { change_cutoff_hours: 3, short_notice_hours: 2, rush_hours: ["07:00-10:00", "16:00-20:00"] };

let cache = null;
export async function loadAreas(force = false) {
  if (cache && !force) return cache;
  if (isDemo) { cache = { areas: DEMO_AREAS, rules: DEMO_RULES }; return cache; }
  const [a, r] = await Promise.all([
    supabase.from("areas").select("*").order("name"),
    supabase.from("booking_rules").select("*").maybeSingle(),
  ]);
  if (a.error) throw a.error;
  cache = { areas: a.data, rules: r.data || DEMO_RULES };
  return cache;
}

export async function saveArea(area) {
  const row = { name: area.name.trim(), near_jvc: !!area.near_jvc, rush_hour_avoid: !!area.rush_hour_avoid, outside_dubai: !!area.outside_dubai, approved: !!area.approved, notes: area.notes || null };
  if (isDemo) {
    const i = DEMO_AREAS.findIndex((x) => x.id === area.id);
    if (i >= 0) Object.assign(DEMO_AREAS[i], row); else DEMO_AREAS.push({ id: `ar${DEMO_AREAS.length + 1}`, ...row });
    cache = null;
    return;
  }
  const { error } = area.id ? await supabase.from("areas").update(row).eq("id", area.id) : await supabase.from("areas").insert(row);
  if (error) throw error.code === "23505" ? new Error("This area is already in the list.") : error;
  cache = null;
}

export async function saveRushHours(rushHours) {
  if (isDemo) { DEMO_RULES.rush_hours = rushHours; cache = null; return; }
  const { error } = await supabase.from("booking_rules").update({ rush_hours: rushHours }).eq("id", true);
  if (error) throw error;
  cache = null;
}

export const findArea = (areas, name) => {
  const n = String(name || "").trim().toLowerCase();
  return n ? areas.find((a) => a.name.toLowerCase() === n) || null : null;
};

const minutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

// Warnings for a new booking. start: Date; arrivalMin: minutes before start the team arrives (set-up).
export function areaWarnings({ areas, rules, areaName, start, arrivalMin = 15, services = [] }) {
  const out = [];
  const area = findArea(areas, areaName);
  const hoursAhead = (start - Date.now()) / 3600000;
  if (areaName && !area) out.push(`"${areaName}" is not in the area list, so LOTUS cannot check distance or rush hour`);
  if (hoursAhead < 0) {
    out.push("This start time has already passed");
  } else if (hoursAhead < (rules.short_notice_hours ?? 2)) {
    if (!area?.near_jvc) out.push("Short notice: under 2 hours is only for areas within 20 minutes of JVC. Otherwise hand it to a human");
    else out.push("Short notice: check that a therapist and a driver are free right now");
  }
  if (area?.rush_hour_avoid) {
    const dubai = new Date(start.getTime() - arrivalMin * 60000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });
    const t = minutes(dubai);
    const hit = (rules.rush_hours || []).find((w) => { const [a, b] = w.split("-"); return t >= minutes(a) && t < minutes(b); });
    if (hit) out.push(`${area.name} is on the rush-hour list and the team would arrive at ${dubai} (rush hour ${hit.replace("-", " to ")})`);
  }
  for (const s of services) {
    if (s?.category === "signature") {
      out.push(`${s.name} is sound healing: a person confirms it with the sound healer first${hoursAhead < (s.min_notice_hours || 24) ? " (short notice is fine if the sound healer is free)" : ""}`);
    } else if (s?.min_notice_hours && hoursAhead < s.min_notice_hours) out.push(`${s.name} needs ${s.min_notice_hours} hours' notice`);
  }
  return out;
}

// Cancel, no-show, confirm or move. Returns "cancelled", "forfeited", "no_show", "confirmed" or "moved".
export async function changeBooking(bookingId, action, { start = null, therapistMap = null, reason = null, override = false } = {}) {
  if (isDemo) return { cancel: "cancelled", no_show: "no_show", confirm: "confirmed", move: "moved" }[action];
  const { data, error } = await supabase.rpc("change_booking", {
    p_booking: bookingId, p_action: action, p_start: start ? start.toISOString() : null, p_therapist_map: therapistMap, p_reason: reason, p_override: override,
  });
  if (error) throw error;
  return data;
}
