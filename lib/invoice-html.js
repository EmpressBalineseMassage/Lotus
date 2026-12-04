// The tax invoice as e-mail HTML (inline styles, no external files).
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const aed = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dubai" });
const METHODS = { card_link: "Card (payment link)", card_terminal: "Card", bank_transfer: "Bank transfer", cash: "Cash", gift_card: "Gift card", package: "Package", other: "Other" };

export function invoiceHtml({ sale: s, client, settings, original, thanksUrl }) {
  const credit = s.kind === "credit_note";
  const lines = (s.lines || []).slice().sort((a, b) => a.position - b.position);
  const taxable = lines.filter((l) => l.kind !== "tip");
  const tips = lines.filter((l) => l.kind === "tip");
  const total = Number(s.total_aed), vat = Number(s.vat_aed);
  const row = (a, b, bold) => `<tr><td style="padding:6px 0;${bold ? "font-weight:700;" : ""}">${a}</td><td style="padding:6px 0;text-align:right;${bold ? "font-weight:700;" : ""}">${b}</td></tr>`;
  return `<!doctype html><html><body style="margin:0;background:#fbf8f5;font-family:Helvetica,Arial,sans-serif;color:#2b2024">
<div style="max-width:620px;margin:0 auto;background:#fff;padding:28px">
  <p style="margin:0 0 18px">Dear ${esc(client.name || "client")},</p>
  <p style="margin:0 0 24px">Thank you for choosing ${esc(settings.trading_name || "Empress Balinese Massage")}. Please find your ${credit ? "tax credit note" : "tax invoice"} below.</p>
  <table style="width:100%;border-collapse:collapse"><tr>
    <td style="vertical-align:top">
      <div style="font-family:Georgia,serif;font-size:22px;color:#5e3b47">${esc(settings.trading_name || "Empress Balinese Massage")}</div>
      <div style="font-size:13px;line-height:1.5">${esc(settings.legal_name || "Derko Empire FZC")}<br>${esc(settings.address || "").replace(/\n/g, "<br>")}<br>TRN ${esc(settings.trn || "")}</div>
    </td>
    <td style="vertical-align:top;text-align:right;font-size:13px;line-height:1.5">
      <div style="font-size:18px;font-weight:700">${credit ? "Tax Credit Note" : "Tax Invoice"}</div>
      No. ${esc(s.number)}<br>Date ${day(s.paid_at || s.created_at)}${credit && original ? `<br>For invoice ${esc(original.number)}` : ""}
    </td></tr></table>
  <p style="font-size:13px;margin:18px 0 8px"><b>Billed to:</b> ${esc(client.name || "Client")}</p>
  <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #eee">
    ${taxable.map((l) => `<tr><td style="padding:8px 0;border-bottom:1px solid #f2eeec">${esc(l.description)}</td><td style="padding:8px 0;border-bottom:1px solid #f2eeec;text-align:right">${aed(l.amount_aed)}</td></tr>`).join("")}
  </table>
  <table style="width:100%;max-width:300px;margin:12px 0 0 auto;border-collapse:collapse;font-size:14px">
    ${row("Total excl. VAT", aed(total - vat))}${row("VAT 5%", aed(vat))}${row("Total incl. VAT", "AED " + aed(total), true)}
    ${tips.map((l) => row(esc(l.description) + " (no VAT)", aed(l.amount_aed))).join("")}
  </table>
  ${(s.payments || []).length ? `<p style="font-size:13px;margin:18px 0 4px"><b>${credit ? "Reversed payments" : "Paid"}</b></p>` +
    s.payments.map((p) => `<div style="font-size:13px">${esc(METHODS[p.method] || p.method)}${p.reference ? " (" + esc(p.reference) + ")" : ""}: AED ${aed(p.amount_aed)}</div>`).join("") : ""}
  ${thanksUrl && !credit ? `<div style="margin:28px 0 8px;padding:18px;border-radius:14px;background:#f7f1ee;text-align:center">
    <div style="font-size:15px;margin-bottom:10px">How was your treatment? Rate it, and thank your therapist if you wish.</div>
    <a href="${esc(thanksUrl)}" style="display:inline-block;padding:12px 22px;border-radius:24px;background:#5e3b47;color:#fff;text-decoration:none;font-weight:700">Rate and thank your therapist</a></div>` : ""}
  ${settings.invoice_footer ? `<p style="font-size:12px;color:#777;margin-top:24px">${esc(settings.invoice_footer).replace(/\n/g, "<br>")}</p>` : ""}
</div></body></html>`;
}
