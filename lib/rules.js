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
