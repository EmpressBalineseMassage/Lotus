"use client";

import { useEffect, useState } from "react";
import { Frame, RangePicker, aed, when, presets } from "../ui";
import { paymentsList, METHOD } from "../../../lib/salesviews";
import { useCan } from "../../auth";

export default function Payments() {
  const m = presets()[3];
  const [range, setRange] = useState({ from: m[2], to: m[3] });
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setRows(null); setError(null); paymentsList(range.from, range.to).then(setRows).catch((e) => setError(e.message)); }, [range]);
  const can = useCan();
  const total = rows ? rows.reduce((s, r) => s + Number(r.amount_aed), 0) : 0;
  return (
    <Frame title="Payments" intro="Every payment and refund recorded at checkout.">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <RangePicker value={range} onChange={setRange} />
        {rows && can("sales.see_totals") && <b style={{ marginLeft: "auto" }}>Total {aed(total)}</b>}
      </div>
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Date</th><th>Sale #</th><th>Client</th><th>Method</th><th>Reference</th><th>Recorded by</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {!rows && <tr><td colSpan={7} style={{ color: "var(--muted)" }}>Loading...</td></tr>}
          {rows?.length === 0 && <tr><td colSpan={7} style={{ color: "var(--muted)" }}>No payments in this period.</td></tr>}
          {rows?.map((r) => (
            <tr key={r.id}>
              <td style={{ whiteSpace: "nowrap" }}>{when(r.received_at)}</td><td>{r.number ? <a href={`/invoice?id=${r.saleId}`}>{r.number}</a> : ""}</td>
              <td>{r.client}</td><td>{METHOD[r.method] || r.method}</td><td>{r.reference}</td><td>{r.by}</td>
              <td className="num" style={{ color: Number(r.amount_aed) < 0 ? "#a33" : undefined }}>{aed(r.amount_aed)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </Frame>
  );
}
