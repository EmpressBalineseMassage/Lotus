// The public half of the push key, for phones that turn on notifications.
import { serviceDb } from "../../../../lib/server-db";
import { vapid } from "../../../../lib/push";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const k = await vapid(serviceDb());
    return Response.json({ publicKey: k.publicKey });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
