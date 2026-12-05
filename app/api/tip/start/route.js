// Thank-you page: the client chose a tip. Make a Ziina payment link for it; the message says who it is for.
import { serviceDb, startTip } from "../../../../lib/server-db";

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
    await db.from("tip_payments").update({ message: `Tip for ${t.for} from ${t.client} (Empress ${t.reference})`, return_url: back }).eq("id", t.id);
    const url = await startTip(db, t);
    return Response.json({ url });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
