// Dubai has no daylight saving, so a fixed +04:00 offset is exact.
export const TZ = "Asia/Dubai";

export const dubaiToday = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

// A Date for a Dubai calendar day plus a number of hours (e.g. 19.5 = 19:30).
export function atHour(dateStr, hours) {
  const d = new Date(`${dateStr}T00:00:00+04:00`);
  return new Date(d.getTime() + hours * 3600000);
}

export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00+04:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Hours since midnight of dateStr in Dubai (can be negative or above 24).
export const hoursFrom = (dateStr, date) => (date - new Date(`${dateStr}T00:00:00+04:00`)) / 3600000;

export const fmt = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

export const fmtHour = (h) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

// Dubai weekday, 0 = Sunday.
export const weekdayOf = (dateStr) => new Date(`${dateStr}T12:00:00+04:00`).getUTCDay();
