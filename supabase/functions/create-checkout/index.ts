// create-checkout (docs/platform/1038): creates a dynamic Creem checkout
// session for the signed-in caller so their Supabase user id is embedded in
// server-verified metadata and never forged by the client.

import {
  buildCreemCheckoutBody,
  creemApiBase,
  parseCreemCheckoutUrl,
} from "../_shared/creem.ts";
import { callerUser, json, serviceClient } from "../_shared/deno.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const apiKey = Deno.env.get("CREEM_API_KEY")?.trim();
  const productId = Deno.env.get("CREEM_PRODUCT_ID")?.trim();
  if (!apiKey || !productId) {
    return json({ error: "checkout not configured" }, 503);
  }

  const admin = serviceClient();
  const user = await callerUser(req, admin);
  if (!user) return json({ error: "not signed in" }, 401);

  await admin.from("accounts").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
  const existing = await admin
    .from("accounts")
    .select("purchased_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (existing.error) return json({ error: "account unreadable" }, 500);
  if (existing.data?.purchased_at) {
    return json({ alreadyPurchased: true }, 409);
  }

  const endpoint = `${creemApiBase(apiKey, Deno.env.get("CREEM_API_BASE"))}/checkouts`;
  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(
      buildCreemCheckoutBody({
        productId,
        userId: user.id,
        email: user.email,
        successUrl: Deno.env.get("CREEM_SUCCESS_URL"),
      }),
    ),
  });
  if (!upstream.ok) {
    return json({ error: "upstream checkout failed" }, 502);
  }

  let data: unknown;
  try {
    data = await upstream.json();
  } catch {
    return json({ error: "invalid upstream response" }, 502);
  }
  const checkoutUrl = parseCreemCheckoutUrl(data);
  if (!checkoutUrl) {
    return json({ error: "missing checkout url" }, 502);
  }
  return json({ checkoutUrl });
});
