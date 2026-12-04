import { supabase, isDemo } from "./supabase";
import * as demo from "./demo";
import { atHour, hoursFrom, shiftDate, weekdayOf } from "./time";
import { restUntilHour } from "./rules";

const ITEM_SELECT = `id, starts_at, ends_at, guest_name, therapist_id, service_name, price_aed, kind,
  service:services(name, price_aed, category), category,
  booking:bookings(id, reference, status, labels, is_couple, setup_buffer_min, leave_buffer_min, notes, client_id, extension_min, extension_handled_at, pickup_ready_at, public_token,
    client:clients(first_name, last_name, do_not_upsell, due_date, team_notes, phones:client_phones(number, kind)),
    address:client_addresses(id, label, area, address_text, maps_url, outside_dubai, building),
    sales(kind, status, total_aed, payments(amount_aed, method)))`;

// Payment state for the calendar colour: cash (green), part paid (orange), or none.
function payState(b) {
  const inv = (b.sales || []).filter((x) => x.kind === "invoice");
  const pays = inv.flatMap((x) => x.payments || []);
  const paid = pays.reduce((n, p) => n + Number(p.amount_aed), 0);
  const total = inv.reduce((n, x) => n + Number(x.total_aed), 0);
  if (pays.some((p) => p.method === "cash") || (b.labels || []).includes("cash")) return "cash";
  if (paid > 0 && paid < total - 0.01 && inv.some((x) => x.status === "open")) return "part";
  return "";
}

const PHONE_ORDER = { whatsapp: 0, local_mobile: 1, sms_work: 2 };

function toAppt(it, returning) {
  const b = it.booking || {};
  const c = b.client || {};
  return {
    id: it.id, bookingId: b.id, therapistId: it.therapist_id,
    start: new Date(it.starts_at), end: new Date(it.ends_at),
    service: it.service?.name || it.service_name || "Treatment",
    price: it.price_aed != null ? Number(it.price_aed) : it.service?.price_aed != null ? Number(it.service.price_aed) : null,
    client: [c.first_name, c.last_name ? c.last_name[0] + "." : ""].filter(Boolean).join(" "),
    guest: it.guest_name, status: b.status, labels: b.labels || [], couple: b.is_couple,
    setup: b.setup_buffer_min ?? 15, leave: b.leave_buffer_min ?? 15,
    area: b.address?.area || "", address: b.address?.address_text || "", mapsUrl: b.address?.maps_url || "",
    outsideDubai: b.address?.outside_dubai, doNotUpsell: c.do_not_upsell, dueDate: c.due_date,
    notes: c.team_notes || b.notes || "", reference: b.reference,
    phone: (c.phones || []).slice().sort((x, y) => PHONE_ORDER[x.kind] - PHONE_ORDER[y.kind])[0]?.number || "",
    isNew: !returning.has(b.client_id),
    category: it.category || it.service?.category || "", clientId: b.client_id,
    addressId: b.address?.id || null, thanksToken: b.public_token || null, building: b.address?.building || "", pay: payState(b),
    extended: b.extension_min || 0, extensionOpen: !!b.extension_min && !b.extension_handled_at, pickupReady: b.pickup_ready_at ? new Date(b.pickup_ready_at) : null,
  };
}

// One calendar day: therapists (with day off and morning rest), bookings and blocked times.
export async function loadDay(dateStr) {
  if (isDemo) return demo.demoDay(dateStr);

  const dayStart = atHour(dateStr, 0);
  const dayEnd = atHour(dateStr, 24);
  const prevStart = atHour(shiftDate(dateStr, -1), 0);
  const weekday = weekdayOf(dateStr);

  const [staffRes, itemsRes, prevRes, absRes] = await Promise.all([
    supabase.from("staff").select("id, display_name, weekly_day_off").eq("role", "therapist").eq("active", true).order("display_name"),
    supabase.from("booking_items").select(ITEM_SELECT).gte("starts_at", dayStart.toISOString()).lt("starts_at", dayEnd.toISOString()),
    supabase.from("booking_items").select("therapist_id, ends_at, booking:bookings!inner(status)")
      .gte("starts_at", prevStart.toISOString()).lt("starts_at", dayStart.toISOString())
      .not("booking.status", "in", "(cancelled,no_show,forfeited)"),
    supabase.from("staff_absences").select("id, staff_id, starts_at, ends_at, kind, note")
      .lt("starts_at", dayEnd.toISOString()).gt("ends_at", dayStart.toISOString()),
  ]);
  const err = staffRes.error || itemsRes.error || prevRes.error || absRes.error;
  if (err) throw err;

  const lastEnd = {};
  for (const p of prevRes.data) {
    const h = hoursFrom(shiftDate(dateStr, -1), new Date(p.ends_at));
    lastEnd[p.therapist_id] = Math.max(lastEnd[p.therapist_id] ?? -1, h);
  }

  const items = itemsRes.data;
  const clientIds = [...new Set(items.map((it) => it.booking?.client_id).filter(Boolean))];
  const returning = new Set();
  if (clientIds.length) {
    const { data: past, error } = await supabase.from("bookings")
      .select("client_id, booking_items!inner(starts_at)")
      .in("client_id", clientIds).eq("status", "checked_out")
      .lt("booking_items.starts_at", dayStart.toISOString());
    if (error) throw error;
    past.forEach((b) => returning.add(b.client_id));
  }

  return {
    therapists: staffRes.data.map((s) => ({
      id: s.id, name: s.display_name,
      off: (s.weekly_day_off || []).includes(weekday),
      restUntil: restUntilHour(lastEnd[s.id]),
    })),
    appts: items.filter((it) => it.kind !== "fee").map((it) => toAppt(it, returning)),
    blocks: absRes.data.map((a) => ({
      id: a.id, therapistId: a.staff_id, start: new Date(a.starts_at), end: new Date(a.ends_at), kind: a.kind, note: a.note || "",
    })),
  };
}

export async function loadServices() {
  if (isDemo) return demo.demoServices();
  const { data, error } = await supabase.from("services")
    .select("id, name, category, duration_min, price_aed, min_notice_hours").eq("active", true).order("category").order("name").order("duration_min");
  if (error) throw error;
  return data.map((s) => ({ ...s, price_aed: Number(s.price_aed) }));
}

// Client suggestions while typing: every word must match a first or last name; digits search the phone numbers.
export async function searchClients(q) {
  if (q.trim().length < 2) return [];
  if (isDemo) return demo.demoSearchClients(q);
  const SELECT = "id, first_name, last_name, email, phones:client_phones(number), addresses:client_addresses(id, label, area, address_text)";
  const digits = q.replace(/\D/g, "");
  if (digits.length >= 4 && digits.length >= q.replace(/\s/g, "").length - 1) {
    const { data: ph, error: e1 } = await supabase.from("client_phones").select("client_id").ilike("number", `%${digits}%`).limit(8);
    if (e1) throw e1;
    if (!ph.length) return [];
    const { data, error } = await supabase.from("clients").select(SELECT).in("id", ph.map((x) => x.client_id)).is("merged_into", null).limit(8);
    if (error) throw error;
    return data;
  }
  // "Amna A": first name starts with Amna and last name starts with A. One word: first or last name starts with it.
  let query = supabase.from("clients").select(SELECT).is("merged_into", null).is("archived_at", null);
  const words = q.trim().replace(/[%,()*.]/g, " ").split(/\s+/).filter(Boolean).slice(0, 3);
  if (words.length === 1) query = query.or(`first_name.ilike.${words[0]}%,last_name.ilike.${words[0]}%`);
  else query = query.or(`and(first_name.ilike.${words[0]}%,last_name.ilike.${words.slice(1).join(" ")}%),first_name.ilike.${words.join(" ")}%`);
  const { data, error } = await query.order("first_name").limit(8);
  if (error) throw error;
  return data;
}

function newReference() {
  return "EM-" + Math.random().toString(36).slice(2, 8).toUpperCase();
}

// items: [{ therapistId, serviceId, start: Date, end: Date, guestName? }]
export async function createBooking({ clientId, newClient, addressId, newAddress, items, labels = [], notes = "" }) {
  if (isDemo) return demo.demoCreateBooking({ clientId, newClient, newAddress, items, labels, notes });

  let cid = clientId;
  if (!cid) {
    const { data, error } = await supabase.from("clients")
      .insert({ first_name: newClient.firstName, last_name: newClient.lastName || null }).select("id").single();
    if (error) throw error;
    cid = data.id;
    if (newClient.phone) {
      const { error: e } = await supabase.from("client_phones").insert({ client_id: cid, number: newClient.phone, kind: "whatsapp" });
      if (e) throw e;
    }
  }
  let aid = addressId || null;
  if (!aid && newAddress && (newAddress.area || newAddress.text)) {
    const { data, error } = await supabase.from("client_addresses")
      .insert({ client_id: cid, area: newAddress.area || null, address_text: newAddress.text || null, outside_dubai: !!newAddress.outsideDubai })
      .select("id").single();
    if (error) throw error;
    aid = data.id;
  }
  const { data: booking, error: be } = await supabase.from("bookings").insert({
    reference: newReference(), client_id: cid, address_id: aid, labels, notes: notes || null, is_couple: items.length > 1,
  }).select("id").single();
  if (be) throw be;
  const { error: ie } = await supabase.from("booking_items").insert(items.map((i) => ({
    booking_id: booking.id, service_id: i.serviceId, therapist_id: i.therapistId,
    starts_at: i.start.toISOString(), ends_at: i.end.toISOString(), guest_name: i.guestName || null,
  })));
  if (ie) throw ie;
  return booking.id;
}

export async function createBlock({ therapistIds, start, end, kind, note }) {
  if (isDemo) return demo.demoCreateBlock({ therapistIds, start, end, kind, note });
  const { error } = await supabase.from("staff_absences").insert(therapistIds.map((id) => ({
    staff_id: id, starts_at: start.toISOString(), ends_at: end.toISOString(), kind, note: note || null,
  })));
  if (error) throw error;
}

export function pregnancyWeek(dueDate, onDate = new Date()) {
  if (!dueDate) return null;
  const days = (new Date(dueDate) - onDate) / 86400000;
  const week = 40 - Math.ceil(days / 7);
  return week >= 1 && week <= 42 ? week : null;
}

// Booked value and number of bookings per Dubai day, from fromStr up to (not including) toStr.
// Cancelled, no-show and forfeited bookings are left out. Value is what the client pays, after discount.
export async function loadTotals(fromStr, toStr) {
  const days = {};
  for (let d = fromStr; d < toStr; d = shiftDate(d, 1)) days[d] = { value: 0, bookings: new Set() };
  if (isDemo) {
    for (const d of Object.keys(days)) {
      for (const a of demo.demoDay(d).appts) {
        if (["cancelled", "no_show", "forfeited"].includes(a.status)) continue;
        days[d].value += a.price || 0;
        days[d].bookings.add(a.bookingId || a.id);
      }
    }
  } else {
    const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await supabase.from("booking_items")
        .select("starts_at, price_aed, booking_id, service:services(price_aed), booking:bookings!inner(status)")
        .gte("starts_at", atHour(fromStr, 0).toISOString()).lt("starts_at", atHour(toStr, 0).toISOString())
        .not("booking.status", "in", "(cancelled,no_show,forfeited)")
        .order("starts_at").range(from, from + page - 1);
      if (error) throw error;
      for (const it of data) {
        const d = new Date(it.starts_at).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
        if (!days[d]) continue;
        days[d].value += Number(it.price_aed ?? it.service?.price_aed ?? 0);
        days[d].bookings.add(it.booking_id);
      }
      if (data.length < page) break;
    }
  }
  return Object.fromEntries(Object.entries(days).map(([d, v]) => [d, { value: v.value, bookings: v.bookings.size }]));
}

// Fair turns for the month of dateStr: ranks only (1 = has earned least / had fewest new clients), never amounts.
export async function allocationHint(dateStr) {
  if (isDemo) {
    const t = demo.demoDay(dateStr).therapists;
    return t.map((x, i) => ({ staff_id: x.id, name: x.name, earn_rank: ((i * 5) % t.length) + 1, new_client_rank: ((i * 3) % t.length) + 1 }));
  }
  const { data, error } = await supabase.rpc("allocation_hint", { p_date: dateStr });
  if (error) throw error;
  return data;
}
