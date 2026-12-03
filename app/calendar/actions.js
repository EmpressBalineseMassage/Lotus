"use client";

import { useState } from "react";
import { changeBooking } from "../../lib/areas";
import { isDemo } from "../../lib/supabase";
import { TZ, fmt } from "../../lib/time";
import { useStaff, loginRequired } from "../auth";

const field = { height: 36, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };
const DONE = ["checked_out", "cancelled", "no_show", "forfeited"];

// Confirm, move, cancel or mark a no-show. Within 3 hours of the start a cancellation is forfeited
// and a move needs an owner.
export default function BookingActions({ a, therapists, onChanged }) {
  const { staff } = useStaff();
  // owners and the operations executive may make an exception to the 3-hour rule
  const canExcept = !loginRequired || ["owner", "va"].includes(staff?.role);
  const [mode, setMode] = useState(null); // "move" | "cancel" | "no_show"
  const [date, setDate] = useState(a.start.toLocaleDateString("en-CA", { timeZone: TZ }));
  const [time, setTime] = useState(fmt(a.start));
  const [therapistId, setTherapistId] = useState(a.therapistId);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (DONE.includes(a.status)) return null;

  const late = Date.now() > a.start.getTime() - 3 * 3600000;
  const bookingId = a.bookingId || a.id;

  async function run(action) {
    setBusy(true); setMsg(null);
    try {
      const opts = { reason: reason.trim() || null, override };
      if (action === "move") {
        const start = new Date(`${date}T${time}:00+04:00`);
        opts.start = start.getTime() !== a.start.getTime() ? start : null;
        opts.therapistMap = therapistId !== a.therapistId && a.id ? { [a.id]: therapistId } : null;
      }
      const result = await changeBooking(bookingId, action, opts);
      setMsg({ ok: isDemo ? "Sample mode: nothing is saved." : { cancelled: "Booking cancelled.", forfeited: "Cancelled within 3 hours: the booking is forfeited.", no_show: "Marked as no-show.", confirmed: "Booking confirmed.", moved: "Booking moved. Check the drivers page for the new times." }[result] });
      setMode(null);
      onChanged?.();
    } catch (e) { setMsg({ error: e.message }); } finally { setBusy(false); }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {a.status === "booked_unpaid" && <button className="pill" disabled={busy} onClick={() => run("confirm")}>Mark confirmed</button>}
        <button className={`pill${mode === "move" ? " pill-dark" : ""}`} onClick={() => setMode(mode === "move" ? null : "move")}>Move</button>
        <button className={`pill${mode === "cancel" ? " pill-dark" : ""}`} onClick={() => setMode(mode === "cancel" ? null : "cancel")}>Cancel</button>
        {a.start < new Date() && <button className={`pill${mode === "no_show" ? " pill-dark" : ""}`} onClick={() => setMode(mode === "no_show" ? null : "no_show")}>No-show</button>}
      </div>

      {mode && late && mode !== "no_show" && (
        <div style={{ fontSize: 13, padding: "8px 10px", borderRadius: 10, background: "#fff3de", color: "#6e4300" }}>
          Less than 3 hours to go. {mode === "cancel" ? "Cancelling now forfeits the booking (the client pays or loses the session)." : "Moving needs an exception from the operations executive or an owner."}
          {canExcept && (
            <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Exception: {mode === "cancel" ? "cancel without forfeit" : "allow the move"}
            </label>
          )}
        </div>
      )}

      {mode === "move" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} aria-label="New date" />
            <input type="time" step={1800} value={time} onChange={(e) => setTime(e.target.value)} style={{ ...field, width: 110 }} aria-label="New start time" />
          </div>
          <select value={therapistId} onChange={(e) => setTherapistId(e.target.value)} style={field} aria-label="Therapist">
            {therapists.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {a.couple && <span style={{ fontSize: 12, color: "var(--muted)" }}>All treatments in this booking move together; the therapist change is for this treatment only.</span>}
        </div>
      )}
      {mode && (
        <>
          <input placeholder={mode === "move" ? "Why (optional)" : "Reason"} value={reason} onChange={(e) => setReason(e.target.value)} style={field} aria-label="Reason" />
          <button className="pill pill-accent" disabled={busy || (mode === "move" && late && !override)}
            onClick={() => run(mode)}>
            {busy ? "Saving..." : mode === "move" ? "Save the move" : mode === "cancel" ? (late && !override ? "Cancel and forfeit" : "Cancel booking") : "Mark no-show"}
          </button>
        </>
      )}
      {msg?.ok && <div style={{ fontSize: 13, color: "#1f5b36" }}>{msg.ok}</div>}
      {msg?.error && <div style={{ fontSize: 13, color: "#8a1f1f" }}>{msg.error}</div>}
    </div>
  );
}
