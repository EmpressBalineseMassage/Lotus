"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadRidesDay, saveRide, addUber, removeUber, uberLink, startPointFor } from "../../lib/rides";
import { pickupsWaiting, pickupAdvice } from "../../lib/team";
import OfficeAlerts from "../office-alerts";
import { isDemo } from "../../lib/supabase";
import { dubaiToday, shiftDate, fmt, TZ, atHour } from "../../lib/time";
import Nav from "../nav";
import { AuthGate } from "../auth";

const ctl = { height: 34, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 8px", font: "inherit", fontSize: 13, background: "var(--card)" };
const KIND = { dropoff: "Drop-off", pickup: "Pick-up" };
const CLASH_MIN = 20; // a driver needs at least this long between two stops at different places

const toTime = (d) => fmt(d);
function fromTime(dateStr, hhmm, ref) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = atHour(dateStr, h + m / 60);
  // 00:15 for a booking that ends at 23:45 means the next night
  return ref && ref - d > 12 * 3600000 ? new Date(d.getTime() + 86400000) : d;
}

function defaultTime(b, kind) {
  return kind === "dropoff" ? new Date(b.start.getTime() - b.setup * 60000) : new Date(b.end.getTime() + b.leave * 60000);
}

function RideEditor({ b, kind, drivers, vehicles, dateStr, onSave }) {
  const ride = b.rides[kind];
  const [time, setTime] = useState(toTime(ride?.plannedAt || defaultTime(b, kind)));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setTime(toTime(ride?.plannedAt || defaultTime(b, kind))); }, [ride, b, kind]);

  async function save(patch) {
    const driverId = "driverId" in patch ? patch.driverId : ride?.driverId;
    const driver = drivers.find((d) => d.id === driverId);
    // a new driver brings his usual car; otherwise keep the car already chosen
    const vehicleId = ("vehicleId" in patch ? patch.vehicleId : "driverId" in patch ? driver?.vehicleId : ride?.vehicleId) || null;
    const plannedAt = fromTime(dateStr, patch.time || time, kind === "pickup" ? b.end : b.start);
    setBusy(true);
    try {
      await onSave({ bookingId: b.id, kind, rideId: ride?.id, driverId: driverId || null, vehicleId, plannedAt,
        therapistIds: ride?.passengerIds?.length ? ride.passengerIds : b.therapists.map((t) => t.id), note: ride?.note });
    } finally { setBusy(false); }
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, opacity: busy ? 0.6 : 1 }}>
      <span style={{ width: 62, fontSize: 12, fontWeight: 700, color: kind === "dropoff" ? "#7d5260" : "#24476b" }}>{KIND[kind]}</span>
      <input type="time" step={300} value={time} aria-label={`${KIND[kind]} time`} style={{ ...ctl, width: 118 }}
        onChange={(e) => setTime(e.target.value)} onBlur={(e) => ride && e.target.value && save({ time: e.target.value })} />
      <select value={ride?.driverId || ""} aria-label={`${KIND[kind]} driver`} style={{ ...ctl, minWidth: 130 }}
        onChange={(e) => save({ driverId: e.target.value || null })}>
        <option value="">No driver yet</option>
        {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {ride && (
        <select value={ride.vehicleId || ""} aria-label={`${KIND[kind]} car`} style={{ ...ctl, minWidth: 100 }} onChange={(e) => save({ vehicleId: e.target.value || null })}>
          <option value="">Car?</option>
          {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      {ride?.doneAt && <span style={{ fontSize: 12, color: "#1f5b36", fontWeight: 600 }}>Done {fmt(new Date(ride.doneAt))}</span>}
    </div>
  );
}

function UberRow({ b, onAdd, onRemove, bookings, base }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ therapistId: b.therapists[0]?.id || "", cost: "", note: "" });
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <span style={{ width: 62, fontSize: 12, fontWeight: 700, color: "var(--ink-2)" }}>Uber</span>
      {b.ubers.map((u) => (
        <span key={u.id} style={{ fontSize: 12, padding: "3px 8px", borderRadius: 10, background: "var(--soft)", display: "flex", gap: 6, alignItems: "center" }}>
          {b.therapists.find((t) => t.id === u.therapistId)?.name || "Therapist"}: AED {u.cost}{u.note ? ` (${u.note})` : ""}
          <button aria-label="Remove Uber" onClick={() => onRemove(u.id)} style={{ border: 0, background: "transparent", cursor: "pointer", fontSize: 14 }}>&times;</button>
        </span>
      ))}
      {b.therapists.map((t) => {
        const dest = { text: [b.addressText, b.area, "Dubai"].filter(Boolean).join(", "), lat: b.lat, lng: b.lng, nickname: b.client };
        return (
          <span key={t.id} style={{ display: "flex", gap: 4 }}>
            <a className="pill" style={{ height: 30, fontSize: 12, display: "flex", alignItems: "center", textDecoration: "none" }} target="_blank" rel="noreferrer"
              href={uberLink(startPointFor(b, t.id, bookings, base), dest)} title="Opens Uber with pick-up and drop-off filled in">Uber there{b.therapists.length > 1 ? ` (${t.name})` : ""}</a>
            <a className="pill" style={{ height: 30, fontSize: 12, display: "flex", alignItems: "center", textDecoration: "none" }} target="_blank" rel="noreferrer"
              href={uberLink(dest, { ...base, nickname: "Empress base" })} title="Opens Uber from the client back to base">back</a>
          </span>
        );
      })}
      {!open && <button className="pill" style={{ height: 30, fontSize: 12 }} onClick={() => setOpen(true)}>+ Log Uber cost</button>}
      {open && (
        <form style={{ display: "flex", flexWrap: "wrap", gap: 6 }} onSubmit={async (e) => {
          e.preventDefault();
          const cost = Number(form.cost);
          if (!cost || cost <= 0) return;
          await onAdd({ bookingId: b.id, therapistId: form.therapistId || null, cost, note: form.note });
          setForm({ ...form, cost: "", note: "" }); setOpen(false);
        }}>
          <select value={form.therapistId} onChange={(e) => setForm({ ...form, therapistId: e.target.value })} style={ctl} aria-label="Therapist in the Uber">
            {b.therapists.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input inputMode="decimal" placeholder="AED" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} style={{ ...ctl, width: 70 }} aria-label="Uber cost in AED" />
          <input placeholder="Note (to or from)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} style={{ ...ctl, width: 140 }} aria-label="Uber note" />
          <button className="pill pill-accent" style={{ height: 34 }}>Save</button>
          <button type="button" className="pill" style={{ height: 34 }} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </div>
  );
}

function Rides() {
  const [date, setDate] = useState(dubaiToday());
  const [data, setData] = useState({ bookings: [], drivers: [], vehicles: [] });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [waiting, setWaiting] = useState([]);
  useEffect(() => {
    const poll = () => pickupsWaiting().then(setWaiting).catch(() => {});
    poll(); const t = setInterval(poll, 30000); return () => clearInterval(t);
  }, []);

  const reload = useCallback(() => {
    setError(null);
    return loadRidesDay(date).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [date]);
  useEffect(() => { setLoading(true); reload(); }, [reload]);

  const wrap = (fn) => async (arg) => {
    try { await fn(arg); } catch (e) { setError(e.message); }
    await reload();
  };

  // Every planned stop per driver, in order, with warnings.
  const plan = useMemo(() => {
    const per = new Map(data.drivers.map((d) => [d.id, []]));
    for (const b of data.bookings) {
      for (const kind of ["dropoff", "pickup"]) {
        const r = b.rides[kind];
        if (!r?.driverId) continue;
        if (!per.has(r.driverId)) per.set(r.driverId, []);
        per.get(r.driverId).push({ b, kind, r });
      }
    }
    for (const stops of per.values()) {
      stops.sort((x, y) => x.r.plannedAt - y.r.plannedAt);
      stops.forEach((s, i) => {
        s.warnings = [];
        const prev = stops[i - 1];
        if (prev && prev.b.area !== s.b.area && (s.r.plannedAt - prev.r.plannedAt) / 60000 < CLASH_MIN) {
          s.warnings.push(`Only ${Math.round((s.r.plannedAt - prev.r.plannedAt) / 60000)} min after ${prev.b.area || "the previous stop"}`);
        }
        const car = data.vehicles.find((v) => v.id === s.r.vehicleId);
        if (car && s.r.passengerIds.length > car.seats) s.warnings.push(`${s.r.passengerIds.length} therapists, ${car.name} has ${car.seats} seats`);
        if (!s.r.vehicleId) s.warnings.push("No car chosen");
      });
    }
    return per;
  }, [data]);

  // a driver is free if none of his stops is within 45 minutes of this time
  const driverFreeAt = (when) => data.drivers.some((d) => !(plan.get(d.id) || []).some((s) => Math.abs(s.r.plannedAt - when) < 45 * 60000));
  const transportFlag = (b) => {
    if (b.rides.dropoff || b.ubers.length) return null;
    const when = new Date(b.start.getTime() - b.setup * 60000);
    return driverFreeAt(when) ? "Needs a driver or an Uber to get there" : `No driver free at ${fmt(when)}: book an Uber (button below fills in the trip)`;
  };
  const missing = data.bookings.reduce((n, b) => n + (b.rides.dropoff ? 0 : 1) + (b.rides.pickup ? 0 : 1), 0);
  const pretty = new Date(`${date}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: TZ });

  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <Nav />
        <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
        <button className="pill" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}>&#8249;</button>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick a date" style={{ ...ctl, height: 36, borderRadius: 18 }} />
        <button className="pill" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))}>&#8250;</button>
        <strong style={{ fontSize: 15 }}>{pretty}</strong>
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>

      <main style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: 16, alignItems: "flex-start" }}>
        <section aria-label="Bookings and their rides" style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 22 }}>Drivers</h1>
            <span style={{ fontSize: 13, color: missing ? "#8a4b00" : "#1f5b36" }}>
              {loading ? "Loading..." : missing ? `${missing} rides still need a driver` : data.bookings.length ? "Every booking has its rides" : "No bookings on this day"}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Times are when the driver should be at the client's address: set-up time before the booking, leaving time after it.</p>
          {error && <div style={{ padding: 12, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}
          <OfficeAlerts pickups={false} />
          {waiting.length > 0 && (
            <div role="status" style={{ display: "flex", flexDirection: "column", gap: 6, padding: 12, borderRadius: 12, background: "#fff3de", border: "1px solid #e5be78" }}>
              <b style={{ fontSize: 14 }}>Therapists asking to be picked up</b>
              {waiting.map((w) => {
                const adv = pickupAdvice(w);
                return (
                  <div key={w.ride_id} style={{ fontSize: 14, color: adv.level === "uber" ? "#8a1f1f" : "var(--ink)", fontWeight: adv.level === "uber" ? 700 : 400 }}>
                    {w.therapists} in {w.area || "?"}: ready at {fmt(new Date(w.ready_at))}{w.driver_eta_at ? `, driver there at ${fmt(new Date(w.driver_eta_at))}` : ""}. {adv.text}.
                  </div>
                );
              })}
              <div style={{ fontSize: 12, color: "var(--muted)" }}>LOTUS only advises. An assistant checks and books the Uber with the buttons on the booking below.</div>
            </div>
          )}
          {data.bookings.map((b) => (
            <article key={b.id} style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 8 }}>
                <strong>{fmt(b.start)} to {fmt(b.end)}</strong>
                <span>{b.client}</span>
                <span style={{ color: "var(--ink-2)" }}>{b.area || "No address yet"}</span>
                {b.outsideDubai && <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: "#efe6f8", color: "#4b2f6b" }}>Outside Dubai</span>}
                <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)" }}>{b.therapists.map((t) => t.name).join(", ")}</span>
              </div>
              <RideEditor b={b} kind="dropoff" drivers={data.drivers} vehicles={data.vehicles} dateStr={date} onSave={wrap(saveRide)} />
              <RideEditor b={b} kind="pickup" drivers={data.drivers} vehicles={data.vehicles} dateStr={date} onSave={wrap(saveRide)} />
              {transportFlag(b) && <div style={{ fontSize: 13, fontWeight: 600, color: "#8a1f1f" }}>{transportFlag(b)}</div>}
              <UberRow b={b} onAdd={wrap(addUber)} onRemove={wrap(removeUber)} bookings={data.bookings} base={data.base || { text: "JVC, Dubai" }} />
            </article>
          ))}
        </section>

        <aside aria-label="Each driver's day" style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 10, position: "sticky", top: 12 }}>
          {data.drivers.map((d) => {
            const stops = plan.get(d.id) || [];
            return (
              <div key={d.id} style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 12 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
                  <strong>{d.name}</strong>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{stops.length ? `${stops.length} ${stops.length === 1 ? "stop" : "stops"}` : "Free"}</span>
                  <a href={`/driver?staff=${d.id}`} style={{ marginLeft: "auto", fontSize: 12 }}>Phone view</a>
                </div>
                {stops.map((s) => (
                  <div key={`${s.b.id}-${s.kind}`} style={{ fontSize: 13, padding: "4px 0", borderTop: "1px solid #f1ebe8" }}>
                    <b>{fmt(s.r.plannedAt)}</b> {KIND[s.kind]} {s.b.area || "?"}
                    <span style={{ color: "var(--muted)" }}> · {s.b.therapists.filter((t) => s.r.passengerIds.includes(t.id)).map((t) => t.name).join(", ")}</span>
                    {s.warnings.map((w) => <div key={w} style={{ fontSize: 12, color: "#8a4b00" }}>{w}</div>)}
                  </div>
                ))}
              </div>
            );
          })}
          {!data.drivers.length && !loading && <p style={{ fontSize: 13, color: "var(--muted)" }}>No drivers in LOTUS yet.</p>}
        </aside>
      </main>
    </div>
  );
}

export default function RidesPage() {
  return <AuthGate><Rides /></AuthGate>;
}
