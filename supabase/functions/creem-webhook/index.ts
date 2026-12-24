// creem-webhook (docs/platform/1038): Creem tells us about web checkout
// purchases and refunds from desktop and direct Android APK builds.
//
// Deployed with --no-verify-jwt: Creem signs the raw request body with
// HMAC-SHA256 in the `creem-signature` header, checked against
// CREEM_WEBHOOK_SECRET. Replays are harmless: a grant only fills an empty
// purchased_at, and a revoke clears by purchase_ref.

import { mapCreemEvent, verifyCreemSignature } from "../_shared/creem.ts";
import { json, serviceClient } from "../_shared/deno.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const raw = await req.text();
  const ok = await verifyCreemSignature(
    raw,
    req.headers.get("creem-signature"),
    Deno.env.get("CREEM_WEBHOOK_SECRET"),
    crypto.subtle,
  );
  if (!ok) return json({ error: "bad signature" }, 400);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "bad body" }, 400);
  }

  const change = mapCreemEvent(body, Deno.env.get("CREEM_PRODUCT_ID")?.trim() || undefined);
  if (change.kind === "ignore") return json({ ignored: change.reason });

  const admin = serviceClient();
  let result;
  if (change.kind === "grant") {
    await admin
      .from("accounts")
      .upsert({ user_id: change.userId }, { onConflict: "user_id", ignoreDuplicates: true });
    result = await admin
      .from("accounts")
      .update({
        purchased_at: change.purchasedAt,
        purchase_source: change.source,
        purchase_ref: change.ref,
      })
      .eq("user_id", change.userId)
      .is("purchased_at", null);
  } else {
    result = await admin
      .from("accounts")
      .update({ purchased_at: null, purchase_source: null, purchase_ref: null })
      .eq("purchase_ref", change.ref);
  }
  if (result.error) return json({ error: "update failed" }, 500);
  return json({ applied: change.kind });
});
