"use client";

import { useCallback, useEffect, useState } from "react";
import { loadTeam, saveStaff, savePay, saveVehicle, loadAllServices, saveService, loadBusiness, saveBusiness, loadHolidays, addHoliday, removeHoliday, ROLES, WEEKDAYS } from "../../lib/settings";
import { isDemo } from "../../lib/supabase";
import { loadAreas, saveArea, saveRushHours } from "../../lib/areas";
import { loadHistory, changedFields, exportAll, TABLE_NAMES } from "../../lib/history";
import { TZ } from "../../lib/time";
import Nav from "../nav";
import { AuthGate, useStaff, loginRequired } from "../auth";

const field = { height: 36, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };
const box = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
const aed = (n) => `AED ${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function Msg({ error, ok }) {
  if (error) return <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>;
  if (ok) return <div style={{ padding: 10, borderRadius: 10, background: "#e8f3ec", color: "#1f5b36", fontSize: 14 }}>{ok}</div>;
  return null;
}

function MemberForm({ m, pay, seesPay, isOwner, vehicles, onSaved, onCancel }) {
  const [f, setF] = useState(m);
  const [p, setP] = useState(pay || { commission_pct: m.role === "therapist" ? 5 : 0, monthly_salary_aed: "", holiday_overtime_aed: m.role === "va" ? 0 : 50, notes: "" });
  const [error, setError] = useState(null);
  const toggleDay = (d) => setF({ ...f, weekly_day_off: f.weekly_day_off.includes(d) ? f.weekly_day_off.filter((x) => x !== d) : [...f.weekly_day_off, d].sort() });
  async function save(e) {
    e.preventDefault(); setError(null);
    try {
      await saveStaff(f);
      if (isOwner && f.id && ["therapist", "driver", "ops_coordinator", "va"].includes(f.role)) await savePay(f.id, p);
      onSaved();
    } catch (err) { setError(err.message); }
  }
  const canPay = ["therapist", "driver", "ops_coordinator", "va"].includes(f.role);
  return (
    <form onSubmit={save} style={{ ...box, border: "1px dashed var(--line-2)" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input required placeholder="Name the team uses" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} style={{ ...field, flex: "1 1 160px" }} aria-label="Name the team uses" />
        <input required placeholder="Full name (as on bank transfers)" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} style={{ ...field, flex: "2 1 220px" }} aria-label="Full name" />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} style={field} aria-label="Role" disabled={!isOwner}>
          {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input type="email" placeholder="Email (for the login link)" value={f.email || ""} onChange={(e) => setF({ ...f, email: e.target.value })} style={{ ...field, flex: "2 1 220px" }} aria-label="Email" />
        <input placeholder="Phone" value={f.phone || ""} onChange={(e) => setF({ ...f, phone: e.target.value })} style={{ ...field, flex: "1 1 150px" }} aria-label="Phone" />
        <select value={f.preferred_language} onChange={(e) => setF({ ...f, preferred_language: e.target.value })} style={field} aria-label="Language">
          <option value="en">English</option><option value="ar">Arabic</option>
        </select>
      </div>
      {["therapist", "driver"].includes(f.role) && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
          Weekly day off:
          {WEEKDAYS.map((d, i) => (
            <button type="button" key={d} onClick={() => toggleDay(i)} className={`pill${f.weekly_day_off.includes(i) ? " pill-dark" : ""}`} style={{ height: 32 }} aria-pressed={f.weekly_day_off.includes(i)}>{d}</button>
          ))}
        </div>
      )}
      {seesPay && canPay && f.id && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: 10, borderRadius: 10, background: "var(--soft)", fontSize: 13 }}>
          <b>Pay</b> <span style={{ color: "var(--muted)" }}>(only owners see this)</span>
          {f.role === "therapist" && <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Commission <input inputMode="decimal" value={p.commission_pct} onChange={(e) => setP({ ...p, commission_pct: e.target.value })} style={{ ...field, width: 70 }} disabled={!isOwner} aria-label="Commission percent" />%</label>}
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Salary AED <input inputMode="decimal" value={p.monthly_salary_aed} onChange={(e) => setP({ ...p, monthly_salary_aed: e.target.value })} style={{ ...field, width: 100 }} disabled={!isOwner} aria-label="Monthly salary" />/month</label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Public holiday extra AED <input inputMode="decimal" value={p.holiday_overtime_aed} onChange={(e) => setP({ ...p, holiday_overtime_aed: e.target.value })} style={{ ...field, width: 80 }} disabled={!isOwner} aria-label="Public holiday extra per day worked" />per public holiday worked</label>
        </div>
      )}
      {f.role === "driver" && f.id && (
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>Usual car: {vehicles.find((v) => v.default_driver_id === f.id)?.name || "none"} (set under Cars)</div>
      )}
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
        <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} disabled={!isOwner} /> Works at Empress (untick when someone leaves; their history stays)
      </label>
      {error && <Msg error={error} />}
      <div style={{ display: "flex", gap: 8 }}>
        {isOwner && <button className="pill pill-accent">Save</button>}
        <button type="button" className="pill" onClick={onCancel}>{isOwner ? "Cancel" : "Close"}</button>
      </div>
    </form>
  );
}

function Team({ isOwner }) {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState(null);
  const [showFormer, setShowFormer] = useState(false);
  const load = useCallback(() => loadTeam().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <Msg error={error} />;
  const groups = ["owner", "ops_coordinator", "va", "therapist", "driver"];
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Msg error={error} />
      <div style={{ display: "flex", gap: 8 }}>
        {isOwner && <button className="pill pill-accent" onClick={() => setEdit({ display_name: "", full_name: "", role: "therapist", email: "", phone: "", preferred_language: "en", weekly_day_off: [], active: true })}>+ Add team member</button>}
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginLeft: "auto" }}><input type="checkbox" checked={showFormer} onChange={(e) => setShowFormer(e.target.checked)} /> Show former team members</label>
      </div>
      {edit && !edit.id && <MemberForm m={edit} seesPay={isOwner} isOwner={isOwner} vehicles={data.vehicles} onSaved={() => { setEdit(null); load(); }} onCancel={() => setEdit(null)} />}
      {groups.map((g) => {
        const people = data.staff.filter((s) => s.role === g && (showFormer || s.active));
        if (!people.length) return null;
        return (
          <div key={g} style={box}>
            <h2 style={{ margin: 0, fontSize: 15 }}>{ROLES[g]}s</h2>
            {people.map((s) => edit?.id === s.id ? (
              <MemberForm key={s.id} m={edit} pay={data.pay[s.id]} seesPay={isOwner} isOwner={isOwner} vehicles={data.vehicles} onSaved={() => { setEdit(null); load(); }} onCancel={() => setEdit(null)} />
            ) : (
              <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14, opacity: s.active ? 1 : 0.5, paddingBottom: 6, borderBottom: "1px solid #f1ebe8" }}>
                <b style={{ minWidth: 120 }}>{s.display_name}</b>
                {s.full_name !== s.display_name && <span style={{ color: "var(--ink-2)" }}>{s.full_name}</span>}
                {["therapist", "driver"].includes(s.role) && <span style={{ fontSize: 12, color: "var(--muted)" }}>off: {s.weekly_day_off.map((d) => WEEKDAYS[d]).join(", ") || "-"}</span>}
                {isOwner && s.role === "therapist" && data.pay[s.id] && <span style={{ fontSize: 12, color: "var(--muted)" }}>{Number(data.pay[s.id].commission_pct)}% commission</span>}
                <span style={{ fontSize: 12, color: s.auth_user_id ? "#1f5b36" : "var(--muted)" }}>{s.auth_user_id ? "has logged in" : s.email ? `login: ${s.email}` : "no login email"}</span>
                <button className="pill" style={{ marginLeft: "auto", height: 30 }} onClick={() => setEdit({ ...s, weekly_day_off: s.weekly_day_off || [] })}>{isOwner ? "Edit" : "View"}</button>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

function Cars({ isOwner }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => loadTeam().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <Msg error={error} />;
  const drivers = data.staff.filter((s) => s.role === "driver" && s.active);
  const save = async (v) => { setError(null); try { await saveVehicle(v); load(); } catch (e) { setError(e.message); } };
  return (
    <section style={box}>
      <Msg error={error} />
      {data.vehicles.map((v) => (
        <div key={v.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>
          <b style={{ minWidth: 100 }}>{v.name}</b>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Seats for therapists
            <input inputMode="numeric" defaultValue={v.therapist_capacity} onBlur={(e) => Number(e.target.value) !== v.therapist_capacity && save({ ...v, therapist_capacity: e.target.value })} style={{ ...field, width: 60 }} disabled={!isOwner} aria-label={`Seats in ${v.name}`} /></label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Usual driver
            <select value={v.default_driver_id || ""} onChange={(e) => save({ ...v, default_driver_id: e.target.value })} style={field} disabled={!isOwner} aria-label={`Usual driver of ${v.name}`}>
              <option value="">None</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.display_name}</option>)}
            </select></label>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={v.active} onChange={(e) => save({ ...v, active: e.target.checked })} disabled={!isOwner} /> In use</label>
        </div>
      ))}
      {isOwner && (
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); const n = e.currentTarget.carname.value.trim(); if (n) { save({ name: n, therapist_capacity: 2 }); e.currentTarget.reset(); } }}>
          <input name="carname" placeholder="New car name" style={field} aria-label="New car name" /><button className="pill">Add car</button>
        </form>
      )}
    </section>
  );
}

function Prices({ isOwner }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);
  const load = useCallback(() => loadAllServices().then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function save(s, patch) {
    setError(null); setOk(null);
    try { await saveService({ ...s, ...patch }); setOk(`${s.name} ${s.duration_min} min saved.`); load(); } catch (e) { setError(e.message); }
  }
  const cats = [...new Set(rows.map((r) => r.category))];
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Msg error={error} ok={ok} />
      <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>Prices include VAT. Couple prices follow the rule (both prices minus AED 25, fixed Harmony and Mum and partner prices). Changes apply to new checkouts.</p>
      {cats.map((c) => (
        <div key={c} style={box}>
          <h2 style={{ margin: 0, fontSize: 15, textTransform: "capitalize" }}>{c}</h2>
          {rows.filter((r) => r.category === c).map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 14, opacity: s.active ? 1 : 0.5 }}>
              <span style={{ flex: "1 1 260px" }}>{s.name} <span style={{ color: "var(--muted)" }}>{s.duration_min} min</span></span>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}>AED
                <input inputMode="decimal" defaultValue={s.price_aed} key={`${s.id}-${s.price_aed}`} disabled={!isOwner} style={{ ...field, width: 90 }} aria-label={`Price of ${s.name} ${s.duration_min} min`}
                  onBlur={(e) => Number(e.target.value) !== s.price_aed && Number(e.target.value) > 0 && save(s, { price_aed: e.target.value })} /></label>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Book
                <input inputMode="numeric" defaultValue={s.min_notice_hours} key={`${s.id}-n${s.min_notice_hours}`} disabled={!isOwner} style={{ ...field, width: 50 }} aria-label={`Notice hours for ${s.name}`}
                  onBlur={(e) => Number(e.target.value) !== s.min_notice_hours && save(s, { min_notice_hours: e.target.value })} />h ahead</label>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={s.active} disabled={!isOwner} onChange={(e) => save(s, { active: e.target.checked })} /> On menu</label>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function Business({ isOwner }) {
  const [b, setB] = useState(null);
  const [msg, setMsg] = useState({});
  const [holidays, setHolidays] = useState([]);
  const [newDay, setNewDay] = useState({ day: "", name: "" });
  const loadH = useCallback(() => loadHolidays().then(setHolidays).catch(() => {}), []);
  useEffect(() => { loadBusiness().then(setB).catch((e) => setMsg({ error: e.message })); loadH(); }, [loadH]);
  if (!b) return <Msg error={msg.error} />;
  const set = (k) => (e) => setB({ ...b, [k]: e.target.value });
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <form style={box} onSubmit={async (e) => { e.preventDefault(); try { await saveBusiness(b); setMsg({ ok: "Saved. New invoices use these details." }); } catch (err) { setMsg({ error: err.message }); } }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>On every tax invoice</h2>
        <Msg {...msg} />
        {[["trading_name", "Trading name"], ["legal_name", "Legal name"], ["trn", "VAT registration number (TRN)"], ["email", "Email"], ["phone", "Phone"],
          ["invoice_from_email", "Invoices are e-mailed from"], ["base_address", "Where the team starts (for Uber pick-ups)"]].map(([k, l]) => (
          <label key={k} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>{l}
            <input value={b[k] || ""} onChange={set(k)} style={field} disabled={!isOwner} /></label>
        ))}
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>Address
          <textarea rows={2} value={b.address || ""} onChange={set("address")} style={{ ...field, height: "auto", padding: 8 }} disabled={!isOwner} /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>Footer (e.g. bank details, thank-you line)
          <textarea rows={2} value={b.invoice_footer || ""} onChange={set("invoice_footer")} style={{ ...field, height: "auto", padding: 8 }} disabled={!isOwner} /></label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
          <input type="checkbox" checked={!!b.show_commission_to_therapists} onChange={(e) => setB({ ...b, show_commission_to_therapists: e.target.checked })} disabled={!isOwner} />
          Show therapists their commission per booking in their phone screen (they always see the price)
        </label>
        <h2 style={{ margin: "8px 0 0", fontSize: 15 }}>Bank fee per payment method (taken off tips)</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {[["card_link", "Payment link (Ziina / Wio)"], ["card_terminal", "Card machine"], ["bank_transfer", "Bank transfer"], ["other", "Tabby / other"]].map(([k, l]) => (
            <label key={k} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>{l} %
              <input inputMode="decimal" value={(b.payment_fee_pct || {})[k] ?? ""} disabled={!isOwner} style={{ ...field, width: 120 }}
                onChange={(e) => setB({ ...b, payment_fee_pct: { ...(b.payment_fee_pct || {}), [k]: e.target.value === "" ? 0 : Number(e.target.value.replace(",", ".")) || 0 } })} /></label>
          ))}
        </div>
        <h2 style={{ margin: "8px 0 0", fontSize: 15 }}>Thank-you page after the treatment</h2>
        {[["google_review_url", "Google review link"], ["tripadvisor_review_url", "TripAdvisor review link"], ["tripadvisor_reward", "Thank-you reward for a TripAdvisor review"]].map(([k, l]) => (
          <label key={k} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>{l}
            <input value={b[k] || ""} onChange={set(k)} style={field} disabled={!isOwner} /></label>
        ))}
        <h2 style={{ margin: "8px 0 0", fontSize: 15 }}>Messages to the team</h2>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>New, changed and cancelled bookings and tips. Phone notifications are free: each therapist taps &quot;Turn on notifications&quot; once on her LOTUS phone page. WhatsApp costs money per message, so it is only a backup.
          <select value={b.team_notify_mode || "off"} onChange={set("team_notify_mode")} style={field} disabled={!isOwner}>
            <option value="off">Off (until LOTUS goes live)</option><option value="push">Phone notifications only (free)</option><option value="on">Phone notifications, WhatsApp only for anyone without them</option>
          </select></label>
        <h2 style={{ margin: "8px 0 0", fontSize: 15 }}>WhatsApp reminders (3 hours before, with the client&apos;s address)</h2>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>Reminders
          <select value={b.reminders_mode || "off"} onChange={set("reminders_mode")} style={field} disabled={!isOwner}>
            <option value="off">Off</option><option value="test">Test: send only to the test phone below</option><option value="on">On: send to every client</option>
          </select></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>Test phone (with +971)
          <input value={b.reminders_test_phone || ""} onChange={set("reminders_test_phone")} style={field} disabled={!isOwner} placeholder="+9715..." /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)" }}>WhatsApp template name (approved in Respond)
          <input value={b.reminders_template || ""} onChange={set("reminders_template")} style={field} disabled={!isOwner} /></label>
        {isOwner && <button className="pill pill-accent" style={{ alignSelf: "flex-start" }}>Save</button>}
      </form>
      <div style={box}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Public holidays</h2>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Bookings on these days get the public holiday extra in payroll. Islamic holidays move with the moon: adjust when they are announced.</p>
        {holidays.map((h) => (
          <div key={h.day} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
            <span style={{ minWidth: 130 }}>{new Date(`${h.day}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: TZ })}</span>
            <span>{h.name}</span>
            {isOwner && <button className="pill" style={{ marginLeft: "auto", height: 30 }} onClick={() => removeHoliday(h.day).then(loadH)}>Remove</button>}
          </div>
        ))}
        {isOwner && (
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); if (newDay.day && newDay.name) addHoliday(newDay.day, newDay.name).then(() => { setNewDay({ day: "", name: "" }); loadH(); }); }}>
            <input type="date" value={newDay.day} onChange={(e) => setNewDay({ ...newDay, day: e.target.value })} style={field} aria-label="Holiday date" />
            <input placeholder="Name" value={newDay.name} onChange={(e) => setNewDay({ ...newDay, name: e.target.value })} style={field} aria-label="Holiday name" />
            <button className="pill">Add holiday</button>
          </form>
        )}
      </div>
    </section>
  );
}

function Areas({ isOwner }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("");
  const [rush, setRush] = useState("");
  const load = useCallback(() => loadAreas(true).then((d) => { setData(d); setRush((d.rules.rush_hours || []).join(", ")); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const save = async (a, patch) => { setError(null); try { await saveArea({ ...a, ...patch }); load(); } catch (e) { setError(e.message); } };
  if (!data) return <Msg error={error} />;
  const rows = data.areas.filter((a) => !filter || a.name.toLowerCase().includes(filter.toLowerCase()));
  const open = data.areas.filter((a) => !a.approved).length;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Msg error={error} />
      <div style={box}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>
          The booking screen warns when a booking under 2 hours away is not within 20 minutes of JVC, and when a team would arrive in a rush-hour area during rush hour.
          This list is a first draft: {open ? `${open} areas still need your check.` : "all areas are checked."}
        </p>
        <form style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}
          onSubmit={async (e) => { e.preventDefault(); try { await saveRushHours(rush.split(",").map((x) => x.trim()).filter((x) => /^\d\d:\d\d-\d\d:\d\d$/.test(x))); load(); } catch (err) { setError(err.message); } }}>
          Rush hours <input value={rush} onChange={(e) => setRush(e.target.value)} style={{ ...field, width: 220 }} disabled={!isOwner} aria-label="Rush hours" />
          {isOwner && <button className="pill">Save</button>}
          <span style={{ color: "var(--muted)" }}>e.g. 07:00-10:00, 16:00-20:00</span>
        </form>
      </div>
      <div style={box}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input placeholder="Find an area" value={filter} onChange={(e) => setFilter(e.target.value)} style={field} aria-label="Find an area" />
          {isOwner && (
            <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); const n = e.currentTarget.areaname.value.trim(); if (n) { save({ name: n, approved: true }, {}); e.currentTarget.reset(); } }}>
              <input name="areaname" placeholder="New area" style={field} aria-label="New area" /><button className="pill">Add</button>
            </form>
          )}
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
            <thead><tr style={{ fontSize: 12, color: "var(--muted)", textAlign: "left" }}>
              <th style={{ padding: 6 }}>Area</th><th>Within 20 min of JVC</th><th>Avoid in rush hour</th><th>Outside Dubai</th><th>Checked</th>
            </tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} style={{ borderTop: "1px solid #f1ebe8", background: a.approved ? "transparent" : "#fffaf0" }}>
                  <td style={{ padding: 6 }}>{a.name}</td>
                  {["near_jvc", "rush_hour_avoid", "outside_dubai", "approved"].map((k) => (
                    <td key={k}><input type="checkbox" checked={!!a[k]} disabled={!isOwner} onChange={(e) => save(a, { [k]: e.target.checked })} aria-label={`${a.name}: ${k}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const show = (v) => (v == null || v === "" ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v));
const label = (r) => {
  const d = r.new_data || r.old_data || {};
  return [d.first_name, d.last_name].filter(Boolean).join(" ") || d.display_name || d.reference || d.number || d.name || d.code || d.label || d.area || "";
};

function History() {
  const [table, setTable] = useState("");
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null);
  useEffect(() => { setRows(null); loadHistory({ table }).then(setRows).catch((e) => setError(e.message)); }, [table]);
  const more = () => rows?.length && loadHistory({ table, before: rows[rows.length - 1].changed_at }).then((r) => setRows([...rows, ...r])).catch((e) => setError(e.message));
  const visible = (rows || []).filter((r) => !q || JSON.stringify([r.new_data, r.old_data, r.who]).toLowerCase().includes(q.toLowerCase()));
  async function download() {
    setError(null); setProgress("Starting...");
    try { await exportAll((t, n) => setProgress(`${t}: ${n} rows`)); setProgress("Downloaded."); } catch (e) { setError(e.message); setProgress(null); }
  }
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <Msg error={error} />
      <div style={box}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Download all data</h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>One file with every client, booking, invoice, package and setting. Keep it somewhere safe: it holds client details.</p>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="pill pill-accent" onClick={download} disabled={progress && progress !== "Downloaded."}>Download everything</button>
          {progress && <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{progress}</span>}
        </div>
      </div>
      <div style={box}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <h2 style={{ margin: "0 8px 0 0", fontSize: 15 }}>Who changed what</h2>
          <select value={table} onChange={(e) => setTable(e.target.value)} style={field} aria-label="Kind of record">
            <option value="">Everything</option>
            {[...new Set(Object.keys(TABLE_NAMES))].map((t) => <option key={t} value={t}>{TABLE_NAMES[t]} ({t})</option>)}
          </select>
          <input placeholder="Find a name, number or value" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...field, flex: 1, minWidth: 180 }} aria-label="Find in history" />
        </div>
        {!rows && <p style={{ margin: 0, color: "var(--muted)" }}>Loading...</p>}
        {visible.map((r) => {
          const changes = changedFields(r);
          return (
            <div key={r.id} style={{ fontSize: 13, padding: "8px 0", borderTop: "1px solid #f1ebe8", display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span style={{ color: "var(--muted)", minWidth: 130 }}>{new Date(r.changed_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" })}</span>
                <b>{r.who}</b>
                <span>{r.action === "insert" ? "added" : r.action === "delete" ? "deleted" : "changed"} {TABLE_NAMES[r.table_name] || r.table_name}</span>
                <span style={{ color: "var(--ink-2)" }}>{label(r)}</span>
              </div>
              {changes.slice(0, 6).map((c) => (
                <div key={c.field} style={{ color: "var(--ink-2)", paddingLeft: 138 }}>{c.field.replace(/_/g, " ")}: {show(c.from)} &rarr; {show(c.to)}</div>
              ))}
            </div>
          );
        })}
        {rows && rows.length >= 200 && <button className="pill" style={{ alignSelf: "flex-start" }} onClick={more}>Older changes</button>}
      </div>
    </section>
  );
}

function Settings() {
  const { staff } = useStaff();
  const isOwner = !loginRequired || staff?.role === "owner";
  const [tab, setTab] = useState("team");
  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <Nav />
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>
      <main style={{ maxWidth: 1000, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h1 style={{ margin: "0 12px 0 0", fontSize: 24 }}>Settings</h1>
          {[["team", "Team"], ["cars", "Cars"], ["prices", "Prices"], ["areas", "Areas and rush hour"], ["business", "Business and holidays"], ...(isOwner ? [["history", "History and download"]] : [])].map(([k, l]) => (
            <button key={k} className={`pill${tab === k ? " pill-dark" : ""}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        {!isOwner && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Only Amna and Mohamed can change these.</p>}
        {tab === "team" && <Team isOwner={isOwner} />}
        {tab === "cars" && <Cars isOwner={isOwner} />}
        {tab === "prices" && <Prices isOwner={isOwner} />}
        {tab === "areas" && <Areas isOwner={isOwner} />}
        {tab === "business" && <Business isOwner={isOwner} />}
        {tab === "history" && isOwner && <History />}
      </main>
    </div>
  );
}

export default function SettingsPage() {
  return <AuthGate><Settings /></AuthGate>;
}
