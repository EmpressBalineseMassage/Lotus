"use client";

import { useState } from "react";
import { supabase, isDemo } from "../../lib/supabase";

// Log in with any e-mail address that is on the team list: LOTUS e-mails a login button. After that the device stays logged in.
export default function Login() {
  const [email, setEmail] = useState("");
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
    if (error) { setState("idle"); setMsg(error.message.includes("rate") ? "Please wait a minute before asking for a new e-mail." : "Could not send the e-mail. Check the address."); return; }
    setState("sent");
  }

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form onSubmit={send} style={{ width: "100%", maxWidth: 380, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="wordmark" style={{ fontSize: 30, textAlign: "center" }}>LOTUS</div>
        <div style={{ textAlign: "center", color: "var(--muted)", fontSize: 13 }}>Empress Balinese Massage</div>
        {state !== "sent" ? (
          <>
            <label htmlFor="email" style={{ fontSize: 14, fontWeight: 600 }}>Your e-mail address</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} style={box} />
            <button className="pill pill-accent" style={{ height: 48, fontSize: 15 }} disabled={state === "sending"}>{state === "sending" ? "Sending..." : "E-mail me a login link"}</button>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 15 }}>Done. Open the e-mail we sent to <b>{email}</b> and tap the login button. LOTUS opens and you stay logged in on this device.</p>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>No e-mail after a minute? Check your junk folder.</p>
            <button type="button" className="pill" onClick={() => setState("idle")}>Use another e-mail</button>
          </>
        )}
        {msg && <p style={{ fontSize: 13, margin: 0, color: "#a33" }}>{msg}</p>}
        {state === "demo" && <p style={{ fontSize: 13, margin: 0 }}>LOTUS is not connected to the database yet. <a href="/calendar">Open the sample calendar</a>.</p>}
      </form>
    </main>
  );
}
