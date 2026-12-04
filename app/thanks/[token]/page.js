"use client";

// The page a client opens after her treatment (link in the invoice e-mail and on WhatsApp):
// rate the treatment, thank the therapist with a tip, leave a Google or TripAdvisor review.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "../../../lib/supabase";

const TIPS = [25, 50, 75, 100];
const box = { background: "#fff", border: "1px solid #ece6e3", borderRadius: 18, padding: 22, display: "flex", flexDirection: "column", gap: 14 };
const pill = (on) => ({ height: 44, minWidth: 64, padding: "0 16px", borderRadius: 22, border: `1.5px solid ${on ? "#5e3b47" : "#e2d9d6"}`, background: on ? "#5e3b47" : "#fff", color: on ? "#fff" : "#2b2024", fontSize: 15, fontWeight: 600, cursor: "pointer" });

export default function Thanks() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [tip, setTip] = useState(null);
  const [custom, setCustom] = useState("");
  const [sent, setSent] = useState(false);
  const [ta, setTa] = useState(false);
  const [forId, setForId] = useState("");
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(null);

  // back from Ziina: confirm the tip so it reaches the therapist straight away
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const id = p.get("tip");
    if (id) fetch("/api/tip/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
      .then((r) => r.json()).then((d) => setPaid(d.ok ? (d.for || "your therapist") : "pending")).catch(() => setPaid("pending"));
    if (p.get("tipfail")) setError("The payment did not go through. You can try again below.");
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.rpc("thanks_info", { p_token: token }).then(({ data, error: e }) => {
      if (e || !data) setError("This link is not valid any more."); else { setInfo(data); setRating(data.rating || 0); setTa(data.tripadvisor); }
    });
  }, [token]);

  async function payTip(amount) {
    setPaying(true);
    const r = await fetch("/api/tip/start", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, amount, therapist: forId || null }) }).then((x) => x.json()).catch(() => ({}));
    if (r.url) { window.location.assign(r.url); return true; }
    setPaying(false);
    return false; // online payment not available: the team sends a link instead
  }

  async function send(extra = {}) {
    const amount = tip === "other" ? Number(custom) : tip;
    if (amount > 0 && !extra.tripadvisor) {
      await supabase.rpc("thanks_submit", { p_token: token, p_rating: rating || null, p_comment: comment || null, p_tip: null, p_tip_for: null, p_tripadvisor: false });
      if (await payTip(amount)) return true;
    }
    const { error: e } = await supabase.rpc("thanks_submit", {
      p_token: token, p_rating: rating || null, p_comment: comment || null,
      p_tip: amount > 0 ? amount : null, p_tip_for: (info.therapists || []).join(" and "), p_tripadvisor: !!extra.tripadvisor,
    });
    if (e) { setError(e.message); return false; }
    return true;
  }

  if (error) return <Page><div style={box}><p>{error}</p></div></Page>;
  if (!info) return <Page><p style={{ textAlign: "center", color: "#8a7f82" }}>One moment...</p></Page>;
  const names = (info.therapists || []).join(" and ") || "your therapist";
  const team = info.team || [];
  const happy = rating >= 4;

  return (
    <Page>
      <div style={box}>
        <h1 style={{ margin: 0, fontFamily: "Georgia, serif", fontWeight: 400, fontSize: 26 }}>Thank you, {info.client}</h1>
        <p style={{ margin: 0, color: "#5b5055" }}>We hope you are feeling wonderful after your {info.services || "treatment"} with {names}. How was it?</p>
        <div role="radiogroup" aria-label="Your rating" style={{ display: "flex", gap: 6, fontSize: 34 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)}
              style={{ border: 0, background: "transparent", cursor: "pointer", color: n <= rating ? "#c99a2e" : "#ddd3cf", fontSize: 38, lineHeight: 1 }}>★</button>
          ))}
        </div>
        {rating > 0 && rating < 4 && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
            We are sorry it was not perfect. What could we do better? Amna reads every message.
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} style={{ borderRadius: 12, border: "1px solid #e2d9d6", padding: 10, font: "inherit" }} />
          </label>
        )}
      </div>

      {rating > 0 && (
        <div style={box}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Would you like to thank {names}?</h2>
          <p style={{ margin: 0, fontSize: 14, color: "#5b5055" }}>Tips go to your therapist. Completely optional, always appreciated.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {TIPS.map((t) => <button key={t} style={pill(tip === t)} onClick={() => setTip(tip === t ? null : t)}>AED {t}</button>)}
            <button style={pill(tip === "other")} onClick={() => setTip(tip === "other" ? null : "other")}>Other</button>
          </div>
          {tip && team.length > 1 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 14 }}>
              For:
              {team.map((m) => <button key={m.id} style={pill(forId === m.id)} onClick={() => setForId(m.id)}>{m.name}</button>)}
              <button style={pill(forId === "")} onClick={() => setForId("")}>Both, shared</button>
            </div>
          )}
          {tip === "other" && <input inputMode="numeric" placeholder="Amount in AED" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
            style={{ height: 44, borderRadius: 12, border: "1px solid #e2d9d6", padding: "0 12px", fontSize: 16 }} />}
          {paid ? (
            <p style={{ margin: 0, color: "#1f5b36", fontWeight: 600 }}>{paid === "pending" ? "Thank you! We are confirming your tip." : `Thank you! Your tip went to ${paid}.`}</p>
          ) : !sent ? (
            <button disabled={paying} onClick={async () => { if (await send()) setSent(true); }} style={{ height: 50, borderRadius: 25, border: 0, background: "#5e3b47", color: "#fff", fontSize: 16, fontWeight: 700 }}>
              {paying ? "Opening the secure payment..." : tip ? "Send my thanks" : "Send my rating"}
            </button>
          ) : (
            <p style={{ margin: 0, color: "#1f5b36", fontWeight: 600 }}>
              Thank you! {tip ? "We will send you a secure payment link for your tip on WhatsApp shortly." : "Your rating has been sent."}
            </p>
          )}
        </div>
      )}

      {happy && (info.google_url || info.tripadvisor_url) && (
        <div style={box}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Would you share your experience?</h2>
          <p style={{ margin: 0, fontSize: 14, color: "#5b5055" }}>A few words help other mums and families in Dubai find us.</p>
          {info.google_url && <a href={info.google_url} target="_blank" rel="noreferrer" style={{ ...pill(false), display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Review us on Google</a>}
          {info.tripadvisor_url && <a href={info.tripadvisor_url} target="_blank" rel="noreferrer" style={{ ...pill(false), display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Review us on TripAdvisor</a>}
          {info.tripadvisor_url && (ta ? (
            <p style={{ margin: 0, fontSize: 14, color: "#1f5b36" }}>Thank you for your TripAdvisor review. Once our team has seen it, a free {info.reward} is added to your next booking.</p>
          ) : (
            <button onClick={async () => { if (await send({ tripadvisor: true })) setTa(true); }} style={{ ...pill(false), height: "auto", padding: "10px 16px", fontWeight: 500 }}>
              I left a TripAdvisor review: add my free {info.reward} to my next booking
            </button>
          ))}
        </div>
      )}
    </Page>
  );
}

function Page({ children }) {
  return (
    <main style={{ minHeight: "100vh", background: "#fbf8f5", padding: "28px 16px 48px", display: "flex", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 520, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ textAlign: "center", fontFamily: "Georgia, serif", fontSize: 22, letterSpacing: 3, color: "#5e3b47" }}>EMPRESS</div>
        {children}
      </div>
    </main>
  );
}
