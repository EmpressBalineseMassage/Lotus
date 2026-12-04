"use client";

// Office alerts from the therapists' phones: a client extended (add the time, send the payment link)
// or a therapist is ready to be picked up. Checked every 30 seconds.
import { useEffect, useState } from "react";
import { extensionsWaiting, extensionHandled, pickupsWaiting, pickupAdvice } from "../lib/team";
import { TZ } from "../lib/time";

const at = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

export default function OfficeAlerts({ pickups = true }) {
  const [ext, setExt] = useState([]);
  const [pick, setPick] = useState([]);
  useEffect(() => {
    const poll = () => {
      extensionsWaiting().then(setExt).catch(() => {});
      if (pickups) pickupsWaiting().then(setPick).catch(() => {});
    };
    poll();
    const id = setInterval(poll, 30000);
    return () => clearInterval(id);
  }, [pickups]);

  const urgent = pick.map((w) => ({ ...w, advice: pickupAdvice(w) })).filter((w) => w.advice.level === "uber");
  if (!ext.length && !urgent.length) return null;
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", gap: 6, margin: "10px 20px 0", padding: 12, borderRadius: 12, background: "#fff3de", border: "1px solid #e5be78" }}>
      {ext.map((e) => (
        <div key={e.booking_id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 14 }}>
          <b>Client extended {e.minutes} min:</b>
          <span>{e.client} ({e.reference}), {e.therapists}{e.area ? `, ${e.area}` : ""}, at {at(e.asked_at)}. Add the time to the booking and send the payment link.</span>
          <button className="pill" onClick={() => extensionHandled(e.booking_id).then(() => setExt(ext.filter((x) => x.booking_id !== e.booking_id))).catch(() => {})}>Done</button>
        </div>
      ))}
      {urgent.map((w) => (
        <div key={w.ride_id} style={{ fontSize: 14, color: "#8a1f1f", fontWeight: 700 }}>
          {w.therapists} in {w.area || "?"}, ready at {at(w.ready_at)}. {w.advice.text}. <a href="/rides">Drivers page</a> (an assistant decides).
        </div>
      ))}
    </div>
  );
}
