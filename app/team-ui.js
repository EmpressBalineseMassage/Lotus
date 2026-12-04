"use client";

import { useEffect, useState } from "react";
import { dubaiToday, shiftDate, TZ } from "../lib/time";
import { loadTeam } from "../lib/team";
import { useStaff, loginRequired, OFFICE } from "./auth";
import { supabase, isDemo } from "../lib/supabase";

export const T = {
  en: {
    today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday", viewAs: "View as", loading: "Loading...", logout: "Log out",
    dropoff: "Drop-off", pickup: "Pick-up", droppedOff: "Dropped off", pickedUp: "Picked up", done: "Done",
    noRides: "No rides on this day.", booking: "Booking", to: "to", therapists: "Therapists", car: "Car",
    access: "Access", outside: "Outside Dubai", maps: "Google Maps", waze: "Waze", lang: "العربية",
    noBookings: "No bookings on this day.", finished: "Finished", markFinished: "Treatment finished", newClient: "New client",
    pregnancy: "Pregnancy week", upperBody: "upper body only", noUpsell: "Do not upsell", notes: "Notes", with: "With",
    droppedBy: "Drop-off", pickedBy: "Pick-up", by: "by", notPlanned: "not planned yet", guest: "Guest", confirmDone: "Tap again to confirm",
    couldNot: "Could not save. Check your connection and try again.", readyAt: "Therapist is ready at",
    whenThere: "When can you be there?", min: "min", youSaid: "You will be there at",
  },
  ar: {
    today: "اليوم", tomorrow: "غدًا", yesterday: "أمس", viewAs: "عرض كـ", loading: "جارٍ التحميل...", logout: "تسجيل الخروج",
    dropoff: "توصيل", pickup: "استلام", droppedOff: "تم التوصيل", pickedUp: "تم الاستلام", done: "تم",
    noRides: "لا توجد مشاوير في هذا اليوم.", booking: "الحجز", to: "إلى", therapists: "المعالِجات", car: "السيارة",
    access: "الدخول", outside: "خارج دبي", maps: "خرائط جوجل", waze: "ويز", lang: "English",
    confirmDone: "اضغط مرة أخرى للتأكيد", readyAt: "المعالِجة جاهزة الساعة", whenThere: "متى تصل؟", min: "دقيقة", youSaid: "ستصل الساعة", couldNot: "تعذّر الحفظ. تأكد من الاتصال وحاول مرة أخرى.",
  },
};

export const timeOf = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

function remembered(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function remember(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage not available */ }
}

// Phone screen frame: who is looking, which day, language, and (for the office) whose screen to preview.
export function PhoneShell({ role, title, children }) {
  const { staff } = useStaff();
  const office = !loginRequired || (staff && OFFICE.includes(staff.role));
  const [date, setDate] = useState(dubaiToday());
  const [lang, setLangState] = useState("en");
  const [team, setTeam] = useState([]);
  const [viewAs, setViewAs] = useState("");

  useEffect(() => {
    const fallback = staff?.preferred_language || (role === "driver" ? "ar" : "en");
    setLangState(remembered(`lotus-lang-${role}`, fallback));
  }, [role, staff]);
  useEffect(() => {
    if (!office) return;
    const asked = new URLSearchParams(window.location.search).get("staff");
    loadTeam(role).then((t) => { setTeam(t); setViewAs((v) => v || (t.some((m) => m.id === asked) ? asked : t[0]?.id) || ""); }).catch(() => {});
  }, [office, role]);

  const setLang = (l) => { setLangState(l); remember(`lotus-lang-${role}`, l); };
  const t = { ...T.en, ...T[lang] };
  const today = dubaiToday();
  const staffId = office ? viewAs || null : null;
  const ready = !office || !!viewAs;

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ minHeight: "100vh", background: "var(--soft)" }}>
      <header style={{ position: "sticky", top: 0, zIndex: 5, background: "var(--card)", borderBottom: "1px solid var(--line)", padding: "10px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div className="wordmark" style={{ fontSize: 22 }}>LOTUS</div>
          <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{title}</span>
          <div style={{ flex: 1 }} />
          {role === "driver" && <button className="pill" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{t.lang}</button>}
          {loginRequired && staff && <button className="pill" onClick={() => supabase.auth.signOut()}>{t.logout}</button>}
        </div>
        {office && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            {t.viewAs}
            <select value={viewAs} onChange={(e) => setViewAs(e.target.value)}
              style={{ height: 36, flex: 1, border: "1px solid var(--line-2)", borderRadius: 18, padding: "0 12px", font: "inherit", fontSize: 14, background: "var(--card)" }}>
              {team.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </select>
          </label>
        )}
        <div role="group" aria-label="Day" style={{ display: "flex", gap: 6 }}>
          {[[shiftDate(today, -1), t.yesterday], [today, t.today], [shiftDate(today, 1), t.tomorrow]].map(([d, label]) => (
            <button key={d} onClick={() => setDate(d)} aria-pressed={date === d} className={`pill${date === d ? " pill-dark" : ""}`} style={{ flex: 1, height: 40 }}>
              {label}
            </button>
          ))}
        </div>
        {isDemo && <span style={{ fontSize: 12, color: "#6e4300" }}>Sample data</span>}
      </header>
      <main style={{ maxWidth: 560, margin: "0 auto", padding: "12px 12px 40px", display: "flex", flexDirection: "column", gap: 12 }}>
        {ready ? children({ date, staffId, t, lang }) : <p style={{ color: "var(--muted)" }}>{t.loading}</p>}
      </main>
    </div>
  );
}

export const card = { background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 8 };
export const bigButton = { height: 52, borderRadius: 14, border: 0, fontSize: 16, fontWeight: 700, font: "inherit", width: "100%" };
