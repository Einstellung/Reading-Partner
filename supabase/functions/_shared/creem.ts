// Creem (Merchant of Record) web checkout (docs/platform/1038): API helpers,
// webhook HMAC-SHA256 signature check, and event mapping as plain TypeScript
// with no Deno or Supabase import, so `bun test` runs it directly
// (tests/supabase/creem.test.ts).

export const CREEM_LIVE_API_BASE = "https://api.creem.io/v1";
export const CREEM_TEST_API_BASE = "https://test-api.creem.io/v1";
export const DEFAULT_CHECKOUT_SUCCESS_URL = "https://readwithlumen.com/?checkout=success";

export function creemApiBase(apiKey: string, override?: string): string {
  const custom = override?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return apiKey.startsWith("creem_test_") ? CREEM_TEST_API_BASE : CREEM_LIVE_API_BASE;
}

export interface CreemCheckoutInput {
  productId: string;
  userId: string;
  email?: string | null;
  successUrl?: string | null;
}

export function buildCreemCheckoutBody(input: CreemCheckoutInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    product_id: input.productId,
    request_id: input.userId,
    success_url: input.successUrl?.trim() || DEFAULT_CHECKOUT_SUCCESS_URL,
    metadata: {
      user_id: input.userId,
      referenceId: input.userId,
    },
  };
  const email = input.email?.trim();
  if (email) body.customer = { email };
  return body;
}

export function parseCreemCheckoutUrl(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const r = body as Record<string, unknown>;
  const raw = typeof r.checkout_url === "string" ? r.checkout_url : typeof r.url === "string" ? r.url : "";
  if (!raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

// Compared without an early exit on the first differing character.
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Creem signs the exact raw request body bytes with HMAC-SHA256 (bare hex).
export async function creemSignature(
  secret: string,
  rawBody: string,
  subtle: SubtleCrypto,
): Promise<string> {
  const enc = new TextEncoder();
  const key = await subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return hex(new Uint8Array(await subtle.sign("HMAC", key, enc.encode(rawBody))));
}

export async function verifyCreemSignature(
  rawBody: string,
  header: string | null,
  secret: string | undefined,
  subtle: SubtleCrypto,
): Promise<boolean> {
  if (!secret || !header?.trim()) return false;
  const expected = await creemSignature(secret, rawBody, subtle);
  return sameString(header.trim().toLowerCase(), expected);
}

export type CreemChange =
  | { kind: "grant"; userId: string; purchasedAt: string; source: string; ref: string }
  | { kind: "revoke"; ref: string }
  | { kind: "ignore"; reason: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function objectId(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  const id = (value as { id?: unknown } | null)?.id;
  return typeof id === "string" && id ? id : null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function parseTimestamp(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  return null;
}

export function creemSource(
  object: Record<string, unknown>,
  order?: Record<string, unknown> | null,
): string {
  return object.mode === "test" || order?.mode === "test" ? "creem (test)" : "creem";
}

export function mapCreemEvent(body: unknown, expectedProductId?: string): CreemChange {
  if (!body || typeof body !== "object") return { kind: "ignore", reason: "no event" };
  const e = body as Record<string, unknown>;
  const eventType = typeof e.eventType === "string" ? e.eventType : "";
  const o = asObject(e.object);
  if (!o) return { kind: "ignore", reason: `no object in ${eventType}` };

  const orderObj = asObject(o.order);

  if (eventType === "checkout.completed") {
    if (o.status !== "completed") {
      return { kind: "ignore", reason: `status ${String(o.status)}` };
    }
    const ref = objectId(o.order);
    if (!ref) return { kind: "ignore", reason: "no order" };
    if (orderObj && typeof orderObj.status === "string" && orderObj.status !== "paid") {
      return { kind: "ignore", reason: `order status ${orderObj.status}` };
    }
    if (expectedProductId) {
      const productId = objectId(o.product);
      if (productId !== expectedProductId) {
        return { kind: "ignore", reason: `product ${String(productId)}` };
      }
    }
    const metadata = asObject(o.metadata);
    const candidateUser =
      typeof metadata?.user_id === "string"
        ? metadata.user_id
        : typeof metadata?.referenceId === "string"
          ? metadata.referenceId
          : typeof o.request_id === "string"
            ? o.request_id
            : "";
    if (!UUID.test(candidateUser)) {
      return { kind: "ignore", reason: `user ${candidateUser}` };
    }
    const purchasedAt = parseTimestamp(e.created_at);
    if (!purchasedAt) return { kind: "ignore", reason: "no purchase time" };
    return {
      kind: "grant",
      userId: candidateUser,
      purchasedAt,
      source: creemSource(o, orderObj),
      ref,
    };
  }

  if (eventType === "refund.created") {
    if (o.status !== "succeeded") {
      return { kind: "ignore", reason: `refund status ${String(o.status)}` };
    }
    if (
      typeof o.refund_amount === "number" &&
      typeof orderObj?.amount === "number" &&
      o.refund_amount < orderObj.amount
    ) {
      return { kind: "ignore", reason: "partial refund" };
    }
    const ref = objectId(o.order);
    if (!ref) return { kind: "ignore", reason: "no order" };
    return { kind: "revoke", ref };
  }

  return { kind: "ignore", reason: `eventType ${eventType}` };
}
