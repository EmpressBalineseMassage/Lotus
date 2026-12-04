"use client";

import { useEffect, useState } from "react";
import { Frame, aed } from "../sales/ui";
import { serviceMenu } from "../../lib/salesviews";

const dur = (m) => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h` : ""}${m % 60 ? ` ${m % 60}min` : ""}`.trim();

export default function ServiceMenu() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => { serviceMenu().then(setRows).catch((e) => setError(e.message)); }, []);
  const live = (rows || []).filter((r) => r.active);
  const cats = [...new Set(live.map((r) => r.category || "Other"))];
  const shown = live.filter((r) => (cat === "all" || (r.category || "Other") === cat) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  const groups = {};
  for (const r of shown) { const c = r.category || "Other"; (groups[c] ??= {}); (groups[c][r.name] ??= []).push(r); }
  return (
    <Frame title="Service menu" intro="Your services, prices and durations, grouped by category. Prices include VAT. Owners change them in Settings.">
      <input className="pill" style={{ maxWidth: 320 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search service name" aria-label="Search service name" />
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <nav aria-label="Categories" style={{ flex: "0 0 240px", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 10, display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ padding: "6px 10px" }}>Categories</b>
          {[["all", "All categories", live.length], ...cats.map((c) => [c, c, live.filter((r) => (r.category || "Other") === c).length])].map(([k, l, n]) => (
            <button key={k} onClick={() => setCat(k)} className="sub-item" style={{ border: 0, textAlign: "left", display: "flex", background: cat === k ? "var(--accent-soft)" : "transparent", fontWeight: cat === k ? 600 : 400 }}>
              <span style={{ flex: 1 }}>{l}</span><span style={{ color: "var(--muted)" }}>{n}</span>
            </button>
          ))}
        </nav>
        <div style={{ flex: "1 1 480px", display: "flex", flexDirection: "column", gap: 18 }}>
          {!rows && <p style={{ color: "var(--muted)" }}>Loading...</p>}
          {Object.entries(groups).map(([c, svcs]) => (
            <section key={c} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>{c}</h2>
              {Object.entries(svcs).map(([n, vs]) => (
                <article key={n} style={{ background: "var(--card)", border: "1px solid var(--line)", borderLeft: "4px solid #c9b6f0", borderRadius: 12, padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", gap: 10 }}><b style={{ flex: 1 }}>{n}</b>{vs.length === 1 && <b>{aed(vs[0].price_aed)}</b>}</div>
                  {vs.length === 1 ? <span style={{ fontSize: 13, color: "var(--muted)" }}>{dur(vs[0].duration_min)}</span> : vs.map((v) => (
                    <div key={v.id} style={{ display: "flex", fontSize: 13, color: "var(--ink-2)" }}><span style={{ flex: 1 }}>{dur(v.duration_min)}</span><span>{aed(v.price_aed)}</span></div>
                  ))}
                </article>
              ))}
            </section>
          ))}
        </div>
      </div>
    </Frame>
  );
}
