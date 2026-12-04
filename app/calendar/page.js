"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadDay, loadServices, loadTotals, pregnancyWeek } from "../../lib/data";
import { isDemo, supabase } from "../../lib/supabase";
import { dubaiToday, shiftDate, fmt, fmtHour, hoursFrom, TZ, weekStart, monthStart, addMonths, daysBetween } from "../../lib/time";
import { BookingDialog, BlockDialog } from "./dialogs";
import { workloadFlags } from "../../lib/rules";
import BookingActions from "./actions";
import Nav from "../nav";
import OfficeAlerts from "../office-alerts";
import { bookingJourney, JOURNEY } from "../../lib/team";
import { SellPackage } from "../packages/ui";
import { AuthGate, useStaff, loginRequired, can } from "../auth";

const H0 = 10;          // first hour shown
const H1 = 24;          // last hour shown (23:00 starts fit)
const ZOOM = { S: 44, M: 64, L: 92 };   // pixels per hour
const MODES = [["day", "Day"], ["3day", "3 days"], ["week", "Week"], ["month", "Month"]];
const SPAN = { day: 1, "3day": 3, week: 7 };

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
  influencer: { text: "Influencer", bg: "#efe6f8", fg: "#4b2f6b" },
  online: { text: "Booked online", bg: "#e6eef7", fg: "#24476b" },
};

const BLOCK_KIND = { event: "Event", blocked: "Blocked", leave: "Leave", sick: "Sick" };
const HATCH = "#f3f1f2";
const FADED = ["cancelled", "no_show", "forfeited"];

// Appointment colour (Amna, 4 Dec): booked blue, confirmed purple, part paid orange, cash green, checked out grey.
const COLORS = {
  booked: ["#8db8f2", "#1c5fbf", "Booked"],
  confirmed: ["#ae9cf3", "#5a3cc8", "Confirmed (also arrived and finished)"],
  part: ["#f7b25e", "#c0670a", "Part paid"],
  cash: ["#7ad39a", "#1d7a43", "Cash"],
  done: ["#c2c6cd", "#6b7280", "Checked out"],
};
const catColor = (a) => {
  const k = a.status === "checked_out" ? "done" : a.pay === "cash" ? "cash" : a.pay === "part" ? "part" : a.status === "booked_unpaid" ? "booked" : "confirmed";
  return { bg: COLORS[k][0], bar: COLORS[k][1] };
};
const FILTER_LABELS = [["new", "New clients"], ["vip", "VIP"], ["package", "Package"], ["gift_card", "Gift card"], ["outside_dubai", "Outside Dubai"], ["extended", "Client extended"], ["pickup", "Asked for pick-up"]];
const matches = (a, f) => {
  if (f.status.length && !f.status.includes(a.status)) return false;
  if (f.cats.length && !f.cats.some((c) => (a.category || "Other") === c)) return false;
  for (const k of f.flags) {
    if (k === "new" && !a.isNew) return false;
    if (k === "extended" && !a.extended) return false;
    if (k === "pickup" && !a.pickupReady) return false;
    if (!["new", "extended", "pickup"].includes(k) && !a.labels.includes(k)) return false;
  }
  return true;
};
const NO_FILTER = { status: [], cats: [], flags: [], showCancelled: false };
const ctl = { height: 36, border: "1px solid var(--line-2)", borderRadius: 18, padding: "0 12px", font: "inherit", fontSize: 13, background: "var(--card)" };
const aed = (n) => `AED ${Math.round(n).toLocaleString("en-US")}`;
const AVATAR = ["#f3e2d4", "#e2ecf3", "#efe2f3", "#e2f3e8", "#f3eee2", "#f3e2e6", "#e6e2f3", "#e2f1f3"];
const initials = (name) => name.split(" ").map((p) => p[0]).join("").slice(0, 2);
const prettyDay = (d, opts = { weekday: "long", day: "numeric", month: "short" }) =>
  new Date(`${d}T12:00:00+04:00`).toLocaleDateString("en-GB", { ...opts, timeZone: TZ });
const dayOf = (date) => date.toLocaleDateString("en-CA", { timeZone: TZ });

function remembered(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function remember(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage not available */ }
}

// Owners and the VA see totals; the ops coordinator, therapists and drivers do not.
function useSeesRevenue() {
  const { staff } = useStaff();
  return can(staff, "sales.see_totals");
}

function Calendar() {
  const [date, setDate] = useState(dubaiToday());
  const [mode, setModeState] = useState("day");
  const [zoom, setZoomState] = useState("M");
  const [days, setDays] = useState([]);        // [{ date, therapists, appts, blocks }]
  const [services, setServices] = useState([]);
  const [error, setError] = useState(null);
  const [selId, setSelId] = useState(null);
  const [view, setView] = useState("working"); // "working", "all", or a therapist id
  const [hover, setHover] = useState(null);    // { appt, x, y }
  const [slot, setSlot] = useState(null);      // { tid, h } under the mouse
  const [menu, setMenu] = useState(null);      // { tid, h, x, y }
  const [dialog, setDialog] = useState(null);  // { type, tid, h }
  const [drawer, setDrawer] = useState(null);  // "insights" | "filters" | "settings" | "add"
  const [filters, setFilters] = useState(NO_FILTER);
  const filtered = filters.status.length + filters.cats.length + filters.flags.length + (filters.showCancelled ? 1 : 0);
  const seesRevenue = useSeesRevenue();
  const PX = ZOOM[zoom] || ZOOM.M;

  useEffect(() => {
    const m = remembered("lotus-cal-mode", "day");
    if (MODES.some(([k]) => k === m)) setModeState(m);
    setZoomState(remembered("lotus-cal-zoom", "M"));
  }, []);
  const setMode = (m) => { setModeState(m); remember("lotus-cal-mode", m); };
  const setZoom = (z) => { setZoomState(z); remember("lotus-cal-zoom", z); };

  // The dates on screen: the chosen day, the next 3 days, or Monday to Sunday.
  const dates = useMemo(() => {
    if (mode === "month") return [];
    const first = mode === "week" ? weekStart(date) : date;
    return Array.from({ length: SPAN[mode] }, (_, i) => shiftDate(first, i));
  }, [date, mode]);

  const reload = useCallback(() => {
    setError(null);
    if (!dates.length) return Promise.resolve();
    return Promise.all(dates.map((d) => loadDay(d).then((x) => ({ date: d, ...x }))))
      .then(setDays).catch((e) => setError(e.message));
  }, [dates]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { loadServices().then(setServices).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    const open = () => setDrawer("insights");
    window.addEventListener("lotus:insights", open);
    const params = new URLSearchParams(window.location.search);
    if (params.get("insights")) setDrawer("insights");
    const bid = params.get("booking");
    if (bid && supabase) {
      supabase.from("booking_items").select("id, starts_at").eq("booking_id", bid).eq("kind", "service").order("starts_at").limit(1).maybeSingle()
        .then(({ data }) => { if (data) { setModeState("day"); setDate(new Date(data.starts_at).toLocaleDateString("en-CA", { timeZone: TZ })); setSelId(data.id); } });
    }
    return () => window.removeEventListener("lotus:insights", open);
  }, []);
  useEffect(() => {
    const close = (e) => { if (e.key !== "Escape") return; setMenu(null); setDrawer(null); setSelId(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const day = (mode === "day" && days[0]?.date === date && days[0]) || { date, therapists: [], appts: [], blocks: [] };
  const allTherapists = days[0]?.therapists || [];
  const allAppts = useMemo(() => days.flatMap((d) => d.appts), [days]);
  const sel = useMemo(() => allAppts.find((a) => a.id === selId) || null, [allAppts, selId]);
  const therapistName = (id) => allTherapists.find((t) => t.id === id)?.name;

  const pick = useCallback((list) => {
    if (view === "all") return list;
    if (view === "working") return list.filter((t) => !t.off);
    return list.filter((t) => t.id === view);
  }, [view]);
  const columns = useMemo(() => pick(day.therapists), [day, pick]);

  const hourOf = (d) => hoursFrom(date, d);
  const nowTop = date === dubaiToday() ? (hourOf(new Date()) - H0) * PX : null;

  const step = (dir) => {
    if (mode === "month") return setDate(addMonths(monthStart(date), dir));
    setDate(shiftDate(date, dir * SPAN[mode]));
  };
  const title = mode === "day" ? prettyDay(date)
    : mode === "month" ? prettyDay(date, { month: "long", year: "numeric" })
    : `${prettyDay(dates[0], { day: "numeric", month: "short" })} to ${prettyDay(dates[dates.length - 1], { day: "numeric", month: "short" })}`;

  const slotAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const h = H0 + Math.floor(((e.clientY - r.top) / PX) * 2) / 2;
    return Math.min(Math.max(h, H0), 23);
  };

  function openDialog(type) {
    setDialog({ type, tid: menu.tid, h: menu.h });
    setMenu(null);
  }
  const openDay = (d) => { setDate(d); setMode("day"); };

  const hoverHandlers = (a) => ({
    onMouseEnter: (e) => { setSlot(null); setHover({ appt: a, x: e.clientX, y: e.clientY }); },
    onMouseMove: (e) => setHover({ appt: a, x: e.clientX, y: e.clientY }),
    onMouseLeave: () => setHover(null),
    onFocus: (e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ appt: a, x: r.right, y: r.top }); },
    onBlur: () => setHover(null),
  });

  const hourLabels = (
    <div style={{ position: "relative", height: (H1 - H0) * PX }}>
      {Array.from({ length: H1 - H0 }, (_, i) => (
        <div key={i} style={{ position: "absolute", top: i * PX + 2, right: 8, fontSize: 11, color: "var(--muted)" }}>
          {String(H0 + i).padStart(2, "0")}:00
        </div>
      ))}
    </div>
  );

  const cats = [...new Set(allAppts.map((x) => x.category || "Other"))].sort();
  const shownAppt = (a) => (filters.showCancelled || !FADED.includes(a.status)) && (!filtered || matches(a, filters));

  return (
    <div style={{ minHeight: "calc(100vh - var(--top))", display: "flex", flexDirection: "column" }}>
      <Nav />
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <header className="cal-bar">
          <button className="pill" onClick={() => setDate(dubaiToday())}>Today</button>
          <div className="cal-date">
            <button aria-label="Previous" onClick={() => step(-1)}>&#8249;</button>
            <label style={{ position: "relative", cursor: "pointer" }}>
              <span>{title}</span>
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick a date"
                style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
            </label>
            <button aria-label="Next" onClick={() => step(1)}>&#8250;</button>
          </div>
          {mode !== "month" && (
            <select value={view} onChange={(e) => setView(e.target.value)} style={ctl} aria-label="Team shown">
              <option value="working">Scheduled team ({(mode === "day" ? day.therapists : allTherapists).filter((t) => !t.off).length})</option>
              <option value="all">All team ({allTherapists.length})</option>
              {allTherapists.map((t) => <option key={t.id} value={t.id}>{t.name}{mode === "day" && t.off ? " (day off)" : ""}</option>)}
            </select>
          )}
          <button className={`pill${filtered ? " pill-dark" : ""}`} onClick={() => setDrawer("filters")} aria-label="Filters">
            Filters{filtered ? ` (${filtered})` : ""}
          </button>
          <div style={{ flex: 1 }} />
          {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
          <button className="pill" onClick={() => reload()} aria-label="Refresh" title="Refresh">&#8635;</button>
          <button className="pill" onClick={() => setDrawer("settings")} aria-label="Calendar settings" title="Calendar settings">&#9881;</button>
          <select value={mode} onChange={(e) => setMode(e.target.value)} style={ctl} aria-label="Calendar view">
            {MODES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <span style={{ position: "relative" }}>
            <button className="pill pill-dark" style={{ height: 38, padding: "0 16px" }} onClick={() => setDrawer(drawer === "add" ? null : "add")} aria-expanded={drawer === "add"}>Add &#9662;</button>
            {drawer === "add" && (
              <>
                <div onClick={() => setDrawer(null)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
                <div className="menu-pop" style={{ right: 0, top: 44, zIndex: 41 }}>
                  {[["single", "Appointment"], ["group", "Group appointment"], ["block", "Blocked time"]].map(([k, label]) => (
                    <button key={k} className="menu-item" onClick={() => {
                      const t = pick(allTherapists).find((x) => !x.off) || allTherapists[0];
                      setDrawer(null);
                      if (!t) return;
                      if (mode !== "day") setMode("day");
                      setDialog({ type: k, tid: t.id, h: 12 });
                    }}>{label}</button>
                  ))}
                  <button className="menu-item" onClick={() => setDrawer("package")}>Sell a package</button>
                  <a className="menu-item" href="/packages?tab=gift&sell=1" style={{ display: "flex", alignItems: "center", textDecoration: "none" }}>Sell a gift card</a>
                </div>
              </>
            )}
          </span>
        </header>
        <OfficeAlerts />

        {error && <div style={{ padding: 16, color: "#a33" }}>Could not load the calendar: {error}</div>}

        {mode === "month" && <MonthGrid date={date} seesRevenue={seesRevenue} onOpenDay={openDay} />}

        {(mode === "3day" || mode === "week") && (
          <div style={{ overflowX: "auto", background: "var(--card)", flex: 1 }}>
            <div style={{ minWidth: 56 + dates.length * 150, display: "grid", gridTemplateColumns: `56px repeat(${dates.length}, minmax(150px, 1fr))`, borderBottom: "1px solid var(--line)", position: "sticky", top: 0, background: "var(--card)", zIndex: 2 }}>
              <div />
              {days.map((d) => {
                const shown = pick(d.therapists);
                const live = d.appts.filter((a) => !FADED.includes(a.status) && shown.some((t) => t.id === a.therapistId));
                return (
                  <button key={d.date} onClick={() => openDay(d.date)} title="Open this day"
                    style={{ textAlign: "left", padding: "10px 8px", border: 0, borderLeft: "1px solid #f0f0f0", background: d.date === dubaiToday() ? "var(--accent-soft)" : "transparent", font: "inherit", color: "var(--ink)" }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{prettyDay(d.date, { weekday: "short", day: "numeric", month: "short" })}</div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      {live.length} bookings, {shown.filter((t) => !t.off).length} working
                    </div>
                  </button>
                );
              })}
            </div>
            <div style={{ minWidth: 56 + dates.length * 150, display: "grid", gridTemplateColumns: `56px repeat(${dates.length}, minmax(150px, 1fr))` }}>
              {hourLabels}
              {days.map((d) => {
                const lanes = pick(d.therapists);
                const n = Math.max(lanes.length, 1);
                const dayHour = (x) => hoursFrom(d.date, x);
                return (
                  <div key={d.date} style={{ position: "relative", height: (H1 - H0) * PX, borderLeft: "1px solid #e3d9d5",
                    background: `repeating-linear-gradient(to bottom, #eeeeee 0 1px, transparent 1px ${PX / 2}px)` }}>
                    {lanes.map((t, i) => d.blocks.filter((b) => b.therapistId === t.id).map((b) => {
                      const top = Math.max(dayHour(b.start), H0), bottom = Math.min(dayHour(b.end), H1);
                      if (bottom <= top) return null;
                      return <div key={b.id} title={`${t.name}: ${BLOCK_KIND[b.kind] || "Blocked"}${b.note ? `, ${b.note}` : ""}`}
                        style={{ position: "absolute", left: `${(i / n) * 100}%`, width: `${100 / n}%`, top: (top - H0) * PX, height: (bottom - top) * PX, background: HATCH }} />;
                    }))}
                    {lanes.map((t, i) => d.appts.filter((a) => a.therapistId === t.id && shownAppt(a)).map((a) => {
                      const cc = catColor(a);
                      const top = (dayHour(a.start) - H0) * PX;
                      const h = Math.max(((a.end - a.start) / 3600000) * PX, 18);
                      return (
                        <button key={a.id} onClick={() => setSelId(a.id)} {...hoverHandlers(a)}
                          aria-label={`${fmt(a.start)} ${a.client} with ${t.name}`}
                          style={{ position: "absolute", left: `calc(${(i / n) * 100}% + 1px)`, width: `calc(${100 / n}% - 2px)`, top, height: h,
                            padding: "2px 3px", textAlign: "left", background: cc.bg, border: 0, borderLeft: `3px solid ${cc.bar}`, borderRadius: 5, overflow: "hidden",
                            fontSize: 10, lineHeight: 1.25, color: "var(--ink)", opacity: FADED.includes(a.status) ? 0.5 : 1,
                            boxShadow: selId === a.id ? "0 0 0 2px var(--accent)" : "none" }}>
                          <b>{n > 3 ? initials(t.name) : t.name}</b> {fmt(a.start)}
                          {n <= 3 && <div>{a.client}</div>}
                        </button>
                      );
                    }))}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {mode === "day" && (
          <div style={{ overflowX: "auto", background: "var(--card)", flex: 1 }}>
            <div style={{ minWidth: 56 + columns.length * 120, display: "grid", gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))`, borderBottom: "1px solid var(--line)", position: "sticky", top: 0, background: "var(--card)", zIndex: 2 }}>
              <div />
              {columns.map((t, i) => (
                <div key={t.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "10px 6px 8px", borderLeft: "1px solid #f0f0f0" }}>
                  <div style={{ width: 46, height: 46, borderRadius: 23, background: AVATAR[i % AVATAR.length], color: "#3b2a30", border: "2px solid #fff", boxShadow: `0 0 0 2px ${t.off ? "#ddd" : "#e6c88f"}`,
                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, opacity: t.off ? 0.5 : 1 }}>
                    {initials(t.name)}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, textAlign: "center" }}>{t.name}</div>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                    {t.off ? "Day off" : `${day.appts.filter((a) => a.therapistId === t.id && !FADED.includes(a.status)).length} bookings`}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ minWidth: 56 + columns.length * 120, position: "relative", display: "grid", gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))` }}>
              {hourLabels}

              {columns.map((t) => (
                <div key={t.id}
                  onMouseMove={(e) => setSlot({ tid: t.id, h: slotAt(e) })}
                  onMouseLeave={() => setSlot(null)}
                  onClick={(e) => setMenu({ tid: t.id, h: slotAt(e), x: e.clientX, y: e.clientY })}
                  style={{
                    position: "relative", height: (H1 - H0) * PX, borderLeft: "1px solid #f0f0f0", cursor: "pointer",
                    background: t.off ? "#fafafa"
                      : `repeating-linear-gradient(to bottom, #eeeeee 0 1px, transparent 1px ${PX / 2}px)`,
                  }}>
                  {slot && slot.tid === t.id && !menu && (
                    <div aria-hidden="true" style={{ position: "absolute", left: 2, right: 2, top: (slot.h - H0) * PX, height: PX / 2, borderRadius: 6, background: "rgba(125,82,96,0.10)", border: "1px dashed #c9a6b4", fontSize: 11, color: "#5e3b47", padding: "2px 6px", overflow: "hidden" }}>
                      {fmtHour(slot.h)} +
                    </div>
                  )}

                  {t.restUntil && (
                    <div title={`Resting until ${fmtHour(t.restUntil)}: 12 hours after last night's last booking`}
                      style={{ position: "absolute", left: 4, right: 4, top: 0, height: (t.restUntil - H0) * PX, background: HATCH, borderRadius: 8, padding: "4px 7px", fontSize: 11, color: "var(--ink-2)", pointerEvents: "none", overflow: "hidden" }}>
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

                  {(() => { const wf = workloadFlags(day.appts.filter((x) => x.therapistId === t.id && !FADED.includes(x.status)));
                    return day.appts.filter((a) => a.therapistId === t.id && shownAppt(a)).map((a) => {
                    const fl = !FADED.includes(a.status) ? wf[a.bookingId] : null;
                    const noTravel = fl && fl.noTravel != null;
                    const st = STATUS[a.status] || STATUS.confirmed;
                    const cc = catColor(a);
                    const top = (hourOf(a.start) - H0) * PX;
                    const h = Math.max(((a.end - a.start) / 3600000) * PX, 28);
                    const pre = (a.setup / 60) * PX;
                    const post = (a.leave / 60) * PX;
                    const faded = FADED.includes(a.status);
                    return (
                      <div key={a.id} onClick={(e) => e.stopPropagation()} onMouseMove={(e) => e.stopPropagation()}>
                        <div aria-hidden="true" style={{ position: "absolute", left: 4, right: 4, top: top - pre, height: pre, background: "#f5f3f4", borderRadius: "6px 6px 0 0" }} />
                        <div aria-hidden="true" style={{ position: "absolute", left: 4, right: 4, top: top + h, height: post, background: "#f5f3f4", borderRadius: "0 0 6px 6px" }} />
                        <button onClick={() => setSelId(a.id)} {...hoverHandlers(a)}
                          style={{
                            position: "absolute", left: 3, right: 3, top, height: h, padding: "3px 6px 3px 8px", textAlign: "left",
                            background: faded ? "#f4f2f2" : cc.bg, border: 0, borderLeft: `4px solid ${faded ? "#c9c3c3" : cc.bar}`, borderRadius: 6, overflow: "hidden", color: "var(--ink)",
                            boxShadow: selId === a.id ? "0 0 0 2px var(--ink)" : "0 1px 0 rgba(0,0,0,0.04)", opacity: faded ? 0.6 : 1,
                            display: "flex", flexDirection: "column", gap: 1, zIndex: 1, textDecoration: faded ? "line-through" : "none",
                          }}>
                          <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#3b3035" }}>
                            {fmt(a.start)} - {fmt(a.end)}
                            <span style={{ marginLeft: "auto", display: "flex", gap: 3, alignItems: "center" }}>
                              {noTravel && <span title={`Only ${fl.noTravel} min after ${fl.after}: keep 1 hour for travel and a break`} style={{ fontSize: 9, fontWeight: 800, padding: "0 4px", borderRadius: 4, background: "#c4314b", color: "#fff" }}>NO TRAVEL TIME</span>}
                              {fl?.needBreak && <span title="After 3 massages in a row she needs a 2-hour break" style={{ fontSize: 9, fontWeight: 800, padding: "0 4px", borderRadius: 4, background: "#8a1f1f", color: "#fff" }}>BREAK NEEDED</span>}
                              {a.isNew && <span title="New client" style={{ fontSize: 9, fontWeight: 800, padding: "0 4px", borderRadius: 4, background: "#2e7d4f", color: "#fff" }}>NEW</span>}
                              {a.extended > 0 && <span title={`Client extended ${a.extended} min`} style={{ fontSize: 9, fontWeight: 800, padding: "0 4px", borderRadius: 4, background: a.extensionOpen ? "#b26b00" : "#7a7173", color: "#fff" }}>+{a.extended}</span>}
                              {a.pickupReady && <span title="Asked for pick-up" style={{ fontSize: 9, fontWeight: 800, padding: "0 4px", borderRadius: 4, background: "#24476b", color: "#fff" }}>PICK UP</span>}
                              <span title={st.label} style={{ width: 8, height: 8, borderRadius: 4, background: st.dot }} />
                            </span>
                          </span>
                          <span style={{ fontSize: 12, fontWeight: 700 }}>{a.client}</span>
                          <span style={{ fontSize: 11, color: "#3b3035" }}>{a.service}</span>
                          {a.labels.length > 0 && (
                            <span style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                              {a.labels.map((l) => LABELS[l] && (
                                <span key={l} style={{ fontSize: 10, padding: "0 6px", borderRadius: 8, background: LABELS[l].bg, color: LABELS[l].fg }}>{LABELS[l].text}</span>
                              ))}
                            </span>
                          )}
                          <span style={{ fontSize: 11, color: "#5b5055" }}>{a.area}</span>
                        </button>
                      </div>
                    );
                  }); })()}
                </div>
              ))}

              {nowTop !== null && nowTop > 0 && nowTop < (H1 - H0) * PX && (
                <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: nowTop, height: 0, borderTop: "2px solid #e0445e", pointerEvents: "none", zIndex: 3 }}>
                  <span style={{ position: "absolute", left: 4, top: -11, fontSize: 10, fontWeight: 700, color: "#e0445e", background: "#fff", border: "1.5px solid #e0445e", borderRadius: 10, padding: "1px 6px" }}>{fmt(new Date())}</span>
                </div>
              )}
            </div>
          </div>
        )}

        <footer style={{ display: "flex", flexWrap: "wrap", gap: 14, padding: "10px 20px", borderTop: "1px solid var(--line)", fontSize: 12, color: "var(--ink-2)" }}>
          {Object.entries(STATUS).slice(0, 5).map(([k, s]) => (
            <span key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: s.dot }} />{s.label}
            </span>
          ))}
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 14, height: 8, background: "#f3f1f2" }} />
            Set-up, leaving and rest time
          </span>
          <span style={{ marginLeft: "auto", color: "var(--muted)" }}>
            {mode === "day" ? "Click an empty slot to book or block" : "Click a day to open it"}
          </span>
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
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--soft)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>{label}</button>
            ))}
          </div>
        </>
      )}

      {dialog && mode === "day" && (dialog.type === "block" ? (
        <BlockDialog dateStr={date} start={dialog.h} therapistId={dialog.tid} day={day}
          onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      ) : (
        <BookingDialog mode={dialog.type} dateStr={date} start={dialog.h} therapistId={dialog.tid} day={day} services={services}
          onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      ))}

      {hover && <HoverCard h={hover} therapist={therapistName(hover.appt.therapistId)} showDate={mode !== "day"} />}

      {sel && (
        <>
          <div className="drawer-back" onClick={() => setSelId(null)} />
          <aside className="drawer" aria-label="Appointment">
            <div className="drawer-head">
              <strong style={{ flex: 1, fontSize: 16 }}>Appointment</strong>
              <button className="pill" aria-label="Close" onClick={() => setSelId(null)} style={{ width: 36, padding: 0 }}>&times;</button>
            </div>
            <div className="drawer-body">
              <Details key={sel.id} a={sel} therapist={therapistName(sel.therapistId)} showDate={mode !== "day"} therapists={allTherapists} onChanged={reload} />
            </div>
          </aside>
        </>
      )}

      {drawer && drawer !== "add" && (
        <>
          <div className="drawer-back" onClick={() => setDrawer(null)} />
          <aside className="drawer" aria-label={DRAWER_TITLE[drawer]}>
            <div className="drawer-head">
              <strong style={{ flex: 1, fontSize: 18 }}>{DRAWER_TITLE[drawer]}</strong>
              <button className="pill" aria-label="Close" onClick={() => setDrawer(null)} style={{ width: 36, padding: 0 }}>&times;</button>
            </div>
            <div className="drawer-body">
              {drawer === "package" && <SellPackage onDone={() => setDrawer(null)} />}
              {drawer === "insights" && (seesRevenue ? <RevenueStrip /> : <p style={{ color: "var(--muted)" }}>Totals are visible to owners and the operations executive.</p>)}
              {drawer === "settings" && (
                <>
                  <b>Customise views</b>
                  {MODES.map(([k, label]) => (
                    <button key={k} className={`pill${mode === k ? " pill-dark" : ""}`} style={{ height: 44, justifyContent: "flex-start", textAlign: "left" }} onClick={() => { setMode(k); setDrawer(null); }}>{label}</button>
                  ))}
                  <b>Size of the calendar</b>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[["S", "Small"], ["M", "Medium"], ["L", "Large"]].map(([k, l]) => (
                      <button key={k} className={`pill${zoom === k ? " pill-dark" : ""}`} onClick={() => setZoom(k)}>{l}</button>
                    ))}
                  </div>
                  <b>Colours</b>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
                    {Object.values(COLORS).map(([bg, bar, l]) => (
                      <span key={l} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ width: 22, height: 14, borderRadius: 4, background: bg, borderLeft: `4px solid ${bar}` }} />{l}
                      </span>
                    ))}
                    <span style={{ color: "var(--muted)" }}>The dot on each appointment is its status:</span>
                    {Object.entries(STATUS).slice(0, 5).map(([k, st]) => (
                      <span key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 5, background: st.dot }} />{st.label}</span>
                    ))}
                  </div>
                </>
              )}
              {drawer === "filters" && (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}>
                    <input type="checkbox" checked={filters.showCancelled} onChange={(e) => setFilters({ ...filters, showCancelled: e.target.checked })} />
                    Show cancelled and no-show appointments
                  </label>
                  <FilterGroup title="Status" options={Object.entries(STATUS).map(([k, v]) => [k, v.label])} value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })} />
                  <FilterGroup title="Services" options={cats.map((c) => [c, c])} value={filters.cats} onChange={(v) => setFilters({ ...filters, cats: v })} />
                  <FilterGroup title="Clients and labels" options={FILTER_LABELS} value={filters.flags} onChange={(v) => setFilters({ ...filters, flags: v })} />
                </>
              )}
            </div>
            {drawer === "filters" && (
              <div className="drawer-foot">
                <button className="pill" onClick={() => setFilters(NO_FILTER)}>Clear filters</button>
                <button className="pill pill-dark" onClick={() => setDrawer(null)}>Apply</button>
              </div>
            )}
          </aside>
        </>
      )}
    </div>
  );
}

const DRAWER_TITLE = { insights: "Performance insights", filters: "All filters", settings: "Calendar settings", package: "Sell a package" };

function FilterGroup({ title, options, value, onChange }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{title}</legend>
      {options.map(([k, label]) => (
        <label key={k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
          <input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

// Quick money view: booked value (after discount, without cancellations) for yesterday, today, this week and this month.
function RevenueStrip() {
  const today = dubaiToday();
  const [totals, setTotals] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const from = [shiftDate(today, -1), weekStart(today), monthStart(today)].sort()[0];
    const to = [shiftDate(weekStart(today), 7), addMonths(monthStart(today), 1)].sort()[1];
    loadTotals(from, to).then(setTotals).catch(() => setFailed(true));
  }, [today]);
  if (failed) return null;
  const sum = (a, b) => Object.entries(totals || {}).filter(([d]) => d >= a && d < b)
    .reduce((s, [, v]) => ({ value: s.value + v.value, bookings: s.bookings + v.bookings }), { value: 0, bookings: 0 });
  const cards = [
    ["Yesterday", sum(shiftDate(today, -1), today)],
    ["Today", sum(today, shiftDate(today, 1))],
    ["This week", sum(weekStart(today), shiftDate(weekStart(today), 7))],
    [prettyDay(today, { month: "long" }), sum(monthStart(today), addMonths(monthStart(today), 1))],
  ];
  return (
    <section aria-label="Booked value" style={{ display: "flex", flexWrap: "wrap", gap: 10, padding: "10px 20px", background: "var(--soft)", borderBottom: "1px solid var(--line)" }}>
      {cards.map(([label, v]) => (
        <div key={label} style={{ flex: "1 1 140px", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12, padding: "8px 12px" }}>
          <div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{totals ? aed(v.value) : "..."}</div>
          <div style={{ fontSize: 11, color: "var(--ink-2)" }}>{totals ? `${v.bookings} bookings` : ""}</div>
        </div>
      ))}
    </section>
  );
}

function MonthGrid({ date, seesRevenue, onOpenDay }) {
  const first = monthStart(date);
  const gridStart = weekStart(first);
  const next = addMonths(first, 1);
  const weeks = Math.ceil(daysBetween(gridStart, next) / 7);
  const gridEnd = shiftDate(gridStart, weeks * 7);
  const [totals, setTotals] = useState({});
  const [error, setError] = useState(null);
  useEffect(() => {
    setTotals({});
    setError(null);
    loadTotals(gridStart, gridEnd).then(setTotals).catch((e) => setError(e.message));
  }, [gridStart, gridEnd]);
  const today = dubaiToday();
  return (
    <div style={{ background: "var(--card)", flex: 1, padding: 12, overflowX: "auto" }}>
      {error && <div style={{ color: "#a33", padding: 8 }}>Could not load the month: {error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(90px, 1fr))", gap: 6, minWidth: 660 }}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} style={{ fontSize: 12, color: "var(--muted)", fontWeight: 600, padding: "0 6px" }}>{d}</div>
        ))}
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const d = shiftDate(gridStart, i);
          const t = totals[d];
          const inMonth = d >= first && d < next;
          return (
            <button key={d} onClick={() => onOpenDay(d)} aria-label={`Open ${prettyDay(d)}`}
              style={{ minHeight: 86, textAlign: "left", padding: 8, borderRadius: 10, font: "inherit", color: "var(--ink)",
                border: d === today ? "2px solid var(--accent)" : "1px solid var(--line)", background: inMonth ? "var(--card)" : "var(--soft)",
                opacity: inMonth ? 1 : 0.6, display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 13, fontWeight: 700 }}>{Number(d.slice(8))}</span>
              {t && t.bookings > 0 && <span style={{ fontSize: 12 }}>{t.bookings} bookings</span>}
              {t && t.bookings > 0 && seesRevenue && <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{aed(t.value)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HoverCard({ h, therapist, showDate }) {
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
      <div style={row}><span style={key}>Time</span><span>{showDate ? `${prettyDay(dayOf(a.start), { weekday: "short", day: "numeric", month: "short" })}, ` : ""}{fmt(a.start)} to {fmt(a.end)} with {therapist}</span></div>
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

function Details({ a, therapist, showDate, therapists, onChanged }) {
  const st = STATUS[a.status] || STATUS.confirmed;
  const week = pregnancyWeek(a.dueDate);
  return (
    <>
      <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.6, textTransform: "uppercase", color: "var(--muted)" }}>
        Booking {a.reference}
      </div>
      <div>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{a.client}</div>
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>{showDate ? `${prettyDay(dayOf(a.start))}, ` : ""}{fmt(a.start)} to {fmt(a.end)} with {therapist}</div>
      </div>
      <div style={{ padding: 12, borderRadius: 12, background: "var(--soft)", fontSize: 13 }}>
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
        {a.addressId && (
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            Building
            <select className="pill" defaultValue={a.building} onChange={async (e) => {
              const v = e.target.value || null;
              const { error } = await supabase.from("client_addresses").update({ building: v }).eq("id", a.addressId);
              if (!error) onChanged();
            }} aria-label="Apartment or villa">
              <option value="">Not set</option><option value="apartment">Apartment (waits inside)</option><option value="villa">Villa</option>
              <option value="hotel">Hotel</option><option value="office">Office</option>
            </select>
          </label>
        )}
      </div>
      {a.notes && <div style={{ fontSize: 13 }}><b>Notes</b><div style={{ color: "var(--ink-2)" }}>{a.notes}</div></div>}
      <BookingActions a={a} therapists={therapists} onChanged={onChanged} />
      {a.thanksToken && <ThanksLink token={a.thanksToken} />}
      <JourneyList bookingId={a.bookingId || a.id} />
      {!FADED.includes(a.status) && (
        <a href={`/checkout?booking=${a.bookingId || a.id}`} className="pill pill-accent"
          style={{ height: 44, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
          {a.status === "checked_out" ? "Invoice and credit note" : a.status === "booked_unpaid" ? "Take payment or check out" : "Checkout"}
        </a>
      )}
    </>
  );
}

// The client's thank-you page (rate, tip, review): copy it into WhatsApp after the treatment.
function ThanksLink({ token }) {
  const [done, setDone] = useState(false);
  const url = typeof window !== "undefined" ? `${window.location.origin}/thanks/${token}` : "";
  return (
    <button className="pill" onClick={() => { try { navigator.clipboard.writeText(url); setDone(true); } catch { window.prompt("Copy this link", url); } }}>
      {done ? "Copied: paste it in WhatsApp" : "Copy the thank-you link (rate, tip, review)"}
    </button>
  );
}

// The steps of this booking as the team tapped them: dropped off, extended, finished, pick me up...
function JourneyList({ bookingId }) {
  const [steps, setSteps] = useState(null);
  useEffect(() => { bookingJourney(bookingId).then(setSteps).catch(() => setSteps([])); }, [bookingId]);
  if (!steps || !steps.length) return null;
  return (
    <div style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 6 }}>
      <b>Journey</b>
      <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4, borderLeft: "2px solid var(--line)", paddingLeft: 10 }}>
        {steps.map((e, i) => {
          const [label, color] = JOURNEY[e.kind] || [e.kind, "#6b6265"];
          return (
            <li key={i}><span style={{ color: "var(--muted)" }}>{fmt(new Date(e.at))}</span> <b style={{ color }}>{label}</b>{e.detail ? `: ${e.detail}` : ""}{e.by_name ? <span style={{ color: "var(--muted)" }}> ({e.by_name})</span> : null}</li>
          );
        })}
      </ol>
    </div>
  );
}

export default function CalendarPage() {
  return <AuthGate><Calendar /></AuthGate>;
}
