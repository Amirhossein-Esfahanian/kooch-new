import { beforeEach, describe, expect, it, vi } from "vitest";

const ownerApi = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock("@/lib/owner-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner-api")>();
  return { ...actual, apiRequest: ownerApi.apiRequest };
});

import {
  acknowledgeReceptionCoordination,
  fetchAccountPaymentProviders,
  fetchAccountBookingSessions,
  initiateAccountBookingSessionPayment,
  simulateMockBookingSessionPayment,
  type AccountBookingSessionPaymentInitiation,
} from "@/lib/booking-sessions";
import { bindPaymentProviderForCurrentAttempt } from "@/lib/payment-idempotency";

describe("booking-session payment API contract", () => {
  it("sends Property and persisted-channel filters on the existing paged Account read endpoint", async () => {
    ownerApi.apiRequest.mockResolvedValue({ items: [] });
    await fetchAccountBookingSessions(2, 10, { propertyId: 2, commissionType: 2 });
    expect(ownerApi.apiRequest).toHaveBeenCalledWith("/account/booking-sessions?page=2&pageSize=10&propertyId=2&commissionType=2");
  });
  it("acknowledges through the owning Account action without a client timestamp or requirement flag", async () => {
    ownerApi.apiRequest.mockResolvedValue({ receptionCoordinationAcknowledgedAtUtc: "2026-10-13T12:00:00Z" });
    await acknowledgeReceptionCoordination("O/123456");
    expect(ownerApi.apiRequest).toHaveBeenCalledWith(
      "/account/booking-sessions/O%2F123456/reception-coordination/acknowledge",
      { method: "POST" },
    );
  });
  beforeEach(() => {
    ownerApi.apiRequest.mockReset();
  });

  it("returns the typed account payment-provider catalog", async () => {
    const providers = [
      { value: "internal-test", label: "درگاه آزمایشی" },
      { value: "bank", label: "درگاه بانکی" },
    ];
    ownerApi.apiRequest.mockResolvedValue(providers);

    await expect(fetchAccountPaymentProviders()).resolves.toEqual(providers);
    expect(ownerApi.apiRequest).toHaveBeenCalledWith(
      "/account/booking-sessions/payment-providers",
    );
  });

  it("sends the explicitly selected providerKey when initiating payment", async () => {
    ownerApi.apiRequest.mockResolvedValue({ paymentId: 42 });

    await initiateAccountBookingSessionPayment(
      "BS/1405-001",
      "payment-attempt-key",
      "bank",
    );

    expect(ownerApi.apiRequest).toHaveBeenCalledWith(
      "/account/booking-sessions/BS%2F1405-001/payments",
      {
        method: "POST",
        body: JSON.stringify({
          providerKey: "bank",
          idempotencyKey: "payment-attempt-key",
        }),
      },
    );
  });

  it("uses only existing initiation and server simulation endpoints for a test payment", async () => {
    ownerApi.apiRequest.mockResolvedValue({ paymentId: 42 });
    await initiateAccountBookingSessionPayment("BS/1405-001", "test-payment-key", "internal-test");
    await simulateMockBookingSessionPayment("BS/1405-001", true);

    expect(ownerApi.apiRequest.mock.calls).toEqual([
      ["/account/booking-sessions/BS%2F1405-001/payments", {
        method: "POST",
        body: JSON.stringify({ providerKey: "internal-test", idempotencyKey: "test-payment-key" }),
      }],
      ["/dev/booking-sessions/BS%2F1405-001/mock-payment", {
        method: "POST",
        body: JSON.stringify({ succeeded: true }),
      }],
    ]);
  });

  it("supports wallet-only completion without an external payment or gateway destination", async () => {
    const result: AccountBookingSessionPaymentInitiation = {
      paymentId: null, status: null, walletAmount: 300, fundingCompleted: true,
      amount: 0, currency: "IRR", checkoutDestination: "/booking/sessions/BS%2F1405-001", isReplay: false,
    };
    ownerApi.apiRequest.mockResolvedValue(result);
    await expect(initiateAccountBookingSessionPayment("BS/1405-001", "wallet-key", "", 300)).resolves.toEqual(result);
    expect(ownerApi.apiRequest.mock.calls).toEqual([
      ["/account/booking-sessions/BS%2F1405-001/payments", {
        method: "POST", body: JSON.stringify({ providerKey: "", idempotencyKey: "wallet-key", walletAmount: 300 }),
      }],
    ]);
  });

  it("preserves mixed funding amounts and financial currency from the server without recalculation", async () => {
    const result: AccountBookingSessionPaymentInitiation = {
      paymentId: 42, status: "Pending", walletAmount: 30.25, fundingCompleted: false,
      amount: 69.75, currency: "EUR", checkoutDestination: "/booking/sessions/BS-1/mock-payment", isReplay: false,
    };
    ownerApi.apiRequest.mockResolvedValue(result);
    await expect(initiateAccountBookingSessionPayment("BS-1", "mixed-key", "internal-test", 30.25)).resolves.toEqual(result);
    expect(ownerApi.apiRequest).toHaveBeenCalledWith("/account/booking-sessions/BS-1/payments", {
      method: "POST", body: JSON.stringify({ providerKey: "internal-test", idempotencyKey: "mixed-key", walletAmount: 30.25 }),
    });
  });

  it("supports explicit zero wallet funding while preserving the original three-argument gateway call", async () => {
    const result: AccountBookingSessionPaymentInitiation = {
      paymentId: 42, status: "Pending", walletAmount: 0, fundingCompleted: false,
      amount: 300, currency: "IRR", checkoutDestination: "", isReplay: false,
    };
    ownerApi.apiRequest.mockResolvedValue(result);
    await expect(initiateAccountBookingSessionPayment("BS-1", "gateway-key", "bank", 0)).resolves.toEqual(result);
    expect(JSON.parse(ownerApi.apiRequest.mock.calls[0][1].body)).toEqual({ providerKey: "bank", idempotencyKey: "gateway-key", walletAmount: 0 });
    await initiateAccountBookingSessionPayment("BS-1", "gateway-key", "bank");
    expect(JSON.parse(ownerApi.apiRequest.mock.calls[1][1].body)).toEqual({ providerKey: "bank", idempotencyKey: "gateway-key" });
  });

  it.each([null, 42])("preserves completed replay with paymentId %s instead of requiring a new gateway attempt", async paymentId => {
    const result: AccountBookingSessionPaymentInitiation = {
      paymentId, status: paymentId === null ? null : "Successful", walletAmount: 300,
      fundingCompleted: true, amount: paymentId === null ? 0 : 100,
      currency: "IRR", checkoutDestination: "/booking/sessions/BS-1", isReplay: true,
    };
    ownerApi.apiRequest.mockResolvedValue(result);
    await expect(initiateAccountBookingSessionPayment("BS-1", "replay-key", paymentId === null ? "" : "bank", 300)).resolves.toEqual(result);
    expect(ownerApi.apiRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    "PropertyDirectWalletFundingNotAllowed", "Manual orders must use individual reservation payments.",
    "Insufficient available wallet balance.", "The booking session payment deadline has expired.",
    "The checkout key has already been used with different funding.",
  ])("passes through backend rejection without changing the amount, key or payment mode: %s", async message => {
    const error = new Error(message);
    ownerApi.apiRequest.mockRejectedValue(error);
    await expect(initiateAccountBookingSessionPayment("BS-1", "same-key", "bank", 100)).rejects.toBe(error);
    expect(ownerApi.apiRequest).toHaveBeenCalledTimes(1);
    expect(JSON.parse(ownerApi.apiRequest.mock.calls[0][1].body)).toEqual({ providerKey: "bank", idempotencyKey: "same-key", walletAmount: 100 });
  });

  it("reuses the existing persisted funding binding after a timeout", async () => {
    const original = bindPaymentProviderForCurrentAttempt("BS-1", null, "bank", 60.25);
    ownerApi.apiRequest.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({ isReplay: true });
    await expect(initiateAccountBookingSessionPayment("BS-1", original.idempotencyKey, original.providerKey, original.walletAmount)).rejects.toThrow("timeout");
    const retry = bindPaymentProviderForCurrentAttempt("BS-1", null, "other-bank", 10);
    await initiateAccountBookingSessionPayment("BS-1", retry.idempotencyKey, retry.providerKey, retry.walletAmount);
    expect(ownerApi.apiRequest.mock.calls[1]).toEqual(ownerApi.apiRequest.mock.calls[0]);
  });
});
