"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import Nav from "../nav";
import { AuthGate } from "../auth";

const AREAS = ["Calendar", "Clients", "Bookings", "Drivers", "Therapist app", "Payments & checkout", "Packages & gift cards",
  "Team & payroll", "Reports", "Messages & Kyra", "Marketing", "Website & client booking", "Other"];
const PHASES = ["To decide", "Phase 1", "Phase 2", "Phase 3", "Later"];
const STATUSES = ["New", "Planned", "Building", "Done", "Not doing"];
const STATUS_STYLE = {
  New: { bg: "#fff3de", fg: "#6e4300" },
  Planned: { bg: "#e6eef7", fg: "#24476b" },
  Building: { bg: "#efe6f8", fg: "#4b2f6b" },
  Done: { bg: "#e8f3ec", fg: "#1f5b36" },
  "Not doing": { bg: "#f2efee", fg: "#4a4144" },
};

const field = { height: 40, border: "1px solid var(--line-2)", borderRadius: 10, padding: "0 10px", font: "inherit", fontSize: 14, background: "var(--card)" };

function remembered() {
  try { return localStorage.getItem("lotus-requester") || ""; } catch { return ""; }
}
function remember(name) {
  try { localStorage.setItem("lotus-requester", name); } catch { /* storage not available */ }
}

function Requests() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ title: "", details: "", area: "Calendar", requested_by: "" });
  const [saving, setSaving] = useState(false);
  const [show, setShow] = useState("open"); // open, all, or a status
  const [q, setQ] = useState("");

  useEffect(() => { setForm((f) => ({ ...f, requested_by: remembered() })); }, []);

  async function load() {
    if (!supabase) return setError("LOTUS is not connected to the database yet, so requests can't be saved.");
    const { data, error } = await supabase.from("requests").select("*").order("created_at", { ascending: false });
    if (error) setError(error.message); else { setRows(data); setError(null); }
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    if (!form.title.trim() || !supabase) return;
    setSaving(true);
    const { error } = await supabase.from("requests").insert({
      title: form.title.trim(), details: form.details.trim() || null, area: form.area,
      requested_by: form.requested_by.trim() || null,
    });
    setSaving(false);
    if (error) return setError(error.message);
    remember(form.requested_by.trim());
    setForm((f) => ({ ...f, title: "", details: "" }));
    load();
  }

  async function update(id, patch) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("requests").update(patch).eq("id", id);
    if (error) { setError(error.message); load(); }
  }

  const visible = useMemo(() => rows.filter((r) => {
    if (show === "open" && (r.status === "Done" || r.status === "Not doing")) return false;
    if (show !== "open" && show !== "all" && r.status !== show) return false;
    if (q && !`${r.title} ${r.details || ""} ${r.area} ${r.requested_by || ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  }), [rows, show, q]);

  const counts = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])), [rows]);

  return (
    <div style={{ minHeight: "100vh" }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "12px 20px", background: "var(--card)", borderBottom: "1px solid var(--line)" }}>
        <div className="wordmark" style={{ fontSize: 24, marginRight: 8 }}>LOTUS</div>
        <Nav />
      </header>

      <main style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px 48px", display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26 }}>Requests</h1>
          <p style={{ margin: "4px 0 0", color: "var(--ink-2)", fontSize: 14 }}>
            Everything LOTUS should still do. Add an idea the moment you think of it. No client names or phone numbers here, please.
          </p>
        </div>

        <form onSubmit={add} style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <label htmlFor="r-title" style={{ fontSize: 13, fontWeight: 600 }}>What should LOTUS do?</label>
          <input id="r-title" required maxLength={300} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="For example: show the week view with 3 days" style={field} />
          <label htmlFor="r-details" style={{ fontSize: 13, fontWeight: 600 }}>More details (optional)</label>
          <textarea id="r-details" maxLength={3000} rows={3} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })}
            style={{ ...field, height: "auto", padding: 10, resize: "vertical" }} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
              Part of LOTUS
              <select value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} style={field}>
                {AREAS.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
              Your name
              <input maxLength={60} value={form.requested_by} onChange={(e) => setForm({ ...form, requested_by: e.target.value })} style={{ ...field, width: 160 }} />
            </label>
            <div style={{ flex: 1 }} />
            <button className="pill pill-accent" style={{ height: 42, padding: "0 22px" }} disabled={saving || !supabase}>
              {saving ? "Saving..." : "Add request"}
            </button>
          </div>
        </form>

        {error && <div style={{ padding: 12, borderRadius: 10, background: "#fbe4e4", color: "#8a1f1f", fontSize: 14 }}>{error}</div>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {[["open", `Open (${counts.New + counts.Planned + counts.Building})`], ...STATUSES.map((s) => [s, `${s} (${counts[s]})`]), ["all", `All (${rows.length})`]].map(([k, label]) => (
            <button key={k} className={`pill${show === k ? " pill-dark" : ""}`} onClick={() => setShow(k)}>{label}</button>
          ))}
          <div style={{ flex: 1 }} />
          <input aria-label="Search requests" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...field, height: 36, borderRadius: 18, width: 200 }} />
        </div>

        <div style={{ overflowX: "auto", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14 }}>
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", fontSize: 12, color: "var(--muted)" }}>
                <th style={{ padding: "10px 14px", fontWeight: 500 }}>Request</th>
                <th style={{ padding: "10px 8px", fontWeight: 500 }}>Part</th>
                <th style={{ padding: "10px 8px", fontWeight: 500 }}>From</th>
                <th style={{ padding: "10px 8px", fontWeight: 500 }}>Phase</th>
                <th style={{ padding: "10px 14px 10px 8px", fontWeight: 500 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid #f1ebe8", verticalAlign: "top" }}>
                  <td style={{ padding: "12px 14px" }}>
                    <div style={{ fontWeight: 600 }}>{r.title}</div>
                    {r.details && <div style={{ color: "var(--ink-2)", fontSize: 13, marginTop: 3, whiteSpace: "pre-line" }}>{r.details}</div>}
                    <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 4 }}>
                      {new Date(r.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" })}
                    </div>
                  </td>
                  <td style={{ padding: "12px 8px" }}>
                    <select aria-label="Part of LOTUS" value={r.area} onChange={(e) => update(r.id, { area: e.target.value })} style={{ ...field, height: 34, fontSize: 13 }}>
                      {AREAS.map((a) => <option key={a}>{a}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: "12px 8px", color: "var(--ink-2)" }}>{r.requested_by || "-"}</td>
                  <td style={{ padding: "12px 8px" }}>
                    <select aria-label="Phase" value={r.phase} onChange={(e) => update(r.id, { phase: e.target.value })} style={{ ...field, height: 34, fontSize: 13 }}>
                      {PHASES.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: "12px 14px 12px 8px" }}>
                    <select aria-label="Status" value={r.status} onChange={(e) => update(r.id, { status: e.target.value })}
                      style={{ ...field, height: 34, fontSize: 13, fontWeight: 600, background: STATUS_STYLE[r.status].bg, color: STATUS_STYLE[r.status].fg, border: "none" }}>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={5} style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>No requests here yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

export default function RequestsPage() {
  return <AuthGate><Requests /></AuthGate>;
}
