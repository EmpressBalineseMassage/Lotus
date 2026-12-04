"use client";

import { useEffect, useState } from "react";
import { Frame, RangePicker, Search, Chip, aed, when, presets } from "../ui";
import { appointmentsList } from "../../../lib/salesviews";

export default function Appointments() {
  const m = presets()[3];
  const [range, setRange] = useState({ from: m[2], to: m[3] });
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setRows(null); setError(null);
    const t = setTimeout(() => appointmentsList(range.from, range.to, q).then(setRows).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [range, q]);
  return (
    <Frame title="Appointments" intro="View, filter and look up the appointments booked by your clients.">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Search value={q} onChange={setQ} placeholder="Search by reference or client" />
        <RangePicker value={range} onChange={setRange} />
        {rows && <span style={{ alignSelf: "center", fontSize: 13, color: "var(--muted)" }}>{rows.length}{rows.length === 500 ? "+" : ""} appointments</span>}
      </div>
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Ref #</th><th>Client</th><th>Service</th><th>Team member</th><th>Created by</th><th>Created</th><th>Scheduled</th><th className="num">Duration</th><th className="num">Price</th><th>Status</th></tr></thead>
        <tbody>
          {!rows && <tr><td colSpan={10} style={{ color: "var(--muted)" }}>Loading...</td></tr>}
          {rows?.map((r) => (
            <tr key={r.id}>
              <td><a href={`/calendar?booking=${r.bookingId}`}>{r.ref}</a></td><td>{r.client}</td><td>{r.service}</td><td>{r.therapist}</td>
              <td>{r.createdBy}</td><td style={{ whiteSpace: "nowrap" }}>{when(r.createdAt)}</td><td style={{ whiteSpace: "nowrap" }}>{when(r.start)}</td>
              <td className="num">{Math.floor(r.minutes / 60) ? `${Math.floor(r.minutes / 60)}h ` : ""}{r.minutes % 60 ? `${r.minutes % 60}min` : ""}</td>
              <td className="num">{r.price != null ? aed(r.price) : ""}</td><td><Chip k={r.status} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </Frame>
  );
}
