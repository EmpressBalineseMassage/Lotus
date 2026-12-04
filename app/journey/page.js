"use client";

// Office: the journey of every booking on one day, step by step, as the team taps it on their phones.
import { useCallback, useEffect, useState } from "react";
import Nav from "../nav";
import { AuthGate } from "../auth";
import { journeyDay, JOURNEY } from "../../lib/team";
import { dubaiToday, shiftDate, TZ } from "../../lib/time";

const at = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

function Journey() {
  const [date, setDate] = useState(dubaiToday());
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => journeyDay(date).then(setRows).catch((e) => setError(e.message)), [date]);
  useEffect(() => { setRows(null); load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, [load]);

  const bookings = [];
  for (const r of rows || []) {
    let b = bookings.find((x) => x.id === r.booking_id);
    if (!b) bookings.push(b = { id: r.booking_id, reference: r.reference, client: r.client, therapists: r.therapists, area: r.area, start: r.starts_at, steps: [] });
    b.steps.push(r);
  }

  return (
    <div className="page">
      <header className="page-head">
        <Nav />
        <h1 style={{ margin: 0, fontSize: 22 }}>Journey</h1>
        <button className="pill" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day">&#8249;</button>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="pill" />
        <button className="pill" onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day">&#8250;</button>
        <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
      </header>
      <main style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10, maxWidth: 1100 }}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Every step the team taps on their phones, with the time. Updates every 30 seconds.</p>
        {error && <div style={{ color: "#a33" }}>{error}</div>}
        {!rows && !error && <p style={{ color: "var(--muted)" }}>Loading...</p>}
        {rows && !bookings.length && <p style={{ color: "var(--muted)" }}>No steps recorded for this day yet. Steps are recorded from 4 December 2026 on.</p>}
        {bookings.map((b) => (
          <article key={b.id} style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "baseline" }}>
              <strong>{b.start ? at(b.start) : ""} {b.client}</strong>
              <span style={{ color: "var(--ink-2)", fontSize: 13 }}>{b.therapists}{b.area ? ` · ${b.area}` : ""}</span>
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)" }}>{b.reference}</span>
            </div>
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {b.steps.map((s, i) => {
                const [label, color] = JOURNEY[s.kind] || [s.kind, "#6b6265"];
                return (
                  <li key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {i > 0 && <span aria-hidden="true" style={{ color: "var(--line-2)" }}>→</span>}
                    <span title={s.by_name ? `by ${s.by_name}` : ""} style={{ fontSize: 13, padding: "4px 10px", borderRadius: 12, border: `1px solid ${color}33`, background: `${color}12`, color }}>
                      <b>{at(s.at)}</b> {label}{s.detail ? `: ${s.detail}` : ""}{s.by_name ? ` (${s.by_name})` : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          </article>
        ))}
      </main>
    </div>
  );
}

export default function JourneyPage() {
  return <AuthGate><Journey /></AuthGate>;
}
