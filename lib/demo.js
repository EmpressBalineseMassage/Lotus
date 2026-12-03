// Sample data used until LOTUS reads the real database. Client names and numbers are invented.
import { atHour, weekdayOf } from "./time";
import { restUntilHour } from "./rules";

const THERAPISTS = [
  ["t1", "Ni Made", [2]], ["t2", "Siti", [3]], ["t3", "Ari", [2]], ["t4", "Wina", [3]],
  ["t5", "Yuli", [2]], ["t6", "Putu", [4]], ["t7", "Dewi", [1]], ["t8", "Tini", [4]],
];

// Yesterday's last booking end per therapist (hours on yesterday), to show the 12-hour rest.
const LAST_END_YESTERDAY = { t2: 23.5, t5: 22.5, t3: 22.25 };

const SERVICES = [
  ["s1", "Balinese Massage", "massage", 60, 400], ["s2", "Balinese Massage", "massage", 90, 525], ["s3", "Balinese Massage", "massage", 120, 650],
  ["s4", "Deep Tissue Massage", "massage", 60, 475], ["s5", "Deep Tissue Massage", "massage", 90, 600],
  ["s6", "Hot Stone Massage", "massage", 90, 650], ["s7", "Foot Massage", "massage", 60, 400],
  ["s8", "Prenatal or Postnatal Massage", "prenatal", 60, 425], ["s9", "Prenatal Massage + Head & Face", "prenatal", 90, 575],
  ["s10", "Harmony Transcendence", "signature", 60, 999], ["s11", "Head, Foot or Facial Massage (add-on)", "add-on", 30, 180],
].map(([id, name, category, duration_min, price_aed]) => ({ id, name, category, duration_min, price_aed }));

const SAMPLE = [
  // therapist, start hour, minutes, client, service, area, status, labels, extra
  ["t1", 11, 90, "Sara K.", "Balinese 90", "Dubai Marina", "checked_out", []],
  ["t1", 15, 90, "Lina M.", "Prenatal 60 + Head & face 30", "JLT", "confirmed", ["package"], { dueDate: 98 }],
  ["t1", 19.5, 60, "Omar & Hana", "Balinese 60 (couple)", "Palm Jumeirah", "booked_unpaid", [], { couple: true }],
  ["t2", 12, 60, "Rania A.", "Deep Tissue 60", "Al Barsha", "checked_out", ["gift_card"]],
  ["t2", 19.5, 60, "Omar & Hana", "Balinese 60 (couple)", "Palm Jumeirah", "booked_unpaid", [], { couple: true }],
  ["t3", 13, 60, "Noura S.", "Postnatal 60", "Arabian Ranches", "arrived", []],
  ["t3", 18, 90, "Mei L.", "Hot Stone 90", "JLT", "confirmed", ["package"]],
  ["t4", 12, 120, "Fatima R.", "Balinese 120", "Jumeirah 2", "finished", ["cash"]],
  ["t4", 20, 60, "Jess P.", "Deep Tissue 60", "Business Bay", "booked_unpaid", [], { doNotUpsell: true }],
  ["t5", 16, 60, "Aisha M.", "Prenatal 60", "Dubai Hills", "confirmed", [], { dueDate: 140 }],
  ["t5", 18.5, 90, "Sophie B.", "Balinese 90", "Dubai Marina", "confirmed", []],
  ["t7", 14, 60, "Hind K.", "Foot Massage 60", "Abu Dhabi", "confirmed", ["outside_dubai"]],
  ["t7", 20.5, 60, "Elena V.", "Balinese 60", "Al Sufouh", "confirmed", ["vip"]],
];

const PRICES = {
  "Balinese 90": 525, "Prenatal 60 + Head & face 30": 575, "Balinese 60 (couple)": 775,
  "Deep Tissue 60": 475, "Postnatal 60": 425, "Hot Stone 90": 650, "Balinese 120": 650,
  "Prenatal 60": 425, "Foot Massage 60": 400, "Balinese 60": 400,
};

const CLIENTS = [
  { id: "c1", first_name: "Lina", last_name: "Morris", phones: [{ number: "+971 50 000 1001" }], addresses: [{ id: "a1", label: "Home", area: "JLT", address_text: "Cluster [X]" }] },
  { id: "c2", first_name: "Sophie", last_name: "Bauer", phones: [{ number: "+971 50 000 1010" }], addresses: [{ id: "a2", label: "Home", area: "Dubai Marina", address_text: "Tower [X]" }] },
  { id: "c3", first_name: "Aisha", last_name: "Malik", phones: [{ number: "+971 50 000 1009" }], addresses: [{ id: "a3", label: "Villa", area: "Dubai Hills", address_text: "Villa [X]" }] },
];

// Bookings and blocks added in this browser session (sample mode only, gone on reload).
const added = { appts: [], blocks: [] };
let seq = 0;

export function demoDay(dateStr) {
  const weekday = weekdayOf(dateStr);
  const therapists = THERAPISTS.map(([id, name, off]) => ({
    id, name, off: off.includes(weekday), restUntil: restUntilHour(LAST_END_YESTERDAY[id]),
  }));
  const offIds = new Set(therapists.filter((t) => t.off).map((t) => t.id));
  const appts = SAMPLE.filter((s) => !offIds.has(s[0])).map((s, i) => {
    const [tid, h, mins, client, service, area, status, labels, extra = {}] = s;
    const start = atHour(dateStr, h);
    const due = extra.dueDate ? new Date(Date.now() + extra.dueDate * 86400000).toISOString().slice(0, 10) : null;
    return {
      id: `demo-${i}`, therapistId: tid, start, end: new Date(start.getTime() + mins * 60000),
      service, client, status, labels, area, couple: !!extra.couple, setup: 15, leave: 15,
      address: "Address and pin from the client", mapsUrl: "", outsideDubai: labels.includes("outside_dubai"),
      doNotUpsell: !!extra.doNotUpsell, dueDate: due, notes: "", reference: `EM-${1000 + i}`,
      price: PRICES[service] ?? null, phone: `+971 50 000 ${String(1000 + i).slice(-4)}`, isNew: [2, 6, 9].includes(i),
    };
  });
  const dayStart = atHour(dateStr, 0), dayEnd = atHour(dateStr, 24);
  const inDay = (x) => x.start < dayEnd && x.end > dayStart;
  const sampleBlocks = offIds.has("t4") ? [] : [{ id: "b-sample", therapistId: "t4", start: atHour(dateStr, 15), end: atHour(dateStr, 17.5), kind: "event", note: "Sound healing event" }];
  return {
    therapists,
    appts: [...appts, ...added.appts.filter(inDay)],
    blocks: [...sampleBlocks, ...added.blocks.filter(inDay)],
  };
}

export const demoServices = () => SERVICES;

export function demoSearchClients(q) {
  const s = q.toLowerCase();
  return CLIENTS.filter((c) => `${c.first_name} ${c.last_name}`.toLowerCase().includes(s));
}

export function demoCreateBooking({ clientId, newClient, newAddress, items, labels }) {
  const c = CLIENTS.find((x) => x.id === clientId);
  const name = c ? `${c.first_name} ${c.last_name[0]}.` : `${newClient.firstName}${newClient.lastName ? " " + newClient.lastName[0] + "." : ""}`;
  const ref = `EM-${2000 + ++seq}`;
  for (const i of items) {
    const svc = SERVICES.find((s) => s.id === i.serviceId);
    added.appts.push({
      id: `new-${seq}-${i.therapistId}`, therapistId: i.therapistId, start: i.start, end: i.end,
      service: svc ? `${svc.name.replace(" Massage", "")} ${svc.duration_min}` : "Treatment", client: name,
      status: "booked_unpaid", labels, area: c?.addresses[0]?.area || newAddress?.area || "", couple: items.length > 1,
      setup: 15, leave: 15, address: c?.addresses[0]?.address_text || newAddress?.text || "", mapsUrl: "",
      outsideDubai: labels.includes("outside_dubai"), doNotUpsell: false, dueDate: null, notes: "", reference: ref,
      price: svc?.price_aed ?? null, phone: c?.phones[0]?.number || newClient?.phone || "", isNew: !c,
    });
  }
}

export function demoCreateBlock({ therapistIds, start, end, kind, note }) {
  for (const id of therapistIds) added.blocks.push({ id: `blk-${++seq}`, therapistId: id, start, end, kind, note });
}
