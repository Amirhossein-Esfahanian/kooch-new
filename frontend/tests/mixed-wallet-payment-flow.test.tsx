import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountBookingSession } from "@/lib/booking-sessions";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => ({ sessionCode: "O-MIXED" }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: false, user: { userId: 1 },
}) }));
vi.mock("@/lib/currency", () => ({ formatCurrency: (value: number) => `${value} IRR`, useSiteCurrencyLabel: () => "IRR" }));
vi.mock("@/components/booking/BookingSupportContact", () => ({
  useBookingSupportPhone: () => ({ phone: null, loading: false }), BookingSupportContact: () => null,
}));

import { BookingSessionDetail } from "@/components/booking/BookingSessionDetail";
import { MockPaymentCheckout } from "@/components/booking/MockPaymentCheckout";
import { getBoundPaymentFundingForCurrentAttempt, paymentAttemptScope } from "@/lib/payment-idempotency";

function bookingSession(): AccountBookingSession {
  const deadline = new Date(Date.now() + 600_000).toISOString();
  return {
    sessionCode: "O-MIXED", commissionType: 0, displayCodeLabel: "کد سفارش", isWalletPaymentEligible: true,
    currency: "IRR", totalAmount: 3_000_000, payment: null, commonPaymentDeadlineUtc: deadline,
    property: { propertyId: 1, name: "خانه", slug: "house" },
    primaryGuest: { firstName: "سارا", lastName: "احمدی", mobile: "09121234567", email: null },
    summary: { derivedStatus: "ApprovedAwaitingPayment", reservationCount: 1, totalAmount: 3_000_000,
      originalTotalAmount: 3_000_000, earliestCheckInDate: "2036-01-01", latestCheckOutDate: "2036-01-02",
      isPaymentReady: true, canContinueWithApprovedReservations: false, payableReservationCount: 1,
      payableAmount: 3_000_000, continuationPaymentDeadlineUtc: null, hasPendingApprovals: false,
      hasRejectedReservations: false, hasInconsistentPaymentDeadlines: false, earliestPaymentDeadlineUtc: deadline,
      earliestApprovalDeadlineUtc: null, statusCounts: [] },
    reservations: [{ reservationNumber: "R-1", roomTypeId: 1, roomTypeName: "اتاق", roomId: null, roomName: null,
      checkInDate: "2036-01-01", checkOutDate: "2036-01-02", status: "ApprovedAwaitingPayment",
      approvalExpiresAtUtc: null, paymentExpiresAtUtc: deadline, finalAmount: 3_000_000, currency: "IRR" }],
  };
}

describe("mixed wallet checkout through the real HTTP client", () => {
  let session: AccountBookingSession;
  let paymentResponseAmount: number;
  let received: Array<{ providerKey: string; idempotencyKey: string; walletAmount: number }>;
  beforeEach(() => {
    vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear();
    session = bookingSession(); paymentResponseAmount = 500_000; received = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace("/api/backend", "");
      let data: unknown;
      if (path === "/account/booking-sessions/payment-providers") data = [{ value: "internal-test", label: "درگاه آزمایشی" }];
      else if (path === "/account/wallet?currency=IRR") data = { balance: 2_500_000, currency: "IRR" };
      else if (path === "/account/booking-sessions/O-MIXED/payments") {
        received.push(JSON.parse(String(init?.body)));
        session = { ...session, isWalletPaymentEligible: false, payment: { paymentId: 7, amount: 500_000,
          currency: "IRR", provider: "internal-test", status: "Pending", appliedAtUtc: null } };
        data = { paymentId: 7, status: "Pending", amount: paymentResponseAmount, walletAmount: 2_500_000,
          currency: "IRR", fundingCompleted: false, isReplay: received.length > 1,
          checkoutDestination: "/booking/sessions/O-MIXED/mock-payment" };
      } else if (path === "/account/booking-sessions/O-MIXED") data = session;
      else throw new Error(`Unexpected request: ${path}`);
      return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
  });

  async function selectWallet() {
    await screen.findByText(/موجودی قابل استفاده: 2500000 IRR/);
    fireEvent.click(screen.getByRole("checkbox", { name: "استفاده از موجودی کیف پول" }));
  }

  it("shows and sends 500,000 gateway + 2,500,000 wallet for a 3,000,000 reservation", async () => {
    const checkout = render(<BookingSessionDetail />);
    await selectWallet();
    expect.soft(screen.getByText(/^مبلغ پرداخت در درگاه:/).textContent).toContain("500000 IRR");
    expect.soft(within(screen.getByTestId("session-payment-mobile-action")).getByText("500000 IRR")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت آزمایشی" }))[0]);
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]).toEqual({ providerKey: "internal-test", idempotencyKey: expect.any(String), walletAmount: 2_500_000 });
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("O-MIXED", 1), null)).toMatchObject({
      idempotencyKey: received[0].idempotencyKey, walletAmount: 2_500_000, payableAmount: 3_000_000, currency: "IRR",
    });
    expect(router.push).toHaveBeenCalledWith("/booking/sessions/O-MIXED/mock-payment");
    checkout.unmount();
    render(<MockPaymentCheckout sessionCode="O-MIXED" />);
    const amount = await screen.findByText("مبلغ پرداخت در درگاه");
    expect(amount.parentElement?.textContent).toContain("500000 IRR");
    expect(screen.queryByText("3000000 IRR")).toBeNull();
  });

  it("does not redirect if initiation returns the full total despite the requested wallet funding", async () => {
    paymentResponseAmount = 3_000_000;
    render(<BookingSessionDetail />);
    await selectWallet();
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت آزمایشی" }))[0]);
    await screen.findByText(/مبلغ پرداخت درگاه با سهم کیف پول تأییدشده مطابقت ندارد/);
    expect(received).toHaveLength(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("O-MIXED", 1), null)?.walletAmount).toBe(2_500_000);
    paymentResponseAmount = 500_000;
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت آزمایشی" }))[0]);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/booking/sessions/O-MIXED/mock-payment"));
    expect(received).toHaveLength(2);
    expect(received[1]).toEqual(received[0]); // No gateway-only fallback or new key after a mismatch.
    expect(router.push).toHaveBeenCalledOnce();
  });

  it("never falls back to the full total when the authoritative gateway payment is missing", async () => {
    render(<MockPaymentCheckout sessionCode="O-MIXED" />);
    await screen.findByText(/مبلغ معتبر پرداخت درگاه در دسترس نیست/);
    expect(screen.queryByText("3000000 IRR")).toBeNull();
    expect(screen.queryByRole("button", { name: "پرداخت موفق آزمایشی" })).toBeNull();
  });

  it.each([0, Number.NaN])("does not replace an invalid gateway amount (%s) with the reservation total", async amount => {
    session.payment = { paymentId: 7, amount, currency: "IRR", provider: "internal-test", status: "Pending", appliedAtUtc: null };
    render(<MockPaymentCheckout sessionCode="O-MIXED" />);
    await screen.findByText(/مبلغ معتبر پرداخت درگاه در دسترس نیست/);
    expect(screen.queryByText("3000000 IRR")).toBeNull();
    expect(screen.queryByRole("button", { name: "پرداخت موفق آزمایشی" })).toBeNull();
  });
});
