"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadDay, loadServices, pregnancyWeek } from "../../lib/data";
import { isDemo } from "../../lib/supabase";
import { dubaiToday, shiftDate, fmt, fmtHour, hoursFrom, TZ } from "../../lib/time";
import { BookingDialog, BlockDialog } from "./dialogs";
import Nav from "../nav";
import { AuthGate } from "../auth";

const H0 = 10;          // first hour shown
const H1 = 24;          // last hour shown (23:00 starts fit)
const PX = 64;          // pixels per hour

const STATUS = {
  booked_unpaid: { label: "Booked, awaiting payment", bg: "#fff6e6", bd: "#e5be78", dot: "#b26b00" },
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

const BLOCK_KIND = { event: "Event", blocked: "Blocked", leave: "Leave", sick: "Sick" };
const HATCH = "repeating-linear-gradient(135deg, #ece6e3 0 6px, #f7f3f1 6px 12px)";

function Calendar() {
  const [date, setDate] = useState(dubaiToday());
  const [day, setDay] = useState({ therapists: [], appts: [], blocks: [] });
  const [services, setServices] = useState([]);
  const [error, setError] = useState(null);
  const [selId, setSelId] = useState(null);
  const [view, setView] = useState("working"); // "working", "all", or a therapist id
  const [hover, setHover] = useState(null);    // { appt, x, y }
  const [slot, setSlot] = useState(null);      // { tid, h } under the mouse
  const [menu, setMenu] = useState(null);      // { tid, h, x, y }
  const [dialog, setDialog] = useState(null);  // { type, tid, h }

  const reload = useCallback(() => {
    setError(null);
    return loadDay(date).then(setDay).catch((e) => setError(e.message));
  }, [date]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { loadServices().then(setServices).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    const close = (e) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const sel = useMemo(() => day.appts.find((a) => a.id === selId) || null, [day, selId]);
  const columns = useMemo(() => {
    if (view === "all") return day.therapists;
    if (view === "working") return day.therapists.filter((t) => !t.off);
    return day.therapists.filter((t) => t.id === view);
  }, [day, view]);
  const hourOf = (d) => hoursFrom(date, d);
  const nowTop = date === dubaiToday() ? (hourOf(new Date()) - H0) * PX : null;
  const prettyDate = new Date(`${date}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: TZ });

  const slotAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const h = H0 + Math.floor(((e.clientY - r.top) / PX) * 2) / 2;
    return Math.min(Math.max(h, H0), 23);
  };

  function openDialog(type) {
    setDialog({ type, tid: menu.tid, h: menu.h });
    setMenu(null);
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexWrap: "wrap" }}>
      <main style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column" }}>
        <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
          <div className="wordmark" style={{ fontSize: 24, marginRight: 8 }}>LOTUS</div>
          <Nav />
          <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
          <button className="pill" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}>&#8249;</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick a date"
            style={{ height: 36, border: "1px solid var(--line-2)", borderRadius: 18, padding: "0 12px", font: "inherit", fontSize: 13 }} />
          <button className="pill" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))}>&#8250;</button>
          <strong style={{ fontSize: 15 }}>{prettyDate}</strong>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink-2)" }}>
            Show
            <select value={view} onChange={(e) => setView(e.target.value)}
              style={{ height: 36, border: "1px solid var(--line-2)", borderRadius: 18, padding: "0 12px", font: "inherit", fontSize: 13, background: "var(--card)" }}>
              <option value="working">Working today ({day.therapists.filter((t) => !t.off).length})</option>
              <option value="all">All therapists ({day.therapists.length})</option>
              {day.therapists.map((t) => <option key={t.id} value={t.id}>{t.name}{t.off ? " (day off)" : ""}</option>)}
            </select>
          </label>
          <div style={{ flex: 1 }} />
          {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
          <button className="pill pill-accent" style={{ height: 40 }}
            onClick={() => columns[0] && setDialog({ type: "single", tid: columns[0].id, h: 12 })}>+ New booking</button>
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
              <div key={t.id}
                onMouseMove={(e) => setSlot({ tid: t.id, h: slotAt(e) })}
                onMouseLeave={() => setSlot(null)}
                onClick={(e) => setMenu({ tid: t.id, h: slotAt(e), x: e.clientX, y: e.clientY })}
                style={{
                  position: "relative", height: (H1 - H0) * PX, borderLeft: "1px solid #efe8e5", cursor: "pointer",
                  background: t.off ? "repeating-linear-gradient(135deg, #f6f2f0 0 8px, #fbf9f8 8px 16px)"
                    : `repeating-linear-gradient(to bottom, #efe8e5 0 1px, transparent 1px ${PX / 2}px)`,
                }}>
                {slot && slot.tid === t.id && !menu && (
                  <div aria-hidden="true" style={{ position: "absolute", left: 2, right: 2, top: (slot.h - H0) * PX, height: PX / 2, borderRadius: 6, background: "rgba(125,82,96,0.10)", border: "1px dashed #c9a6b4", fontSize: 11, color: "#5e3b47", padding: "2px 6px" }}>
                    {fmtHour(slot.h)} +
                  </div>
                )}

                {t.restUntil && (
                  <div title={`Resting until ${fmtHour(t.restUntil)}: 12 hours after last night's last booking`}
                    style={{ position: "absolute", left: 4, right: 4, top: 0, height: (t.restUntil - H0) * PX, background: HATCH, borderRadius: 8, padding: "4px 7px", fontSize: 11, color: "var(--ink-2)", pointerEvents: "none" }}>
                    <b>Rest</b> until {fmtHour(t.restUntil)}
                  </div>
                )}

                {day.blocks.filter((b) => b.therapistId === t.id).map((b) => {
                  const top = Math.max(hourOf(b.start), H0), bottom = Math.min(hourOf(b.end), H1);
                  if (bottom <= top) return null;
                  return (
                    <div key={b.id} onClick={(e) => e.stopPropagation()} title={`${BLOCK_KIND[b.kind] || "Blocked"}${b.note ? `: ${b.note}` : ""}`}
                      style={{ position: "absolute", left: 4, right: 4, top: (top - H0) * PX, height: (bottom - top) * PX, background: "#e4dcd9", border: "1px solid #cfc4c0", borderRadius: 8, padding: "4px 7px", fontSize: 11, color: "var(--ink-2)", overflow: "hidden", cursor: "default" }}>
                      <b>{BLOCK_KIND[b.kind] || "Blocked"}</b> {fmt(b.start)} to {fmt(b.end)}
                      {b.note && <div>{b.note}</div>}
                    </div>
                  );
                })}

                {day.appts.filter((a) => a.therapistId === t.id).map((a) => {
                  const st = STATUS[a.status] || STATUS.confirmed;
                  const top = (hourOf(a.start) - H0) * PX;
                  const h = Math.max(((a.end - a.start) / 3600000) * PX, 28);
                  const pre = (a.setup / 60) * PX;
                  const post = (a.leave / 60) * PX;
                  const faded = ["cancelled", "no_show", "forfeited"].includes(a.status);
                  return (
                    <div key={a.id} onClick={(e) => e.stopPropagation()} onMouseMove={(e) => e.stopPropagation()}>
                      <div aria-hidden="true" style={{ position: "absolute", left: 4, right: 4, top: top - pre, height: pre, background: "repeating-linear-gradient(135deg, #f3eeec 0 5px, #faf7f6 5px 10px)", borderRadius: "6px 6px 0 0" }} />
                      <div aria-hidden="true" style={{ position: "absolute", left: 4, right: 4, top: top + h, height: post, background: "repeating-linear-gradient(135deg, #f3eeec 0 5px, #faf7f6 5px 10px)", borderRadius: "0 0 6px 6px" }} />
                      <button onClick={() => setSelId(a.id)}
                        onMouseEnter={(e) => { setSlot(null); setHover({ appt: a, x: e.clientX, y: e.clientY }); }}
                        onMouseMove={(e) => setHover({ appt: a, x: e.clientX, y: e.clientY })}
                        onMouseLeave={() => setHover(null)}
                        onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ appt: a, x: r.right, y: r.top }); }}
                        onBlur={() => setHover(null)}
                        style={{
                          position: "absolute", left: 4, right: 4, top, height: h, padding: "4px 7px", textAlign: "left",
                          background: st.bg, border: `1px solid ${st.bd}`, borderRadius: 8, overflow: "hidden", color: "var(--ink)",
                          boxShadow: selId === a.id ? "0 0 0 2px var(--accent)" : "none", opacity: faded ? 0.55 : 1,
                          display: "flex", flexDirection: "column", gap: 1, zIndex: 1,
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
              <div aria-hidden="true" style={{ position: "absolute", left: 50, right: 0, top: nowTop, height: 2, background: "var(--accent)", pointerEvents: "none" }} />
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
            Set-up, leaving and rest time
          </span>
          <span style={{ marginLeft: "auto", color: "var(--muted)" }}>Click an empty slot to book or block</span>
        </footer>
      </main>

      {menu && (
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div role="menu" aria-label={`Options at ${fmtHour(menu.h)}`} style={{
            position: "fixed", zIndex: 41, left: Math.min(menu.x, window.innerWidth - 240), top: Math.min(menu.y, window.innerHeight - 180), width: 230,
            background: "var(--card)", border: "1px solid var(--line-2)", borderRadius: 12, boxShadow: "0 10px 30px rgba(43,32,36,0.18)", padding: 6,
          }}>
            <div style={{ padding: "6px 10px", fontSize: 12, color: "var(--muted)" }}>
              {day.therapists.find((t) => t.id === menu.tid)?.name}, {fmtHour(menu.h)}
            </div>
            {[["single", "New appointment"], ["group", "Group appointment"], ["block", "Block time"]].map(([k, label]) => (
              <button key={k} role="menuitem" onClick={() => openDialog(k)}
                style={{ display: "block", width: "100%", textAlign: "left", height: 40, padding: "0 10px", border: 0, borderRadius: 8, background: "transparent", fontSize: 14, color: "var(--ink)" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ground)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>{label}</button>
            ))}
          </div>
        </>
      )}

      {dialog && (dialog.type === "block" ? (
        <BlockDialog dateStr={date} start={dialog.h} therapistId={dialog.tid} day={day}
          onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      ) : (
        <BookingDialog mode={dialog.type} dateStr={date} start={dialog.h} therapistId={dialog.tid} day={day} services={services}
          onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      ))}

      {hover && <HoverCard h={hover} therapist={day.therapists.find((t) => t.id === hover.appt.therapistId)?.name} />}

      <aside aria-label="Booking details" style={{ flex: "0 0 320px", background: "var(--card)", borderLeft: "1px solid var(--line)", padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        {!sel && <p style={{ color: "var(--muted)", fontSize: 13 }}>Click a booking to see its details.</p>}
        {sel && <Details a={sel} therapist={day.therapists.find((t) => t.id === sel.therapistId)?.name} />}
      </aside>
    </div>
  );
}

function HoverCard({ h, therapist }) {
  const a = h.appt;
  const st = STATUS[a.status] || STATUS.confirmed;
  const W = 300;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
  const vh = typeof window !== "undefined" ? window.innerHeight : 900;
  const left = h.x + 16 + W > vw ? h.x - W - 16 : h.x + 16;
  const top = Math.min(h.y + 12, vh - 290);
  const row = { display: "flex", gap: 8, fontSize: 13 };
  const key = { color: "var(--muted)", width: 74, flex: "0 0 74px" };
  return (
    <div role="tooltip" style={{
      position: "fixed", left, top, width: W, zIndex: 50, pointerEvents: "none",
      background: "var(--card)", border: "1px solid var(--line-2)", borderRadius: 12,
      boxShadow: "0 10px 30px rgba(43,32,36,0.18)", padding: 14, display: "flex", flexDirection: "column", gap: 7,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <strong style={{ fontSize: 15 }}>{a.client}</strong>
        {a.isNew && <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 8px", borderRadius: 10, background: "#2e7d4f", color: "#fff" }}>NEW CLIENT</span>}
      </div>
      <div style={row}><span style={key}>Phone</span><span>{a.phone || "Not saved"}</span></div>
      <div style={row}><span style={key}>Time</span><span>{fmt(a.start)} to {fmt(a.end)} with {therapist}</span></div>
      <div style={row}><span style={key}>Treatment</span><span>{a.service}{a.couple && !/couple/i.test(a.service) ? " (couple)" : ""}</span></div>
      <div style={row}><span style={key}>Value</span><span>{a.price != null ? `AED ${a.price.toLocaleString("en-US")}${a.couple && /couple/i.test(a.service) ? " couple total" : ""}` : "Not set"}</span></div>
      <div style={row}><span style={key}>Address</span><span>{a.area}{a.address ? `, ${a.address}` : ""}</span></div>
      <div style={row}><span style={key}>Status</span><span>{st.label}</span></div>
      {(a.labels.length > 0 || a.doNotUpsell) && (
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
          {a.labels.map((l) => LABELS[l] && (
            <span key={l} style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: LABELS[l].bg, color: LABELS[l].fg }}>{LABELS[l].text}</span>
          ))}
          {a.doNotUpsell && <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f" }}>Do not upsell</span>}
        </div>
      )}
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
        <b>{a.service}</b>{a.couple && !/couple/i.test(a.service) ? " (couple booking)" : ""}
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

export default function CalendarPage() {
  return <AuthGate><Calendar /></AuthGate>;
}
