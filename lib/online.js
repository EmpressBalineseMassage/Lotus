// Online booking for clients (public). Only free start times are ever returned.
import { supabase, isDemo } from "./supabase";
import { demoServices } from "./demo";

const DEMO_AREAS = ["JVC", "JLT", "Dubai Marina", "Dubai Hills", "Al Barsha", "Palm Jumeirah", "Downtown Dubai", "Business Bay", "Jumeirah", "Arabian Ranches", "Mirdif"];

export async function publicMenu() {
  if (isDemo) return demoServices().filter((s) => !["add-on", "signature"].includes(s.category));
  const { data, error } = await supabase.rpc("public_menu");
  if (error) throw error;
  return data.map((s) => ({ ...s, price_aed: Number(s.price_aed) }));
}

export async function publicAreas() {
  if (isDemo) return DEMO_AREAS;
  const { data, error } = await supabase.rpc("public_areas");
  if (error) throw error;
  return data.map((a) => a.name);
}

export async function publicSlots(dateStr, serviceIds, area) {
  if (isDemo) {
    const seed = Number(dateStr.slice(8)) + serviceIds.length;
    const all = ["10:00", "10:30", "11:30", "12:00", "13:30", "14:00", "15:30", "17:00", "18:30", "19:00", "20:30", "21:30"];
    return all.filter((_, i) => (i + seed) % 3 !== 0).map((t) => ({ start_time: t, part: t < "12:00" ? "morning" : t < "17:00" ? "afternoon" : "evening" }));
  }
  const { data, error } = await supabase.rpc("public_slots", { p_date: dateStr, p_services: serviceIds, p_area: area || null });
  if (error) throw error;
  return data;
}

export async function requestBooking(r) {
  if (isDemo) return `EM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const { data, error } = await supabase.rpc("public_request_booking", {
    p_date: r.date, p_time: r.time, p_services: r.serviceIds, p_first_name: r.firstName, p_last_name: r.lastName, p_phone: r.phone,
    p_email: r.email, p_area: r.area, p_address: r.address, p_maps_url: r.mapsUrl, p_notes: r.notes, p_consent: r.consent, p_guest_name: r.guestName,
  });
  if (error) throw new Error(error.message);
  return data;
}
