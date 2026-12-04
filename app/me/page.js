"use client";

import { useCallback, useEffect, useState } from "react";
import { loadTherapistDay, markFinished, mapsLinks, therapistReady, therapistExtended, tipLines } from "../../lib/team";
import { monthStart, dubaiToday } from "../../lib/time";
import { AuthGate, OFFICE } from "../auth";
import { PhoneShell, timeOf, card, bigButton } from "../team-ui";

const STATUS_TEXT = { booked_unpaid: "Booked", confirmed: "Confirmed", arrived: "Arrived", finished: "Finished", checked_out: "Checked out" };

function Bookings({ date, staffId, t }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [arming, setArming] = useState(null);
  const [asked, setAsked] = useState({}); // item id -> message after asking for the pick-up

  const load = useCallback(() => {
    setError(null);
    return loadTherapistDay(date, staffId).then(setRows).catch((e) => setError(e.message));
  }, [date, staffId]);
  useEffect(() => { setRows(null); load(); }, [load]);

  async function finish(r) {
    if (arming !== r.item_id) { setArming(r.item_id); return; }
    setArming(null);
    try { await markFinished(r.item_id); load(); } catch { setError(t.couldNot); }
  }

  if (error) return <div style={{ ...card, color: "#8a1f1f", background: "#fbe4e4" }}>{error}</div>;
  if (!rows) return <p style={{ color: "var(--muted)" }}>{t.loading}</p>;
  if (!rows.length) return <p style={{ color: "var(--muted)", textAlign: "center", padding: 24 }}>{t.noBookings}</p>;

  // What to prepare: every treatment of the day, couples and extras, in one list.
  const live = rows.filter((r) => !["cancelled", "no_show", "forfeited"].includes(r.status));
  const counts = {};
  for (const r of live) counts[r.service] = (counts[r.service] || 0) + 1;
  const couples = live.filter((r) => r.partner_names).length;
  const prepare = (
    <section key="prepare" style={{ ...card, background: "#f6f3fb", borderColor: "#e3dbf3" }}>
      <b style={{ fontSize: 16 }}>Prepare for this day</b>
      <div style={{ fontSize: 14 }}>{live.length} {live.length === 1 ? "treatment" : "treatments"}{couples ? `, ${couples} with a partner (couple)` : ""}</div>
      <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 14 }}>
        {Object.entries(counts).map(([name, n]) => <li key={name}>{n}x {name}</li>)}
      </ul>
    </section>
  );

  return [prepare, ...rows.map((r) => {
    const links = mapsLinks(r);
    const done = ["finished", "checked_out"].includes(r.status);
    const canFinish = ["confirmed", "arrived", "booked_unpaid"].includes(r.status);
    return (
      <article key={r.item_id} style={{ ...card, opacity: done ? 0.65 : 1 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 24 }}>{timeOf(r.starts_at)}</strong>
          <span style={{ color: "var(--ink-2)" }}>{t.to} {timeOf(r.ends_at)}</span>
          <span style={{ marginInlineStart: "auto", fontSize: 12, padding: "2px 10px", borderRadius: 10, background: "var(--accent-soft)", color: "#5e3b47", fontWeight: 600 }}>
            {STATUS_TEXT[r.status] || r.status}
          </span>
        </div>
        <div style={{ fontSize: 18, fontWeight: 700 }}>
          {r.client_first_name}{r.guest_name ? ` + ${r.guest_name}` : ""}
          {r.is_new && <span style={{ marginInlineStart: 8, fontSize: 11, padding: "2px 8px", borderRadius: 10, background: "#2e7d4f", color: "#fff", verticalAlign: "middle" }}>{t.newClient}</span>}
        </div>
        <div style={{ fontSize: 15, display: "flex", gap: 10, flexWrap: "wrap" }}>
          <span>{r.service}</span>
          {r.price_aed != null && <span style={{ fontWeight: 600 }}>AED {Number(r.price_aed).toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>}
          {r.commission_aed != null && <span style={{ color: "#1f5b36" }}>your commission AED {Number(r.commission_aed).toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>}
        </div>
        {r.partner_names && <div style={{ fontSize: 14 }}><b>{t.with}:</b> {r.partner_names}</div>}
        {(r.pregnancy_week || r.do_not_upsell) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {r.pregnancy_week && <span style={{ fontSize: 13, padding: "4px 10px", borderRadius: 10, background: "#e6eef7", color: "#24476b", fontWeight: 600 }}>
              {t.pregnancy} {r.pregnancy_week}{r.pregnancy_week < 20 ? ` (${t.upperBody})` : ""}</span>}
            {r.do_not_upsell && <span style={{ fontSize: 13, padding: "4px 10px", borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontWeight: 600 }}>{t.noUpsell}</span>}
          </div>
        )}
        {(r.team_notes || r.booking_notes) && (
          <div style={{ fontSize: 14, padding: "8px 10px", borderRadius: 10, background: "var(--soft)" }}>
            <b>{t.notes}:</b> {[r.team_notes, r.booking_notes].filter(Boolean).join(" · ")}
          </div>
        )}
        <div style={{ fontSize: 14 }}>
          <div style={{ fontWeight: 600 }}>{r.area}</div>
          {r.address_text && <div style={{ color: "var(--ink-2)" }}>{r.address_text}</div>}
          {r.access_notes && <div style={{ color: "#6e4300" }}><b>{t.access}:</b> {r.access_notes}</div>}
        </div>
        <div style={{ fontSize: 13, color: "var(--ink-2)", display: "flex", flexDirection: "column", gap: 2 }}>
          <span>{t.droppedBy}: {r.dropoff_at ? `${timeOf(r.dropoff_at)} ${t.by} ${r.dropoff_driver || "-"}` : t.notPlanned}</span>
          <span>{t.pickedBy}: {r.pickup_at ? `${timeOf(r.pickup_at)} ${t.by} ${r.pickup_driver || "-"}` : t.notPlanned}</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <a href={links.google} target="_blank" rel="noreferrer" className="pill" style={{ flex: 1, height: 44, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>{t.maps}</a>
          <a href={links.waze} target="_blank" rel="noreferrer" className="pill" style={{ flex: 1, height: 44, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>{t.waze}</a>
        </div>
        {["confirmed", "arrived", "finished"].includes(r.status) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {[30, 60].map((m) => (
                <button key={m} onClick={async () => {
                  try {
                    const driver = await therapistExtended(r.item_id, m);
                    setAsked({ ...asked, [r.item_id]: `Extension of ${m} min sent to the office.${driver ? ` ${driver} will come later.` : ""} Tap "Pick me up" when you are finished.` });
                  } catch { setError(t.couldNot); }
                }} style={{ ...bigButton, height: 46, fontSize: 15, flex: 1, background: "#e6eef7", color: "#24476b" }}>Client extended {m} min</button>
              ))}
            </div>
            <button onClick={async () => {
              try {
                const driver = await therapistReady(r.item_id, 0);
                setAsked({ ...asked, [r.item_id]: driver ? `${driver} knows you are ready now.` : "The office knows you are ready now and will send a driver or an Uber." });
              } catch { setError(t.couldNot); }
            }} style={{ ...bigButton, height: 50, background: "#24476b", color: "#fff" }}>Pick me up</button>
            {asked[r.item_id] && <div style={{ fontSize: 14, color: "#1f5b36" }}>{asked[r.item_id]}</div>}
          </div>
        )}
        {canFinish && (
          <button onClick={() => finish(r)} style={{ ...bigButton, background: arming === r.item_id ? "#1f5b36" : "var(--ink)", color: "#fff" }}>
            {arming === r.item_id ? t.confirmDone : t.markFinished}
          </button>
        )}
      </article>
    );
  })];
}

// Her own tips this month: the tip, the bank fee and what she receives, one line each.
function MyTips({ staffId, t }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { tipLines(monthStart(dubaiToday()), dubaiToday(), staffId).then(setRows).catch(() => setRows([])); }, [staffId]);
  if (!rows) return null;
  const sum = (k) => rows.reduce((n, r) => n + Number(r[k]), 0);
  const aed = (n) => `AED ${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <section style={{ ...card, background: "#f2f8f4", borderColor: "#d7eadc" }}>
      <b style={{ fontSize: 16 }}>My tips this month</b>
      {!rows.length && <span style={{ fontSize: 14, color: "var(--muted)" }}>No tips yet this month.</span>}
      {rows.map((r) => (
        <div key={r.sale_line_id} style={{ fontSize: 14, display: "grid", gridTemplateColumns: "1fr auto", gap: 2 }}>
          <span>{new Date(r.paid_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dubai" })} · {r.client_first_name || "Client"}</span><b>{aed(r.tip_aed)}</b>
          {Number(r.fee_aed) > 0 && <><span style={{ color: "var(--muted)" }}>Bank fee {r.fee_pct}%</span><span style={{ color: "#8a1f1f" }}>- {aed(r.fee_aed)}</span></>}
        </div>
      ))}
      {rows.length > 0 && <div style={{ display: "flex", borderTop: "1px solid #d7eadc", paddingTop: 6, fontSize: 15 }}><b style={{ flex: 1 }}>You receive</b><b>{aed(sum("net_aed"))}</b></div>}
    </section>
  );
}

export default function TherapistPage() {
  return (
    <AuthGate allow={["therapist", ...OFFICE]}>
      <PhoneShell role="therapist" title="My bookings">
        {(p) => <><Bookings {...p} /><MyTips staffId={p.staffId} t={p.t} /></>}
      </PhoneShell>
    </AuthGate>
  );
}
