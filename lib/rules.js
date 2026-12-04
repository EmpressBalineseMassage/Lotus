// Business rules shared by the calendar and, later, the slot finder and Kyra.

export const DAY_START = 10; // first booking 10:00

// 12-hour rest: only when a therapist's last booking ends at 22:30 or later, she can't be booked
// until 12 hours after it ends (booking time only, not the drive home), rounded up to the half hour.
// Earlier finishes give no morning block. Returns the hour on the next day, or null.
export const REST_FROM_END = 22.5;
export function restUntilHour(lastEndHoursPrevDay) {
  if (lastEndHoursPrevDay == null || lastEndHoursPrevDay < REST_FROM_END) return null;
  const restEnd = lastEndHoursPrevDay + 12 - 24;      // hours on the next day
  const rounded = Math.ceil(restEnd * 2 - 1e-9) / 2;  // next half hour
  return rounded > DAY_START ? rounded : null;
}

// Late-start fee and bonuses (approved 3 Dec 2026). Driver bonus only when an Empress driver takes the ride.
export function lateStart(startHour) {
  if (startHour >= 23) return { fee: 500, therapistBonus: 200, driverBonus: 150 };
  if (startHour >= 22.5) return { fee: 250, therapistBonus: 100, driverBonus: 75 };
  return { fee: 0, therapistBonus: 0, driverBonus: 0 };
}

export const EVENING_SURCHARGE_FROM = 17;
export const EVENING_SURCHARGE_AED = 50;

// Workload (Amna, 4 Dec 2026): 1 hour between two clients (travel, toilet, breathing), and after 3 massages
// in a row a 2-hour break. A good day is 5 or 6 massages; more is flagged.
export const TRAVEL_GAP_MIN = 60;
export const STREAK_MAX = 3;
export const LONG_BREAK_MIN = 120;
export const DAY_MAX = 6;

// appts: one therapist's live bookings that day ({ start, end, bookingId, client }). Returns warnings for a new slot.
export function workloadWarnings(appts, name, start, end, bookingId = null) {
  const others = appts.filter((a) => a.bookingId !== bookingId);
  // collapse items of the same booking into one visit
  const visits = Object.values(others.reduce((m, a) => {
    const v = m[a.bookingId] || (m[a.bookingId] = { start: a.start, end: a.end, client: a.client });
    if (a.start < v.start) v.start = a.start;
    if (a.end > v.end) v.end = a.end;
    return m;
  }, {}));
  const all = [...visits, { start, end, client: "this booking", me: true }].sort((x, y) => x.start - y.start);
  const out = [];
  const i = all.findIndex((v) => v.me);
  const before = all[i - 1], after = all[i + 1];
  if (before && (start - before.end) / 60000 < TRAVEL_GAP_MIN) out.push(`${name} finishes ${before.client} only ${Math.max(0, Math.round((start - before.end) / 60000))} min before: keep 1 hour for travel and a break`);
  if (after && (after.start - end) / 60000 < TRAVEL_GAP_MIN) out.push(`${name} starts ${after.client} only ${Math.max(0, Math.round((after.start - end) / 60000))} min after: keep 1 hour for travel and a break`);
  // streak: visits linked by gaps shorter than the long break
  let streak = 1;
  for (let k = i - 1; k >= 0 && (all[k + 1].start - all[k].end) / 60000 < LONG_BREAK_MIN; k--) streak++;
  for (let k = i + 1; k < all.length && (all[k].start - all[k - 1].end) / 60000 < LONG_BREAK_MIN; k++) streak++;
  if (streak > STREAK_MAX) out.push(`${name} would do ${streak} massages in a row: after ${STREAK_MAX} she needs a 2-hour break`);
  if (all.length > DAY_MAX) out.push(`${name} would have ${all.length} massages this day (a good day is 5 or 6)`);
  return out;
}

// For the calendar: flags per visit (NO TRAVEL TIME, BREAK NEEDED).
export function workloadFlags(appts) {
  const visits = Object.values(appts.reduce((m, a) => {
    const v = m[a.bookingId] || (m[a.bookingId] = { id: a.bookingId, start: a.start, end: a.end, client: a.client });
    if (a.start < v.start) v.start = a.start;
    if (a.end > v.end) v.end = a.end;
    return m;
  }, {})).sort((x, y) => x.start - y.start);
  const flags = {};
  let streak = 0;
  visits.forEach((v, k) => {
    const prev = visits[k - 1];
    const gap = prev ? (v.start - prev.end) / 60000 : Infinity;
    streak = gap < LONG_BREAK_MIN ? streak + 1 : 1;
    flags[v.id] = { noTravel: gap < TRAVEL_GAP_MIN ? Math.max(0, Math.round(gap)) : null, after: prev?.client, needBreak: streak > STREAK_MAX };
  });
  return flags;
}
