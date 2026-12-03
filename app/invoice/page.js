"use client";

import { useEffect, useState } from "react";
import { loadSale, METHODS } from "../../lib/sales";
import { TZ } from "../../lib/time";
import { AuthGate } from "../auth";

const aed = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const cell = { padding: "8px 6px", borderBottom: "1px solid #eee" };

function Invoice() {
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) { setError("No invoice chosen."); return; }
    loadSale(id).then((d) => (d ? setDoc(d) : setError("Invoice not found."))).catch((e) => setError(e.message));
  }, []);
  if (error) return <p style={{ padding: 24, color: "#a33" }}>{error}</p>;
  if (!doc) return <p style={{ padding: 24, color: "var(--muted)" }}>Loading...</p>;

  const { sale: s, client, settings, original } = doc;
  const credit = s.kind === "credit_note";
  const taxable = (s.lines || []).filter((l) => l.kind !== "tip");
  const tips = (s.lines || []).filter((l) => l.kind === "tip");
  const total = Number(s.total_aed);
  const vat = Number(s.vat_aed);

  return (
    <div style={{ background: "#fff", minHeight: "100vh", color: "#1d1719" }}>
      <div className="no-print" style={{ display: "flex", gap: 8, padding: 12, justifyContent: "flex-end", borderBottom: "1px solid #eee" }}>
        <button className="pill" onClick={() => window.history.back()}>Back</button>
        <button className="pill pill-accent" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <main style={{ maxWidth: 760, margin: "0 auto", padding: "32px 24px", display: "flex", flexDirection: "column", gap: 20, fontSize: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontFamily: "\"Cormorant Garamond\", serif", fontSize: 26, letterSpacing: 1 }}>{settings.trading_name || "Empress Balinese Massage"}</div>
            <div>{settings.legal_name || "Derko Empire FZC"}</div>
            {settings.address && <div style={{ whiteSpace: "pre-line" }}>{settings.address}</div>}
            {settings.email && <div>{settings.email}</div>}
            <div>TRN: {settings.trn || <span style={{ color: "#a33" }}>not set yet</span>}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{credit ? "Tax Credit Note" : "Tax Invoice"}</div>
            <div>No. {s.number || "draft"}</div>
            <div>Date: {day(s.paid_at || s.created_at)}</div>
            {credit && original && <div>For invoice {original.number}</div>}
          </div>
        </div>

        <div><b>Billed to:</b> {client.name || "Client"}</div>

        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ textAlign: "left", fontSize: 12, color: "#666" }}>
              <th style={cell}>Description</th><th style={{ ...cell, textAlign: "right" }}>Amount AED (incl. VAT)</th>
            </tr>
          </thead>
          <tbody>
            {taxable.sort((a, b) => a.position - b.position).map((l) => (
              <tr key={l.id}><td style={cell}>{l.description}</td><td style={{ ...cell, textAlign: "right" }}>{aed(l.amount_aed)}</td></tr>
            ))}
          </tbody>
        </table>

        <div style={{ marginLeft: "auto", width: "100%", maxWidth: 320, display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Total excl. VAT</span><span>{aed(total - vat)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>VAT 5%</span><span>{aed(vat)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 16, borderTop: "1px solid #ddd", paddingTop: 4 }}><span>Total incl. VAT</span><span>AED {aed(total)}</span></div>
          {tips.map((l) => <div key={l.id} style={{ display: "flex", justifyContent: "space-between", color: "#555" }}><span>{l.description} (no VAT)</span><span>{aed(l.amount_aed)}</span></div>)}
        </div>

        {(s.payments || []).length > 0 && (
          <div>
            <b>{credit ? "Reversed payments" : "Payments"}</b>
            {s.payments.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{METHODS[p.method] || p.method}{p.reference ? ` (${p.reference})` : ""}, {day(p.received_at)}</span><span>{aed(p.amount_aed)}</span>
              </div>
            ))}
          </div>
        )}
        {s.notes && <div><b>Note:</b> {s.notes}</div>}
        {settings.invoice_footer && <div style={{ color: "#666", fontSize: 12, whiteSpace: "pre-line" }}>{settings.invoice_footer}</div>}
      </main>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>
    </div>
  );
}

export default function InvoicePage() {
  return <AuthGate><Invoice /></AuthGate>;
}
