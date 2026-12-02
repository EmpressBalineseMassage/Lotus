"use client";

import { useEffect, useMemo, useState } from "react";
import { loadDay, pregnancyWeek } from "../../lib/data";
import { isDemo } from "../../lib/supabase";

const H0 = 10;          // first hour shown
const H1 = 24;          // last hour shown (23:00 starts fit)
const PX = 64;          // pixels per hour
const TZ = "Asia/Dubai";

const STATUS = {
  booked_unpaid: { label: "Awaiting payment", bg: "#fff6e6", bd: "#e5be78", dot: "#b26b00" },
  confirmed: { label: "Confirmed, paid", bg: "#f3e7ec", bd: "#d4aebc", dot: "#2e7d4f" },
  arrived: { label: "Arrived", bg: "#e6eef7", bd: "#9fbbd9", dot: "#24476b" },
  finished: { label: "Finished", bg: "#e9f3ec", bd: "#a7cdb3", dot: "#235a38" },
  checked_out: { label: "Checked out", bg: "#f2efee", bd: "#dad4d2", dot: "#7a7173" },
  cancelled: { label: "Cancelled", bg: "#faf7f6", bd: "#e3dad6", dot: "#a39a9c" },
  no_show: { label: "No-show", bg: "#faf7f6", bd: "#e3dad6", dot: "#a33" },
  forfeited: { label: "Forfeited", bg: "#faf7f6", bd: "#e3dad6", dot: "#a33" },
};

const LABELS = {
  outside_dubai: { text: "Outside Dubai", bg: "#efe6f8", fg: "#4b2f6b" },
  gift_card: { text: "Gift card", bg: "#fbeedd", fg: "#6e4300" },
  package: { text: "Package", bg: "#e6eef7", fg: "#24476b" },
  cash: { text: "Cash", bg: "#e9f3ec", fg: "#235a38" },
  vip: { text: "VIP", bg: "#2b2024", fg: "#fff" },
};

const fmt = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dubaiToday = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const shiftDate = (s, n) => {
  const d = new Date(`${s}T12:00:00+04:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Hours since H0 on the shown day, in Dubai time.
const hourOf = (d) => {
  const [h, m] = fmt(d).split(":").map(Number);
  return (h === 0 ? 24 : h) + m / 60;
};

export default function Calendar() {
  const [date, setDate] = useState(dubaiToday());
  const [day, setDay] = useState({ therapists: [], appts: [] });
  const [error, setError] = useState(null);
  const [selId, setSelId] = useState(null);

  useEffect(() => {
    let live = true;
    setError(null);
    loadDay(date).then((d) => live && setDay(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [date]);

  const sel = useMemo(() => day.appts.find((a) => a.id === selId) || null, [day, selId]);
  const columns = day.therapists;
  const nowTop = date === dubaiToday() ? (hourOf(new Date()) - H0) * PX : null;
  const prettyDate = new Date(`${date}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: TZ });

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexWrap: "wrap" }}>
      <main style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column" }}>
        <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
          <div className="wordmark" style={{ fontSize: 24, marginRight: 8 }}>LOTUS</div>
          <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
          <button className="pill" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}>&#8249;</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick a date"
            style={{ height: 36, border: "1px solid var(--line-2)", borderRadius: 18, padding: "0 12px", font: "inherit", fontSize: 13 }} />
          <button className="pill" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))}>&#8250;</button>
          <strong style={{ fontSize: 15 }}>{prettyDate}</strong>
          <div style={{ flex: 1 }} />
          {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
          <button className="pill pill-accent" style={{ height: 40 }} disabled>+ New booking</button>
        </header>

        {error && <div style={{ padding: 16, color: "#a33" }}>Could not load the day: {error}</div>}

        <div style={{ overflowX: "auto", background: "var(--card)", flex: 1 }}>
          <div style={{ minWidth: 56 + columns.length * 120, display: "grid", gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))`, borderBottom: "1px solid var(--line)", position: "sticky", top: 0, background: "var(--card)", zIndex: 2 }}>
            <div />
            {columns.map((t) => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 8px", borderLeft: "1px solid #efe8e5" }}>
                <div style={{ width: 32, height: 32, borderRadius: 16, background: "var(--accent-soft)", color: "#5e3b47", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                  {t.name.split(" ").map((p) => p[0]).join("").slice(0, 2)}
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{t.name}</div>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                    {t.off ? "Day off" : `${day.appts.filter((a) => a.therapistId === t.id).length} bookings`}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div style={{ minWidth: 56 + columns.length * 120, position: "relative", display: "grid", gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))` }}>
            <div style={{ position: "relative", height: (H1 - H0) * PX }}>
              {Array.from({ length: H1 - H0 }, (_, i) => (
                <div key={i} style={{ position: "absolute", top: i * PX + 2, right: 8, fontSize: 11, color: "var(--muted)" }}>
                  {String(H0 + i).padStart(2, "0")}:00
                </div>
              ))}
            </div>

            {columns.map((t) => (
              <div key={t.id} style={{
                position: "relative", height: (H1 - H0) * PX, borderLeft: "1px solid #efe8e5",
                background: t.off
                  ? "repeating-linear-gradient(135deg, #f6f2f0 0 8px, #fbf9f8 8px 16px)"
                  : `repeating-linear-gradient(to bottom, #efe8e5 0 1px, transparent 1px ${PX}px)`,
              }}>
                {day.appts.filter((a) => a.therapistId === t.id).map((a) => {
                  const st = STATUS[a.status] || STATUS.confirmed;
                  const top = (hourOf(a.start) - H0) * PX;
                  const h = Math.max(((a.end - a.start) / 3600000) * PX, 28);
                  const pre = (a.setup / 60) * PX;
                  const post = (a.leave / 60) * PX;
                  const faded = ["cancelled", "no_show", "forfeited"].includes(a.status);
                  return (
                    <div key={a.id}>
                      <div aria-hidden="true" title="Set-up" style={{ position: "absolute", left: 4, right: 4, top: top - pre, height: pre, background: "repeating-linear-gradient(135deg, #f3eeec 0 5px, #faf7f6 5px 10px)", borderRadius: "6px 6px 0 0" }} />
                      <div aria-hidden="true" title="Leaving" style={{ position: "absolute", left: 4, right: 4, top: top + h, height: post, background: "repeating-linear-gradient(135deg, #f3eeec 0 5px, #faf7f6 5px 10px)", borderRadius: "0 0 6px 6px" }} />
                      <button onClick={() => setSelId(a.id)} style={{
                        position: "absolute", left: 4, right: 4, top, height: h, padding: "4px 7px", textAlign: "left",
                        background: st.bg, border: `1px solid ${st.bd}`, borderRadius: 8, overflow: "hidden", color: "var(--ink)",
                        boxShadow: selId === a.id ? "0 0 0 2px var(--accent)" : "none", opacity: faded ? 0.55 : 1,
                        display: "flex", flexDirection: "column", gap: 1,
                      }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 700 }}>
                          <span style={{ width: 7, height: 7, borderRadius: 4, background: st.dot, flex: "0 0 7px" }} />
                          {fmt(a.start)} {a.client}
                        </span>
                        {a.labels.length > 0 && (
                          <span style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                            {a.labels.map((l) => LABELS[l] && (
                              <span key={l} style={{ fontSize: 10, padding: "0 6px", borderRadius: 8, background: LABELS[l].bg, color: LABELS[l].fg }}>{LABELS[l].text}</span>
                            ))}
                          </span>
                        )}
                        <span style={{ fontSize: 11, color: "var(--ink-2)" }}>{a.service}</span>
                        <span style={{ fontSize: 11, color: "var(--muted)" }}>{a.area}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}

            {nowTop !== null && nowTop > 0 && nowTop < (H1 - H0) * PX && (
              <div aria-hidden="true" style={{ position: "absolute", left: 50, right: 0, top: nowTop, height: 2, background: "var(--accent)" }} />
            )}
          </div>
        </div>

        <footer style={{ display: "flex", flexWrap: "wrap", gap: 14, padding: "10px 20px", borderTop: "1px solid var(--line)", fontSize: 12, color: "var(--ink-2)" }}>
          {Object.entries(STATUS).slice(0, 5).map(([k, s]) => (
            <span key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: s.dot }} />{s.label}
            </span>
          ))}
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 14, height: 8, background: "repeating-linear-gradient(135deg, #e6dedb 0 3px, #faf7f6 3px 6px)" }} />
            Set-up and leaving time
          </span>
        </footer>
      </main>

      <aside aria-label="Booking details" style={{ flex: "0 0 320px", background: "var(--card)", borderLeft: "1px solid var(--line)", padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        {!sel && <p style={{ color: "var(--muted)", fontSize: 13 }}>Click a booking to see its details.</p>}
        {sel && <Details a={sel} therapist={columns.find((t) => t.id === sel.therapistId)?.name} />}
      </aside>
    </div>
  );
}

function Details({ a, therapist }) {
  const st = STATUS[a.status] || STATUS.confirmed;
  const week = pregnancyWeek(a.dueDate);
  return (
    <>
      <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.6, textTransform: "uppercase", color: "var(--muted)" }}>
        Booking {a.reference}
      </div>
      <div>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{a.client}</div>
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>{fmt(a.start)} to {fmt(a.end)} with {therapist}</div>
      </div>
      <div style={{ padding: 12, borderRadius: 12, background: "var(--ground)", fontSize: 13 }}>
        <b>{a.service}</b>{a.couple ? " (couple booking)" : ""}
      </div>
      <div style={{ padding: "10px 12px", borderRadius: 12, background: st.bg, border: `1px solid ${st.bd}`, fontSize: 13, fontWeight: 700 }}>
        {st.label}
      </div>
      {(week || a.doNotUpsell) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          {week && <div><b>Pregnancy:</b> week {week}{week < 20 ? " (upper body only)" : ""}</div>}
          {a.doNotUpsell && <div style={{ color: "#a33", fontWeight: 600 }}>Do not upsell at this client's home</div>}
        </div>
      )}
      <div style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 4 }}>
        <b>Location</b>
        <span>{a.area}{a.outsideDubai ? " (outside Dubai)" : ""}</span>
        <span style={{ color: "var(--muted)" }}>{a.address}</span>
        {a.mapsUrl && <a href={a.mapsUrl} target="_blank" rel="noreferrer">Open pin</a>}
      </div>
      {a.notes && <div style={{ fontSize: 13 }}><b>Notes</b><div style={{ color: "var(--ink-2)" }}>{a.notes}</div></div>}
    </>
  );
}
