// Free phone notifications (web push) for the team. LOTUS makes its own signing keys the first time
// and keeps them in the database (app_secrets, readable only with the service key). Server side only.
import webpush from "web-push";

let cached = null;
export async function vapid(db) {
  if (cached) return cached;
  let { data } = await db.from("app_secrets").select("value").eq("name", "vapid").maybeSingle();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await db.from("app_secrets").upsert({ name: "vapid", value: k }, { onConflict: "name", ignoreDuplicates: true });
    ({ data } = await db.from("app_secrets").select("value").eq("name", "vapid").single());
  }
  cached = data.value;
  return cached;
}

// Send one notification to every device of one team member. Returns how many devices got it.
export async function pushTo(db, staffId, payload) {
  const { data: subs } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("staff_id", staffId);
  if (!subs?.length) return 0;
  const k = await vapid(db);
  let ok = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload),
        { vapidDetails: { subject: "mailto:manager@empress-balinese-massage.com", publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 6 * 3600, urgency: "high" });
      ok++;
      await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("endpoint", s.endpoint);
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
    }
  }
  return ok;
}
