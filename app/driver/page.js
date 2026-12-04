"use client";

import { useCallback, useEffect, useState } from "react";
import { loadDriverDay, markRideDone, mapsLinks, driverEta } from "../../lib/team";
import { AuthGate, OFFICE } from "../auth";
import { PhoneShell, timeOf, card, bigButton } from "../team-ui";

function Rides({ date, staffId, t }) {
  const [rides, setRides] = useState(null);
  const [error, setError] = useState(null);
  const [arming, setArming] = useState(null); // first tap arms the button, second tap saves

  const load = useCallback(() => {
    setError(null);
    return loadDriverDay(date, staffId).then((rows) => {
      // buzz when a therapist has just said she is ready
      setRides((prev) => {
        const before = new Set((prev || []).filter((x) => x.ready_at).map((x) => x.ride_id + x.ready_at));
        if (prev && rows.some((x) => x.ready_at && !x.done_at && !before.has(x.ride_id + x.ready_at))) {
          try { navigator.vibrate?.([300, 150, 300]); } catch { /* not supported */ }
          try { const a = new AudioContext(); const o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + 0.4); } catch { /* no sound */ }
        }
        return rows;
      });
    }).catch((e) => setError(e.message));
  }, [date, staffId]);
  useEffect(() => { setRides(null); load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  async function done(r) {
    if (arming !== r.ride_id) { setArming(r.ride_id); return; }
    setArming(null);
    try { await markRideDone(r.ride_id); load(); } catch { setError(t.couldNot); }
  }

  if (error) return <div style={{ ...card, color: "#8a1f1f", background: "#fbe4e4" }}>{error}</div>;
  if (!rides) return <p style={{ color: "var(--muted)" }}>{t.loading}</p>;
  if (!rides.length) return <p style={{ color: "var(--muted)", textAlign: "center", padding: 24 }}>{t.noRides}</p>;

  return rides.map((r) => {
    const links = mapsLinks(r);
    const drop = r.kind === "dropoff";
    const isDone = !!r.done_at;
    return (
      <article key={r.ride_id} style={{ ...card, opacity: isDone ? 0.6 : 1, borderInlineStart: `6px solid ${drop ? "#7d5260" : "#24476b"}` }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <strong style={{ fontSize: 26 }} dir="ltr">{timeOf(r.planned_at)}</strong>
          <span style={{ fontSize: 15, fontWeight: 700, color: drop ? "#7d5260" : "#24476b" }}>{drop ? t.dropoff : t.pickup}</span>
          {r.outside_dubai && <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 10, background: "#efe6f8", color: "#4b2f6b" }}>{t.outside}</span>}
        </div>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{r.area || "-"}</div>
        {r.address_text && <div style={{ fontSize: 14, color: "var(--ink-2)" }} dir="auto">{r.address_text}</div>}
        <div style={{ fontSize: 14 }}><b>{t.therapists}:</b> <span dir="auto">{r.therapists || "-"}</span></div>
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>
          {t.booking} <span dir="ltr">{timeOf(r.starts_at)}</span> {t.to} <span dir="ltr">{timeOf(r.ends_at)}</span>{r.vehicle ? ` · ${t.car}: ${r.vehicle}` : ""}
        </div>
        {!drop && r.ready_at && !isDone && (
          <div style={{ fontSize: 17, fontWeight: 700, padding: "10px 12px", borderRadius: 10, background: "#e8f3ec", color: "#1f5b36" }}>
            {t.readyAt} <span dir="ltr">{timeOf(r.ready_at)}</span>
          </div>
        )}
        {!drop && r.ready_at && !isDone && (
          r.driver_eta_at ? (
            <div style={{ fontSize: 14, color: "#1f5b36" }}>{t.youSaid} <span dir="ltr">{timeOf(r.driver_eta_at)}</span></div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <b style={{ fontSize: 15 }}>{t.whenThere}</b>
              <div style={{ display: "flex", gap: 8 }}>
                {[10, 20, 30].map((m) => (
                  <button key={m} onClick={async () => { try { await driverEta(r.ride_id, m); load(); } catch { setError(t.couldNot); } }}
                    style={{ ...bigButton, height: 48, flex: 1, background: "#24476b", color: "#fff" }}><span dir="ltr">{m}</span> {t.min}</button>
                ))}
              </div>
            </div>
          )
        )}
        {r.access_notes && <div style={{ fontSize: 14, padding: "8px 10px", borderRadius: 10, background: "#fff3de", color: "#6e4300" }} dir="auto"><b>{t.access}:</b> {r.access_notes}</div>}
        {r.note && <div style={{ fontSize: 14 }} dir="auto">{r.note}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <a href={links.google} target="_blank" rel="noreferrer" className="pill" style={{ flex: 1, height: 46, justifyContent: "center", display: "flex", alignItems: "center", textDecoration: "none" }}>{t.maps}</a>
          <a href={links.waze} target="_blank" rel="noreferrer" className="pill" style={{ flex: 1, height: 46, justifyContent: "center", display: "flex", alignItems: "center", textDecoration: "none" }}>{t.waze}</a>
        </div>
        {isDone ? (
          <div style={{ ...bigButton, display: "flex", alignItems: "center", justifyContent: "center", background: "#e8f3ec", color: "#1f5b36" }}>
            {drop ? t.droppedOff : t.pickedUp} · <span dir="ltr">{timeOf(r.done_at)}</span>
          </div>
        ) : (
          <button onClick={() => done(r)} style={{ ...bigButton, background: arming === r.ride_id ? "#1f5b36" : "var(--ink)", color: "#fff" }}>
            {arming === r.ride_id ? t.confirmDone : drop ? t.droppedOff : t.pickedUp}
          </button>
        )}
      </article>
    );
  });
}

export default function DriverPage() {
  return (
    <AuthGate allow={["driver", ...OFFICE]}>
      <PhoneShell role="driver" title="Driver">
        {(p) => <Rides {...p} />}
      </PhoneShell>
    </AuthGate>
  );
}
