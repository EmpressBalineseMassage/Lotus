import { supabase, isDemo } from "./supabase";
import { demoDay } from "./demo";

// Loads one day for the calendar: the therapists working that day and their bookings.
export async function loadDay(dateStr) {
  if (isDemo) return demoDay(dateStr);

  const dayStart = new Date(`${dateStr}T00:00:00+04:00`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 3600 * 1000);
  // Noon in Dubai is still the same calendar day in UTC, so this gives the Dubai weekday (0 = Sunday).
  const weekday = new Date(`${dateStr}T12:00:00+04:00`).getUTCDay();

  const [{ data: staff, error: e1 }, { data: items, error: e2 }] = await Promise.all([
    supabase.from("staff").select("id, display_name, weekly_day_off").eq("role", "therapist").eq("active", true).order("display_name"),
    supabase
      .from("booking_items")
      .select(`id, starts_at, ends_at, guest_name, therapist_id,
        service:services(name, duration_min),
        price:services(price_aed),
        booking:bookings(id, reference, status, labels, is_couple, setup_buffer_min, leave_buffer_min, notes, client_id,
          client:clients(first_name, last_name, do_not_upsell, due_date, team_notes, phones:client_phones(number, kind)),
          address:client_addresses(label, area, address_text, maps_url, outside_dubai))`)
      .gte("starts_at", dayStart.toISOString())
      .lt("starts_at", dayEnd.toISOString()),
  ]);
  if (e1 || e2) throw e1 || e2;

  // A client is new when she has no earlier booking that was checked out.
  const clientIds = [...new Set(items.map((it) => it.booking?.client_id).filter(Boolean))];
  const returning = new Set();
  if (clientIds.length) {
    const { data: past, error: e3 } = await supabase
      .from("bookings")
      .select("client_id, booking_items!inner(starts_at)")
      .in("client_id", clientIds)
      .eq("status", "checked_out")
      .lt("booking_items.starts_at", dayStart.toISOString());
    if (e3) throw e3;
    past.forEach((b) => returning.add(b.client_id));
  }
  const phoneOrder = { whatsapp: 0, local_mobile: 1, sms_work: 2 };

  const therapists = staff.map((s) => ({ id: s.id, name: s.display_name, off: (s.weekly_day_off || []).includes(weekday) }));
  const appts = items.map((it) => ({
    id: it.id,
    therapistId: it.therapist_id,
    start: new Date(it.starts_at),
    end: new Date(it.ends_at),
    service: it.service?.name || "Treatment",
    client: [it.booking?.client?.first_name, it.booking?.client?.last_name?.[0] && it.booking.client.last_name[0] + "."].filter(Boolean).join(" "),
    guest: it.guest_name,
    status: it.booking?.status,
    labels: it.booking?.labels || [],
    couple: it.booking?.is_couple,
    setup: it.booking?.setup_buffer_min ?? 15,
    leave: it.booking?.leave_buffer_min ?? 15,
    area: it.booking?.address?.area || "",
    address: it.booking?.address?.address_text || "",
    mapsUrl: it.booking?.address?.maps_url || "",
    outsideDubai: it.booking?.address?.outside_dubai,
    doNotUpsell: it.booking?.client?.do_not_upsell,
    dueDate: it.booking?.client?.due_date,
    notes: it.booking?.client?.team_notes || it.booking?.notes || "",
    reference: it.booking?.reference,
    price: it.price?.price_aed != null ? Number(it.price.price_aed) : null,
    phone: (it.booking?.client?.phones || []).sort((x, y) => phoneOrder[x.kind] - phoneOrder[y.kind])[0]?.number || "",
    isNew: !returning.has(it.booking?.client_id),
  }));
  return { therapists, appts };
}

export function pregnancyWeek(dueDate, onDate = new Date()) {
  if (!dueDate) return null;
  const days = (new Date(dueDate) - onDate) / 86400000;
  const week = 40 - Math.ceil(days / 7);
  return week >= 1 && week <= 42 ? week : null;
}
