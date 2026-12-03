// Business rules shared by the calendar and, later, the slot finder and Kyra.

export const DAY_START = 10; // first booking 10:00

// 12-hour rest: a therapist can't be booked until 12 hours after her last booking ends
// (booking time only, not the drive home), rounded up to the next half hour.
// Returns the hour on the next day until which she is resting, or null if it falls at or before opening time.
export function restUntilHour(lastEndHoursPrevDay) {
  if (lastEndHoursPrevDay == null) return null;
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
