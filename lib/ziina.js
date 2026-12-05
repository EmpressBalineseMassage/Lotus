// Ziina payments. Two ways, server side only:
// 1. ZIINA_API_KEY set in Vercel: LOTUS talks to Ziina itself.
// 2. Not set (normal): the website makes the payment with the Ziina key already saved there
//    (Settings > Gift vouchers). The website checks with LOTUS which tip it is, so no key is shared.
const API = "https://api-v2.ziina.com/api";
export const WEBSITE_BRIDGE = "https://empress-balinese-massage.com/wp-json/empress-lotus/v1/tip";
export const direct = () => !!process.env.ZIINA_API_KEY;

export async function ziina(method, path, body) {
  const key = process.env.ZIINA_API_KEY;
  if (!key) throw new Error("ZIINA_API_KEY missing");
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.message || `Ziina answered ${r.status}`);
  return data;
}

// Ask the website to start or check the Ziina payment of one tip.
export async function viaWebsite(tipId) {
  const r = await fetch(WEBSITE_BRIDGE, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ tip: tipId }), cache: "no-store",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || data.message || `Website answered ${r.status}`);
  return data;
}
