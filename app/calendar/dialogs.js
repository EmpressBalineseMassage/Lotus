"use client";

import { useEffect, useMemo, useState } from "react";
import { allocationHint, createBlock, createBooking, searchClients } from "../../lib/data";
import { atHour, fmtHour } from "../../lib/time";
import { lateStart, EVENING_SURCHARGE_FROM, EVENING_SURCHARGE_AED } from "../../lib/rules";
import { loadAreas, areaWarnings } from "../../lib/areas";
import ClientHistory from "../client-history";
import { workloadWarnings } from "../../lib/rules";

const HOURS = Array.from({ length: 27 }, (_, i) => 10 + i * 0.5); // 10:00 to 23:00
const LABEL_OPTIONS = [["outside_dubai", "Outside Dubai"], ["gift_card", "Paid by gift card"], ["package", "Package"], ["cash", "Cash"], ["vip", "VIP"]];
const field = { height: 38, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)", width: "100%" };
const lbl = { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 };

// New appointment and blocked time open as a panel on the right, over the calendar (like Fresha).
function Shell({ title, onClose, children, footer }) {
  return (
    <>
      <div className="drawer-back" onMouseDown={onClose} />
      <div role="dialog" aria-modal="true" aria-label={title} className="drawer drawer-wide">
        <div className="drawer-head">
          <h2 style={{ margin: 0, fontSize: 20, flex: 1 }}>{title}</h2>
          <button aria-label="Close" onClick={onClose} className="pill" style={{ width: 36, padding: 0 }}>&times;</button>
        </div>
        <div className="drawer-body">{children}</div>
        <div className="drawer-foot">{footer}</div>
      </div>
    </>
  );
}

function HourSelect({ value, onChange, label }) {
  return (
    <label style={lbl}>{label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} style={field}>
        {HOURS.map((h) => <option key={h} value={h}>{fmtHour(h)}</option>)}
      </select>
    </label>
  );
}

// Problems with a proposed time for one therapist: day off, rest, block, overlap.
export function conflictsFor(day, therapistId, startH, endH, dateStr) {
  const t = day.therapists.find((x) => x.id === therapistId);
  const out = [];
  if (!t) return out;
  if (t.off) out.push(`${t.name} has her day off`);
  if (t.restUntil && startH < t.restUntil) out.push(`${t.name} is resting until ${fmtHour(t.restUntil)} (12 hours after last night's booking)`);
  const s = atHour(dateStr, startH), e = atHour(dateStr, endH);
  for (const b of day.blocks.filter((x) => x.therapistId === therapistId)) {
    if (b.start < e && b.end > s) out.push(`${t.name} is blocked${b.note ? `: ${b.note}` : ""}`);
  }
  for (const a of day.appts.filter((x) => x.therapistId === therapistId && !["cancelled", "no_show", "forfeited"].includes(x.status))) {
    const as = new Date(a.start.getTime() - a.setup * 60000), ae = new Date(a.end.getTime() + a.leave * 60000);
    if (as < e && ae > s) out.push(`${t.name} already has ${a.client} around this time`);
  }
  return out;
}

export function BookingDialog({ mode, dateStr, start, therapistId, day, services, onClose, onSaved }) {
  const group = mode === "group";
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [client, setClient] = useState(null);
  const [newClient, setNewClient] = useState({ firstName: "", lastName: "", phone: "" });
  const [addressId, setAddressId] = useState("");
  const [newAddress, setNewAddress] = useState({ area: "", text: "", outsideDubai: false });
  const [startH, setStartH] = useState(start);
  const working = day.therapists.filter((t) => !t.off);
  const firstOther = working.find((t) => t.id !== therapistId)?.id || therapistId;
  const defaultService = services.find((s) => s.name === "Balinese Massage" && s.duration_min === 60)?.id || services[0]?.id;
  const [rows, setRows] = useState(group
    ? [{ therapistId, serviceId: defaultService, guestName: "" }, { therapistId: firstOther, serviceId: defaultService, guestName: "" }]
    : [{ therapistId, serviceId: defaultService, guestName: "" }]);
  const [labels, setLabels] = useState([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [areaData, setAreaData] = useState({ areas: [], rules: {} });
  useEffect(() => { loadAreas().then(setAreaData).catch(() => {}); }, []);
  const [hint, setHint] = useState([]);
  useEffect(() => { allocationHint(dateStr).then(setHint).catch(() => setHint([])); }, [dateStr]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => searchClients(q).then((r) => live && setResults(r)).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const svc = (id) => services.find((s) => s.id === id);
  const durationOf = (r) => (svc(r.serviceId)?.duration_min || 60) / 60;
  const servicesTotal = rows.reduce((sum, r) => sum + (svc(r.serviceId)?.price_aed || 0), 0) - (rows.length >= 2 ? 25 : 0);
  const surcharge = startH >= EVENING_SURCHARGE_FROM ? EVENING_SURCHARGE_AED : 0;
  const late = lateStart(startH);
  const areaName = client ? (client.addresses?.find((a) => a.id === addressId) || client.addresses?.[0])?.area : newAddress.area;
  const conflicts = useMemo(
    () => [
      ...rows.flatMap((r) => conflictsFor(day, r.therapistId, startH, startH + durationOf(r), dateStr)),
      ...areaWarnings({ ...areaData, areaName, start: atHour(dateStr, startH), services: rows.map((r) => svc(r.serviceId)) }),
      ...rows.flatMap((r) => {
        const t = day.therapists.find((x) => x.id === r.therapistId);
        const mine = day.appts.filter((a) => a.therapistId === r.therapistId && !["cancelled", "no_show", "forfeited"].includes(a.status));
        return t ? workloadWarnings(mine, t.name, atHour(dateStr, startH), atHour(dateStr, startH + durationOf(r))) : [];
      }),
    ],
    [rows, startH, day, dateStr, areaData, areaName] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sameTherapistTwice = new Set(rows.map((r) => r.therapistId)).size !== rows.length;
  const hasClient = client || newClient.firstName.trim();

  async function save() {
    setSaving(true); setError(null);
    try {
      await createBooking({
        clientId: client?.id, newClient: client ? null : newClient,
        addressId: client ? addressId || client.addresses?.[0]?.id : null,
        newAddress: client && (addressId || client.addresses?.length) ? null : newAddress,
        items: rows.map((r) => ({
          therapistId: r.therapistId, serviceId: r.serviceId, guestName: r.guestName,
          start: atHour(dateStr, startH), end: atHour(dateStr, startH + durationOf(r)),
        })),
        labels: newAddress.outsideDubai && !labels.includes("outside_dubai") ? [...labels, "outside_dubai"] : labels,
        notes,
      });
      onSaved();
    } catch (e) { setError(e.message); setSaving(false); }
  }

  const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Shell title={group ? "New group appointment" : "New appointment"} onClose={onClose} footer={<>
      <span style={{ flex: 1, fontSize: 13, color: "var(--ink-2)" }}>
        Services AED {servicesTotal.toLocaleString("en-US")}{surcharge ? ` + AED ${surcharge} evening` : ""}{late.fee ? ` + AED ${late.fee} late start` : ""}
      </span>
      <button className="pill" onClick={onClose}>Cancel</button>
      <button className="pill pill-accent" disabled={saving || !hasClient || sameTherapistTwice} onClick={save}>
        {saving ? "Saving..." : conflicts.length ? "Book anyway" : "Book"}
      </button>
    </>}>
      {!client ? (
        <>
          <label style={lbl}>Client
            <input autoFocus placeholder="Type (part of) the name" value={q} onChange={(e) => setQ(e.target.value)} style={field} />
          </label>
          {results.length > 0 && (
            <div style={{ border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
              {results.map((c) => (
                <button key={c.id} onClick={() => { setClient(c); setAddressId(c.addresses?.[0]?.id || ""); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 12px", border: 0, borderBottom: "1px solid var(--line)", background: "var(--card)", fontSize: 14 }}>
                  <b>{c.first_name} {c.last_name}</b> <span style={{ color: "var(--muted)" }}>{c.phones?.[0]?.number || ""}</span>
                </button>
              ))}
            </div>
          )}
          <div style={{ fontSize: 12, color: "var(--muted)" }}>Or a new client:</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            <label style={lbl}>First name<input value={newClient.firstName} onChange={(e) => setNewClient({ ...newClient, firstName: e.target.value })} style={field} /></label>
            <label style={lbl}>Last name<input value={newClient.lastName} onChange={(e) => setNewClient({ ...newClient, lastName: e.target.value })} style={field} /></label>
            <label style={lbl}>WhatsApp<input type="tel" placeholder="+971" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} style={field} /></label>
          </div>
        </>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, background: "var(--soft)" }}>
          <div style={{ flex: 1 }}><b>{client.first_name} {client.last_name}</b><div style={{ fontSize: 13, color: "var(--muted)" }}>{client.phones?.[0]?.number}</div></div>
          <button className="pill" onClick={() => setClient(null)}>Change</button>
        </div>
      )}
      {client && (
        <ClientHistory clientId={client.id} onPick={(v) => {
          const picks = v.services.filter((x) => x.active && services.some((sv) => sv.id === x.id));
          if (!picks.length) return;
          setRows((rs) => rs.map((r, i) => ({ ...r, serviceId: (picks[i] || picks[0]).id })));
        }} />
      )}

      {client && client.addresses?.length > 0 ? (
        <label style={lbl}>Address for this booking
          <select value={addressId} onChange={(e) => setAddressId(e.target.value)} style={field}>
            {client.addresses.map((a) => <option key={a.id} value={a.id}>{a.label}: {a.area} {a.address_text || ""}</option>)}
          </select>
        </label>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
          <label style={lbl}>Area<input placeholder="e.g. JLT" list="lotus-areas" value={newAddress.area} onChange={(e) => setNewAddress({ ...newAddress, area: e.target.value })} style={field} /></label>
          <datalist id="lotus-areas">{areaData.areas.map((a) => <option key={a.id} value={a.name} />)}</datalist>
          <label style={lbl}>Address<input value={newAddress.text} onChange={(e) => setNewAddress({ ...newAddress, text: e.target.value })} style={field} /></label>
          <label style={{ ...lbl, flexDirection: "row", alignItems: "center", fontWeight: 500 }}>
            <input type="checkbox" checked={newAddress.outsideDubai} onChange={(e) => setNewAddress({ ...newAddress, outsideDubai: e.target.checked })} /> Outside Dubai
          </label>
        </div>
      )}

      <HourSelect label="Start time" value={startH} onChange={setStartH} />

      {rows.map((r, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: group ? "1fr 1.4fr 1fr auto" : "1fr 1.6fr", gap: 8, alignItems: "end" }}>
          <label style={lbl}>{group ? `Therapist ${i + 1}` : "Therapist"}
            <select value={r.therapistId} onChange={(e) => setRow(i, { therapistId: e.target.value })} style={field}>
              {day.therapists.map((t) => <option key={t.id} value={t.id}>{t.name}{t.off ? " (day off)" : ""}</option>)}
            </select>
          </label>
          <label style={lbl}>Treatment
            <select value={r.serviceId} onChange={(e) => setRow(i, { serviceId: e.target.value })} style={field}>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name} {s.duration_min} min, AED {s.price_aed}</option>)}
            </select>
          </label>
          {group && <label style={lbl}>Guest name<input value={r.guestName} onChange={(e) => setRow(i, { guestName: e.target.value })} style={field} /></label>}
          {group && rows.length > 2 && <button className="pill" aria-label="Remove person" onClick={() => setRows(rows.filter((_, j) => j !== i))}>&times;</button>}
        </div>
      ))}
      {group && <button className="pill" style={{ alignSelf: "flex-start" }} onClick={() => setRows([...rows, { therapistId: firstOther, serviceId: defaultService, guestName: "" }])}>+ Add person</button>}
      {group && rows.length >= 2 && <div style={{ fontSize: 12, color: "var(--muted)" }}>Couple price: AED 25 off the total (Harmony and Mum + partner Balinese have fixed prices at checkout).</div>}
      {hint.length > 0 && (() => {
        // free at this time for the longest treatment chosen, then fairest first
        const longest = Math.max(...rows.map(durationOf));
        const free = hint.filter((h) => day.therapists.some((t) => t.id === h.staff_id) && !conflictsFor(day, h.staff_id, startH, startH + longest, dateStr).length);
        const isNew = !client;
        const order = [...free].sort((a, b) => (isNew ? a.new_client_rank - b.new_client_rank : a.earn_rank - b.earn_rank) || a.earn_rank - b.earn_rank).slice(0, 3);
        if (!order.length) return <div style={{ fontSize: 13, color: "#8a4b00" }}>Nobody is free at this time.</div>;
        return (
          <div style={{ fontSize: 13, padding: "8px 10px", borderRadius: 10, background: "#e6eef7", color: "#24476b", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span>Fair turn{isNew ? " for a new client" : ""}:</span>
            {order.map((h) => (
              <button type="button" key={h.staff_id} className="pill" style={{ height: 30 }}
                onClick={() => setRow(rows.findIndex((x) => x.therapistId === h.staff_id) >= 0 ? rows.findIndex((x) => x.therapistId === h.staff_id) : 0, { therapistId: h.staff_id })}>{h.name}</button>
            ))}
            <span style={{ color: "var(--muted)" }}>{isNew ? "fewest new clients this month" : "lowest earnings this month"}, free now</span>
          </div>
        );
      })()}

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 12 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Labels</legend>
        {LABEL_OPTIONS.map(([k, t]) => (
          <label key={k} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={labels.includes(k)} onChange={(e) => setLabels(e.target.checked ? [...labels, k] : labels.filter((x) => x !== k))} /> {t}
          </label>
        ))}
      </fieldset>

      <label style={lbl}>Notes for the team<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} style={{ ...field, height: "auto", padding: 10 }} /></label>

      {sameTherapistTwice && <div style={{ fontSize: 13, color: "#8a1f1f" }}>Each person needs a different therapist.</div>}
      {conflicts.length > 0 && (
        <div style={{ padding: 10, borderRadius: 10, background: "#fff3de", color: "#6e4300", fontSize: 13 }}>
          {conflicts.map((c, i) => <div key={i}>{c}</div>)}
        </div>
      )}
      {error && <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 13 }}>{error}</div>}
    </Shell>
  );
}

export function BlockDialog({ dateStr, start, therapistId, day, onClose, onSaved }) {
  const [ids, setIds] = useState([therapistId]);
  const [startH, setStartH] = useState(start);
  const [endH, setEndH] = useState(Math.min(start + 2, 23));
  const [kind, setKind] = useState("event");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setSaving(true); setError(null);
    try {
      await createBlock({ therapistIds: ids, start: atHour(dateStr, startH), end: atHour(dateStr, endH), kind, note });
      onSaved();
    } catch (e) { setError(e.message); setSaving(false); }
  }

  return (
    <Shell title="Block time" onClose={onClose} footer={<>
      <button className="pill" onClick={onClose}>Cancel</button>
      <button className="pill pill-accent" disabled={saving || !ids.length || endH <= startH} onClick={save}>{saving ? "Saving..." : "Block"}</button>
    </>}>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 12 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Therapists</legend>
        {day.therapists.map((t) => (
          <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={ids.includes(t.id)} onChange={(e) => setIds(e.target.checked ? [...ids, t.id] : ids.filter((x) => x !== t.id))} /> {t.name}
          </label>
        ))}
      </fieldset>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <HourSelect label="From" value={startH} onChange={setStartH} />
        <HourSelect label="Until" value={endH} onChange={setEndH} />
      </div>
      <label style={lbl}>Reason
        <select value={kind} onChange={(e) => setKind(e.target.value)} style={field}>
          <option value="event">Event</option>
          <option value="blocked">Blocked</option>
          <option value="leave">Leave</option>
          <option value="sick">Sick</option>
        </select>
      </label>
      <label style={lbl}>Note<input placeholder="e.g. Sound healing event, JLT" value={note} onChange={(e) => setNote(e.target.value)} style={field} /></label>
      {endH <= startH && <div style={{ fontSize: 13, color: "#8a1f1f" }}>The end time must be after the start time.</div>}
      {error && <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 13 }}>{error}</div>}
    </Shell>
  );
}
