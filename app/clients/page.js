"use client";

import { useCallback, useEffect, useState } from "react";
import { listClients, getClient, saveClient, savePhone, deletePhone, saveAddress, deleteAddress, linkHousehold, leaveHousehold, PHONE_KINDS } from "../../lib/clients";
import { pregnancyWeek } from "../../lib/data";
import { isDemo } from "../../lib/supabase";
import { TZ } from "../../lib/time";
import Nav from "../nav";
import { AuthGate } from "../auth";
import { SellPackage, OwnedPackage } from "../packages/ui";
import { loadClientPackages } from "../../lib/packages";
import { loadAreas } from "../../lib/areas";

const field = { height: 38, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)", width: "100%" };
const box = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
const h2 = { margin: 0, fontSize: 15 };
const STATUS_TEXT = { booked_unpaid: "Booked", confirmed: "Confirmed", arrived: "Arrived", finished: "Finished", checked_out: "Completed", cancelled: "Cancelled", no_show: "No-show", forfeited: "Forfeited" };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const fullName = (c) => [c.first_name, c.last_name].filter(Boolean).join(" ");

function Field({ label, children, wide }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--ink-2)", flex: wide ? "1 1 100%" : "1 1 180px" }}>
      {label}{children}
    </label>
  );
}

function Details({ c, onSaved, setError }) {
  const [f, setF] = useState(c);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setF(c); }, [c]);
  const dirty = JSON.stringify(f) !== JSON.stringify(c);
  const week = pregnancyWeek(f.due_date);

  async function save(e) {
    e.preventDefault();
    if (!f.first_name?.trim()) return setError("A first name is needed.");
    setSaving(true);
    try {
      const md = f.birthday ? f.birthday.slice(5) : f.birthday_md || null;
      await saveClient(c.id, { ...f, first_name: f.first_name.trim(), last_name: f.last_name?.trim() || null, email: f.email?.trim().toLowerCase() || null,
        birthday: f.birthday || null, birthday_md: md, due_date: f.due_date || null, team_notes: f.team_notes?.trim() || null,
        tags: (typeof f.tags === "string" ? f.tags.split(",") : f.tags || []).map((t) => t.trim()).filter(Boolean) });
      onSaved();
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} style={box}>
      <h2 style={h2}>Details</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <Field label="First name"><input required value={f.first_name || ""} onChange={(e) => setF({ ...f, first_name: e.target.value })} style={field} /></Field>
        <Field label="Last name"><input value={f.last_name || ""} onChange={(e) => setF({ ...f, last_name: e.target.value })} style={field} /></Field>
        <Field label="Email"><input type="email" value={f.email || ""} onChange={(e) => setF({ ...f, email: e.target.value })} style={field} /></Field>
        <Field label="Gender">
          <select value={f.gender || ""} onChange={(e) => setF({ ...f, gender: e.target.value || null })} style={field}>
            <option value="">Not set</option><option>Female</option><option>Male</option>
          </select>
        </Field>
        <Field label={`Birthday${!f.birthday && f.birthday_md ? ` (day and month known: ${f.birthday_md.split("-").reverse().join("/")})` : ""}`}>
          <input type="date" value={f.birthday || ""} onChange={(e) => setF({ ...f, birthday: e.target.value })} style={field} />
        </Field>
        <Field label={`Due date${week ? `: now week ${week}` : ""}`}>
          <input type="date" value={f.due_date || ""} onChange={(e) => setF({ ...f, due_date: e.target.value })} style={field} />
        </Field>
        <Field label="How they found us"><input value={f.source || ""} onChange={(e) => setF({ ...f, source: e.target.value })} style={field} /></Field>
        <Field label="Tags (comma between)"><input value={Array.isArray(f.tags) ? f.tags.join(", ") : f.tags || ""} onChange={(e) => setF({ ...f, tags: e.target.value })} style={field} /></Field>
        <Field label="Notes for the team (shown on every booking)" wide>
          <textarea rows={2} value={f.team_notes || ""} onChange={(e) => setF({ ...f, team_notes: e.target.value })} style={{ ...field, height: "auto", padding: 10 }} />
        </Field>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={!!f.marketing_consent} onChange={(e) => setF({ ...f, marketing_consent: e.target.checked })} />
        Happy to receive offers and the newsletter (WhatsApp, SMS and email)
        {c.marketing_consent && c.marketing_consent_at && <span style={{ fontSize: 12, color: "var(--muted)" }}>since {day(c.marketing_consent_at)}</span>}
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={!!f.do_not_upsell} onChange={(e) => setF({ ...f, do_not_upsell: e.target.checked })} />
        Do not upsell at this client's home
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="pill pill-accent" disabled={!dirty || saving} style={{ height: 40, padding: "0 20px" }}>{saving ? "Saving..." : "Save details"}</button>
        {dirty && <button type="button" className="pill" onClick={() => setF(c)}>Undo changes</button>}
      </div>
    </form>
  );
}

function Phones({ c, onSaved, setError }) {
  const [adding, setAdding] = useState({ number: "", kind: c.phones.some((p) => p.kind === "whatsapp") ? "local_mobile" : "whatsapp" });
  const run = async (fn) => { try { await fn(); onSaved(); } catch (e) { setError(e.message); } };
  return (
    <section style={box}>
      <h2 style={h2}>Phone numbers</h2>
      {c.phones.map((p) => (
        <div key={p.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <a href={`https://wa.me/${p.number.replace("+", "")}`} target="_blank" rel="noreferrer" style={{ minWidth: 150, fontVariantNumeric: "tabular-nums" }}>{p.number}</a>
          <select value={p.kind} aria-label="Kind of number" onChange={(e) => run(() => savePhone(c.id, { ...p, kind: e.target.value }))} style={{ ...field, width: 150 }}>
            {Object.entries(PHONE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="pill" onClick={() => run(() => deletePhone(p.id))}>Remove</button>
        </div>
      ))}
      {c.phones.length < 3 && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); run(async () => { await savePhone(c.id, adding); setAdding({ number: "", kind: "local_mobile" }); }); }}>
          <input placeholder="+971 50 123 4567" value={adding.number} onChange={(e) => setAdding({ ...adding, number: e.target.value })} style={{ ...field, width: 180 }} aria-label="New phone number" />
          <select value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value })} style={{ ...field, width: 150 }} aria-label="Kind of new number">
            {Object.entries(PHONE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="pill" disabled={!adding.number.trim()}>Add number</button>
        </form>
      )}
    </section>
  );
}

const EMPTY_ADDRESS = { label: "Home", area: "", address_text: "", maps_url: "", access_notes: "", outside_dubai: false, is_default: false };

function Addresses({ c, onSaved, setError }) {
  const [edit, setEdit] = useState(null); // address being edited or added
  const [areas, setAreas] = useState([]);
  useEffect(() => { loadAreas().then((d) => setAreas(d.areas)).catch(() => {}); }, []);
  const run = async (fn) => { try { await fn(); setEdit(null); onSaved(); } catch (e) { setError(e.message); } };
  return (
    <section style={box}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <h2 style={h2}>Addresses</h2>
        <button className="pill" style={{ marginLeft: "auto" }} onClick={() => setEdit({ ...EMPTY_ADDRESS, is_default: !c.addresses.length })}>+ Add address</button>
      </div>
      {c.addresses.map((a) => (
        <div key={a.id} style={{ padding: 10, borderRadius: 10, background: "var(--ground)", fontSize: 14, display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <b>{a.label}</b><span>{a.area}</span>
            {a.is_default && <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: "var(--accent-soft)" }}>Usual</span>}
            {a.outside_dubai && <span style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: "#efe6f8", color: "#4b2f6b" }}>Outside Dubai</span>}
            {a.lat != null && <span style={{ fontSize: 11, color: "#1f5b36" }}>Pin saved</span>}
            <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              <button className="pill" style={{ height: 30 }} onClick={() => setEdit(a)}>Edit</button>
              <button className="pill" style={{ height: 30 }} onClick={() => run(() => deleteAddress(a.id))}>Remove</button>
            </span>
          </div>
          {a.address_text && <span style={{ color: "var(--ink-2)" }}>{a.address_text}</span>}
          {a.access_notes && <span style={{ color: "#6e4300" }}>Access: {a.access_notes}</span>}
        </div>
      ))}
      {!c.addresses.length && !edit && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>No address yet.</p>}
      {edit && (
        <form onSubmit={(e) => { e.preventDefault(); run(() => saveAddress(c.id, edit)); }} style={{ display: "flex", flexWrap: "wrap", gap: 10, padding: 10, border: "1px dashed var(--line-2)", borderRadius: 10 }}>
          <Field label="Name"><input value={edit.label || ""} onChange={(e) => setEdit({ ...edit, label: e.target.value })} style={field} /></Field>
          <Field label="Area"><input list="client-areas" value={edit.area || ""} onChange={(e) => { const a = areas.find((x) => x.name === e.target.value); setEdit({ ...edit, area: e.target.value, ...(a ? { outside_dubai: a.outside_dubai } : {}) }); }} style={field} placeholder="e.g. JVC" />
            <datalist id="client-areas">{areas.map((a) => <option key={a.id} value={a.name} />)}</datalist></Field>
          <Field label="Address" wide><input value={edit.address_text || ""} onChange={(e) => setEdit({ ...edit, address_text: e.target.value })} style={field} placeholder="Building or villa, unit, street" /></Field>
          <Field label="Google Maps pin (link)" wide><input value={edit.maps_url || ""} onChange={(e) => setEdit({ ...edit, maps_url: e.target.value })} style={field} placeholder="Paste the pin the client sent" /></Field>
          <Field label="Access notes for driver and therapist" wide><input value={edit.access_notes || ""} onChange={(e) => setEdit({ ...edit, access_notes: e.target.value })} style={field} placeholder="e.g. Palm security needs Emirates ID" /></Field>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={!!edit.outside_dubai} onChange={(e) => setEdit({ ...edit, outside_dubai: e.target.checked })} /> Outside Dubai</label>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={!!edit.is_default} onChange={(e) => setEdit({ ...edit, is_default: e.target.checked })} /> Usual address</label>
          <div style={{ flex: "1 1 100%", display: "flex", gap: 8 }}>
            <button className="pill pill-accent">Save address</button>
            <button type="button" className="pill" onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

function Household({ c, onSaved, setError, onOpen }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => listClients(q).then((r) => setFound(r.filter((x) => x.id !== c.id).slice(0, 6))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, c.id]);
  const run = async (fn) => { try { await fn(); setQ(""); onSaved(); } catch (e) { setError(e.message); } };
  return (
    <section style={box}>
      <h2 style={h2}>Household</h2>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>People at the same address can share a package.</p>
      {c.household.map((h) => (
        <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
          <button className="pill" onClick={() => onOpen(h.id)}>{fullName(h)}</button>
        </div>
      ))}
      {c.household_id && <button className="pill" style={{ alignSelf: "flex-start" }} onClick={() => run(() => leaveHousehold(c.id))}>Take {c.first_name} out of this household</button>}
      <input placeholder="Add someone: search name or phone" value={q} onChange={(e) => setQ(e.target.value)} style={field} aria-label="Search a client to add to the household" />
      {found.map((x) => (
        <button key={x.id} className="pill" style={{ alignSelf: "flex-start" }} onClick={() => run(() => linkHousehold(c.id, x.id))}>
          + {fullName(x)} {x.phones?.[0]?.number ? `(${x.phones[0].number})` : ""}
        </button>
      ))}
    </section>
  );
}

function History({ c }) {
  const done = c.history.filter((h) => h.status === "checked_out");
  const upcoming = c.history.filter((h) => new Date(h.at) > new Date() && !["cancelled", "no_show", "forfeited"].includes(h.status));
  return (
    <section style={box}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "baseline" }}>
        <h2 style={h2}>Bookings</h2>
        <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{done.length} completed{upcoming.length ? `, ${upcoming.length} coming up` : ""}</span>
        <span style={{ fontSize: 13, color: "var(--ink-2)" }}>Spent: AED {Math.round(done.reduce((s, h) => s + h.value, 0)).toLocaleString("en-US")} (office only)</span>
        {c.loyalty_points > 0 && <span style={{ fontSize: 13, color: "var(--ink-2)" }}>Points: {c.loyalty_points}</span>}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
          <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}><th style={{ padding: 6 }}>Date</th><th>Treatment</th><th>Therapist</th><th>Status</th><th style={{ textAlign: "right", padding: 6 }}>AED</th></tr></thead>
          <tbody>
            {c.history.map((h) => (
              <tr key={h.id} style={{ borderTop: "1px solid #f1ebe8", opacity: ["cancelled", "no_show", "forfeited"].includes(h.status) ? 0.55 : 1 }}>
                <td style={{ padding: 6, whiteSpace: "nowrap" }}>{day(h.at)}</td><td>{h.service}</td><td>{h.therapist}</td><td>{STATUS_TEXT[h.status] || h.status}</td>
                <td style={{ textAlign: "right", padding: 6 }}>{Math.round(h.value).toLocaleString("en-US")}</td>
              </tr>
            ))}
            {!c.history.length && <tr><td colSpan={5} style={{ padding: 12, color: "var(--muted)" }}>No bookings yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClientPackages({ c }) {
  const [rows, setRows] = useState([]);
  const [selling, setSelling] = useState(false);
  const load = useCallback(() => { loadClientPackages(c.id).then(setRows).catch(() => setRows([])); }, [c.id]);
  useEffect(() => { load(); }, [load]);
  return (
    <section style={box}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <h2 style={h2}>Packages and memberships</h2>
        {!selling && <button className="pill" style={{ marginLeft: "auto" }} onClick={() => setSelling(true)}>+ Sell package</button>}
      </div>
      {selling && <SellPackage client={{ id: c.id, name: fullName(c) }} onDone={() => { setSelling(false); load(); }} />}
      {rows.map((p) => <OwnedPackage key={p.id} p={p} onChanged={load} />)}
      {!rows.length && !selling && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>No packages.{c.household.length ? " Household members' packages can be used at the same address." : ""}</p>}
    </section>
  );
}

function Clients() {
  const [q, setQ] = useState("");
  const [list, setList] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [client, setClient] = useState(null);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) setOpenId(id);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => listClients(q).then(setList).catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [q]);
  const load = useCallback(() => {
    if (!openId) return setClient(null);
    getClient(openId).then(setClient).catch((e) => setError(e.message));
  }, [openId]);
  useEffect(() => { load(); }, [load]);

  const open = (id) => {
    setError(null); setOpenId(id); setCreating(false);
    try { window.history.replaceState(null, "", `/clients?id=${id}`); } catch { /* not important */ }
  };

  async function create(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const id = await saveClient(null, { first_name: fd.get("first").trim(), last_name: fd.get("last").trim() || null });
      if (fd.get("phone").trim()) await savePhone(id, { number: fd.get("phone"), kind: "whatsapp" });
      setQ(""); listClients("").then(setList); open(id);
    } catch (err) { setError(err.message); }
  }

  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <div className="wordmark" style={{ fontSize: 24, marginRight: 8 }}>LOTUS</div>
        <Nav />
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>
      <main style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: 16, alignItems: "flex-start" }}>
        <section aria-label="Client list" style={{ flex: "1 1 300px", maxWidth: 420, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <input placeholder="Search name, phone or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...field, borderRadius: 20 }} aria-label="Search clients" />
            <button className="pill pill-accent" onClick={() => setCreating(true)} style={{ height: 38, whiteSpace: "nowrap" }}>+ New</button>
          </div>
          {creating && (
            <form onSubmit={create} style={{ ...box, gap: 8 }}>
              <input name="first" required placeholder="First name" style={field} aria-label="First name" />
              <input name="last" placeholder="Last name" style={field} aria-label="Last name" />
              <input name="phone" placeholder="WhatsApp number" style={field} aria-label="WhatsApp number" />
              <div style={{ display: "flex", gap: 8 }}><button className="pill pill-accent">Create client</button><button type="button" className="pill" onClick={() => setCreating(false)}>Cancel</button></div>
            </form>
          )}
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{q ? `${list.length} found` : "Newest clients"}</div>
          {list.map((c) => (
            <button key={c.id} onClick={() => open(c.id)} style={{ textAlign: "left", padding: "10px 12px", borderRadius: 12, border: `1px solid ${openId === c.id ? "var(--accent)" : "var(--line)"}`,
              background: openId === c.id ? "var(--accent-soft)" : "var(--card)", font: "inherit", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 2 }}>
              <b style={{ fontSize: 14 }}>{fullName(c)}{c.blocked ? " (blocked)" : ""}</b>
              <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{c.phones?.map((p) => p.number).join(" · ") || c.email || "No phone"}</span>
            </button>
          ))}
        </section>

        <section aria-label="Client card" style={{ flex: "999 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {error && <div style={{ padding: 12, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}
          {!client && <p style={{ color: "var(--muted)" }}>Pick a client on the left, or search by name, phone or email.</p>}
          {client && (
            <>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: 26 }}>{fullName(client)}</h1>
                {client.blocked && <span style={{ fontSize: 12, padding: "2px 10px", borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f" }}>Blocked{client.block_reason ? `: ${client.block_reason}` : ""}</span>}
                {(client.tags || []).map((t) => <span key={t} style={{ fontSize: 12, padding: "2px 10px", borderRadius: 10, background: "var(--accent-soft)" }}>{t}</span>)}
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Client since {day(client.created_at)}</span>
              </div>
              <Details c={client} onSaved={load} setError={setError} />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <Phones c={client} onSaved={load} setError={setError} />
                  <Household c={client} onSaved={load} setError={setError} onOpen={open} />
                </div>
                <div style={{ flex: "1 1 320px" }}><Addresses c={client} onSaved={load} setError={setError} /></div>
              </div>
              <ClientPackages c={client} />
              <History c={client} />
            </>
          )}
        </section>
      </main>
    </div>
  );
}

export default function ClientsPage() {
  return <AuthGate><Clients /></AuthGate>;
}
