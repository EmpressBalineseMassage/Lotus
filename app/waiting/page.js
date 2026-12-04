"use client";

// How long therapists waited for their pick-up, from "ready" until the driver tapped "Picked up".
import { useEffect, useState } from "react";
import { Frame, RangePicker, presets } from "../sales/ui";
import { waitingTimes } from "../../lib/team";

export default function Waiting() {
  const m = presets()[3];
  const [range, setRange] = useState({ from: m[2], to: m[3] });
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setRows(null); waitingTimes(range.from, range.to).then(setRows).catch((e) => setError(e.message)); }, [range]);
  return (
    <Frame title="Waiting times" intro="From the moment a therapist was ready until her driver tapped Picked up. Starts with the pick-up buttons (4 December 2026).">
      <RangePicker value={range} onChange={setRange} />
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Therapist</th><th className="num">Pick-ups</th><th className="num">Average wait</th><th className="num">Longest wait</th><th className="num">Over 20 min</th><th className="num">Over 30 min</th></tr></thead>
        <tbody>
          {!rows && <tr><td colSpan={6} style={{ color: "var(--muted)" }}>Loading...</td></tr>}
          {rows?.length === 0 && <tr><td colSpan={6} style={{ color: "var(--muted)" }}>No pick-ups with a ready time in this period yet.</td></tr>}
          {rows?.map((r) => (
            <tr key={r.therapist}><td>{r.therapist}</td><td className="num">{r.pickups}</td><td className="num">{r.avg_min} min</td><td className="num">{r.max_min} min</td><td className="num">{r.over_20}</td><td className="num">{r.over_30}</td></tr>
          ))}
        </tbody>
      </table></div>
    </Frame>
  );
}
