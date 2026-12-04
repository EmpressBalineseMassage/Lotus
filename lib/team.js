// Data for the therapist and driver phone screens. They go through database functions that
// return only what that person needs (no prices, no commission), never the tables directly.
import { supabase, isDemo } from "./supabase";
import * as demo from "./demo";

const DEMO_DRIVERS = [["d1", "Abdelhameed"], ["d2", "Idris"], ["d3", "Osman"]];
const demoDone = new Set();
const demoFinished = new Set();

function demoTherapistDay(dateStr, staffId) {
  const day = demo.demoDay(dateStr);
  const tid = staffId || day.therapists.find((t) => !t.off)?.id;
  return day.appts.filter((a) => a.therapistId === tid && !["cancelled", "no_show", "forfeited"].includes(a.status)).map((a, i) => ({
    item_id: a.id, booking_id: a.id, reference: a.reference, status: demoFinished.has(a.id) ? "finished" : a.status,
    starts_at: a.start.toISOString(), ends_at: a.end.toISOString(), service: a.service, guest_name: null,
    client_first_name: a.client.split(" ")[0], is_new: a.isNew, pregnancy_week: a.dueDate ? 40 - Math.ceil((new Date(a.dueDate) - new Date()) / 604800000) : null,
    do_not_upsell: a.doNotUpsell, team_notes: i === 0 ? "Prefers medium pressure. Cat in the house." : null, booking_notes: null,
    area: a.area, address_text: "Villa 12, Street 4", access_notes: i === 0 ? "Security gate: give the client's name" : null,
    maps_url: null, lat: 25.06, lng: 55.21, partner_names: a.couple ? "Siti" : null,
    price_aed: a.price, commission_aed: null,
    dropoff_at: new Date(a.start.getTime() - 30 * 60000).toISOString(), dropoff_driver: DEMO_DRIVERS[i % 3][1],
    pickup_at: new Date(a.end.getTime() + 15 * 60000).toISOString(), pickup_driver: DEMO_DRIVERS[(i + 1) % 3][1],
  }));
}

function demoDriverDay(dateStr, staffId) {
  const idx = Math.max(0, DEMO_DRIVERS.findIndex(([id]) => id === staffId));
  const day = demo.demoDay(dateStr);
  const name = (id) => day.therapists.find((t) => t.id === id)?.name;
  const live = day.appts.filter((a) => !["cancelled", "no_show", "forfeited"].includes(a.status));
  const rides = [];
  live.forEach((a, i) => {
    const base = {
      booking_id: a.id, reference: a.reference, booking_status: a.status, starts_at: a.start.toISOString(), ends_at: a.end.toISOString(),
      therapists: name(a.therapistId), vehicle: ["Van 1", "Van 2", "CMC"][idx], area: a.area, address_text: "Villa 12, Street 4",
      access_notes: i % 4 === 0 ? "Palm security: Emirates ID needed" : null, maps_url: null, lat: 25.06 + i / 100, lng: 55.21 + i / 100,
      outside_dubai: a.outsideDubai, note: null,
    };
    if (i % 3 === idx) rides.push({ ...base, ride_id: `drop-${a.id}`, kind: "dropoff", planned_at: new Date(a.start.getTime() - 30 * 60000).toISOString() });
    if ((i + 1) % 3 === idx) rides.push({ ...base, ride_id: `pick-${a.id}`, kind: "pickup", planned_at: new Date(a.end.getTime() + 15 * 60000).toISOString() });
  });
  return rides.sort((x, y) => x.planned_at.localeCompare(y.planned_at))
    .map((r) => ({ ...r, done_at: demoDone.has(r.ride_id) ? new Date().toISOString() : null, booking_status: demoDone.has(`drop-${r.booking_id}`) ? "arrived" : r.booking_status }));
}

export async function loadTherapistDay(dateStr, staffId = null) {
  if (isDemo) return demoTherapistDay(dateStr, staffId);
  const { data, error } = await supabase.rpc("therapist_day", { p_date: dateStr, p_staff: staffId });
  if (error) throw error;
  return data;
}

export async function loadDriverDay(dateStr, staffId = null) {
  if (isDemo) return demoDriverDay(dateStr, staffId);
  const { data, error } = await supabase.rpc("driver_day", { p_date: dateStr, p_staff: staffId });
  if (error) throw error;
  return data;
}

export async function markRideDone(rideId) {
  if (isDemo) { demoDone.add(rideId); return; }
  const { error } = await supabase.rpc("mark_ride_done", { p_ride: rideId });
  if (error) throw error;
}

export async function markFinished(itemId) {
  if (isDemo) { demoFinished.add(itemId); return; }
  const { error } = await supabase.rpc("mark_finished", { p_item: itemId });
  if (error) throw error;
}

// Team members of one role, for the office to preview a phone screen.
export async function loadTeam(role) {
  if (isDemo) {
    if (role === "driver") return DEMO_DRIVERS.map(([id, display_name]) => ({ id, display_name }));
    return demo.demoDay("2026-01-01").therapists.map((t) => ({ id: t.id, display_name: t.name }));
  }
  const { data, error } = await supabase.from("staff").select("id, display_name").eq("role", role).eq("active", true).order("display_name");
  if (error) throw error;
  return data;
}

// Directions links. A saved pin is the most exact; otherwise the address text.
export function mapsLinks({ lat, lng, maps_url, address_text, area }) {
  const text = [address_text, area, "Dubai"].filter(Boolean).join(", ");
  const google = lat != null && lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : maps_url || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(text)}`;
  const waze = lat != null && lng != null ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
    : `https://waze.com/ul?q=${encodeURIComponent(text)}&navigate=yes`;
  return { google, waze };
}

export const demoDrivers = DEMO_DRIVERS;

// Therapist: "pick me up in N minutes". Returns the driver's name, or "" when the office still has to arrange it.
export async function therapistReady(itemId, minutes) {
  if (isDemo) return "Idris";
  const { data, error } = await supabase.rpc("therapist_ready", { p_item: itemId, p_minutes: minutes });
  if (error) throw error;
  return data || "";
}

// Office: pick-ups the therapists asked for that are not done yet.
export async function pickupsWaiting() {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("pickups_waiting");
  if (error) throw error;
  return data;
}

// Therapist: "client extended 30 / 60 min". Moves the pick-up later and tells the office.
export async function therapistExtended(itemId, minutes) {
  if (isDemo) return "Idris";
  const { data, error } = await supabase.rpc("therapist_extended", { p_item: itemId, p_minutes: minutes });
  if (error) throw error;
  return data || "";
}

// Office: extensions the therapists reported that still need the booking and payment link sorted.
export async function extensionsWaiting() {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("extensions_waiting");
  if (error) throw error;
  return data;
}

export async function extensionHandled(bookingId) {
  if (isDemo) return;
  const { error } = await supabase.rpc("extension_handled", { p_booking: bookingId });
  if (error) throw error;
}

// Office: every step of every booking on one day (created, dropped off, extended, finished, pick me up, picked up...).
export async function journeyDay(dateStr) {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("journey_day", { p_date: dateStr });
  if (error) throw error;
  return data;
}

export async function bookingJourney(bookingId) {
  if (isDemo) return [];
  const { data, error } = await supabase.from("booking_events").select("kind, detail, at, by:staff(display_name)").eq("booking_id", bookingId).order("at");
  if (error) throw error;
  return data.map((e) => ({ ...e, by_name: e.by?.display_name }));
}

export const JOURNEY = {
  created: ["Booked", "#6b6265"], booked_unpaid: ["Booked", "#6b6265"], confirmed: ["Confirmed", "#24476b"],
  driver_set: ["Driver set", "#6b6265"], dropped_off: ["Dropped off", "#24476b"], arrived: ["Arrived", "#24476b"],
  extended: ["Client extended", "#8a4b00"], extension_handled: ["Extension sorted", "#1f5b36"],
  finished: ["Finished", "#1f5b36"], pick_me_up: ["Pick me up", "#8a1f1f"], uber: ["Uber booked", "#4b2f6b"],
  picked_up: ["Picked up", "#1f5b36"], reminder: ["Reminder sent", "#24476b"], driver_eta: ["Driver answered", "#24476b"], checked_out: ["Checked out", "#1f5b36"],
  cancelled: ["Cancelled", "#8a1f1f"], no_show: ["No show", "#8a1f1f"], forfeited: ["Forfeited", "#8a1f1f"],
};

// Driver: "coming in N minutes" after a therapist asked to be picked up.
export async function driverEta(rideId, minutes) {
  if (isDemo) return;
  const { error } = await supabase.rpc("driver_eta", { p_ride: rideId, p_minutes: minutes });
  if (error) throw error;
}

export async function waitingTimes(from, to) {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("waiting_times", { p_from: from, p_to: to });
  if (error) throw error;
  return data;
}

// How long a therapist may wait for her driver (Amna's rules, 4 Dec 2026). An assistant always decides.
// Apartment or hotel: she waits inside, 30 min. Villa: summer (May to October) 10 min, winter 20 min.
export function allowedWait(building, when = new Date()) {
  const month = Number(when.toLocaleDateString("en-GB", { month: "numeric", timeZone: "Asia/Dubai" }));
  const summer = month >= 5 && month <= 10;
  if (building === "villa") return summer ? 10 : 20;
  if (building === "apartment" || building === "hotel" || building === "office") return 30;
  return summer ? 10 : 20; // unknown: treat as a villa to be safe
}

// Advice for one waiting pick-up: { level: "ok" | "watch" | "uber", text }
export function pickupAdvice(w, now = new Date()) {
  if (w.has_uber) return { level: "ok", text: "Uber logged" };
  const ready = new Date(w.ready_at);
  const allowed = allowedWait(w.building, ready);
  const where = w.building ? w.building : "building type not set, treated as a villa";
  if (w.next_start) {
    const gap = (new Date(w.next_start) - ready) / 60000;
    if (gap < 75) return { level: "uber", text: `Next booking at ${new Date(w.next_start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" })}${w.next_area ? ` in ${w.next_area}` : ""}: Uber unless a driver can take her straight there` };
  }
  if (!w.driver) return { level: "uber", text: `No driver on this pick-up. She may wait ${allowed} min (${where}): send a driver or book an Uber` };
  if (!w.driver_eta_at) {
    const asked = (now - new Date(w.ready_set_at || w.ready_at)) / 60000;
    return asked > 3 ? { level: "uber", text: `${w.driver} has not answered for ${Math.round(asked)} min: call him, or book an Uber` } : { level: "watch", text: `Waiting for ${w.driver} to answer` };
  }
  const late = (new Date(w.driver_eta_at) - ready) / 60000;
  if (late > allowed) return { level: "uber", text: `${w.driver} arrives ${Math.round(late)} min after she is ready, more than the ${allowed} min she may wait (${where}): book an Uber` };
  return { level: "ok", text: `${w.driver} arrives within ${Math.max(0, Math.round(late))} min, she may wait ${allowed} min (${where})` };
}

// After-treatment tips clients offered, and TripAdvisor thank-you rewards waiting for a check.
export async function thanksTodo() {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("thanks_todo");
  if (error) throw error;
  return data;
}
export async function markTipLinkSent(bookingId) {
  const { error } = await supabase.from("booking_feedback").update({ tip_status: "link_sent", updated_at: new Date().toISOString() }).eq("booking_id", bookingId);
  if (error) throw error;
}
export async function checkReward(rewardId, ok) {
  const { error } = await supabase.from("client_rewards").update({ status: ok ? "active" : "declined", checked_at: new Date().toISOString() }).eq("id", rewardId);
  if (error) throw error;
}
export async function tipLines(from, to, staffId = null) {
  if (isDemo) return [];
  const { data, error } = await supabase.rpc("tip_lines", { p_from: from, p_to: to, p_staff: staffId });
  if (error) throw error;
  return data;
}
