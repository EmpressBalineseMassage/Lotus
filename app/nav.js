"use client";

// The LOTUS frame, laid out like Fresha: a top bar (logo, search, insights, alerts, you), the main menu as
// icons down the left, and for some sections a second menu next to it. Every office page renders <Nav />.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useStaff, loginRequired, can } from "./auth";
import { supabase, isDemo } from "../lib/supabase";
import { extensionsWaiting, pickupsWaiting } from "../lib/team";
import { searchClients } from "../lib/data";

const I = {
  calendar: "M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  sales: "M3 12l9-9h8v8l-9 9-8-8zM16 7.5h.01",
  clients: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14s1.2 2 3.5 2 3.5-2 3.5-2M9 10h.01M15 10h.01",
  catalog: "M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2V5zM20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2V5z",
  team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a3 3 0 1 0 0-6M21 20a6 6 0 0 0-4-5.6",
  online: "M4 4h16v12H8l-4 4V4zM8 9h8M8 12h5",
  reports: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  insights: "M4 20V12M9 20V8M14 20v-5M19 20V4",
  bell: "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
};
export function Icon({ d, size = 20, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={d} />
    </svg>
  );
}

// Main menu, top to bottom. "match" lists the pages that belong to the section.
export const SECTIONS = [
  { key: "calendar", label: "Calendar", href: "/calendar", match: ["/calendar"] },
  { key: "sales", label: "Sales", href: "/sales/list", match: ["/sales", "/checkout", "/invoice"], sub: [
    ["Sales", [["/sales", "Daily sales summary"], ["/sales/appointments", "Appointments"], ["/sales/list", "Sales"], ["/sales/payments", "Payments"], ["/sales/tips", "Tips and thank-yous"]]],
    ["Sold items", [["/packages?tab=gift", "Gift cards sold"], ["/packages", "Packages sold"]]],
  ] },
  { key: "clients", label: "Clients", href: "/clients", match: ["/clients"], sub: [
    ["Clients", [["/clients", "Clients list"]]],
  ] },
  { key: "catalog", label: "Catalog", href: "/catalog", match: ["/catalog", "/packages"], sub: [
    ["Catalog", [["/catalog", "Service menu"], ["/packages", "Packages"]]],
  ] },
  { key: "team", label: "Team", href: "/rides", match: ["/rides", "/journey", "/waiting", "/me", "/driver"], sub: [
    ["Team", [["/rides", "Drivers and rides"], ["/journey", "Journey"], ["/waiting", "Waiting times"]]],
    ["Phone screens", [["/me", "Therapist app"], ["/driver", "Driver app"]]],
  ] },
  { key: "online", label: "Feedback and requests", href: "/requests", match: ["/requests"] },
  { key: "reports", label: "Reports", href: "/reports", match: ["/reports"] },
  { key: "settings", label: "Settings", href: "/settings", match: ["/settings"], sub: [
    ["Settings", [["/settings", "Business, team and rules"], ["/settings/roles", "Permission roles"]]],
  ] },
];

// Which permission opens each section of the menu.
const NEEDS = {
  sales: ["sales.see_totals", "sales.view_all", "sales.appointments_list", "sales.packages_sold", "sales.gift_cards_sold"],
  clients: ["clients.view"], catalog: ["catalog.view"], team: ["team.rides", "team.journey", "team.waiting"],
  reports: ["reports.access"], settings: ["settings.business", "settings.rules", "settings.holidays", "team.edit", "team.permissions"],
};
export const allowed = (staff, key) => !NEEDS[key] || NEEDS[key].some((p) => can(staff, p));

export function sectionFor(path) {
  return SECTIONS.find((s) => s.match.some((m) => path === m || path?.startsWith(m + "/"))) || null;
}

function Alerts() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (isDemo) return;
    const poll = () => Promise.all([extensionsWaiting().catch(() => []), pickupsWaiting().catch(() => [])])
      .then(([e, p]) => setN(e.length + p.filter((w) => !w.driver && !w.has_uber).length));
    poll();
    const id = setInterval(poll, 30000);
    return () => clearInterval(id);
  }, []);
  return (
    <Link href="/journey" className="top-icon" aria-label={`Alerts: ${n}`} title="Extensions and pick-ups waiting">
      <Icon d={I.bell} />
      {n > 0 && <span className="top-badge">{n}</span>}
    </Link>
  );
}

function Me() {
  const { staff } = useStaff();
  const [open, setOpen] = useState(false);
  if (!loginRequired || !staff) return null;
  const initials = staff.display_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span style={{ position: "relative" }}>
      <button className="top-avatar" onClick={() => setOpen(!open)} aria-label="Your account" aria-expanded={open}>{initials}</button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 80 }} />
          <div className="menu-pop" style={{ right: 0, top: 44 }}>
            <div style={{ padding: "8px 12px", fontSize: 13 }}><b>{staff.display_name}</b></div>
            <button className="menu-item" onClick={() => supabase.auth.signOut()}>Log out</button>
          </div>
        </>
      )}
    </span>
  );
}

export default function Nav() {
  const { staff } = useStaff();
  const path = usePathname();
  const router = useRouter();
  const sec = sectionFor(path);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const searchRef = useRef(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => searchClients(q).then((r) => live && setHits(r)).catch(() => live && setHits([])), 120);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  useEffect(() => {
    document.body.classList.add("has-shell");
    document.body.classList.toggle("has-sub", !!sec?.sub);
    return () => document.body.classList.remove("has-shell", "has-sub");
  }, [sec]);

  return (
    <>
      <div className="shell-top">
        <Link href="/calendar" className="wordmark" style={{ fontSize: 24, textDecoration: "none" }}>LOTUS</Link>
        <div style={{ flex: 1 }} />
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/clients?q=${encodeURIComponent(q.trim())}`); }} className="top-search">
          <Icon d={I.search} size={16} />
          <input ref={searchRef} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)}
            placeholder="Search clients (name or phone)" aria-label="Search clients" />
          {open && q.trim().length >= 2 && (
            <div className="menu-pop" style={{ left: 0, right: 0, top: 42, maxHeight: 360, overflowY: "auto" }}>
              {hits.length === 0 && <div style={{ padding: "8px 12px", fontSize: 13, color: "var(--muted)" }}>No client found</div>}
              {hits.map((c) => (
                <button key={c.id} type="button" className="menu-item" style={{ height: "auto", padding: "8px 12px" }}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); setQ(""); window.location.assign(`/clients?id=${c.id}`); }}>
                  <b>{c.first_name} {c.last_name}</b>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>{[c.phones?.[0]?.number, c.addresses?.[0]?.area].filter(Boolean).join(" · ")}</div>
                </button>
              ))}
            </div>
          )}
        </form>
        <Link href="/requests" className="pill" style={{ display: "flex", alignItems: "center", textDecoration: "none", height: 36 }} title="Tell Amna what to change">Feedback</Link>
        <button className="top-icon" aria-label="Performance insights" title="Performance insights"
          onClick={() => (path?.startsWith("/calendar") ? window.dispatchEvent(new Event("lotus:insights")) : router.push("/calendar?insights=1"))}>
          <Icon d={I.insights} />
        </button>
        <Alerts />
        <Me />
      </div>
      <nav className="shell-rail" aria-label="Main menu">
        {SECTIONS.filter((s) => allowed(staff, s.key)).map((s) => (
          <Link key={s.key} href={s.href} className={`rail-item${sec?.key === s.key ? " on" : ""}`} aria-label={s.label} aria-current={sec?.key === s.key ? "page" : undefined}>
            <Icon d={I[s.key]} size={21} />
            <span className="rail-tip">{s.label}</span>
          </Link>
        ))}
      </nav>
      {sec?.sub && (
        <nav className="shell-sub" aria-label={`${sec.label} menu`}>
          {sec.sub.map(([title, items]) => (
            <div key={title} className="sub-group">
              <div className="sub-title">{title}</div>
              {items.map(([href, label]) => (
                <Link key={href} href={href} className={`sub-item${path === href ? " on" : ""}`}>{label}</Link>
              ))}
            </div>
          ))}
        </nav>
      )}
    </>
  );
}
