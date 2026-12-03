"use client";

import { useEffect, useMemo, useState } from "react";
import { publicMenu, publicAreas, publicSlots, requestBooking } from "../../lib/online";
import { coupleAdjustment } from "../../lib/pricing";
import { EVENING_SURCHARGE_FROM, EVENING_SURCHARGE_AED } from "../../lib/rules";
import { dubaiToday, shiftDate, TZ } from "../../lib/time";
import { isDemo } from "../../lib/supabase";

const field = { height: 46, border: "1px solid var(--line-2)", borderRadius: 12, padding: "0 12px", font: "inherit", fontSize: 16, background: "var(--card)", width: "100%" };
const card = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 16, display: "flex", flexDirection: "column", gap: 12 };
const h2 = { margin: 0, fontFamily: "\"Cormorant Garamond\", serif", fontWeight: 600, fontSize: 22 };
const PARTS = [["morning", "Morning"], ["afternoon", "Afternoon"], ["evening", "Evening"]];
const CAT = { massage: "Massages", prenatal: "Pregnancy and after birth", signature: "Signature", facial: "Facials", "body contouring": "Body contouring" };
const aed = (n) => `AED ${Number(n).toLocaleString("en-US")}`;

function TreatmentPicker({ menu, value, onChange, label }) {
  const names = useMemo(() => {
    const m = new Map();
    for (const s of menu) { if (!m.has(s.name)) m.set(s.name, { name: s.name, category: s.category, options: [] }); m.get(s.name).options.push(s); }
    return [...m.values()];
  }, [menu]);
  const chosen = menu.find((s) => s.id === value);
  const [name, setName] = useState(chosen?.name || "");
  const group = names.find((n) => n.name === name);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {label && <b style={{ fontSize: 14 }}>{label}</b>}
      <select value={name} onChange={(e) => { setName(e.target.value); const g = names.find((n) => n.name === e.target.value); onChange(g?.options[0]?.id || ""); }} style={field} aria-label={`${label || "Treatment"}`}>
        <option value="">Choose a treatment</option>
        {Object.entries(CAT).map(([c, l]) => {
          const opts = names.filter((n) => n.category === c);
          return opts.length ? <optgroup key={c} label={l}>{opts.map((n) => <option key={n.name} value={n.name}>{n.name}</option>)}</optgroup> : null;
        })}
      </select>
      {group && (
        <div role="group" aria-label="Length" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {group.options.map((o) => (
            <button type="button" key={o.id} onClick={() => onChange(o.id)} aria-pressed={value === o.id} className={`pill${value === o.id ? " pill-dark" : ""}`} style={{ height: 44, flex: "1 1 90px" }}>
              {o.duration_min} min · {aed(o.price_aed)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function BookOnline() {
  const [menu, setMenu] = useState([]);
  const [areas, setAreas] = useState([]);
  const [who, setWho] = useState("me");
  const [s1, setS1] = useState("");
  const [s2, setS2] = useState("");
  const [area, setArea] = useState("");
  const [date, setDate] = useState(shiftDate(dubaiToday(), 1));
  const [slots, setSlots] = useState(null);
  const [time, setTime] = useState("");
  const [f, setF] = useState({ firstName: "", lastName: "", phone: "", email: "", address: "", mapsUrl: "", notes: "", guestName: "", consent: false });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    publicMenu().then((m) => { setMenu(m); if (!m.length) setClosed(true); }).catch(() => setClosed(true));
    publicAreas().then(setAreas).catch(() => {});
  }, []);

  const serviceIds = (who === "couple" ? [s1, s2] : [s1]).filter(Boolean);
  const ready = serviceIds.length === (who === "couple" ? 2 : 1) && area.trim();
  useEffect(() => {
    setTime("");
    if (!ready) { setSlots(null); return; }
    setSlots(undefined);
    const t = setTimeout(() => publicSlots(date, serviceIds, area).then(setSlots).catch(() => setSlots([])), 300);
    return () => clearTimeout(t);
  }, [date, s1, s2, who, area]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = serviceIds.map((id) => menu.find((s) => s.id === id)).filter(Boolean);
  const price = items.reduce((t, s) => t + s.price_aed, 0)
    + coupleAdjustment(items.map((s) => ({ name: s.name, durationMin: s.duration_min, price: s.price_aed }))).amount
    + (time && Number(time.slice(0, 2)) >= EVENING_SURCHARGE_FROM ? EVENING_SURCHARGE_AED : 0);
  const days = Array.from({ length: 14 }, (_, i) => shiftDate(dubaiToday(), i));

  async function send(e) {
    e.preventDefault();
    setSending(true); setError(null);
    try {
      const ref = await requestBooking({ ...f, date, time, serviceIds, area });
      setDone(ref);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) { setError(err.message); } finally { setSending(false); }
  }

  const pretty = (d) => new Date(`${d}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });

  return (
    <div style={{ minHeight: "100vh", background: "var(--ground)" }}>
      <header style={{ textAlign: "center", padding: "28px 16px 8px" }}>
        <div className="wordmark" style={{ fontSize: 30 }}>Empress</div>
        <div style={{ fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: "var(--ink-2)" }}>Balinese massage at home in Dubai</div>
        {isDemo && <div style={{ fontSize: 12, color: "#6e4300", marginTop: 6 }}>Sample mode: requests are not saved</div>}
      </header>
      <main style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 48px", display: "flex", flexDirection: "column", gap: 14 }}>
        {closed && <div style={card}><p style={{ margin: 0 }}>Online booking opens soon. Until then, please message us on WhatsApp.</p></div>}

        {done && (
          <div style={{ ...card, background: "#e8f3ec", borderColor: "#a7cdb3" }}>
            <h2 style={h2}>Thank you, {f.firstName}!</h2>
            <p style={{ margin: 0 }}>We have your request for {pretty(date)} at {time}. Reference <b>{done}</b>.</p>
            <p style={{ margin: 0 }}>We will send you a payment link on WhatsApp. Your booking is confirmed once it is paid.</p>
          </div>
        )}

        {!done && !closed && (
          <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <section style={card}>
              <h2 style={h2}>1. Your treatment</h2>
              <div role="group" aria-label="Who" style={{ display: "flex", gap: 8 }}>
                {[["me", "Just me"], ["couple", "Two of us"]].map(([k, l]) => (
                  <button type="button" key={k} onClick={() => setWho(k)} aria-pressed={who === k} className={`pill${who === k ? " pill-dark" : ""}`} style={{ flex: 1, height: 46 }}>{l}</button>
                ))}
              </div>
              <TreatmentPicker menu={menu} value={s1} onChange={setS1} label={who === "couple" ? "First person" : null} />
              <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>For sound healing (Harmony Transcendence), please message us on WhatsApp so we can arrange it with our sound healer.</p>
              {who === "couple" && (
                <>
                  <TreatmentPicker menu={menu} value={s2} onChange={setS2} label="Second person" />
                  <input placeholder="Second person's name (optional)" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} style={field} aria-label="Second person's name" />
                </>
              )}
            </section>

            <section style={card}>
              <h2 style={h2}>2. Where</h2>
              <input list="book-areas" placeholder="Area, e.g. JVC or Dubai Marina" value={area} onChange={(e) => setArea(e.target.value)} style={field} aria-label="Area" required />
              <datalist id="book-areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
              <input placeholder="Building or villa, apartment number" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} style={field} aria-label="Address" required />
              <input placeholder="Google Maps pin (optional)" value={f.mapsUrl} onChange={(e) => setF({ ...f, mapsUrl: e.target.value })} style={field} aria-label="Google Maps pin" />
            </section>

            <section style={card}>
              <h2 style={h2}>3. When</h2>
              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
                {days.map((d) => {
                  const dt = new Date(`${d}T12:00:00+04:00`);
                  return (
                    <button type="button" key={d} onClick={() => setDate(d)} aria-pressed={date === d} className={`pill${date === d ? " pill-dark" : ""}`}
                      style={{ flex: "0 0 auto", height: 58, minWidth: 62, flexDirection: "column", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1.2 }}>
                      <span style={{ fontSize: 12 }}>{dt.toLocaleDateString("en-GB", { weekday: "short", timeZone: TZ })}</span>
                      <span style={{ fontSize: 16, fontWeight: 700 }}>{dt.toLocaleDateString("en-GB", { day: "numeric", timeZone: TZ })}</span>
                    </button>
                  );
                })}
              </div>
              {!ready && <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Choose the treatment and area first to see the times.</p>}
              {ready && slots === undefined && <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>Looking for times...</p>}
              {ready && slots && !slots.length && <p style={{ margin: 0, fontSize: 14 }}>No times left online on this day. Try another day, or message us on WhatsApp.</p>}
              {ready && slots && slots.length > 0 && PARTS.map(([k, l]) => {
                const list = slots.filter((s) => s.part === k);
                if (!list.length) return null;
                return (
                  <div key={k} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-2)" }}>{l}</span>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {list.map((s) => (
                        <button type="button" key={s.start_time} onClick={() => setTime(s.start_time)} aria-pressed={time === s.start_time}
                          className={`pill${time === s.start_time ? " pill-dark" : ""}`} style={{ height: 44, minWidth: 76 }}>{s.start_time}</button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {time && Number(time.slice(0, 2)) >= EVENING_SURCHARGE_FROM && <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>From 17:00 an evening surcharge of AED 50 applies.</p>}
            </section>

            {time && (
              <section style={card}>
                <h2 style={h2}>4. Your details</h2>
                <div style={{ display: "flex", gap: 8 }}>
                  <input required placeholder="First name" value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} style={field} aria-label="First name" autoComplete="given-name" />
                  <input placeholder="Last name" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} style={field} aria-label="Last name" autoComplete="family-name" />
                </div>
                <input required type="tel" placeholder="WhatsApp number, e.g. 050 123 4567" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} style={field} aria-label="WhatsApp number" autoComplete="tel" />
                <input type="email" placeholder="Email for your invoice (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} style={field} aria-label="Email" autoComplete="email" />
                <textarea rows={3} placeholder="Anything we should know? Pregnancy week, pressure, access to the building..." value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}
                  style={{ ...field, height: "auto", padding: 12 }} aria-label="Notes" />
                <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14 }}>
                  <input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} style={{ marginTop: 3 }} />
                  I am happy to receive offers and the newsletter by WhatsApp, SMS and email. I can stop this at any time.
                </label>
                <div style={{ padding: 12, borderRadius: 12, background: "var(--ground)", fontSize: 15 }}>
                  <div><b>{pretty(date)}</b> at <b>{time}</b>, {area}</div>
                  <div>{items.map((s) => `${s.name} ${s.duration_min} min`).join(" + ")}</div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>{aed(price)} incl. VAT</div>
                </div>
                <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>
                  We send a payment link on WhatsApp; the booking is confirmed once paid. Changes are free until 3 hours before; later cancellations are charged in full.
                </p>
                {error && <div style={{ padding: 10, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}
                <button className="pill pill-accent" disabled={sending} style={{ height: 52, fontSize: 16 }}>{sending ? "Sending..." : "Request this booking"}</button>
              </section>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
