"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadCheckout, checkout, creditSale, emailInvoice, METHODS } from "../../lib/sales";
import { usablePackages, findGiftCard } from "../../lib/packages";
import { priceBooking } from "../../lib/pricing";
import { EVENING_SURCHARGE_FROM } from "../../lib/rules";
import { isDemo } from "../../lib/supabase";
import { fmt, hoursFrom, TZ } from "../../lib/time";
import Nav from "../nav";
import { AuthGate } from "../auth";

const field = { height: 38, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };
const box = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
const aed = (n) => `AED ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v) => { const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const PAY_METHODS = Object.entries(METHODS).filter(([m]) => m !== "package");

function Row({ label, value, strong, muted }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: strong ? 16 : 14, fontWeight: strong ? 700 : 400, color: muted ? "var(--muted)" : "var(--ink)" }}>
      <span>{label}</span><span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{value}</span>
    </div>
  );
}

function PaidSale({ s, onCredit, clientEmail }) {
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(s.emailed_to || clientEmail || "");
  const [mail, setMail] = useState(null);
  async function send() {
    setMail("Sending...");
    try { const r = await emailInvoice(s.id, to.trim() || null); setMail(`Sent to ${r.sent}.`); } catch (e) { setMail(e.message); }
  }
  return (
    <div style={{ ...box, background: s.kind === "credit_note" ? "#faf7f6" : "var(--card)" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <b>{s.kind === "credit_note" ? "Credit note" : "Invoice"} {s.number}</b>
        <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{aed(Number(s.total_aed) + Number(s.tips_aed || 0))}</span>
        {s.status === "credited" && <span style={{ fontSize: 12, color: "var(--muted)" }}>reversed by a credit note</span>}
        <a href={`/invoice?id=${s.id}`} style={{ marginLeft: "auto", fontSize: 13 }}>Open {s.kind === "credit_note" ? "credit note" : "tax invoice"}</a>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
        <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@email.com" style={{ ...field, height: 34, minWidth: 220 }} aria-label="Send invoice to" />
        <button className="pill" onClick={send}>E-mail {s.kind === "credit_note" ? "credit note" : "invoice"}</button>
        {s.emailed_at && !mail && <span style={{ color: "var(--muted)" }}>sent to {s.emailed_to}</span>}
        {mail && <span>{mail}</span>}
      </div>
      {s.kind === "invoice" && s.status === "paid" && !open && (
        <button className="pill" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>Reopen with a credit note</button>
      )}
      {open && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onCredit(s.id, reason.trim()); }}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. wrong treatment charged" style={{ ...field, flex: 1, minWidth: 220 }} aria-label="Reason for the credit note" required />
          <button className="pill pill-accent">Issue credit note</button>
          <button type="button" className="pill" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </div>
  );
}

function GiftCardCheck({ code }) {
  const [card, setCard] = useState(undefined);
  useEffect(() => {
    if (code.trim().length < 6) { setCard(undefined); return; }
    const t = setTimeout(() => findGiftCard(code).then(setCard).catch(() => setCard(null)), 300);
    return () => clearTimeout(t);
  }, [code]);
  if (card === undefined) return null;
  if (!card) return <span style={{ fontSize: 12, color: "#8a1f1f" }}>Code not found</span>;
  const expired = card.expires_on && card.expires_on < new Date().toISOString().slice(0, 10);
  return <span style={{ fontSize: 12, color: card.status === "active" && !expired ? "#1f5b36" : "#8a1f1f" }}>
    {card.status !== "active" ? `Gift card ${card.status}` : expired ? "Gift card expired" : `Balance ${aed(card.balance_aed)}`}
  </span>;
}

// A package session fits a treatment when it is listed for it, or (a swap) when the treatment costs no more than the session's value.
const fits = (u, item) => u.kind === "service" && (u.service_ids.includes(item.serviceId) || item.price <= Number(u.list_value_aed));

function Checkout() {
  const [bookingId, setBookingId] = useState(null);
  const [data, setData] = useState(null);
  const [usable, setUsable] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [discount, setDiscount] = useState({ type: "amount", value: "", reason: "" });
  const [surcharge, setSurcharge] = useState(true);
  const [lateFee, setLateFee] = useState(true);
  const [tips, setTips] = useState({});
  const [cover, setCover] = useState({});          // booking item id -> package item id
  const [coverSurcharge, setCoverSurcharge] = useState("");
  const [pays, setPays] = useState([{ method: "card_link", amount: "", reference: "" }]);
  const [partOk, setPartOk] = useState(false);
  const [notes, setNotes] = useState("");
  const [doneMsg, setDoneMsg] = useState(null);

  useEffect(() => { setBookingId(new URLSearchParams(window.location.search).get("booking")); }, []);
  const load = useCallback(() => {
    if (!bookingId) return;
    loadCheckout(bookingId).then((d) => {
      setData(d);
      if (d.booking?.client?.id) usablePackages(d.booking.client.id, d.booking.addressId).then(setUsable).catch(() => setUsable([]));
    }).catch((e) => setError(e.message));
  }, [bookingId]);
  useEffect(() => { load(); }, [load]);

  const b = data?.booking;
  const startHour = b ? hoursFrom(b.start.toLocaleDateString("en-CA", { timeZone: TZ }), b.start) : 12;
  const tipsTotal = Object.values(tips).reduce((s, v) => s + num(v), 0);
  const pkg = (id) => usable.find((u) => u.item_id === id);
  const paidItems = useMemo(() => (b ? b.items.filter((i) => !cover[i.id]) : []), [b, cover]);
  const price = useMemo(() => b && priceBooking({
    items: paidItems.map((i) => ({ name: i.name, durationMin: i.durationMin, price: i.price })), startHour,
    discount: num(discount.value) > 0 ? { type: discount.type, value: num(discount.value) } : null,
    surcharge: surcharge && !coverSurcharge, lateFee, tips: tipsTotal,
  }), [b, paidItems, startHour, discount, surcharge, coverSurcharge, lateFee, tipsTotal]);

  // how many sessions of each package item are picked so far (a package can't cover more than it has left)
  const picked = useMemo(() => {
    const n = {};
    [...Object.values(cover), coverSurcharge].filter(Boolean).forEach((id) => { n[id] = (n[id] || 0) + 1; });
    return n;
  }, [cover, coverSurcharge]);

  const openSale = data?.sales.find((s) => s.kind === "invoice" && s.status === "open");
  const prepaid = (openSale?.payments || []).reduce((s, p) => s + Number(p.amount_aed), 0);
  const newPays = pays.reduce((s, p) => s + num(p.amount), 0);
  const stillOpen = price ? Math.round((price.grandTotal - prepaid - newPays) * 100) / 100 : 0;
  const paidSales = (data?.sales || []).filter((s) => s.status !== "open");
  const checkedOut = paidSales.some((s) => s.kind === "invoice" && s.status === "paid");
  const surchargeDue = startHour >= EVENING_SURCHARGE_FROM && surcharge;

  function lines() {
    const out = [];
    for (const i of b.items) {
      const u = pkg(cover[i.id]);
      const who = i.therapist ? ` with ${i.therapist}` : "";
      if (u) {
        out.push({ kind: "service", description: `${i.service}${who} (paid with package: ${u.package_name})`, booking_item_id: isDemo ? null : i.id,
          therapist_id: isDemo ? null : i.therapistId, amount_aed: 0, earned_aed: Number(u.paid_per_session_aed) });
      } else {
        const k = paidItems.indexOf(i);
        out.push({ kind: "service", description: `${i.service}${who}`, booking_item_id: isDemo ? null : i.id,
          therapist_id: isDemo ? null : i.therapistId, amount_aed: i.price, earned_aed: price.earned[k] });
      }
    }
    if (price.couple.amount) out.push({ kind: "couple", description: price.couple.label, amount_aed: price.couple.amount });
    if (price.discountAed) out.push({ kind: "discount", description: `Discount${discount.type === "percent" ? ` ${num(discount.value)}%` : ""}${discount.reason ? `: ${discount.reason}` : ""}`, amount_aed: -price.discountAed });
    if (price.surchargeAed) out.push({ kind: "surcharge", description: "Evening surcharge (from 17:00)", amount_aed: price.surchargeAed });
    if (coverSurcharge) out.push({ kind: "surcharge", description: `Evening surcharge (paid with package: ${pkg(coverSurcharge)?.package_name})`, amount_aed: 0 });
    if (price.lateFeeAed) out.push({ kind: "late_fee", description: "Late start fee", amount_aed: price.lateFeeAed });
    for (const i of b.items) {
      const t = num(tips[i.therapistId]);
      if (t) out.push({ kind: "tip", description: `Tip for ${i.therapist}`, therapist_id: isDemo ? null : i.therapistId, amount_aed: t });
    }
    return out;
  }

  function redemptions() {
    const out = b.items.filter((i) => cover[i.id]).map((i) => {
      const u = pkg(cover[i.id]);
      return { item_id: u.item_id, booking_item_id: isDemo ? null : i.id, service_name: i.service, swapped: !u.service_ids.includes(i.serviceId) };
    });
    if (coverSurcharge) out.push({ item_id: coverSurcharge, booking_item_id: null, service_name: "Evening surcharge", swapped: false });
    return out;
  }

  async function submit(finish) {
    setError(null); setBusy(true);
    try {
      const sale = {
        booking_id: b.id, client_id: b.client.id, services_aed: price.services, couple_adjust_aed: price.couple.amount,
        discount_type: price.discountAed ? discount.type : null, discount_value: price.discountAed ? num(discount.value) : null, discount_aed: price.discountAed,
        discount_reason: discount.reason || null, surcharge_aed: price.surchargeAed, late_fee_aed: price.lateFeeAed, total_aed: price.total, vat_aed: price.vat,
        tips_aed: price.tipsAed, notes, part_payment_approved: partOk,
      };
      const payments = pays.filter((p) => num(p.amount)).map((p) => ({ method: p.method, amount_aed: num(p.amount), reference: p.reference.trim() }));
      const saleId = await checkout({ sale, lines: finish ? lines() : [], payments, finish, redemptions: finish ? redemptions() : [] });
      setPays([{ method: "card_link", amount: "", reference: "" }]);
      let mailNote = "";
      if (finish) {
        if (b.client.email) {
          try { const r = await emailInvoice(saleId); mailNote = ` The tax invoice was e-mailed to ${r.sent}.`; }
          catch (err) { mailNote = ` The invoice was not e-mailed: ${err.message}`; }
        } else mailNote = " There is no e-mail address on the client card: add one and press E-mail invoice.";
      }
      setDoneMsg(finish ? `Checked out.${mailNote}` : "Payment saved. The booking is now confirmed.");
      load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function onCredit(id, reason) {
    setError(null);
    try { await creditSale(id, reason); setDoneMsg("Credit note issued. The booking is open for checkout again; earlier payments and package sessions are carried over."); load(); }
    catch (e) { setError(e.message); }
  }

  const options = (filterFn, current) => usable.filter((u) => filterFn(u) && (u.sessions_left - (picked[u.item_id] || 0) > 0 || u.item_id === current));
  const optionLabel = (u, i) => `${u.package_name}${u.owner_client_id !== b.client.id ? ` (${u.owner_name}'s${u.same_address ? "" : ", different address"})` : ""}: ${u.sessions_left} left${i && !u.service_ids.includes(i.serviceId) ? ", swap" : ""}`;

  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <div className="wordmark" style={{ fontSize: 24, marginRight: 8 }}>LOTUS</div>
        <Nav />
        <div style={{ flex: 1 }} />
        {isDemo && <span style={{ fontSize: 12, padding: "6px 12px", borderRadius: 14, background: "#fff3de", color: "#6e4300", fontWeight: 600 }}>Sample data</span>}
      </header>
      <main style={{ maxWidth: 1000, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        {!bookingId && <p style={{ color: "var(--muted)" }}>Open a booking in the calendar and press Checkout.</p>}
        {error && <div style={{ padding: 12, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}
        {doneMsg && <div style={{ padding: 12, borderRadius: 10, background: "#e8f3ec", color: "#1f5b36", fontSize: 14 }}>{doneMsg}</div>}
        {b && (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 24 }}>Checkout</h1>
              <span style={{ fontSize: 15 }}>{b.client.name}</span>
              <span style={{ color: "var(--ink-2)", fontSize: 14 }}>
                {b.start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ })} {fmt(b.start)} · {b.address} · {b.reference}
              </span>
              <a href={`/calendar`} style={{ marginLeft: "auto", fontSize: 13 }}>Back to calendar</a>
            </div>

            {paidSales.map((s) => <PaidSale key={s.id} s={s} onCredit={onCredit} clientEmail={b.client.email} />)}

            {!checkedOut && price && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
                <div style={{ flex: "999 1 480px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <section style={box}>
                    <h2 style={{ margin: 0, fontSize: 15 }}>Treatments</h2>
                    {b.items.map((i) => {
                      const u = pkg(cover[i.id]);
                      const k = paidItems.indexOf(i);
                      const opts = options((x) => fits(x, i), cover[i.id]);
                      return (
                        <div key={i.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14, paddingBottom: 8, borderBottom: "1px solid #f1ebe8" }}>
                          <span style={{ flex: 1, minWidth: 180 }}><b>{i.service}</b> <span style={{ color: "var(--ink-2)" }}>with {i.therapist || "?"}</span></span>
                          <span style={{ fontVariantNumeric: "tabular-nums", textDecoration: u ? "line-through" : "none", color: u ? "var(--muted)" : "inherit" }}>{aed(i.price)}</span>
                          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink-2)" }}>
                            Tip <input inputMode="decimal" value={tips[i.therapistId] || ""} onChange={(e) => setTips({ ...tips, [i.therapistId]: e.target.value })} style={{ ...field, width: 80 }} aria-label={`Tip for ${i.therapist}`} />
                          </label>
                          {(opts.length > 0 || u) && (
                            <select value={cover[i.id] || ""} onChange={(e) => setCover({ ...cover, [i.id]: e.target.value })} style={{ ...field, width: "100%" }} aria-label={`Package for ${i.service}`}>
                              <option value="">Pay normally</option>
                              {opts.map((x) => <option key={x.item_id} value={x.item_id}>Use package: {optionLabel(x, i)}</option>)}
                            </select>
                          )}
                          <span style={{ fontSize: 12, color: "var(--muted)", width: "100%" }}>
                            Counts for commission: {aed(u ? u.paid_per_session_aed : price.earned[k])}
                            {u && !u.same_address ? " · Careful: household packages are only for the same address" : ""}
                          </span>
                        </div>
                      );
                    })}
                  </section>

                  <section style={box}>
                    <h2 style={{ margin: 0, fontSize: 15 }}>Discount (on treatments only)</h2>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <select value={discount.type} onChange={(e) => setDiscount({ ...discount, type: e.target.value })} style={field} aria-label="Discount type">
                        <option value="amount">AED</option><option value="percent">%</option>
                      </select>
                      <input inputMode="decimal" placeholder="0" value={discount.value} onChange={(e) => setDiscount({ ...discount, value: e.target.value })} style={{ ...field, width: 90 }} aria-label="Discount" />
                      <input placeholder="Reason or code" value={discount.reason} onChange={(e) => setDiscount({ ...discount, reason: e.target.value })} style={{ ...field, flex: 1, minWidth: 180 }} aria-label="Discount reason" />
                    </div>
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                      <input type="checkbox" checked={surcharge} onChange={(e) => setSurcharge(e.target.checked)} disabled={startHour < EVENING_SURCHARGE_FROM} />
                      Evening surcharge AED 50 {startHour < EVENING_SURCHARGE_FROM ? "(starts before 17:00, not due)" : ""}
                    </label>
                    {surchargeDue && (options((x) => x.kind === "surcharge", coverSurcharge).length > 0 || coverSurcharge) && (
                      <select value={coverSurcharge} onChange={(e) => setCoverSurcharge(e.target.value)} style={field} aria-label="Package for the evening surcharge">
                        <option value="">Surcharge paid normally</option>
                        {options((x) => x.kind === "surcharge", coverSurcharge).map((x) => <option key={x.item_id} value={x.item_id}>Use package: {optionLabel(x)}</option>)}
                      </select>
                    )}
                    {startHour >= 22.5 && (
                      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                        <input type="checkbox" checked={lateFee} onChange={(e) => setLateFee(e.target.checked)} />
                        Late start fee charged (the therapist and driver bonus is only paid when this is charged)
                      </label>
                    )}
                  </section>

                  <section style={box}>
                    <h2 style={{ margin: 0, fontSize: 15 }}>Payment</h2>
                    {(openSale?.payments || []).map((p) => (
                      <Row key={p.id} label={`Already paid: ${METHODS[p.method] || p.method}${p.reference ? ` (${p.reference})` : ""}`} value={aed(p.amount_aed)} muted />
                    ))}
                    {pays.map((p, k) => (
                      <div key={k} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <select value={p.method} onChange={(e) => setPays(pays.map((x, j) => j === k ? { ...x, method: e.target.value } : x))} style={field} aria-label="Payment method">
                          {PAY_METHODS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
                        </select>
                        <input inputMode="decimal" placeholder="Amount" value={p.amount} onChange={(e) => setPays(pays.map((x, j) => j === k ? { ...x, amount: e.target.value } : x))} style={{ ...field, width: 110 }} aria-label="Amount paid" />
                        <input placeholder={p.method === "gift_card" ? "Gift card code" : "Reference"} value={p.reference} onChange={(e) => setPays(pays.map((x, j) => j === k ? { ...x, reference: e.target.value } : x))}
                          style={{ ...field, flex: 1, minWidth: 140, textTransform: p.method === "gift_card" ? "uppercase" : "none" }} aria-label={p.method === "gift_card" ? "Gift card code" : "Payment reference"} />
                        {p.method === "gift_card" && <GiftCardCheck code={p.reference} />}
                        {stillOpen > 0 && !p.amount && <button type="button" className="pill" onClick={() => setPays(pays.map((x, j) => j === k ? { ...x, amount: String(stillOpen) } : x))}>Fill {aed(stillOpen)}</button>}
                      </div>
                    ))}
                    <button type="button" className="pill" style={{ alignSelf: "flex-start" }} onClick={() => setPays([...pays, { method: "cash", amount: "", reference: "" }])}>+ Split payment</button>
                    <textarea rows={2} placeholder="Note on the invoice (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ ...field, height: "auto", padding: 10 }} aria-label="Invoice note" />
                  </section>
                </div>

                <aside style={{ ...box, flex: "1 1 280px", position: "sticky", top: 12 }}>
                  <Row label="Treatments to pay" value={aed(price.services)} />
                  {Object.values(cover).filter(Boolean).length > 0 && <Row label={`Paid with package (${Object.values(cover).filter(Boolean).length})`} value={aed(0)} muted />}
                  {price.couple.amount !== 0 && <Row label={price.couple.label} value={aed(price.couple.amount)} />}
                  {price.discountAed > 0 && <Row label="Discount" value={`- ${aed(price.discountAed)}`} />}
                  {price.surchargeAed > 0 && <Row label="Evening surcharge" value={aed(price.surchargeAed)} />}
                  {price.lateFeeAed > 0 && <Row label="Late start fee" value={aed(price.lateFeeAed)} />}
                  <Row label="Total incl. VAT" value={aed(price.total)} strong />
                  <Row label="of which VAT 5%" value={aed(price.vat)} muted />
                  {price.tipsAed > 0 && <Row label="Tips (no VAT)" value={aed(price.tipsAed)} />}
                  <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "4px 0" }} />
                  <Row label="To pay" value={aed(price.grandTotal)} strong />
                  {prepaid > 0 && <Row label="Paid before" value={`- ${aed(prepaid)}`} />}
                  {newPays > 0 && <Row label="Paying now" value={`- ${aed(newPays)}`} />}
                  <Row label={stillOpen >= 0 ? "Still open" : "Too much paid"} value={aed(Math.abs(stillOpen))} strong />
                  {stillOpen > 0.004 && (
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                      <input type="checkbox" checked={partOk} onChange={(e) => setPartOk(e.target.checked)} /> Part payment approved (the rest stays open)
                    </label>
                  )}
                  <button className="pill pill-accent" style={{ height: 46 }} disabled={busy || (stillOpen > 0.004 && !partOk) || stillOpen < -0.004} onClick={() => submit(true)}>
                    {busy ? "Saving..." : "Complete checkout"}
                  </button>
                  <button className="pill" style={{ height: 40 }} disabled={busy || !newPays} onClick={() => submit(false)}>Save payment only (before the visit)</button>
                  {stillOpen < -0.004 && <span style={{ fontSize: 12, color: "#8a1f1f" }}>More is paid than due. Put the extra as a tip or lower a payment.</span>}
                </aside>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function CheckoutPage() {
  return <AuthGate><Checkout /></AuthGate>;
}
