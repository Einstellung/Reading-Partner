// Creem API helpers, webhook signature verification, and event mapping
// (supabase/functions/_shared/creem.ts). Run: bun test.

import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import {
  buildCreemCheckoutBody,
  CREEM_LIVE_API_BASE,
  CREEM_TEST_API_BASE,
  creemApiBase,
  creemSignature,
  DEFAULT_CHECKOUT_SUCCESS_URL,
  mapCreemEvent,
  parseCreemCheckoutUrl,
  verifyCreemSignature,
} from "../../supabase/functions/_shared/creem.ts";

const SECRET = "whsec_creem_test_secret";
const USER = "0b6f3a52-6a8e-4c43-9a43-8b2d3f3b1c11";
const PROD = "prod_lumen_pro_999";
const NOW_MS = 1_800_000_000_000;
const RAW = JSON.stringify({ eventType: "checkout.completed", object: { id: "ch_1" } });

const sign = (body: string, secret = SECRET) =>
  createHmac("sha256", secret).update(body, "utf8").digest("hex");

test("creemApiBase picks test or live from API key prefix, or honors override", () => {
  expect(creemApiBase("creem_test_abc")).toBe(CREEM_TEST_API_BASE);
  expect(creemApiBase("creem_live_abc")).toBe(CREEM_LIVE_API_BASE);
  expect(creemApiBase("creem_live_abc", "https://proxy.example.com/v1/")).toBe("https://proxy.example.com/v1");
});

test("buildCreemCheckoutBody and parseCreemCheckoutUrl", () => {
  expect(
    buildCreemCheckoutBody({ productId: PROD, userId: USER, email: "  reader@example.com " }),
  ).toEqual({
    product_id: PROD,
    request_id: USER,
    success_url: DEFAULT_CHECKOUT_SUCCESS_URL,
    metadata: { user_id: USER, referenceId: USER },
    customer: { email: "reader@example.com" },
  });
  expect(buildCreemCheckoutBody({ productId: PROD, userId: USER, email: null })).not.toHaveProperty("customer");

  expect(parseCreemCheckoutUrl({ checkout_url: "https://creem.io/checkout/ch_123" })).toBe(
    "https://creem.io/checkout/ch_123",
  );
  expect(parseCreemCheckoutUrl({ url: "https://creem.io/checkout/ch_456" })).toBe(
    "https://creem.io/checkout/ch_456",
  );
  expect(parseCreemCheckoutUrl({ checkout_url: "http://creem.io/checkout/ch_123" })).toBeNull();
  expect(parseCreemCheckoutUrl({ checkout_url: "not-a-url" })).toBeNull();
  expect(parseCreemCheckoutUrl({})).toBeNull();
});

test("creemSignature matches independent HMAC-SHA256 hex digest", async () => {
  expect(await creemSignature(SECRET, RAW, crypto.subtle)).toBe(sign(RAW));
});

test("verifyCreemSignature accepts matching hex (case-insensitive) and rejects tampering", async () => {
  const sig = sign(RAW);
  expect(await verifyCreemSignature(RAW, sig, SECRET, crypto.subtle)).toBe(true);
  expect(await verifyCreemSignature(RAW, sig.toUpperCase(), SECRET, crypto.subtle)).toBe(true);
  expect(await verifyCreemSignature(RAW.replace("ch_1", "ch_2"), sig, SECRET, crypto.subtle)).toBe(false);
  expect(await verifyCreemSignature(RAW, sig, "whsec_other", crypto.subtle)).toBe(false);
  expect(await verifyCreemSignature(RAW, null, SECRET, crypto.subtle)).toBe(false);
  expect(await verifyCreemSignature(RAW, sig, undefined, crypto.subtle)).toBe(false);
  expect(await verifyCreemSignature(RAW, sig, "", crypto.subtle)).toBe(false);
});

function completedEvent(over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) {
  return {
    id: "evt_1",
    eventType: "checkout.completed",
    created_at: NOW_MS,
    object: {
      id: "ch_1",
      object: "checkout",
      mode: "prod",
      status: "completed",
      request_id: USER,
      metadata: { user_id: USER, referenceId: USER },
      order: { id: "ord_123", object: "order", mode: "prod", amount: 999, status: "paid" },
      product: { id: PROD, name: "Lumen Pro" },
      ...over,
    },
    ...top,
  };
}

function refundEvent(over: Record<string, unknown> = {}) {
  return {
    id: "evt_2",
    eventType: "refund.created",
    created_at: NOW_MS + 60_000,
    object: {
      id: "ref_1",
      object: "refund",
      mode: "prod",
      refund_amount: 999,
      status: "succeeded",
      order: { id: "ord_123", object: "order", mode: "prod", amount: 999 },
      ...over,
    },
  };
}

test("checkout.completed grants the user in prod and test modes", () => {
  expect(mapCreemEvent(completedEvent(), PROD)).toEqual({
    kind: "grant",
    userId: USER,
    purchasedAt: new Date(NOW_MS).toISOString(),
    source: "creem",
    ref: "ord_123",
  });
  expect(mapCreemEvent(completedEvent({ mode: "test" }), PROD)).toMatchObject({
    source: "creem (test)",
  });
  expect(
    mapCreemEvent(
      completedEvent({ metadata: { referenceId: USER }, request_id: undefined }, { created_at: Math.floor(NOW_MS / 1000) }),
    ),
  ).toMatchObject({
    kind: "grant",
    userId: USER,
    purchasedAt: new Date(NOW_MS).toISOString(),
  });
  expect(
    mapCreemEvent(completedEvent({ metadata: undefined, request_id: USER })),
  ).toMatchObject({ kind: "grant", userId: USER });
});

test("checkout.completed ignores incomplete, unpaid, mismatched product, bad user, or missing order", () => {
  const kind = (b: unknown, expected?: string) => mapCreemEvent(b, expected).kind;
  expect(kind(completedEvent({ status: "pending" }))).toBe("ignore");
  expect(kind(completedEvent({ order: { id: "ord_1", status: "unpaid" } }))).toBe("ignore");
  expect(kind(completedEvent({ order: null }))).toBe("ignore");
  expect(kind(completedEvent({ product: { id: "prod_other" } }), PROD)).toBe("ignore");
  expect(kind(completedEvent({ metadata: { user_id: "bad" }, request_id: "bad" }))).toBe("ignore");
  expect(kind(completedEvent({}, { created_at: null }))).toBe("ignore");
});

test("refund.created revokes full refunds and ignores partial or pending ones", () => {
  expect(mapCreemEvent(refundEvent())).toEqual({ kind: "revoke", ref: "ord_123" });
  expect(mapCreemEvent(refundEvent({ order: "ord_456", refund_amount: undefined }))).toEqual({
    kind: "revoke",
    ref: "ord_456",
  });
  expect(mapCreemEvent(refundEvent({ refund_amount: 500 })).kind).toBe("ignore");
  expect(mapCreemEvent(refundEvent({ status: "pending" })).kind).toBe("ignore");
  expect(mapCreemEvent(refundEvent({ order: null })).kind).toBe("ignore");
  expect(mapCreemEvent({ eventType: "subscription.active", object: {} }).kind).toBe("ignore");
});
