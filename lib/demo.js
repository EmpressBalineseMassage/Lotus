// Sample day used until LOTUS is connected to the database. Client names are invented.
const THERAPISTS = [
  ["t1", "Ni Made", [2]], ["t2", "Siti", [3]], ["t3", "Ari", [2]], ["t4", "Wina", [3]],
  ["t5", "Yuli", [2]], ["t6", "Putu", [4]], ["t7", "Dewi", [1]], ["t8", "Tini", [4]],
];

const SAMPLE = [
  // therapist, start hour, minutes, client, service, area, status, labels
  ["t1", 11, 90, "Sara K.", "Balinese 90", "Dubai Marina", "checked_out", []],
  ["t1", 15, 90, "Lina M.", "Prenatal 60 + Head & face 30", "JLT", "confirmed", ["package"], { dueDate: 98 }],
  ["t1", 19.5, 60, "Omar & Hana", "Balinese 60 (couple)", "Palm Jumeirah", "booked_unpaid", [], { couple: true }],
  ["t2", 10.5, 60, "Rania A.", "Deep Tissue 60", "Al Barsha", "checked_out", ["gift_card"]],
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

// 2027 prices for the sample services (AED, incl. VAT). Couple rows show the couple total.
const PRICES = {
  "Balinese 90": 525, "Prenatal 60 + Head & face 30": 575, "Balinese 60 (couple)": 775,
  "Deep Tissue 60": 475, "Postnatal 60": 425, "Hot Stone 90": 650, "Balinese 120": 650,
  "Prenatal 60": 425, "Foot Massage 60": 400, "Balinese 60": 400,
};

export function demoDay(dateStr) {
  const weekday = new Date(`${dateStr}T12:00:00+04:00`).getUTCDay();
  const therapists = THERAPISTS.map(([id, name, off]) => ({ id, name, off: off.includes(weekday) }));
  const offIds = new Set(therapists.filter((t) => t.off).map((t) => t.id));
  const appts = SAMPLE.filter((s) => !offIds.has(s[0])).map((s, i) => {
    const [tid, h, mins, client, service, area, status, labels, extra = {}] = s;
    const start = new Date(`${dateStr}T00:00:00+04:00`);
    start.setTime(start.getTime() + h * 3600000);
    const due = extra.dueDate ? new Date(Date.now() + extra.dueDate * 86400000).toISOString().slice(0, 10) : null;
    return {
      id: `demo-${i}`, therapistId: tid, start, end: new Date(start.getTime() + mins * 60000),
      service, client, status, labels, area, couple: !!extra.couple, setup: 15, leave: 15,
      address: "Address and pin from the client", mapsUrl: "", outsideDubai: labels.includes("outside_dubai"),
      doNotUpsell: !!extra.doNotUpsell, dueDate: due, notes: "", reference: `EM-${1000 + i}`,
      price: PRICES[service] ?? null,
      phone: `+971 50 000 ${String(1000 + i).slice(-4)}`,
      isNew: [2, 6, 9].includes(i),
    };
  });
  return { therapists, appts };
}
