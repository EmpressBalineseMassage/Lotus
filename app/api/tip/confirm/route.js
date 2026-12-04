// Back from Ziina: check the payment and give the tip to the therapist straight away.
import { serviceDb, confirmTip } from "../../../../lib/server-db";
import { ziina } from "../../../../lib/ziina";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { id } = await req.json();
    if (!id) return Response.json({ ok: false }, { status: 400 });
    return Response.json(await confirmTip(serviceDb(), ziina, id));
  } catch (e) {
    return Response.json({ ok: false, status: e.message }, { status: 500 });
  }
}
