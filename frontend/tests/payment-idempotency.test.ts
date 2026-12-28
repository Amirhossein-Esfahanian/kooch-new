import { beforeEach, describe, expect, it } from "vitest";
import {
  bindPaymentProviderForCurrentAttempt, getBoundPaymentFundingForCurrentAttempt,
  getBoundPaymentProviderForCurrentAttempt, getPaymentIdempotencyKeyForCurrentAttempt,
  paymentAttemptScope, restoreAuthorizedPaymentAttemptScope,
} from "@/lib/payment-idempotency";

beforeEach(() => sessionStorage.clear());

describe("booking funding attempt binding", () => {
  it("keeps reviewed payable and currency immutable with the retry payload", () => {
    const first = bindPaymentProviderForCurrentAttempt("order", null, "bank", 80, { payableAmount: 300, currency: "IRR" });
    expect(bindPaymentProviderForCurrentAttempt("order", null, "", 400, { payableAmount: 400, currency: "USD" })).toEqual(first);
    expect(getBoundPaymentFundingForCurrentAttempt("order", null)).toEqual({ ...first, payableAmount: 300, currency: "IRR" });
  });

  it("isolates accounts for the same booking code and restores each account's own attempt", () => {
    const first = bindPaymentProviderForCurrentAttempt(paymentAttemptScope("order", 1), null, "bank", 80);
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("order", 2), null)).toBeNull();
    const other = bindPaymentProviderForCurrentAttempt(paymentAttemptScope("order", 2), null, "", 300);
    expect(other.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("order", 1), null)).toEqual(first);
  });

  it("adopts legacy retries only after an authorized session read without rotating the key or failed marker", () => {
    const legacy = bindPaymentProviderForCurrentAttempt("order", 42, "bank", 80);
    const scope = restoreAuthorizedPaymentAttemptScope("order", 1);
    expect(getBoundPaymentFundingForCurrentAttempt(scope, 42)).toEqual(legacy);
    const next = bindPaymentProviderForCurrentAttempt(scope, 43, "", 300);
    restoreAuthorizedPaymentAttemptScope("order", 1);
    expect(getBoundPaymentFundingForCurrentAttempt(scope, 43)).toEqual(next);
  });

  it.each([["bank", 0], ["", 300], ["bank", 100.25]] as const)("persists provider '%s' and wallet amount %s as the same retry payload", (provider, amount) => {
    const first = bindPaymentProviderForCurrentAttempt("order", null, provider, amount);
    expect(first).toEqual({ idempotencyKey: expect.any(String), providerKey: provider, walletAmount: amount });
    expect(JSON.parse(sessionStorage.getItem("kooch_booking_session_payment_order")!)).toEqual(first);
    expect(getBoundPaymentFundingForCurrentAttempt("order", null)).toEqual(first);
    expect(bindPaymentProviderForCurrentAttempt("order", null, "different-bank", 99)).toEqual(first);
    expect(getBoundPaymentProviderForCurrentAttempt("order", null)).toBe(provider);
  });

  it("uses a fresh key and funding binding only after a new definitive failed external payment", () => {
    const original = bindPaymentProviderForCurrentAttempt("order", null, "bank", 80);
    expect(getBoundPaymentFundingForCurrentAttempt("order", 42)).toBeNull();
    const retry = bindPaymentProviderForCurrentAttempt("order", 42, "other-bank", 50);
    expect(retry.idempotencyKey).not.toBe(original.idempotencyKey);
    expect(retry).toMatchObject({ providerKey: "other-bank", walletAmount: 50 });
    expect(bindPaymentProviderForCurrentAttempt("order", 42, "bank", 0)).toEqual(retry);
    expect(getBoundPaymentFundingForCurrentAttempt("order", 42)).toEqual(retry);
    const next = bindPaymentProviderForCurrentAttempt("order", 43, "", 300);
    expect(next.idempotencyKey).not.toBe(retry.idempotencyKey);
    expect(next).toMatchObject({ providerKey: "", walletAmount: 300 });
  });

  it("preserves legacy provider bindings as gateway-only without changing their key", () => {
    sessionStorage.setItem("kooch_booking_session_payment_order", JSON.stringify({ idempotencyKey: "legacy", providerKey: "bank" }));
    expect(bindPaymentProviderForCurrentAttempt("order", null, "other-bank", 70)).toEqual({
      idempotencyKey: "legacy", providerKey: "bank", walletAmount: 0,
    });
  });

  it("can bind a legacy raw key to a wallet-only attempt without rotating it", () => {
    sessionStorage.setItem("kooch_booking_session_payment_order", "legacy-raw-key");
    expect(getBoundPaymentFundingForCurrentAttempt("order", null)).toBeNull();
    expect(bindPaymentProviderForCurrentAttempt("order", null, "", 300)).toEqual({
      idempotencyKey: "legacy-raw-key", providerKey: "", walletAmount: 300,
    });
  });

  it("does not bind funding merely by reading or creating an existing attempt key", () => {
    const key = getPaymentIdempotencyKeyForCurrentAttempt("order", null);
    expect(getPaymentIdempotencyKeyForCurrentAttempt("order", null)).toBe(key);
    expect(getBoundPaymentFundingForCurrentAttempt("order", null)).toBeNull();
    expect(getBoundPaymentProviderForCurrentAttempt("order", null)).toBeNull();
    expect(bindPaymentProviderForCurrentAttempt("order", null, "bank").walletAmount).toBe(0);
  });

  it("isolates funding bindings between existing booking session scopes", () => {
    const first = bindPaymentProviderForCurrentAttempt("first", null, "bank", 80);
    const second = bindPaymentProviderForCurrentAttempt("second", null, "", 300);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(getBoundPaymentFundingForCurrentAttempt("first", null)).toEqual(first);
    expect(getBoundPaymentFundingForCurrentAttempt("second", null)).toEqual(second);
  });
});
