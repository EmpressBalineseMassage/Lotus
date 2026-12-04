// Client cards: details, phone numbers, addresses, household and booking history.
import { supabase, isDemo } from "./supabase";

export const PHONE_KINDS = { whatsapp: "WhatsApp", local_mobile: "Local mobile", sms_work: "SMS / work" };

// +971 50 123 4567, 0501234567 and 00971501234567 all become +971501234567.
export function normalizePhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("05")) d = "971" + d.slice(1);
  if (d.length === 9 && d.startsWith("5")) d = "971" + d;
  return d.length >= 8 ? `+${d}` : null;
}

// Pin from a Google Maps link, when the link contains coordinates.
export function pinFromMapsUrl(url) {
  const s = String(url || "");
  const m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

// ---------- sample mode ----------
const demoStore = {
  clients: [
    { id: "c1", first_name: "Lina", last_name: "Morris", email: "lina@example.com", gender: "Female", birthday_md: "03-14", due_date: null, do_not_upsell: false,
      marketing_consent: true, marketing_consent_at: "2026-02-01T10:00:00Z", team_notes: "Prefers medium pressure.", tags: ["Regular"], source: "Instagram ad",
      loyalty_points: 120, household_id: "h1", created_at: "2025-05-02T10:00:00Z" },
    { id: "c2", first_name: "Sophie", last_name: "Bauer", email: null, gender: "Female", birthday_md: null, due_date: "2027-03-20", do_not_upsell: true,
      marketing_consent: false, marketing_consent_at: null, team_notes: null, tags: [], source: "Referral", loyalty_points: 0, household_id: null, created_at: "2026-09-12T10:00:00Z" },
    { id: "c3", first_name: "Aisha", last_name: "Malik", email: "aisha@example.com", gender: "Female", birthday_md: "11-30", due_date: null, do_not_upsell: false,
      marketing_consent: true, marketing_consent_at: "2026-01-05T10:00:00Z", team_notes: null, tags: ["VIP"], source: null, loyalty_points: 40, household_id: null, created_at: "2024-11-30T10:00:00Z" },
    { id: "c4", first_name: "Tom", last_name: "Morris", email: null, gender: "Male", birthday_md: null, due_date: null, do_not_upsell: false,
      marketing_consent: false, marketing_consent_at: null, team_notes: null, tags: [], source: null, loyalty_points: 0, household_id: "h1", created_at: "2025-05-02T10:00:00Z" },
  ],
  phones: [
    { id: "p1", client_id: "c1", number: "+971500001001", kind: "whatsapp" }, { id: "p2", client_id: "c1", number: "+971500001091", kind: "sms_work" },
    { id: "p3", client_id: "c2", number: "+971500001010", kind: "whatsapp" }, { id: "p4", client_id: "c3", number: "+971500001009", kind: "whatsapp" },
    { id: "p5", client_id: "c4", number: "+971500001044", kind: "whatsapp" },
  ],
  addresses: [
    { id: "a1", client_id: "c1", label: "Home", area: "JLT", address_text: "Cluster X, apartment 1203", maps_url: null, lat: null, lng: null, access_notes: null, outside_dubai: false, is_default: true },
    { id: "a2", client_id: "c2", label: "Home", area: "Dubai Marina", address_text: "Tower X, 22nd floor", maps_url: null, lat: null, lng: null, access_notes: "Valet at the front", outside_dubai: false, is_default: true },
    { id: "a3", client_id: "c3", label: "Villa", area: "Dubai Hills", address_text: "Villa X", maps_url: null, lat: null, lng: null, access_notes: null, outside_dubai: false, is_default: true },
    { id: "a4", client_id: "c3", label: "Beach house", area: "Ras Al Khaimah", address_text: "Al Hamra Village", maps_url: null, lat: null, lng: null, access_notes: null, outside_dubai: true, is_default: false },
  ],
  history: {
    c1: [["2026-11-20T18:00:00+04:00", "Prenatal Massage 60", "Ni Made", "checked_out", 425], ["2026-10-02T15:00:00+04:00", "Balinese Massage 90", "Siti", "checked_out", 525],
      ["2026-12-12T19:00:00+04:00", "Balinese Massage 60", "Wina", "confirmed", 450]],
    c3: [["2026-08-14T20:00:00+04:00", "Hot Stone Massage 90", "Dewi", "checked_out", 650]],
  },
};
let demoSeq = 100;
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------- reading ----------
export async function listClients(q = "") {
  const term = q.trim();
  if (isDemo) {
    const s = term.toLowerCase(); const digits = term.replace(/\D/g, "");
    return demoStore.clients.filter((c) => !s || `${c.first_name} ${c.last_name} ${c.email || ""}`.toLowerCase().includes(s)
      || (digits.length >= 3 && demoStore.phones.some((p) => p.client_id === c.id && p.number.includes(digits))))
      .map((c) => ({ ...c, phones: demoStore.phones.filter((p) => p.client_id === c.id) }));
  }
  const select = "id, first_name, last_name, email, created_at, blocked, phones:client_phones(number, kind)";
  if (!term) {
    const { data, error } = await supabase.from("clients").select(select).is("merged_into", null).is("archived_at", null).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return data;
  }
  const digits = term.replace(/\D/g, "");
  const safe = term.replace(/[%,()*]/g, " ");
  const ids = new Set();
  if (digits.length >= 4) {
    const { data, error } = await supabase.from("client_phones").select("client_id").ilike("number", `%${digits.slice(-9)}%`).limit(50);
    if (error) throw error;
    data.forEach((p) => ids.add(p.client_id));
  }
  const words = safe.split(/\s+/).filter(Boolean);
  let query = supabase.from("clients").select(select).is("merged_into", null).is("archived_at", null).limit(50);
  if (words.length > 1) query = query.ilike("first_name", `%${words[0]}%`).ilike("last_name", `%${words.slice(1).join(" ")}%`);
  else query = query.or(`first_name.ilike.%${safe}%,last_name.ilike.%${safe}%,email.ilike.%${safe}%`);
  const [{ data: byName, error }, byPhone] = await Promise.all([
    query,
    ids.size ? supabase.from("clients").select(select).in("id", [...ids]) : Promise.resolve({ data: [] }),
  ]);
  if (error) throw error;
  if (byPhone.error) throw byPhone.error;
  const seen = new Set();
  return [...(byPhone.data || []), ...byName].filter((c) => !seen.has(c.id) && seen.add(c.id));
}

export async function getClient(id) {
  if (isDemo) {
    const c = demoStore.clients.find((x) => x.id === id);
    if (!c) return null;
    const household = c.household_id ? demoStore.clients.filter((x) => x.household_id === c.household_id && x.id !== id) : [];
    const history = (demoStore.history[id] || []).map(([at, service, therapist, status, value], i) => ({ id: `${id}-${i}`, reference: `EM-${3000 + i}`, at, service, therapist, status, value }))
      .sort((a, b) => b.at.localeCompare(a.at));
    return { ...clone(c), phones: clone(demoStore.phones.filter((p) => p.client_id === id)), addresses: clone(demoStore.addresses.filter((a) => a.client_id === id)),
      household: household.map((h) => ({ id: h.id, first_name: h.first_name, last_name: h.last_name })), history };
  }
  const { data: c, error } = await supabase.from("clients")
    .select("*, phones:client_phones(id, number, kind), addresses:client_addresses(*)").eq("id", id).single();
  if (error) throw error;
  let household = [];
  if (c.household_id) {
    const { data, error: he } = await supabase.from("clients").select("id, first_name, last_name").eq("household_id", c.household_id).neq("id", id);
    if (he) throw he;
    household = data;
  }
  const { data: items, error: ie } = await supabase.from("booking_items")
    .select("id, starts_at, service_name, price_aed, kind, service:services(name, price_aed), therapist:staff(display_name), booking:bookings!inner(id, reference, status, client_id)")
    .eq("booking.client_id", id).order("starts_at", { ascending: false }).limit(300);
  if (ie) throw ie;
  const byBooking = new Map();
  for (const it of items) {
    const b = it.booking;
    if (!byBooking.has(b.id)) byBooking.set(b.id, { id: b.id, reference: b.reference, at: it.starts_at, status: b.status, services: [], therapists: new Set(), value: 0 });
    const row = byBooking.get(b.id);
    if (it.starts_at < row.at) row.at = it.starts_at;
    if (it.kind !== "fee") row.services.push(it.service?.name || it.service_name || "Treatment");
    if (it.therapist) row.therapists.add(it.therapist.display_name);
    row.value += Number(it.price_aed ?? it.service?.price_aed ?? 0);
  }
  const history = [...byBooking.values()].map((r) => ({ ...r, service: r.services.join(" + "), therapist: [...r.therapists].join(", ") }))
    .sort((a, b) => b.at.localeCompare(a.at));
  return { ...c, household, history };
}

// ---------- writing ----------
const CLIENT_FIELDS = ["first_name", "last_name", "email", "gender", "birthday", "birthday_md", "due_date", "do_not_upsell", "marketing_consent",
  "team_notes", "tags", "source"];

export async function saveClient(id, patch) {
  const row = Object.fromEntries(Object.entries(patch).filter(([k]) => CLIENT_FIELDS.includes(k)));
  if ("marketing_consent" in row) row.marketing_consent_at = row.marketing_consent ? new Date().toISOString() : null;
  if (isDemo) {
    if (!id) { const c = { id: `c${++demoSeq}`, created_at: new Date().toISOString(), tags: [], loyalty_points: 0, household_id: null, ...row }; demoStore.clients.unshift(c); return c.id; }
    Object.assign(demoStore.clients.find((c) => c.id === id), row); return id;
  }
  if (!id) {
    const { data, error } = await supabase.from("clients").insert(row).select("id").single();
    if (error) throw error;
    return data.id;
  }
  const { error } = await supabase.from("clients").update(row).eq("id", id);
  if (error) throw error;
  return id;
}

export async function savePhone(clientId, { id, number, kind }) {
  const n = normalizePhone(number);
  if (!n) throw new Error("That does not look like a phone number.");
  if (isDemo) {
    if (id) Object.assign(demoStore.phones.find((p) => p.id === id), { number: n, kind });
    else demoStore.phones.push({ id: `p${++demoSeq}`, client_id: clientId, number: n, kind });
    return;
  }
  const { error } = id ? await supabase.from("client_phones").update({ number: n, kind }).eq("id", id)
    : await supabase.from("client_phones").insert({ client_id: clientId, number: n, kind });
  if (error) throw error.code === "23505" ? new Error("This number is already on the card.") : error;
}

export async function deletePhone(id) {
  if (isDemo) { demoStore.phones = demoStore.phones.filter((p) => p.id !== id); return; }
  const { error } = await supabase.from("client_phones").delete().eq("id", id);
  if (error) throw error;
}

const ADDRESS_FIELDS = ["label", "area", "address_text", "maps_url", "lat", "lng", "access_notes", "outside_dubai", "is_default"];

export async function saveAddress(clientId, a) {
  const pin = pinFromMapsUrl(a.maps_url);
  const row = Object.fromEntries(Object.entries({ ...a, ...(pin || {}) }).filter(([k]) => ADDRESS_FIELDS.includes(k)));
  if (isDemo) {
    if (row.is_default) demoStore.addresses.filter((x) => x.client_id === clientId).forEach((x) => { x.is_default = false; });
    if (a.id) Object.assign(demoStore.addresses.find((x) => x.id === a.id), row);
    else demoStore.addresses.push({ id: `a${++demoSeq}`, client_id: clientId, ...row });
    return;
  }
  if (row.is_default) {
    const { error } = await supabase.from("client_addresses").update({ is_default: false }).eq("client_id", clientId);
    if (error) throw error;
  }
  const { error } = a.id ? await supabase.from("client_addresses").update(row).eq("id", a.id)
    : await supabase.from("client_addresses").insert({ client_id: clientId, ...row });
  if (error) throw error;
}

export async function deleteAddress(id) {
  if (isDemo) { demoStore.addresses = demoStore.addresses.filter((a) => a.id !== id); return; }
  const { error } = await supabase.from("client_addresses").delete().eq("id", id);
  if (error) throw error.code === "23503" ? new Error("This address is used by bookings, so it stays. You can rename it instead.") : error;
}

// Put two clients in the same household (packages can be shared at the same address).
export async function linkHousehold(clientId, otherId) {
  if (isDemo) {
    const a = demoStore.clients.find((c) => c.id === clientId), b = demoStore.clients.find((c) => c.id === otherId);
    const h = a.household_id || b.household_id || `h${++demoSeq}`;
    a.household_id = h; b.household_id = h; return;
  }
  const { data, error } = await supabase.from("clients").select("id, household_id").in("id", [clientId, otherId]);
  if (error) throw error;
  let hid = data.find((c) => c.household_id)?.household_id;
  if (!hid) {
    const { data: h, error: he } = await supabase.from("households").insert({}).select("id").single();
    if (he) throw he;
    hid = h.id;
  }
  const { error: ue } = await supabase.from("clients").update({ household_id: hid }).in("id", [clientId, otherId]);
  if (ue) throw ue;
}

export async function leaveHousehold(clientId) {
  if (isDemo) { demoStore.clients.find((c) => c.id === clientId).household_id = null; return; }
  const { error } = await supabase.from("clients").update({ household_id: null }).eq("id", clientId);
  if (error) throw error;
}

// What a client booked before, newest first: for the "recently booked" strip when booking or selling a package.
export async function clientHistory(clientId) {
  if (isDemo || !clientId) return { visits: [], packages: [] };
  const [{ data: items, error }, { data: pk }] = await Promise.all([
    supabase.from("booking_items")
      .select("id, starts_at, kind, service_id, service_name, price_aed, service:services(name, duration_min, active), therapist:staff(display_name), booking:bookings!inner(id, status, client_id)")
      .eq("booking.client_id", clientId).order("starts_at", { ascending: false }).limit(40),
    supabase.from("client_packages").select("id, name, status, price_aed, starts_on, expires_on").eq("client_id", clientId).order("starts_on", { ascending: false }).limit(10),
  ]);
  const { data: rewards } = await supabase.from("client_rewards").select("id, description, status").eq("client_id", clientId).eq("status", "active");
  if (error) throw error;
  const byBooking = new Map();
  for (const it of items || []) {
    if (["cancelled", "no_show", "forfeited"].includes(it.booking.status)) continue;
    const b = byBooking.get(it.booking.id) || { id: it.booking.id, start: it.starts_at, services: [], fees: [], therapist: null, total: 0 };
    const name = it.service?.name || it.service_name || "Treatment";
    if (it.kind === "service") { b.services.push({ id: it.service_id, name, minutes: it.service?.duration_min, active: it.service?.active !== false }); b.therapist ??= it.therapist?.display_name; }
    else b.fees.push(name);
    b.total += Number(it.price_aed || 0);
    if (it.starts_at < b.start) b.start = it.starts_at;
    byBooking.set(it.booking.id, b);
  }
  return { visits: [...byBooking.values()].sort((x, y) => (y.start > x.start ? 1 : -1)), packages: pk || [], rewards: rewards || [] };
}
