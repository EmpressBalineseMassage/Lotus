"use client";

import { useEffect, useState } from "react";
import { Frame, aed } from "./ui";
import { useCan } from "../auth";
import { dailySummary, LINE_KIND, METHOD } from "../../lib/salesviews";
import { dubaiToday, shiftDate, TZ } from "../../lib/time";

export default function DailySales() {
  const can = useCan();
  const [date, setDate] = useState(dubaiToday());
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setData(null); setError(null); dailySummary(date).then(setData).catch((e) => setError(e.message)); }, [date]);
  const pretty = new Date(`${date}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: TZ });
  const kinds = Object.keys(LINE_KIND);
  const methods = Object.keys(METHOD);
  const lineTotal = data ? Object.values(data.lines).reduce((s, l) => s + l.total, 0) : 0;
  const payTotal = data ? Object.values(data.payments).reduce((s, p) => s + p.collected - p.refunded, 0) : 0;
  if (!can("sales.see_totals")) return <Frame title="Daily sales"><p style={{ color: "var(--muted)" }}>Daily totals are for the owners. You can see every single sale under Sales and Payments.</p></Frame>;
  return (
    <Frame title="Daily sales" intro="The transactions and cash movement of one day.">
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="pill" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day">&#8249;</button>
        <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
        <input type="date" className="pill" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Day" />
        <button className="pill" onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day">&#8250;</button>
        <strong>{pretty}</strong>
      </div>
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <section style={{ flex: "1 1 420px" }}>
          <h2 style={{ fontSize: 18 }}>Transaction summary</h2>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Item type</th><th className="num">Sales qty</th><th className="num">Refund qty</th><th className="num">Gross total</th></tr></thead>
            <tbody>
              {kinds.map((k) => { const l = data?.lines[k] || { qty: 0, refunds: 0, total: 0 }; return (
                <tr key={k}><td>{LINE_KIND[k]}</td><td className="num">{l.qty}</td><td className="num">{l.refunds}</td><td className="num">{aed(l.total)}</td></tr>
              ); })}
              <tr><td><b>Total sales</b></td><td /><td /><td className="num"><b>{aed(lineTotal)}</b></td></tr>
            </tbody>
          </table></div>
        </section>
        <section style={{ flex: "1 1 420px" }}>
          <h2 style={{ fontSize: 18 }}>Cash movement summary</h2>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Payment type</th><th className="num">Payments collected</th><th className="num">Refunds paid</th></tr></thead>
            <tbody>
              {methods.map((m) => { const p = data?.payments[m] || { collected: 0, refunded: 0 }; return (
                <tr key={m}><td>{METHOD[m]}</td><td className="num">{aed(p.collected)}</td><td className="num">{aed(p.refunded)}</td></tr>
              ); })}
              <tr><td><b>Payments collected</b></td><td className="num"><b>{aed(payTotal)}</b></td><td /></tr>
            </tbody>
          </table></div>
        </section>
      </div>
      <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>Counts LOTUS checkouts. Bookings imported from Fresha are in Appointments and Reports.</p>
    </Frame>
  );
}
