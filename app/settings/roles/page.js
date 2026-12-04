"use client";

// Permission roles, like Fresha: each role is a list of options. Owners always have everything.
// Make a new role (start from an existing one), tick the options, and move team members into it.
import { useCallback, useEffect, useState } from "react";
import { Frame } from "../../sales/ui";
import { supabase, isDemo } from "../../../lib/supabase";
import { AREAS } from "../../../lib/permissions";
import { useCan } from "../../auth";

const APPS = [["office", "Office (LOTUS)"], ["therapist", "Therapist phone screen"], ["driver", "Driver phone screen"]];

export default function Roles() {
  const can = useCan();
  const [roles, setRoles] = useState([]);
  const [staff, setStaff] = useState([]);
  const [edit, setEdit] = useState(null);
  const [area, setArea] = useState("calendar");
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const manage = can("team.permissions");

  const load = useCallback(async () => {
    if (isDemo) return;
    const [{ data: r, error: e1 }, { data: s, error: e2 }] = await Promise.all([
      supabase.from("permission_roles").select("*").order("created_at"),
      supabase.from("staff").select("id, display_name, role, active, permission_role_id").eq("active", true).order("display_name"),
    ]);
    if (e1 || e2) setError((e1 || e2).message); else { setRoles(r); setStaff(s); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setError(null);
    const { error: e } = await supabase.rpc("save_permission_role", { p_id: edit.id || null, p_name: edit.name, p_description: edit.description || null, p_app: edit.app, p_perms: edit.perms });
    if (e) return setError(e.message);
    setMsg(`"${edit.name}" saved.`); setEdit(null); load();
  }
  async function remove(r) {
    const { error: e } = await supabase.rpc("delete_permission_role", { p_id: r.id });
    if (e) setError(e.message); else { setEdit(null); load(); }
  }
  async function move(staffId, roleId) {
    setError(null);
    const { error: e } = await supabase.rpc("set_staff_role", { p_staff: staffId, p_role: roleId });
    if (e) setError(e.message); else load();
  }

  if (edit) {
    const a = AREAS.find((x) => x.key === area);
    const on = (k) => edit.perms.includes(k);
    const toggle = (k) => setEdit({ ...edit, perms: on(k) ? edit.perms.filter((x) => x !== k) : [...edit.perms, k] });
    const areaAll = (ak, v) => {
      const keys = AREAS.find((x) => x.key === ak).groups.flatMap(([, l]) => l.map(([k]) => k));
      setEdit({ ...edit, perms: v ? [...new Set([...edit.perms, ...keys])] : edit.perms.filter((k) => !keys.includes(k)) });
    };
    const count = (ak) => AREAS.find((x) => x.key === ak).groups.flatMap(([, l]) => l).filter(([k]) => on(k)).length;
    return (
      <Frame title={edit.id ? `Edit ${edit.name}` : "New permission role"} intro="Tick what team members in this role can see and do."
        actions={<span style={{ display: "flex", gap: 8 }}>
          {edit.id && <button className="pill" onClick={() => remove(edit)}>Remove role</button>}
          <button className="pill" onClick={() => setEdit(null)}>Close</button>
          <button className="pill pill-dark" onClick={save} disabled={!edit.name?.trim()}>Save</button>
        </span>}>
        {error && <div style={{ color: "#a33" }}>{error}</div>}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, flex: "1 1 220px" }}>Name
            <input className="pill" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, flex: "2 1 320px" }}>Description
            <input className="pill" value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, flex: "1 1 200px" }}>Opens
            <select className="pill" value={edit.app} onChange={(e) => setEdit({ ...edit, app: e.target.value })}>{APPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
          <nav aria-label="Permission areas" style={{ flex: "0 0 240px", background: "#fff", border: "1px solid var(--line)", borderRadius: 14, padding: 10, display: "flex", flexDirection: "column", gap: 2 }}>
            <b style={{ padding: "6px 10px" }}>Permission area</b>
            {AREAS.map((x) => (
              <button key={x.key} onClick={() => setArea(x.key)} className="sub-item" style={{ border: 0, textAlign: "left", display: "flex", alignItems: "center", background: area === x.key ? "var(--accent-soft)" : "transparent", fontWeight: area === x.key ? 600 : 400 }}>
                <span style={{ flex: 1 }}>{x.label}</span>
                <span aria-label={count(x.key) ? "on" : "off"} style={{ width: 8, height: 8, borderRadius: 4, background: count(x.key) ? "#2e8b4f" : "#c9c3c3" }} />
              </button>
            ))}
          </nav>
          <section style={{ flex: "1 1 420px", display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h2 style={{ margin: 0, flex: 1 }}>{a.label}</h2>
              <button className="pill" onClick={() => areaAll(a.key, true)}>Tick all</button>
              <button className="pill" onClick={() => areaAll(a.key, false)}>Untick all</button>
            </div>
            {a.groups.map(([g, list]) => (
              <fieldset key={g} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                <legend style={{ fontWeight: 700, marginBottom: 8 }}>{g}</legend>
                {list.map(([k, label, db]) => (
                  <label key={k} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
                    <input type="checkbox" checked={on(k)} onChange={() => toggle(k)} style={{ width: 18, height: 18 }} />
                    {label}{db && <span title="Also enforced by the database" style={{ fontSize: 11, color: "var(--muted)" }}> (locked in the data)</span>}
                  </label>
                ))}
              </fieldset>
            ))}
          </section>
        </div>
      </Frame>
    );
  }

  return (
    <Frame title="Permission roles" intro="Choose what each role can see and do. Owners always have everything."
      actions={manage && <button className="pill pill-dark" onClick={() => setEdit({ name: "", description: "", app: "office", perms: [] })}>Add role</button>}>
      {!manage && <p style={{ color: "var(--muted)" }}>Only owners can change roles.</p>}
      {msg && <div style={{ color: "#1f5b36" }}>{msg}</div>}
      {error && <div style={{ color: "#a33" }}>{error}</div>}
      {roles.map((r) => {
        const members = staff.filter((s) => s.permission_role_id === r.id);
        return (
          <article key={r.id} style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 16, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <b style={{ fontSize: 16 }}>{r.name}</b>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>{r.locked ? "Everything, always." : `${r.perms.length} options · ${r.description || ""}`}</div>
              </div>
              {manage && !r.locked && <button className="pill" onClick={() => { setEdit({ ...r }); setArea("calendar"); }}>Edit</button>}
              {manage && <button className="pill" onClick={() => { setEdit({ name: `${r.name} (copy)`, description: r.description, app: r.app, perms: r.locked ? [] : [...r.perms] }); setArea("calendar"); }}>Copy as new role</button>}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {members.length ? members.map((m) => (
                <span key={m.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, padding: "4px 6px 4px 12px", borderRadius: 16, background: "var(--soft)" }}>
                  {m.display_name}
                  {manage && (
                    <select aria-label={`Move ${m.display_name} to another role`} value={r.id} onChange={(e) => move(m.id, e.target.value)} style={{ border: 0, background: "transparent", font: "inherit", fontSize: 12 }}>
                      {roles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  )}
                </span>
              )) : <span style={{ fontSize: 13, color: "var(--muted)" }}>Nobody in this role yet.</span>}
            </div>
          </article>
        );
      })}
    </Frame>
  );
}
