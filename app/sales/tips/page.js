"use client";

// Ratings, comments and tips clients left on the thank-you page, and (owners) every tip with its bank fee.
import { useEffect, useState } from "react";
import { Frame, RangePicker, aed, when, presets } from "../ui";
import { supabase, isDemo } from "../../../lib/supabase";
import { tipLines } from "../../../lib/team";
import { useCan } from "../../auth";

export default function Tips() {
  const can = useCan();
  const m = presets()[3];
  const [range, setRange] = useState({ from: m[2], to: m[3] });
  const [fb, setFb] = useState(null);
  const [tips, setTips] = useState(null);
  useEffect(() => {
    if (isDemo) { setFb([]); setTips([]); return; }
    supabase.from("booking_feedback").select("booking_id, rating, comment, tip_aed, tip_for, tip_status, tripadvisor_claimed_at, updated_at, booking:bookings(reference, client:clients(first_name, last_name))")
      .gte("updated_at", `${range.from}T00:00:00+04:00`).lte("updated_at", `${range.to}T23:59:59+04:00`).order("updated_at", { ascending: false })
      .then(({ data }) => setFb(data || []));
    if (can("team.pay")) tipLines(range.from, range.to).then(setTips).catch(() => setTips([]));
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Frame title="Tips and thank-yous" intro="What clients said and offered on the thank-you page after their treatment.">
      <RangePicker value={range} onChange={setRange} />
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Date</th><th>Client</th><th>Rating</th><th>Comment</th><th className="num">Tip offered</th><th>Tip</th><th>TripAdvisor</th></tr></thead>
        <tbody>
          {!fb && <tr><td colSpan={7} style={{ color: "var(--muted)" }}>Loading...</td></tr>}
          {fb?.length === 0 && <tr><td colSpan={7} style={{ color: "var(--muted)" }}>Nothing yet in this period.</td></tr>}
          {fb?.map((f) => (
            <tr key={f.booking_id}>
              <td style={{ whiteSpace: "nowrap" }}>{when(f.updated_at)}</td>
              <td>{[f.booking?.client?.first_name, f.booking?.client?.last_name].filter(Boolean).join(" ")}</td>
              <td>{f.rating ? "★".repeat(f.rating) : ""}</td><td>{f.comment}</td>
              <td className="num">{f.tip_aed ? aed(f.tip_aed) : ""}</td><td>{f.tip_status === "asked" ? "Send link" : f.tip_status === "link_sent" ? "Link sent" : f.tip_status || ""}</td>
              <td>{f.tripadvisor_claimed_at ? "Says she reviewed" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {can("team.pay") && (
        <>
          <h2 style={{ fontSize: 18, margin: "8px 0 0" }}>Tips paid, with the bank fee</h2>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Date</th><th>Therapist</th><th>Client</th><th>Paid by</th><th className="num">Tip</th><th className="num">Bank fee</th><th className="num">Therapist gets</th></tr></thead>
            <tbody>
              {tips?.length === 0 && <tr><td colSpan={7} style={{ color: "var(--muted)" }}>No tips in this period.</td></tr>}
              {tips?.map((t) => (
                <tr key={t.sale_line_id}><td style={{ whiteSpace: "nowrap" }}>{when(t.paid_at)}</td><td>{t.therapist}</td><td>{t.client_first_name}</td><td>{t.method}</td>
                  <td className="num">{aed(t.tip_aed)}</td><td className="num">{Number(t.fee_aed) ? `- ${aed(t.fee_aed)} (${t.fee_pct}%)` : "-"}</td><td className="num"><b>{aed(t.net_aed)}</b></td></tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}
    </Frame>
  );
}
