import { webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createUuid } from "@/lib/uuid";
import { getPaymentIdempotencyKeyForCurrentAttempt } from "@/lib/payment-idempotency";

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

it("uses native randomUUID with its Crypto receiver", () => {
  const crypto = { randomUUID() { expect(this).toBe(crypto); return "native-uuid"; } };
  vi.stubGlobal("crypto", crypto);
  expect(createUuid()).toBe("native-uuid");
});

it("reproduces the unavailable randomUUID error and uses secure random bytes instead", () => {
  vi.stubGlobal("crypto", { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  expect(() => globalThis.crypto.randomUUID()).toThrow(TypeError);
  const values = Array.from({ length: 100 }, createUuid);
  expect(values.every(value => uuidV4.test(value))).toBe(true);
  expect(new Set(values).size).toBe(100);
});

it.each([0, 255])("sets UUID version and variant bits for byte value %s", byte => {
  vi.stubGlobal("crypto", { randomUUID: undefined, getRandomValues: (bytes: Uint8Array) => bytes.fill(byte) });
  expect(createUuid()).toBe(byte === 0
    ? "00000000-0000-4000-8000-000000000000"
    : "ffffffff-ffff-4fff-bfff-ffffffffffff");
});

it.each([undefined, {}])("fails closed without a secure random source: %s", crypto => {
  vi.stubGlobal("crypto", crypto);
  expect(createUuid).toThrow("Secure random generation is unavailable");
});

it("keeps payment retry keys stable and rotates only for a new failed attempt without randomUUID", () => {
  vi.stubGlobal("crypto", { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  const first = getPaymentIdempotencyKeyForCurrentAttempt("order", null);
  expect(first).toMatch(uuidV4);
  expect(getPaymentIdempotencyKeyForCurrentAttempt("order", null)).toBe(first);
  const retry = getPaymentIdempotencyKeyForCurrentAttempt("order", 10);
  expect(retry).toMatch(uuidV4);
  expect(retry).not.toBe(first);
  expect(getPaymentIdempotencyKeyForCurrentAttempt("order", 10)).toBe(retry);
});
