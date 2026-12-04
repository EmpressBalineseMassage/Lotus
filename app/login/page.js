"use client";

import { useState } from "react";
import { supabase, isDemo } from "../../lib/supabase";

// Log in with any e-mail address that is on the team list: type it, then type the 6-digit code from the
// e-mail on this same screen (the link in the e-mail works too). After that the device stays logged in.
export default function Login() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState("idle");
  const [msg, setMsg] = useState("");
  const box = { height: 48, borderRadius: 10, border: "1px solid var(--line-2)", padding: "0 12px", font: "inherit", fontSize: 16 };

  async function send(e) {
    e.preventDefault();
    if (isDemo) return setState("demo");
    setState("sending"); setMsg("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${window.location.origin}/calendar`, shouldCreateUser: true },
    });
    if (error) { setState("idle"); setMsg(error.message.includes("rate") ? "Please wait a minute before asking for a new code." : "Could not send the e-mail. Check the address."); return; }
    setState("code");
  }

  async function verify(e) {
    e.preventDefault();
    setState("checking"); setMsg("");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: "email" });
    if (error) { setState("code"); setMsg("That code is not right or has expired. Check the e-mail, or ask for a new code."); return; }
    window.location.replace("/calendar");
  }

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form onSubmit={state === "code" || state === "checking" ? verify : send}
        style={{ width: "100%", maxWidth: 380, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="wordmark" style={{ fontSize: 30, textAlign: "center" }}>LOTUS</div>
        <div style={{ textAlign: "center", color: "var(--muted)", fontSize: 13 }}>Empress Balinese Massage</div>

        {(state === "idle" || state === "sending" || state === "demo") && (
          <>
            <label htmlFor="email" style={{ fontSize: 14, fontWeight: 600 }}>Your e-mail address</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} style={box} />
            <button className="pill pill-accent" style={{ height: 48, fontSize: 15 }} disabled={state === "sending"}>
              {state === "sending" ? "Sending..." : "Continue"}
            </button>
          </>
        )}

        {(state === "code" || state === "checking") && (
          <>
            <p style={{ margin: 0, fontSize: 14 }}>We e-mailed a code to <b>{email}</b>. Type it here, or tap the button in that e-mail.</p>
            <input aria-label="Code from the e-mail" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required autoFocus
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} style={{ ...box, fontSize: 24, letterSpacing: 6, textAlign: "center" }} />
            <button className="pill pill-accent" style={{ height: 48, fontSize: 15 }} disabled={state === "checking"}>
              {state === "checking" ? "Checking..." : "Log in"}
            </button>
            <button type="button" className="pill" onClick={() => { setState("idle"); setCode(""); setMsg(""); }}>Use another e-mail</button>
          </>
        )}

        {msg && <p style={{ fontSize: 13, margin: 0, color: "#a33" }}>{msg}</p>}
        {state === "demo" && <p style={{ fontSize: 13, margin: 0 }}>LOTUS is not connected to the database yet. <a href="/calendar">Open the sample calendar</a>.</p>}
        <p style={{ fontSize: 12, margin: 0, color: "var(--muted)", textAlign: "center" }}>You stay logged in on this device.</p>
      </form>
    </main>
  );
}
