import { beforeEach, describe, expect, it } from "vitest";
import {
  bindPaymentProviderForCurrentAttempt, getBoundPaymentFundingForCurrentAttempt,
  getBoundPaymentProviderForCurrentAttempt, getPaymentIdempotencyKeyForCurrentAttempt,
} from "@/lib/payment-idempotency";

beforeEach(() => sessionStorage.clear());

describe("booking funding attempt binding", () => {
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
