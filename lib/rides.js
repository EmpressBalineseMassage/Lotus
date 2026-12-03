// Planning drivers for a day: one drop-off and one pick-up per booking, or an Uber.
import { supabase, isDemo } from "./supabase";
import * as demo from "./demo";
import { atHour } from "./time";

const DEMO_DRIVERS = [
  { id: "d1", name: "Abdelhameed", vehicleId: "v1" }, { id: "d2", name: "Idris", vehicleId: "v2" },
  { id: "d3", name: "Osman", vehicleId: "v3" }, { id: "d4", name: "Murteda", vehicleId: "v4" },
];
const DEMO_VEHICLES = [
  { id: "v1", name: "Van 1", seats: 4 }, { id: "v2", name: "Van 2", seats: 4 }, { id: "v3", name: "CMC", seats: 3 }, { id: "v4", name: "Small car", seats: 2 },
];
const demoRides = new Map();   // `${bookingId}|${kind}` -> ride
const demoUbers = [];

const LIVE = (s) => !["cancelled", "no_show", "forfeited"].includes(s);

// One row per booking that day, with its therapists and the rides planned for it.
export async function loadRidesDay(dateStr) {
  if (isDemo) {
    const day = demo.demoDay(dateStr);
    const name = (id) => day.therapists.find((t) => t.id === id)?.name || "";
    const bookings = day.appts.filter((a) => LIVE(a.status)).map((a) => ({
      id: a.id, reference: a.reference, client: a.client, area: a.area, outsideDubai: a.outsideDubai,
      start: a.start, end: a.end, setup: a.setup, leave: a.leave,
      therapists: [{ id: a.therapistId, name: name(a.therapistId) }],
      rides: { dropoff: demoRides.get(`${a.id}|dropoff`) || null, pickup: demoRides.get(`${a.id}|pickup`) || null },
      ubers: demoUbers.filter((u) => u.bookingId === a.id),
    }));
    return { bookings: bookings.sort((x, y) => x.start - y.start), drivers: DEMO_DRIVERS, vehicles: DEMO_VEHICLES };
  }

  const dayStart = atHour(dateStr, 0).toISOString();
  const dayEnd = atHour(dateStr, 24).toISOString();
  const [itemsRes, driversRes, vehiclesRes] = await Promise.all([
    supabase.from("booking_items")
      .select(`starts_at, ends_at, therapist:staff(id, display_name),
        booking:bookings!inner(id, reference, status, setup_buffer_min, leave_buffer_min,
          client:clients(first_name, last_name), address:client_addresses(area, outside_dubai))`)
      .eq("kind", "service").gte("starts_at", dayStart).lt("starts_at", dayEnd).order("starts_at"),
    supabase.from("staff").select("id, display_name").eq("role", "driver").eq("active", true).order("display_name"),
    supabase.from("vehicles").select("id, name, therapist_capacity, default_driver_id").eq("active", true).order("name"),
  ]);
  const err = itemsRes.error || driversRes.error || vehiclesRes.error;
  if (err) throw err;

  const byId = new Map();
  for (const it of itemsRes.data) {
    const b = it.booking;
    if (!b || !LIVE(b.status)) continue;
    if (!byId.has(b.id)) {
      byId.set(b.id, {
        id: b.id, reference: b.reference,
        client: [b.client?.first_name, b.client?.last_name ? `${b.client.last_name[0]}.` : ""].filter(Boolean).join(" "),
        area: b.address?.area || "", outsideDubai: !!b.address?.outside_dubai,
        start: new Date(it.starts_at), end: new Date(it.ends_at),
        setup: b.setup_buffer_min ?? 15, leave: b.leave_buffer_min ?? 15, therapists: [], rides: { dropoff: null, pickup: null }, ubers: [],
      });
    }
    const row = byId.get(b.id);
    if (new Date(it.starts_at) < row.start) row.start = new Date(it.starts_at);
    if (new Date(it.ends_at) > row.end) row.end = new Date(it.ends_at);
    if (it.therapist && !row.therapists.some((t) => t.id === it.therapist.id)) row.therapists.push({ id: it.therapist.id, name: it.therapist.display_name });
  }
  const ids = [...byId.keys()];
  if (ids.length) {
    const [ridesRes, ubersRes] = await Promise.all([
      supabase.from("rides").select("id, booking_id, kind, driver_id, vehicle_id, planned_at, done_at, note, passengers:ride_passengers(therapist_id)").in("booking_id", ids),
      supabase.from("uber_rides").select("id, booking_id, therapist_id, cost_aed, note").in("booking_id", ids),
    ]);
    if (ridesRes.error) throw ridesRes.error;
    if (ubersRes.error) throw ubersRes.error;
    for (const r of ridesRes.data) {
      byId.get(r.booking_id).rides[r.kind] = {
        id: r.id, driverId: r.driver_id, vehicleId: r.vehicle_id, plannedAt: new Date(r.planned_at), doneAt: r.done_at,
        note: r.note || "", passengerIds: r.passengers.map((p) => p.therapist_id),
      };
    }
    for (const u of ubersRes.data) byId.get(u.booking_id).ubers.push({ id: u.id, therapistId: u.therapist_id, cost: Number(u.cost_aed), note: u.note || "" });
  }

  const vehicles = vehiclesRes.data.map((v) => ({ id: v.id, name: v.name, seats: v.therapist_capacity, defaultDriverId: v.default_driver_id }));
  const drivers = driversRes.data.map((d) => ({ id: d.id, name: d.display_name, vehicleId: vehicles.find((v) => v.defaultDriverId === d.id)?.id || null }));
  return { bookings: [...byId.values()].sort((x, y) => x.start - y.start), drivers, vehicles };
}

// Create, change or clear (driverId null) the drop-off or pick-up for a booking.
export async function saveRide({ bookingId, kind, rideId, driverId, vehicleId, plannedAt, therapistIds, note }) {
  if (isDemo) {
    const key = `${bookingId}|${kind}`;
    if (!driverId) demoRides.delete(key);
    else demoRides.set(key, { id: rideId || key, driverId, vehicleId, plannedAt, doneAt: null, note: note || "", passengerIds: therapistIds });
    return;
  }
  if (!driverId) {
    if (rideId) {
      const { error } = await supabase.from("rides").delete().eq("id", rideId);
      if (error) throw error;
    }
    return;
  }
  const row = { booking_id: bookingId, kind, driver_id: driverId, vehicle_id: vehicleId || null, planned_at: plannedAt.toISOString(), note: note || null };
  let id = rideId;
  if (id) {
    const { error } = await supabase.from("rides").update(row).eq("id", id);
    if (error) throw error;
    const { error: de } = await supabase.from("ride_passengers").delete().eq("ride_id", id);
    if (de) throw de;
  } else {
    const { data, error } = await supabase.from("rides").insert(row).select("id").single();
    if (error) throw error;
    id = data.id;
  }
  if (therapistIds.length) {
    const { error } = await supabase.from("ride_passengers").insert(therapistIds.map((t) => ({ ride_id: id, therapist_id: t })));
    if (error) throw error;
  }
}

export async function addUber({ bookingId, therapistId, cost, note }) {
  if (isDemo) { demoUbers.push({ id: `u${demoUbers.length}`, bookingId, therapistId, cost, note }); return; }
  const { error } = await supabase.from("uber_rides").insert({ booking_id: bookingId, therapist_id: therapistId, cost_aed: cost, note: note || null });
  if (error) throw error;
}

export async function removeUber(id) {
  if (isDemo) { const i = demoUbers.findIndex((u) => u.id === id); if (i >= 0) demoUbers.splice(i, 1); return; }
  const { error } = await supabase.from("uber_rides").delete().eq("id", id);
  if (error) throw error;
}
