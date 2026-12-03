"use client";

import { useState } from "react";
import { supabase, isDemo } from "../../lib/supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState("idle");

  async function send(e) {
    e.preventDefault();
    if (isDemo) return setState("demo");
    setState("sending");
    // A login is only useful when its email matches a team member: everyone else sees "not linked" and no data.
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/calendar`, shouldCreateUser: true },
    });
    setState(error ? "error" : "sent");
  }

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form onSubmit={send} style={{ width: "100%", maxWidth: 380, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="wordmark" style={{ fontSize: 30, textAlign: "center" }}>LOTUS</div>
        <div style={{ textAlign: "center", color: "var(--muted)", fontSize: 13 }}>Empress Balinese Massage</div>
        <label htmlFor="email" style={{ fontSize: 13, fontWeight: 600 }}>Work email</label>
        <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          style={{ height: 44, borderRadius: 10, border: "1px solid var(--line-2)", padding: "0 12px", font: "inherit" }} />
        <button className="pill pill-accent" style={{ height: 44 }} disabled={state === "sending"}>
          {state === "sending" ? "Sending..." : "Send me a login link"}
        </button>
        {state === "sent" && <p style={{ fontSize: 13, margin: 0 }}>Check your email for the login link.</p>}
        {state === "error" && <p style={{ fontSize: 13, margin: 0, color: "#a33" }}>This email has no LOTUS account. Ask Amna to add you.</p>}
        {state === "demo" && <p style={{ fontSize: 13, margin: 0 }}>LOTUS is not connected to the database yet. <a href="/calendar">Open the sample calendar</a>.</p>}
      </form>
    </main>
  );
}
