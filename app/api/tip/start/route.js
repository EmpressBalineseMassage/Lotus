// Thank-you page: the client chose a tip. Make a Ziina payment link for it; the message says who it is for.
import { serviceDb } from "../../../../lib/server-db";
import { ziina } from "../../../../lib/ziina";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { token, amount, therapist } = await req.json();
    const aed = Math.round(Number(amount) * 100) / 100;
    if (!token || !(aed >= 5 && aed <= 2000)) return Response.json({ error: "Please choose a tip between AED 5 and 2,000." }, { status: 400 });
    const db = serviceDb();
    const { data: t, error } = await db.rpc("tip_start", { p_token: token, p_amount: aed, p_therapist: therapist || null });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    const origin = new URL(req.url).origin;
    const back = `${origin}/thanks/${token}`;
    const pi = await ziina("POST", "/payment_intent", {
      amount: Math.round(aed * 100), currency_code: "AED",
      message: `Tip for ${t.for} from ${t.client} (Empress ${t.reference})`,
      success_url: `${back}?tip=${t.id}`, cancel_url: back, failure_url: `${back}?tipfail=1`,
    });
    await db.rpc("tip_set_intent", { p_tip: t.id, p_pi: pi.id });
    return Response.json({ url: pi.redirect_url });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
