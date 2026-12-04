"use client";

import { useEffect, useState } from "react";
import { Frame, RangePicker, Search, Chip, aed, when, presets } from "../ui";
import { salesList } from "../../../lib/salesviews";

export default function Sales() {
  const m = presets()[3];
  const [range, setRange] = useState({ from: m[2], to: m[3] });
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("sales");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setRows(null); setError(null); salesList(range.from, range.to, q).then(setRows).catch((e) => setError(e.message)); }, [range, q]);
  const shown = rows?.filter((r) => (tab === "drafts" ? r.status === "open" : r.status !== "open"));
  return (
    <Frame title="Sales" intro="The history of your sales: invoices, credit notes and open checkouts.">
      <div style={{ display: "flex", gap: 6 }}>
        {[["sales", "Sales"], ["drafts", "Drafts"]].map(([k, l]) => <button key={k} className={`pill${tab === k ? " pill-dark" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Search value={q} onChange={setQ} placeholder="Search by sale number or client" />
        <RangePicker value={range} onChange={setRange} />
      </div>
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Sale #</th><th>Client</th><th>Status</th><th>Sale date</th><th className="num">Tips</th><th className="num">Gross total</th></tr></thead>
        <tbody>
          {!rows && <tr><td colSpan={6} style={{ color: "var(--muted)" }}>Loading...</td></tr>}
          {shown?.length === 0 && <tr><td colSpan={6} style={{ color: "var(--muted)" }}>No sales in this period.</td></tr>}
          {shown?.map((r) => (
            <tr key={r.id}>
              <td>{r.number ? <a href={`/invoice?id=${r.id}`}>{r.number}</a> : "Draft"}</td><td>{r.client}</td>
              <td><Chip k={r.kind === "credit_note" ? "credited" : r.status} /></td><td style={{ whiteSpace: "nowrap" }}>{when(r.paid_at || r.created_at)}</td>
              <td className="num">{aed(r.tips_aed)}</td><td className="num">{aed(r.total_aed)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </Frame>
  );
}
