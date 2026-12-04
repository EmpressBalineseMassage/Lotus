"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

// Login is switched on with NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN=1 once the access rules are applied.
export const loginRequired = !!supabase && process.env.NEXT_PUBLIC_LOTUS_REQUIRE_LOGIN === "1";

export function useStaff() {
  const [state, setState] = useState({ loading: loginRequired, staff: null });
  useEffect(() => {
    if (!loginRequired) return;
    let live = true;
    async function check() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { if (live) window.location.replace("/login"); return; }
      await supabase.rpc("claim_staff");
      const [{ data }, { data: perms }] = await Promise.all([
        supabase.from("staff").select("id, display_name, role, preferred_language, permission_role_id").eq("auth_user_id", session.user.id).maybeSingle(),
        supabase.rpc("my_perms"),
      ]);
      if (live) setState({ loading: false, staff: data ? { ...data, perms: perms || [] } : null, email: session.user.email });
    }
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") window.location.replace("/login"); });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, []);
  return state;
}

export const OFFICE = ["owner", "ops_coordinator", "va"];

// May this person use an option of their permission role? Without login (sample mode) everything is open.
export function can(staff, perm) {
  if (!loginRequired) return true;
  if (!staff) return false;
  if (staff.role === "owner") return true;
  const p = staff.perms || [];
  return p.includes("*") || p.includes(perm);
}
export function useCan() {
  const { staff } = useStaff();
  return (perm) => can(staff, perm);
}
const HOME = { therapist: "/me", driver: "/driver" };

// allow: roles that may open this page. Others are sent to their own screen.
export function AuthGate({ children, allow = OFFICE }) {
  const { loading, staff, email } = useStaff();
  const wrongPage = loginRequired && staff && !allow.includes(staff.role);
  useEffect(() => {
    if (wrongPage) window.location.replace(HOME[staff.role] || "/calendar");
  }, [wrongPage, staff]);
  if (!loginRequired) return children;
  if (wrongPage) return <div style={{ padding: 40, color: "var(--muted)" }}>Opening your screen...</div>;
  if (loading) return <div style={{ padding: 40, color: "var(--muted)" }}>Loading LOTUS...</div>;
  if (!staff) {
    return (
      <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div style={{ maxWidth: 380, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 28, textAlign: "center" }}>
          <div className="wordmark" style={{ fontSize: 28 }}>LOTUS</div>
          <p style={{ fontSize: 14 }}>{email} is not linked to an Empress team member yet. Ask Amna to add you.</p>
          <button className="pill" onClick={() => supabase.auth.signOut()}>Log out</button>
        </div>
      </main>
    );
  }
  return children;
}

export function UserMenu() {
  const { staff } = useStaff();
  if (!loginRequired || !staff) return null;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
      {staff.display_name}
      <button className="pill" onClick={() => supabase.auth.signOut()}>Log out</button>
    </span>
  );
}
