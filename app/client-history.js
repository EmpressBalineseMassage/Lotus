"use client";

// Client card for booking and selling: last appointment, then everything booked before as cards you scroll
// sideways. Tapping a card picks the same treatment again (like Fresha's "Recently booked").
import { useEffect, useRef, useState } from "react";
import { clientHistory } from "../lib/clients";
import { TZ } from "../lib/time";

const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const time = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

export default function ClientHistory({ clientId, onPick, showPackages = false }) {
  const [h, setH] = useState(null);
  const strip = useRef(null);
  useEffect(() => { setH(null); clientHistory(clientId).then(setH).catch(() => setH({ visits: [], packages: [] })); }, [clientId]);
  if (!h) return <div style={{ fontSize: 13, color: "var(--muted)" }}>Loading history...</div>;
  const last = h.visits[0];
  const scroll = (dir) => strip.current?.scrollBy({ left: dir * 260, behavior: "smooth" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {(h.rewards || []).map((r) => (
        <div key={r.id} style={{ fontSize: 13, padding: "8px 12px", borderRadius: 10, background: "#e9f3ec", color: "#1f5b36", fontWeight: 600 }}>Reward to give: {r.description}</div>
      ))}
      <div style={{ fontSize: 13 }}>
        {last ? <>Last appointment: <b>{day(last.start)}, {time(last.start)}</b>{last.therapist ? ` with ${last.therapist}` : ""} · {h.visits.length} visit{h.visits.length === 1 ? "" : "s"} on file</> : <span style={{ color: "var(--muted)" }}>No earlier appointments.</span>}
      </div>
      {h.visits.length > 0 && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <b style={{ flex: 1, fontSize: 14 }}>Recently booked</b>
            <button type="button" className="pill" style={{ width: 34, padding: 0 }} onClick={() => scroll(-1)} aria-label="Earlier cards">&#8249;</button>
            <button type="button" className="pill" style={{ width: 34, padding: 0 }} onClick={() => scroll(1)} aria-label="More cards">&#8250;</button>
          </div>
          <div ref={strip} style={{ display: "flex", gap: 10, overflowX: "auto", scrollSnapType: "x mandatory", paddingBottom: 4 }}>
            {h.visits.slice(0, 15).map((v) => {
              const pickable = onPick && v.services.some((s) => s.active && s.id);
              return (
                <button type="button" key={v.id} disabled={!pickable} onClick={() => pickable && onPick(v)}
                  title={pickable ? "Book the same treatment again" : ""}
                  style={{ flex: "0 0 230px", scrollSnapAlign: "start", textAlign: "left", padding: 12, borderRadius: 12, border: "1px solid var(--line)", background: "#fff", cursor: pickable ? "pointer" : "default", font: "inherit", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 4 }}>
                  <b style={{ fontSize: 14 }}>{v.services.map((s) => s.name).join(" + ") || "Treatment"}</b>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{day(v.start)}{v.therapist ? ` · ${v.therapist}` : ""}</span>
                  {v.fees.length > 0 && <span style={{ fontSize: 12, color: "#8a4b00" }}>{v.fees.join(", ")}</span>}
                  <span style={{ fontSize: 13, fontWeight: 600 }}>AED {Math.round(v.total).toLocaleString("en-US")}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {showPackages && (
        <div style={{ fontSize: 13 }}>
          <b>Packages before:</b> {h.packages.length ? h.packages.map((p) => `${p.name} (${p.status}, ${day(p.starts_on)})`).join(" · ") : "none"}
        </div>
      )}
    </div>
  );
}
