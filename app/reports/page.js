"use client";

import { useCallback, useEffect, useState } from "react";
import { tipLines } from "../../lib/team";
import { salesSummary, liabilities, vatByMonth, payroll, therapistStats, ltvBySource, clientSegment, xeroCsv, downloadCsv } from "../../lib/reports";
import { METHODS } from "../../lib/sales";
import { isDemo } from "../../lib/supabase";
import { dubaiToday, shiftDate, monthStart, addMonths } from "../../lib/time";
import Nav from "../nav";
import { AuthGate, useStaff, loginRequired } from "../auth";

const field = { height: 36, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };
const box = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
const aed = (n) => `AED ${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
const aed2 = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const th = { padding: "8px 6px", fontWeight: 500, fontSize: 12, color: "var(--muted)", textAlign: "right", whiteSpace: "nowrap" };
const td = { padding: "8px 6px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

function presets() {
  const today = dubaiToday();
  const m0 = monthStart(today);
  return [
    ["This month", m0, shiftDate(addMonths(m0, 1), -1)],
    ["Last month", addMonths(m0, -1), shiftDate(m0, -1)],
    ["Last 7 days", shiftDate(today, -6), today],
    ["This year", `${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`],
  ];
}

function Range({ range, setRange }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      {presets().map(([l, a, b]) => (
        <button key={l} className={`pill${range.from === a && range.to === b ? " pill-dark" : ""}`} onClick={() => setRange({ from: a, to: b })}>{l}</button>
      ))}
      <input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} style={field} aria-label="From" />
      <span style={{ fontSize: 13 }}>to</span>
      <input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} style={field} aria-label="Until" />
    </div>
  );
}

function Tile({ label, value, note }) {
  return (
    <div style={{ flex: "1 1 170px", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12, padding: "10px 12px" }}>
      <div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
      {note && <div style={{ fontSize: 12, color: "var(--ink-2)" }}>{note}</div>}
    </div>
  );
}

function useLoad(fn, deps) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => { setData(null); setError(null); run().then(setData).catch((e) => setError(e.message)); }, [run]);
  return [data, error];
}

const Err = ({ e }) => e ? <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{e}</div> : null;

function Overview({ range }) {
  const [s, e1] = useLoad(() => salesSummary(range.from, range.to), [range.from, range.to]);
  const [l, e2] = useLoad(() => liabilities(), []);
  return (
    <>
      <Err e={e1 || e2} />
      {s && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Tile label="Sales incl. VAT" value={aed(s.total_incl_vat)} note={`${s.invoices} invoices${s.credit_notes ? `, ${s.credit_notes} credit notes` : ""}`} />
            <Tile label="VAT" value={aed(s.vat)} note="output VAT for the period" />
            <Tile label="Treatments" value={aed(s.treatments)} note={`after couple prices; discounts ${aed(s.discounts)}`} />
            <Tile label="Surcharges and late fees" value={aed(Number(s.surcharges) + Number(s.late_fees))} note={`evening ${aed(s.surcharges)} · late ${aed(s.late_fees)}`} />
            <Tile label="Packages and gift cards sold" value={aed(Number(s.packages_sold) + Number(s.gift_cards_sold))} note={`${s.package_sessions_used} package sessions used`} />
            <Tile label="Tips for the team" value={aed(s.tips)} note={`Uber costs ${aed(s.uber_costs)}`} />
          </div>
          <div style={box}>
            <h2 style={{ margin: 0, fontSize: 15 }}>Money received by method</h2>
            {Object.entries(s.payments || {}).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
              <div key={m} style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{METHODS[m] || m}</span><span style={td}>{aed2(v)}</span></div>
            ))}
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Gift card payments are money received earlier, when the card was sold.</p>
          </div>
        </>
      )}
      {l && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <Tile label="Open gift card balance" value={aed(l.gift_cards_open)} note={`${l.gift_cards_count} cards (today)`} />
          <Tile label="Unused package sessions" value={`${l.package_sessions_open}`} note={`worth ${aed(l.package_value_open)} paid in advance`} />
        </div>
      )}
    </>
  );
}

function Vat({ range }) {
  const [rows, err] = useLoad(() => vatByMonth(range.from, range.to), [range.from, range.to]);
  return (
    <div style={box}>
      <Err e={err} />
      <h2 style={{ margin: 0, fontSize: 15 }}>VAT by month</h2>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>By the day an invoice was paid. Gift card sales carry no VAT until the card is used. Expenses and input VAT stay in Xero.</p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 520 }}>
          <thead><tr><th style={{ ...th, textAlign: "left" }}>Month</th><th style={th}>Sales incl. VAT</th><th style={th}>Excl. VAT</th><th style={th}>VAT 5%</th><th style={th}>Invoices</th><th style={th}>Credit notes</th></tr></thead>
          <tbody>
            {(rows || []).map((r) => (
              <tr key={r.month} style={{ borderTop: "1px solid #f1ebe8" }}>
                <td style={{ ...td, textAlign: "left" }}>{new Date(`${r.month}-15`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</td>
                <td style={td}>{aed2(r.sales_incl_vat)}</td><td style={td}>{aed2(r.net)}</td><td style={{ ...td, fontWeight: 700 }}>{aed2(r.vat)}</td><td style={td}>{r.invoices}</td><td style={td}>{r.credit_notes}</td>
              </tr>
            ))}
            {rows && rows.length > 1 && (
              <tr style={{ borderTop: "2px solid var(--line)", fontWeight: 700 }}>
                <td style={{ ...td, textAlign: "left" }}>Total</td>
                <td style={td}>{aed2(rows.reduce((s, r) => s + Number(r.sales_incl_vat), 0))}</td><td style={td}>{aed2(rows.reduce((s, r) => s + Number(r.net), 0))}</td>
                <td style={td}>{aed2(rows.reduce((s, r) => s + Number(r.vat), 0))}</td><td style={td}>{rows.reduce((s, r) => s + r.invoices, 0)}</td><td style={td}>{rows.reduce((s, r) => s + r.credit_notes, 0)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Payroll({ range }) {
  const [raw, err] = useLoad(async () => {
    const [p, t] = await Promise.all([payroll(range.from, range.to), tipLines(range.from, range.to)]);
    const fee = {};
    for (const x of t) fee[x.staff_id] = (fee[x.staff_id] || 0) + Number(x.fee_aed);
    return p.map((r) => ({ ...r, tip_fee_aed: Math.round((fee[r.staff_id] || 0) * 100) / 100, total_aed: Number(r.total_aed) - (fee[r.staff_id] || 0) }));
  }, [range.from, range.to]);
  const rows = raw;
  const csv = () => downloadCsv(`payroll-${range.from}-to-${range.to}.csv`, [
    ["Name", "Role", "Bookings", "Earned after discount", "Commission %", "Commission", "Tips", "Bank fee on tips", "Late-start bonus", "Public holiday bookings", "Public holiday extra", "Salary", "Total"],
    ...rows.map((r) => [r.name, r.role, r.bookings, r.earned_aed, r.commission_pct, r.commission_aed, r.tips_aed, -r.tip_fee_aed, r.late_bonus_aed, r.holiday_bookings, r.holiday_extra_aed, r.salary_aed, r.total_aed]),
  ]);
  return (
    <div style={box}>
      <Err e={err} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Payroll</h2>
        {rows && rows.length > 0 && <button className="pill" style={{ marginLeft: "auto" }} onClick={csv}>Download for the bank or accountant (CSV)</button>}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
        Commission on what each treatment earned after discount (package sessions at what they were paid for). Late-start bonus only where the fee was charged;
        the driver bonus goes to the Empress driver who did the pick-up, none when it was an Uber. Salary is pro rata for the dates chosen.
        Tips are counted however they were paid (card, payment link, Wio or bank transfer); the bank fee for that payment method is taken off the tip (Settings, Business). Each therapist sees her own tips and fees on her phone.
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 900 }}>
          <thead><tr>
            <th style={{ ...th, textAlign: "left" }}>Name</th><th style={th}>Bookings</th><th style={th}>Earned</th><th style={th}>Comm. %</th><th style={th}>Commission</th>
            <th style={th}>Tips</th><th style={th}>Bank fee</th><th style={th}>Late bonus</th><th style={th}>Holiday extra</th><th style={th}>Salary</th><th style={th}>Total</th>
          </tr></thead>
          <tbody>
            {(rows || []).map((r) => (
              <tr key={r.staff_id} style={{ borderTop: "1px solid #f1ebe8" }}>
                <td style={{ ...td, textAlign: "left" }}><b>{r.name}</b> <span style={{ fontSize: 12, color: "var(--muted)" }}>{r.role}</span></td>
                <td style={td}>{r.bookings}</td><td style={td}>{r.role === "therapist" ? aed2(r.earned_aed) : "-"}</td><td style={td}>{r.role === "therapist" ? `${Number(r.commission_pct)}%` : "-"}</td>
                <td style={td}>{aed2(r.commission_aed)}</td><td style={td}>{aed2(r.tips_aed)}</td><td style={{ ...td, color: "#8a1f1f" }}>{r.tip_fee_aed ? `- ${aed2(r.tip_fee_aed)}` : "-"}</td><td style={td}>{aed2(r.late_bonus_aed)}</td>
                <td style={td}>{r.holiday_bookings ? `${aed2(r.holiday_extra_aed)} (${r.holiday_bookings})` : "-"}</td><td style={td}>{aed2(r.salary_aed)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{aed2(r.total_aed)}</td>
              </tr>
            ))}
            {rows && rows.length > 0 && (
              <tr style={{ borderTop: "2px solid var(--line)", fontWeight: 700 }}>
                <td style={{ ...td, textAlign: "left" }}>Total</td><td style={td} /><td style={td} /><td style={td} />
                {["commission_aed", "tips_aed", "tip_fee_aed", "late_bonus_aed", "holiday_extra_aed", "salary_aed", "total_aed"].map((k) => <td key={k} style={td}>{aed2(rows.reduce((s, r) => s + Number(r[k]), 0))}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Team({ range }) {
  const [rows, err] = useLoad(() => therapistStats(range.from, range.to), [range.from, range.to]);
  return (
    <div style={box}>
      <Err e={err} />
      <h2 style={{ margin: 0, fontSize: 15 }}>Therapists</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 640 }}>
          <thead><tr><th style={{ ...th, textAlign: "left" }}>Therapist</th><th style={th}>Bookings</th><th style={th}>Hours</th><th style={th}>Value</th><th style={th}>Per booking</th><th style={th}>New clients</th><th style={th}>Booked again in 60 days</th></tr></thead>
          <tbody>
            {(rows || []).map((r) => (
              <tr key={r.staff_id} style={{ borderTop: "1px solid #f1ebe8" }}>
                <td style={{ ...td, textAlign: "left" }}><b>{r.name}</b></td><td style={td}>{r.bookings}</td><td style={td}>{r.hours}</td><td style={td}>{aed(r.value_aed)}</td>
                <td style={td}>{aed(r.avg_aed)}</td><td style={td}>{r.new_clients}</td><td style={td}>{r.rebooked_pct ?? "-"}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Clients({ sees }) {
  const [seg, setSeg] = useState("birthdays");
  const [rows, err] = useLoad(() => clientSegment(seg), [seg]);
  const [ltv, err2] = useLoad(() => (sees ? ltvBySource() : Promise.resolve(null)), [sees]);
  return (
    <>
      <div style={box}>
        <Err e={err} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <h2 style={{ margin: "0 8px 0 0", fontSize: 15 }}>Client lists</h2>
          {[["birthdays", "Birthdays in the next 2 weeks"], ["postnatal", "Postnatal (baby in the last year)"], ["lapsed", "Not seen for 2 to 12 months"]].map(([k, l]) => (
            <button key={k} className={`pill${seg === k ? " pill-dark" : ""}`} onClick={() => setSeg(k)}>{l}</button>
          ))}
          {rows && rows.length > 0 && <button className="pill" style={{ marginLeft: "auto" }} onClick={() => downloadCsv(`clients-${seg}.csv`, [["Name", "Phone", "Detail", "Last visit", "Offers allowed"], ...rows.map((r) => [r.name, r.phone, r.detail, r.last_visit, r.marketing_consent ? "yes" : "no"])])}>Download CSV</button>}
        </div>
        {seg === "birthdays" && <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Birthday gift: a free 15 minutes within a week either side of the birthday.</p>}
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Only send offers to clients who said yes to offers.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
            <tbody>
              {(rows || []).map((r) => (
                <tr key={r.client_id} style={{ borderTop: "1px solid #f1ebe8" }}>
                  <td style={{ ...td, textAlign: "left" }}><a href={`/clients?id=${r.client_id}`}>{r.name}</a></td><td style={{ ...td, textAlign: "left" }}>{r.phone || "-"}</td>
                  <td style={{ ...td, textAlign: "left" }}>{r.detail}</td><td style={td}>{r.marketing_consent ? "offers ok" : "no offers"}</td>
                </tr>
              ))}
              {rows && !rows.length && <tr><td style={{ padding: 12, color: "var(--muted)" }}>Nobody right now.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {sees && <div style={box}>
        <Err e={err2} />
        <h2 style={{ margin: 0, fontSize: 15 }}>Lifetime value by where clients came from</h2>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>From the client card field "How they found us". Clients from Fresha mostly show as Walk-In; new clients get their real source from now on.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 560 }}>
            <thead><tr><th style={{ ...th, textAlign: "left" }}>Source</th><th style={th}>Clients</th><th style={th}>Paying</th><th style={th}>Revenue</th><th style={th}>Average per client</th><th style={th}>Average visits</th></tr></thead>
            <tbody>
              {(ltv || []).map((r) => (
                <tr key={r.source} style={{ borderTop: "1px solid #f1ebe8" }}>
                  <td style={{ ...td, textAlign: "left" }}>{r.source}</td><td style={td}>{r.clients}</td><td style={td}>{r.paying_clients}</td><td style={td}>{aed(r.revenue_aed)}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{aed(r.avg_ltv_aed)}</td><td style={td}>{r.avg_visits ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>}
    </>
  );
}

function Exports({ range }) {
  const [acc, setAcc] = useState({ salesAccount: "200", tipsAccount: "820", taxType: "Standard Rated Income" });
  const [msg, setMsg] = useState(null);
  async function go(kind) {
    setMsg(null);
    try {
      const rows = await xeroCsv(range.from, range.to, kind, acc);
      if (rows.length <= 1) return setMsg(isDemo ? "Sample mode has no invoices to export." : "No invoices in these dates.");
      downloadCsv(`xero-${kind === "invoice" ? "invoices" : "credit-notes"}-${range.from}-to-${range.to}.csv`, rows);
    } catch (e) { setMsg(e.message); }
  }
  return (
    <div style={box}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Export to Xero</h2>
      <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>
        In Xero: Sales overview, Import, choose the file, and pick <b>Tax inclusive</b>. Invoices and credit notes are separate files.
        Account codes and the tax rate name must match your Xero chart of accounts.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Sales account <input value={acc.salesAccount} onChange={(e) => setAcc({ ...acc, salesAccount: e.target.value })} style={{ ...field, width: 80 }} /></label>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Tips account <input value={acc.tipsAccount} onChange={(e) => setAcc({ ...acc, tipsAccount: e.target.value })} style={{ ...field, width: 80 }} /></label>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Tax rate name <input value={acc.taxType} onChange={(e) => setAcc({ ...acc, taxType: e.target.value })} style={{ ...field, width: 220 }} /></label>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="pill pill-accent" onClick={() => go("invoice")}>Download invoices</button>
        <button className="pill" onClick={() => go("credit_note")}>Download credit notes</button>
      </div>
      {msg && <div style={{ fontSize: 13, color: "#8a1f1f" }}>{msg}</div>}
    </div>
  );
}

function Reports() {
  const { staff } = useStaff();
  const sees = !loginRequired || ["owner", "va"].includes(staff?.role);
  const isOwner = !loginRequired || staff?.role === "owner"; // pay and earnings: owners only
  const [tab, setTab] = useState("overview");
  useEffect(() => { if (!sees) setTab("clients"); }, [sees]);
  const [range, setRange] = useState(() => { const [, a, b] = presets()[0]; return { from: a, to: b }; });
  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <Nav />
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>
      <main style={{ maxWidth: 1150, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h1 style={{ margin: "0 12px 0 0", fontSize: 24 }}>Reports</h1>
          {(sees ? [["overview", "Sales"], ["vat", "VAT"], ...(isOwner ? [["payroll", "Payroll"], ["team", "Therapists"]] : []), ["clients", "Clients"], ["export", "Xero export"]] : [["clients", "Clients"]]).map(([k, l]) => (
            <button key={k} className={`pill${tab === k ? " pill-dark" : ""}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        {["overview", "vat", "payroll", "team", "export"].includes(tab) && <Range range={range} setRange={setRange} />}
        {tab === "overview" && <Overview range={range} />}
        {tab === "vat" && <Vat range={range} />}
        {tab === "payroll" && isOwner && <Payroll range={range} />}
        {tab === "team" && isOwner && <Team range={range} />}
        {tab === "clients" && <Clients sees={sees} />}
        {tab === "export" && <Exports range={range} />}
      </main>
    </div>
  );
}

export default function ReportsPage() {
  return <AuthGate><Reports /></AuthGate>;
}
