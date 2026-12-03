"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserMenu } from "./auth";

const LINKS = [
  { href: "/calendar", label: "Calendar" },
  { href: "/clients", label: "Clients" },
  { href: "/packages", label: "Packages" },
  { href: "/rides", label: "Drivers" },
  { href: "/me", label: "Therapist app" },
  { href: "/driver", label: "Driver app" },
  { href: "/reports", label: "Reports" },
  { href: "/requests", label: "Requests" },
  { href: "/settings", label: "Settings" },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main menu" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {LINKS.map((l) => {
        const on = path?.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} style={{
            height: 36, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 18, fontSize: 13, fontWeight: 600,
            textDecoration: "none", background: on ? "var(--ink)" : "transparent", color: on ? "#fff" : "var(--ink)",
          }}>{l.label}</Link>
        );
      })}
      <UserMenu />
    </nav>
  );
}
