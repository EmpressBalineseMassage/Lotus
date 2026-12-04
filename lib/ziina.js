// Ziina payment links (the same account the website gift vouchers use). Server side only.
const API = "https://api-v2.ziina.com/api";

export async function ziina(method, path, body) {
  const key = process.env.ZIINA_API_KEY;
  if (!key) throw new Error("Online payments are not switched on yet (ZIINA_API_KEY missing).");
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.message || `Ziina answered ${r.status}`);
  return data;
}
