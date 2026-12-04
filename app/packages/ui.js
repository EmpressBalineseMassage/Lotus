"use client";

import { useCallback, useEffect, useState } from "react";
import { loadTemplates, saveTemplate, loadOwnedPackages, sellPackage, updatePackage, loadGiftCards, sellGiftCard } from "../../lib/packages";
import { loadServices } from "../../lib/data";
import { listClients } from "../../lib/clients";
import { METHODS } from "../../lib/sales";
import { isDemo } from "../../lib/supabase";
import { TZ } from "../../lib/time";
import Nav from "../nav";
import { AuthGate, useStaff, loginRequired } from "../auth";
import ClientHistory from "../client-history";

const field = { height: 38, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };
const box = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
const aed = (n) => `AED ${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const day = (d) => d ? new Date(`${d}T12:00:00+04:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ }) : "-";
const SALE_METHODS = Object.entries(METHODS).filter(([m]) => !["package", "gift_card"].includes(m));
const STATUS_STYLE = { active: ["#e8f3ec", "#1f5b36"], paused: ["#fff3de", "#6e4300"], used: ["#f2efee", "#4a4144"], expired: ["#f2efee", "#4a4144"], cancelled: ["#fbe4e4", "#8a1f1f"], void: ["#fbe4e4", "#8a1f1f"] };
const Chip = ({ s }) => <span style={{ fontSize: 12, padding: "2px 10px", borderRadius: 10, background: (STATUS_STYLE[s] || STATUS_STYLE.used)[0], color: (STATUS_STYLE[s] || STATUS_STYLE.used)[1] }}>{s}</span>;

export function ClientPicker({ value, onChange }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => listClients(q).then((r) => setFound(r.slice(0, 6))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value) return <div style={{ display: "flex", gap: 8, alignItems: "center" }}><b>{value.name}</b><button type="button" className="pill" onClick={() => onChange(null)}>Change</button></div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input placeholder="Client: search name or phone" value={q} onChange={(e) => setQ(e.target.value)} style={field} aria-label="Search client" />
      {found.map((c) => (
        <button type="button" key={c.id} className="pill" style={{ alignSelf: "flex-start" }}
          onClick={() => { onChange({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(" ") }); setQ(""); }}>
          {[c.first_name, c.last_name].filter(Boolean).join(" ")} {c.phones?.[0]?.number ? `(${c.phones[0].number})` : ""}
        </button>
      ))}
    </div>
  );
}

function PaymentFields({ pay, setPay }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} style={field} aria-label="Payment method">
        {SALE_METHODS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
      </select>
      <input inputMode="decimal" placeholder="Amount paid" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} style={{ ...field, width: 120 }} aria-label="Amount paid" />
      <input placeholder="Reference" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} style={{ ...field, flex: 1, minWidth: 140 }} aria-label="Payment reference" />
    </div>
  );
}

// Sell a package to a client (also used from the client card).
export function SellPackage({ client: fixedClient, onDone }) {
  const [templates, setTemplates] = useState([]);
  const [client, setClient] = useState(fixedClient || null);
  const [tid, setTid] = useState("");
  const [price, setPrice] = useState("");
  const [autoRenew, setAutoRenew] = useState(false);
  const [pay, setPay] = useState({ method: "card_link", amount: "", reference: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadTemplates().then((t) => setTemplates(t.filter((x) => x.active))).catch((e) => setError(e.message)); }, []);
  const t = templates.find((x) => x.id === tid);
  useEffect(() => { if (t) { setPrice(String(t.price_aed)); setAutoRenew(!!t.auto_renew_default); setPay((p) => ({ ...p, amount: String(t.price_aed) })); } }, [t]);

  async function submit(e) {
    e.preventDefault();
    if (!client || !t) return;
    setBusy(true); setError(null);
    try {
      await sellPackage({ clientId: client.id, templateId: t.id, price: Number(price), autoRenew,
        payments: [{ method: pay.method, amount_aed: Number(pay.amount) || 0, reference: pay.reference }] });
      onDone?.();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} style={box}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Sell a package or membership</h2>
      {!fixedClient && <ClientPicker value={client} onChange={setClient} />}
      {client && <ClientHistory clientId={client.id} showPackages />}
      <select value={tid} onChange={(e) => setTid(e.target.value)} style={field} aria-label="Package" required>
        <option value="">Choose a package</option>
        {templates.map((x) => <option key={x.id} value={x.id}>{x.name} · {aed(x.price_aed)}{x.period === "monthly" ? " per month" : ""}</option>)}
      </select>
      {t && (
        <>
          <div style={{ fontSize: 13, color: "var(--ink-2)" }}>
            {t.items.map((i) => `${i.sessions}x ${i.label}`).join(", ")} · valid {t.period === "monthly" ? "1 month" : `${t.validity_days} days`}
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
            Price <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} style={{ ...field, width: 120 }} aria-label="Price" />
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} /> Renew automatically (LOTUS reminds you to send the payment link)
          </label>
          <PaymentFields pay={pay} setPay={setPay} />
        </>
      )}
      {error && <div style={{ color: "#8a1f1f", fontSize: 13 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="pill pill-accent" disabled={busy || !client || !t}>{busy ? "Saving..." : "Sell package"}</button>
        {onDone && <button type="button" className="pill" onClick={() => onDone()}>Close</button>}
      </div>
    </form>
  );
}

export function OwnedPackage({ p, onChanged, showOwner }) {
  const [expiry, setExpiry] = useState(null);
  const [error, setError] = useState(null);
  const act = async (action, date) => { setError(null); try { await updatePackage(p.id, action, date); setExpiry(null); onChanged(); } catch (e) { setError(e.message); } };
  const left = p.items.reduce((s, i) => s + i.sessions_total - i.sessions_used, 0);
  return (
    <div style={{ padding: 12, border: "1px solid var(--line)", borderRadius: 12, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <b>{p.name}</b>{showOwner && <a href={`/clients?id=${p.client_id}`}>{p.owner_name}</a>}<Chip s={p.status} />
        {p.auto_renew && <span style={{ fontSize: 12, padding: "2px 10px", borderRadius: 10, background: "#e6eef7", color: "#24476b" }}>auto-renew</span>}
        <span style={{ marginLeft: "auto", color: "var(--ink-2)" }}>{left} {left === 1 ? "session" : "sessions"} left</span>
      </div>
      {p.items.map((i) => (
        <div key={i.id} style={{ fontSize: 13, color: "var(--ink-2)" }}>
          {i.label}: {i.sessions_used} of {i.sessions_total} used · one session counts as {aed(i.paid_per_session_aed)} for commission
        </div>
      ))}
      <div style={{ fontSize: 13, color: "var(--ink-2)" }}>
        Paid {aed(p.price_aed)} · from {day(p.starts_on)} until {day(p.expires_on)}{p.paused_on ? ` · paused since ${day(p.paused_on)}` : ""}
      </div>
      {["active", "paused", "expired"].includes(p.status) && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {p.status === "active" && <button className="pill" onClick={() => act("pause")}>Pause</button>}
          {p.status === "paused" && <button className="pill" onClick={() => act("resume")}>Restart (adds the paused days)</button>}
          {expiry === null ? <button className="pill" onClick={() => setExpiry(p.expires_on)}>Change end date</button> : (
            <span style={{ display: "flex", gap: 6 }}>
              <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} style={field} aria-label="New end date" />
              <button className="pill pill-accent" onClick={() => act("set_expiry", expiry)}>Save</button>
            </span>
          )}
          <button className="pill" onClick={() => act(p.auto_renew ? "auto_renew_off" : "auto_renew_on")}>{p.auto_renew ? "Stop auto-renew" : "Auto-renew"}</button>
        </div>
      )}
      {error && <div style={{ color: "#8a1f1f", fontSize: 13 }}>{error}</div>}
    </div>
  );
}

const EMPTY_TEMPLATE = { name: "", price_aed: "", validity_days: 180, period: "once", auto_renew_default: false, active: true, items: [{ label: "", kind: "service", service_ids: [], sessions: 6, list_value_aed: "" }] };

function TemplateEditor({ t, services, onDone }) {
  const [f, setF] = useState(t);
  const [error, setError] = useState(null);
  const setItem = (k, patch) => setF({ ...f, items: f.items.map((i, j) => (j === k ? { ...i, ...patch } : i)) });
  const listTotal = f.items.reduce((s, i) => s + (Number(i.sessions) || 0) * (Number(i.list_value_aed) || 0), 0);
  async function save(e) {
    e.preventDefault(); setError(null);
    try { await saveTemplate(f); onDone(); } catch (err) { setError(err.message); }
  }
  return (
    <form onSubmit={save} style={{ ...box, border: "1px dashed var(--line-2)" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input required placeholder="Name, e.g. 5+1 Balinese 60 min" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} style={{ ...field, flex: "1 1 260px" }} aria-label="Package name" />
        <input required inputMode="decimal" placeholder="Price AED" value={f.price_aed} onChange={(e) => setF({ ...f, price_aed: e.target.value })} style={{ ...field, width: 120 }} aria-label="Price" />
        <select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} style={field} aria-label="Kind">
          <option value="once">Package (one payment)</option><option value="monthly">Monthly membership</option>
        </select>
        {f.period === "once" && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Valid <input inputMode="numeric" value={f.validity_days} onChange={(e) => setF({ ...f, validity_days: e.target.value })} style={{ ...field, width: 70 }} aria-label="Valid days" /> days</label>}
      </div>
      {f.items.map((i, k) => (
        <div key={k} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input inputMode="numeric" value={i.sessions} onChange={(e) => setItem(k, { sessions: e.target.value })} style={{ ...field, width: 60 }} aria-label="Sessions" />x
          <select value={i.kind === "surcharge" ? "surcharge" : (i.service_ids[0] || "")} style={{ ...field, flex: "1 1 240px" }} aria-label="Treatment"
            onChange={(e) => {
              if (e.target.value === "surcharge") return setItem(k, { kind: "surcharge", service_ids: [], label: "Evening surcharge", list_value_aed: 50 });
              const s = services.find((x) => x.id === e.target.value);
              setItem(k, { kind: "service", service_ids: s ? [s.id] : [], label: s ? `${s.name} ${s.duration_min} min` : "", list_value_aed: s ? s.price_aed : "" });
            }}>
            <option value="">Choose treatment</option>
            <option value="surcharge">Evening surcharge</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name} {s.duration_min} min · {aed(s.price_aed)}</option>)}
          </select>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>value {aed(i.list_value_aed)}</span>
          {f.items.length > 1 && <button type="button" className="pill" onClick={() => setF({ ...f, items: f.items.filter((_, j) => j !== k) })}>Remove</button>}
        </div>
      ))}
      <button type="button" className="pill" style={{ alignSelf: "flex-start" }} onClick={() => setF({ ...f, items: [...f.items, { label: "", kind: "service", service_ids: [], sessions: 1, list_value_aed: "" }] })}>+ Another treatment in this package</button>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>
        Single prices together: {aed(listTotal)}{listTotal && f.price_aed ? ` · client saves ${aed(listTotal - Number(f.price_aed))}` : ""}. A session may be swapped for another treatment up to its value.
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={f.auto_renew_default} onChange={(e) => setF({ ...f, auto_renew_default: e.target.checked })} /> Auto-renew by default</label>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> On sale</label>
      {error && <div style={{ color: "#8a1f1f", fontSize: 13 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8 }}><button className="pill pill-accent">Save package</button><button type="button" className="pill" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

function Catalogue({ isOwner }) {
  const [templates, setTemplates] = useState([]);
  const [services, setServices] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => loadTemplates().then(setTemplates), []);
  useEffect(() => { load(); loadServices().then(setServices); }, [load]);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {isOwner && !edit && <button className="pill pill-accent" style={{ alignSelf: "flex-start" }} onClick={() => setEdit(EMPTY_TEMPLATE)}>+ New package</button>}
      {edit && <TemplateEditor t={edit} services={services} onDone={() => { setEdit(null); load(); }} />}
      {templates.map((t) => (
        <div key={t.id} style={{ ...box, opacity: t.active ? 1 : 0.55 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
            <b>{t.name}</b><span>{aed(t.price_aed)}{t.period === "monthly" ? " per month" : ""}</span>
            <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{t.period === "monthly" ? "monthly membership" : `valid ${t.validity_days} days`}{t.active ? "" : " · not on sale"}</span>
            {isOwner && <button className="pill" style={{ marginLeft: "auto" }} onClick={() => setEdit({ ...t, items: t.items.map((i) => ({ ...i })) })}>Edit</button>}
          </div>
          <div style={{ fontSize: 13, color: "var(--ink-2)" }}>{t.items.map((i) => `${i.sessions}x ${i.label}`).join(", ")}</div>
        </div>
      ))}
    </section>
  );
}

function Sold() {
  const [filter, setFilter] = useState("active");
  const [rows, setRows] = useState([]);
  const [selling, setSelling] = useState(false);
  const load = useCallback(() => loadOwnedPackages(filter).then(setRows), [filter]);
  useEffect(() => { load(); }, [load]);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {[["active", "Active"], ["expiring", "Ending within 30 days"], ["renew", "To renew"], ["paused", "Paused"], ["all", "All"]].map(([k, l]) => (
          <button key={k} className={`pill${filter === k ? " pill-dark" : ""}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
        <button className="pill pill-accent" style={{ marginLeft: "auto" }} onClick={() => setSelling(true)}>+ Sell package</button>
      </div>
      {selling && <SellPackage onDone={() => { setSelling(false); load(); }} />}
      {filter === "renew" && <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>Auto-renew packages that end within a week or have one session left. Send these clients the payment link for the next one.</p>}
      {rows.map((p) => <OwnedPackage key={p.id} p={p} onChanged={load} showOwner />)}
      {!rows.length && <p style={{ color: "var(--muted)" }}>Nothing here.</p>}
    </section>
  );
}

function GiftCards() {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("active");
  const [rows, setRows] = useState([]);
  const [selling, setSelling] = useState(false);
  const [form, setForm] = useState({ value: "", recipient: "", message: "", client: null, pay: { method: "card_link", amount: "", reference: "" } });
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => loadGiftCards(q, filter).then(setRows).catch((e) => setError(e.message)), [q, filter]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const open = rows.filter((g) => g.status === "active").reduce((s, g) => s + Number(g.balance_aed), 0);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("sell")) setSelling(true); }, []);

  async function sell(e) {
    e.preventDefault(); setError(null);
    try {
      const code = await sellGiftCard({ purchaserId: form.client?.id, value: Number(form.value), recipient: form.recipient, message: form.message,
        payments: [{ method: form.pay.method, amount_aed: Number(form.pay.amount || form.value), reference: form.pay.reference }] });
      setMsg(`Gift card ${code} for ${aed(form.value)} is ready.`); setSelling(false);
      setForm({ value: "", recipient: "", message: "", client: null, pay: { method: "card_link", amount: "", reference: "" } });
      load();
    } catch (err) { setError(err.message); }
  }

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input placeholder="Search code or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...field, width: 220 }} aria-label="Search gift cards" />
        {[["active", "Active"], ["used", "Used"], ["expired", "Expired"], ["all", "All"]].map(([k, l]) => (
          <button key={k} className={`pill${filter === k ? " pill-dark" : ""}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
        {filter === "active" && <span style={{ fontSize: 13, color: "var(--ink-2)" }}>Open balance {aed(open)}</span>}
        <button className="pill pill-accent" style={{ marginLeft: "auto" }} onClick={() => setSelling(true)}>+ Sell gift card</button>
      </div>
      {msg && <div style={{ padding: 10, borderRadius: 10, background: "#e8f3ec", color: "#1f5b36", fontSize: 14 }}>{msg}</div>}
      {error && <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}
      {selling && (
        <form onSubmit={sell} style={box}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Sell a gift card</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input required inputMode="decimal" placeholder="Value AED" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} style={{ ...field, width: 120 }} aria-label="Gift card value" />
            <input placeholder="For (recipient)" value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} style={{ ...field, flex: 1 }} aria-label="Recipient" />
          </div>
          <input placeholder="Message (optional)" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} style={field} aria-label="Message" />
          <ClientPicker value={form.client} onChange={(c) => setForm({ ...form, client: c })} />
          <PaymentFields pay={form.pay} setPay={(pay) => setForm({ ...form, pay })} />
          <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Valid 6 months. Leave the amount empty when the full value is paid.</p>
          <div style={{ display: "flex", gap: 8 }}><button className="pill pill-accent">Sell gift card</button><button type="button" className="pill" onClick={() => setSelling(false)}>Cancel</button></div>
        </form>
      )}
      <div style={{ overflowX: "auto", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14 }}>
        <table style={{ width: "100%", minWidth: 640, borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr style={{ textAlign: "left", fontSize: 12, color: "var(--muted)" }}>
            <th style={{ padding: 10 }}>Code</th><th>For</th><th>Bought by</th><th>Issued</th><th>Valid until</th><th style={{ textAlign: "right" }}>Value</th><th style={{ textAlign: "right", padding: 10 }}>Balance</th>
          </tr></thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.id} style={{ borderTop: "1px solid #f1ebe8" }}>
                <td style={{ padding: 10, fontFamily: "monospace", fontSize: 15 }}>{g.code} {g.status !== "active" && <Chip s={g.status} />}</td>
                <td>{g.recipient_name || "-"}</td><td>{g.purchaser || "-"}</td><td>{day(g.issued_on)}</td><td>{day(g.expires_on)}</td>
                <td style={{ textAlign: "right" }}>{aed(g.issued_value_aed)}</td><td style={{ textAlign: "right", padding: 10, fontWeight: 600 }}>{aed(g.balance_aed)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} style={{ padding: 16, color: "var(--muted)" }}>No gift cards here.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Packages() {
  const { staff } = useStaff();
  const isOwner = !loginRequired || staff?.role === "owner";
  const [tab, setTab] = useState("sold");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t) setTab(t); }, []);
  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <Nav />
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>
      <main style={{ maxWidth: 1000, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h1 style={{ margin: "0 12px 0 0", fontSize: 24 }}>Packages and gift cards</h1>
          {[["sold", "Clients' packages"], ["catalogue", "Packages on sale"], ["gift", "Gift cards"]].map(([k, l]) => (
            <button key={k} className={`pill${tab === k ? " pill-dark" : ""}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        {tab === "sold" && <Sold />}
        {tab === "catalogue" && <Catalogue isOwner={isOwner} />}
        {tab === "gift" && <GiftCards />}
      </main>
    </div>
  );
}

export default function PackagesScreen() {
  return <AuthGate><Packages /></AuthGate>;
}
