"use client";

import Nav from "../nav";
import { AuthGate } from "../auth";
import { dubaiToday, shiftDate, weekStart, monthStart, addMonths, TZ } from "../../lib/time";

export const aed = (n) => `AED ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";

export function Frame({ title, intro, actions, children }) {
  return (
    <AuthGate>
      <Nav />
      <main style={{ padding: "24px 28px 48px", maxWidth: 1240, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h1 style={{ margin: 0, fontSize: 28 }}>{title}</h1>
            {intro && <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 14 }}>{intro}</p>}
          </div>
          {actions}
        </div>
        {children}
      </main>
    </AuthGate>
  );
}

export function presets() {
  const t = dubaiToday();
  return [
    ["today", "Today", t, t],
    ["yesterday", "Yesterday", shiftDate(t, -1), shiftDate(t, -1)],
    ["week", "This week", weekStart(t), shiftDate(weekStart(t), 6)],
    ["month", "Month to date", monthStart(t), t],
    ["lastmonth", "Last month", addMonths(monthStart(t), -1), shiftDate(monthStart(t), -1)],
  ];
}

export function RangePicker({ value, onChange }) {
  const list = presets();
  const key = list.find(([, , f, to]) => f === value.from && to === value.to)?.[0] || "custom";
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      <select className="pill" value={key} onChange={(e) => { const p = list.find(([k]) => k === e.target.value); if (p) onChange({ from: p[2], to: p[3] }); }} aria-label="Period">
        {list.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        <option value="custom">Custom</option>
      </select>
      <input className="pill" type="date" value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} aria-label="From" />
      <input className="pill" type="date" value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} aria-label="To" />
    </span>
  );
}

export function Search({ value, onChange, placeholder }) {
  return <input className="pill" style={{ minWidth: 240 }} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />;
}

export const STATUS_CHIP = {
  booked_unpaid: ["Booked", "#fff3de", "#6e4300"], confirmed: ["Confirmed", "#e6eef7", "#24476b"], arrived: ["Arrived", "#e6eef7", "#24476b"],
  finished: ["Finished", "#e9f3ec", "#235a38"], checked_out: ["Completed", "#e9f3ec", "#235a38"], cancelled: ["Cancelled", "#f2efee", "#7a7173"],
  no_show: ["No-show", "#fbe4e4", "#8a1f1f"], forfeited: ["Forfeited", "#fbe4e4", "#8a1f1f"],
  paid: ["Completed", "#e9f3ec", "#235a38"], open: ["Draft", "#fff3de", "#6e4300"], credited: ["Refunded", "#f2efee", "#7a7173"],
};
export function Chip({ k }) {
  const [l, bg, fg] = STATUS_CHIP[k] || [k, "#eee", "#333"];
  return <span className="chip" style={{ background: bg, color: fg }}>{l}</span>;
}
