// What a booking costs. Prices include 5% VAT.
// Order: services -> couple price -> discount (services only) -> evening surcharge and late-start fee (never discounted) -> tips (no VAT).
import { lateStart, EVENING_SURCHARGE_FROM, EVENING_SURCHARGE_AED } from "./rules";

export const VAT_RATE = 0.05;
export const COUPLE_OFF_AED = 25;
const round2 = (n) => Math.round(n * 100) / 100;

// Fixed couple prices (2027 list). Everything else: both single prices minus AED 25.
const FIXED_COUPLES = [
  { test: (a, b) => /^Harmony Transcendence/i.test(a.name) && /^Harmony Transcendence/i.test(b.name), prices: { 60: 1499, 90: 1999 }, label: "Harmony couple" },
  { test: (a, b) => (/^Prenatal or Postnatal Massage$/i.test(a.name) && /^Balinese Massage$/i.test(b.name)) || (/^Prenatal or Postnatal Massage$/i.test(b.name) && /^Balinese Massage$/i.test(a.name)),
    prices: { 60: 750, 90: 950 }, label: "Mum and partner" },
];

// items: [{ name, durationMin, price }] for the people in one booking.
// Returns the adjustment to add to the sum of single prices (negative), and its label.
export function coupleAdjustment(items) {
  if (items.length < 2) return { amount: 0, label: null };
  const sum = items.reduce((s, i) => s + i.price, 0);
  if (items.length === 2 && items[0].durationMin === items[1].durationMin) {
    for (const f of FIXED_COUPLES) {
      const fixed = f.prices[items[0].durationMin];
      if (fixed && f.test(items[0], items[1])) return { amount: round2(fixed - sum), label: `${f.label} price` };
    }
  }
  return { amount: -COUPLE_OFF_AED, label: "Couple price" };
}

// discount: { type: "amount" | "percent", value }
export function priceBooking({ items, startHour, discount = null, surcharge = true, lateFee = true, tips = 0 }) {
  const services = round2(items.reduce((s, i) => s + i.price, 0));
  const couple = coupleAdjustment(items);
  const servicesNet = round2(services + couple.amount);
  let discountAed = 0;
  if (discount && discount.value > 0) {
    discountAed = discount.type === "percent" ? round2(servicesNet * Math.min(discount.value, 100) / 100) : Math.min(round2(discount.value), servicesNet);
  }
  const surchargeAed = surcharge && startHour >= EVENING_SURCHARGE_FROM ? EVENING_SURCHARGE_AED : 0;
  const late = lateStart(startHour);
  const lateFeeAed = lateFee ? late.fee : 0;
  const total = round2(servicesNet - discountAed + surchargeAed + lateFeeAed);
  const vat = round2(total * VAT_RATE / (1 + VAT_RATE));
  const tipsAed = round2(tips || 0);

  // What each person's treatment earned after the couple price and the discount (commission is worked out on this).
  const factor = services ? (servicesNet - discountAed) / services : 0;
  const earned = items.map((i) => round2(i.price * factor));
  const drift = round2(servicesNet - discountAed - earned.reduce((s, x) => s + x, 0));
  if (earned.length) earned[0] = round2(earned[0] + drift);

  return {
    services, couple, servicesNet, discountAed, surchargeAed, lateFeeAed, total, vat, net: round2(total - vat), tipsAed,
    grandTotal: round2(total + tipsAed), earned,
    lateBonus: lateFeeAed ? { therapist: late.therapistBonus, driver: late.driverBonus } : { therapist: 0, driver: 0 },
  };
}
