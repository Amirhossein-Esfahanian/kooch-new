import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountBookingSession } from "@/lib/booking-sessions";
import { getBoundPaymentFundingForCurrentAttempt, paymentAttemptScope } from "@/lib/payment-idempotency";

const state = vi.hoisted(() => ({ userId: 1, code: "ORDER-1", loading: false }));
const api = vi.hoisted(() => ({ session: vi.fn(), providers: vi.fn(), initiate: vi.fn(), wallet: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ sessionCode: state.code }), useRouter: () => router }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: state.loading, user: { userId: state.userId },
}) }));
vi.mock("@/lib/booking-sessions", async original => ({
  ...await original<typeof import("@/lib/booking-sessions")>(),
  fetchAccountBookingSession: api.session,
  fetchAccountPaymentProviders: api.providers,
  initiateAccountBookingSessionPayment: api.initiate,
}));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api.wallet }));
vi.mock("@/lib/currency", () => ({
  formatCurrency: (value: number) => `${value} IRR`, useSiteCurrencyLabel: () => "IRR",
}));
vi.mock("@/components/booking/BookingSupportContact", () => ({
  useBookingSupportPhone: () => ({ phone: "+982112345678", loading: false }), BookingSupportContact: () => null,
}));

import { BookingSessionDetail } from "@/components/booking/BookingSessionDetail";
import { BookingPaymentResult } from "@/components/booking/BookingPaymentResult";

function session(overrides: Partial<AccountBookingSession> = {}): AccountBookingSession {
  const deadline = new Date(Date.now() + 600_000).toISOString();
  return {
    sessionCode: state.code, commissionType: 0, displayCodeLabel: "کد سفارش", isWalletPaymentEligible: true,
    currency: "IRR", totalAmount: 300, commonPaymentDeadlineUtc: deadline, payment: null,
    property: { propertyId: 1, name: "خانه", slug: "house" },
    primaryGuest: { firstName: "سارا", lastName: "احمدی", mobile: "09121234567", email: null },
    summary: {
      derivedStatus: "ApprovedAwaitingPayment", reservationCount: 1, totalAmount: 300, originalTotalAmount: 300,
      earliestCheckInDate: "2027-01-01", latestCheckOutDate: "2027-01-02", isPaymentReady: true,
      canContinueWithApprovedReservations: false, payableReservationCount: 1, payableAmount: 300,
      continuationPaymentDeadlineUtc: null, hasPendingApprovals: false, hasRejectedReservations: false,
      hasInconsistentPaymentDeadlines: false, earliestPaymentDeadlineUtc: deadline, earliestApprovalDeadlineUtc: null,
      statusCounts: [{ status: "ApprovedAwaitingPayment", count: 1 }],
    },
    reservations: [{ reservationNumber: "R-1", roomTypeId: 1, roomTypeName: "اتاق", roomId: null,
      roomName: null, checkInDate: "2027-01-01", checkOutDate: "2027-01-02", status: "ApprovedAwaitingPayment",
      approvalExpiresAtUtc: null, paymentExpiresAtUtc: deadline, finalAmount: 300, currency: "IRR" }],
    ...overrides,
  };
}
function balance(value: number, currency = "IRR") { return { balance: value, currency }; }
function mixedPayment(wallet = 80, payable = 300, currency = "IRR") {
  return { paymentId: 1, status: "Pending", amount: payable - wallet, walletAmount: wallet,
    fundingCompleted: false, currency, isReplay: false, checkoutDestination: "/gateway" };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const chooseWallet = async () => {
  await screen.findByText(/موجودی قابل استفاده: 80 IRR/);
  fireEvent.click(screen.getByRole("checkbox", { name: "استفاده از موجودی کیف پول" }));
};
async function pay(name = "پرداخت") {
  const buttons = await screen.findAllByRole("button", { name });
  fireEvent.click(buttons[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.userId = 1; state.code = "ORDER-1"; state.loading = false;
  sessionStorage.clear();
  api.session.mockReset().mockImplementation(async () => session());
  api.providers.mockReset().mockResolvedValue([{ value: "bank", label: "درگاه بانک" }]);
  api.wallet.mockReset().mockResolvedValue(balance(80));
  api.initiate.mockReset().mockResolvedValue(mixedPayment());
});

describe("guest checkout wallet funding", () => {
  it.each([undefined, false])("hides wallet controls and does not request balance when eligibility is %s", async eligible => {
    api.session.mockResolvedValue(session({ isWalletPaymentEligible: eligible }));
    render(<BookingSessionDetail />);
    await screen.findByRole("radio", { name: /^درگاه بانک/ });
    expect(screen.queryByRole("checkbox", { name: "استفاده از موجودی کیف پول" })).toBeNull();
    expect(api.wallet).not.toHaveBeenCalled();
  });

  it("defaults to unchecked and preserves gateway-only payload after explicit payment", async () => {
    render(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 80 IRR/);
    expect((screen.getByRole("checkbox", { name: "استفاده از موجودی کیف پول" }) as HTMLInputElement).checked).toBe(false);
    expect(api.initiate).not.toHaveBeenCalled();
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledOnce());
    expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank");
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it("shows mixed contributions and sends the authoritative available balance", async () => {
    render(<BookingSessionDetail />);
    await chooseWallet();
    expect(screen.getByText("سهم کیف پول:").textContent).toContain("80 IRR");
    expect(screen.getByText("باقی‌مانده درگاه:").textContent).toContain("220 IRR");
    expect(api.initiate).not.toHaveBeenCalled();
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank", 80));
    expect(api.wallet).toHaveBeenCalledWith("/account/wallet?currency=IRR", expect.any(Object));
  });

  it("caps full coverage at payable and reaches the confirmed result flow without a gateway or provider", async () => {
    api.wallet.mockResolvedValue(balance(500));
    api.providers.mockRejectedValue(new Error("unavailable"));
    api.initiate.mockResolvedValue({ paymentId: null, status: null, walletAmount: 300, amount: 0,
      fundingCompleted: true, checkoutDestination: "/account/booking-sessions/ORDER-1" });
    render(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 500 IRR/);
    fireEvent.click(screen.getByRole("checkbox", { name: "استفاده از موجودی کیف پول" }));
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("باقی‌مانده درگاه:").textContent).toContain("0 IRR");
    await pay("پرداخت از کیف پول");
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "", 300));
    expect(router.push).toHaveBeenCalledWith("/booking/sessions/ORDER-1/success");
    expect(router.push).not.toHaveBeenCalledWith("/gateway");
  });

  it("uses payable continuation amount, not the original order total", async () => {
    const mixed = session();
    mixed.summary = { ...mixed.summary, isPaymentReady: false, canContinueWithApprovedReservations: true,
      continuationPaymentDeadlineUtc: mixed.commonPaymentDeadlineUtc, payableAmount: 100, hasRejectedReservations: true };
    api.session.mockResolvedValue(mixed);
    api.initiate.mockResolvedValue(mixedPayment(80, 100));
    render(<BookingSessionDetail />);
    await chooseWallet();
    expect(screen.getByText("باقی‌مانده درگاه:").textContent).toContain("20 IRR");
    await pay("ادامه با رزروهای تأییدشده");
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank", 80));
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it.each([50, 120])("requires another explicit confirmation after balance changes to %s", async updated => {
    api.wallet.mockResolvedValueOnce(balance(80)).mockResolvedValue(balance(updated));
    api.initiate.mockResolvedValue(mixedPayment(updated));
    render(<BookingSessionDetail />);
    await chooseWallet();
    await pay();
    await screen.findByText(/مقادیر جدید را بررسی و پرداخت را دوباره تأیید کنید/);
    expect(api.initiate).not.toHaveBeenCalled();
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("ORDER-1", 1), null)).toBeNull();
    expect(screen.getByText("سهم کیف پول:").textContent).toContain(`${updated} IRR`);
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank", updated));
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it("requires renewed confirmation after the payable amount changes", async () => {
    const latest = session({ totalAmount: 400 }); latest.summary.payableAmount = 400;
    api.session.mockResolvedValueOnce(session()).mockResolvedValue(latest);
    api.initiate.mockResolvedValue(mixedPayment(80, 400));
    render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await screen.findByText(/مقادیر جدید را بررسی/);
    expect(api.initiate).not.toHaveBeenCalled();
    expect(screen.getByText("باقی‌مانده درگاه:").textContent).toContain("320 IRR");
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledOnce());
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it("does not charge a new wallet contribution after eligibility is revoked during preflight", async () => {
    api.session.mockResolvedValueOnce(session()).mockResolvedValue(session({ isWalletPaymentEligible: false }));
    render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await screen.findByText(/مقادیر جدید را بررسی/);
    expect(api.initiate).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank"));
  });

  it("revalidates the payment deadline before binding or charging", async () => {
    const expired = session();
    expired.commonPaymentDeadlineUtc = new Date(Date.now() - 1000).toISOString();
    expired.summary.earliestPaymentDeadlineUtc = expired.commonPaymentDeadlineUtc;
    api.session.mockResolvedValueOnce(session()).mockResolvedValue(expired);
    render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await screen.findByText("سفارش در حال حاضر آمادهٔ پرداخت نیست.");
    expect(api.initiate).not.toHaveBeenCalled();
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("ORDER-1", 1), null)).toBeNull();
  });

  it("requests the balance in the session currency without converting its amount", async () => {
    api.session.mockResolvedValue(session({ currency: "USD" }));
    api.wallet.mockResolvedValue(balance(80, "USD"));
    api.initiate.mockResolvedValue(mixedPayment(80, 300, "USD"));
    render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank", 80));
    expect(api.wallet.mock.calls.every(call => call[0] === "/account/wallet?currency=USD")).toBe(true);
    expect(screen.getByText("(USD)")).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it("preserves bound amounts and key after timeout, refresh and new-payment eligibility/balance changes", async () => {
    api.initiate.mockRejectedValueOnce(new Error("timeout"));
    const view = render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await screen.findByText("timeout");
    const original = [...api.initiate.mock.calls[0]];
    view.unmount();
    const pending = session({ isWalletPaymentEligible: false });
    pending.summary.isPaymentReady = false;
    pending.payment = { paymentId: 3, status: "Pending", amount: 220, currency: "IRR", provider: "bank", appliedAtUtc: null };
    api.session.mockResolvedValue(pending);
    api.wallet.mockResolvedValue(balance(0));
    render(<BookingSessionDetail />);
    await pay("بررسی مجدد پرداخت");
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledTimes(2));
    expect(api.initiate.mock.calls[1]).toEqual(original);
    expect(api.wallet).toHaveBeenCalledTimes(2); // Initial load and preflight only; no retry balance gate.
  });

  it("does not silently alter an ambiguous retry if its payable changes", async () => {
    api.initiate.mockRejectedValue(new Error("timeout"));
    render(<BookingSessionDetail />);
    await chooseWallet(); await pay(); await screen.findByText("timeout");
    const latest = session({ totalAmount: 400 }); latest.summary.payableAmount = 400;
    api.session.mockResolvedValue(latest);
    await pay();
    await screen.findByText(/برای جلوگیری از تغییر مبلغ تلاش قبلی/);
    expect(api.initiate).toHaveBeenCalledOnce();
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("ORDER-1", 1), null)).toMatchObject({ walletAmount: 80, payableAmount: 300 });
  });

  it("blocks duplicate clicks during preflight and pending payment", async () => {
    const pending = deferred<Awaited<ReturnType<typeof api.initiate>>>();
    api.initiate.mockReturnValue(pending.promise);
    render(<BookingSessionDetail />);
    await chooseWallet();
    const button = (await screen.findAllByRole("button", { name: "پرداخت" }))[0];
    fireEvent.click(button); fireEvent.click(button);
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledOnce());
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => pending.resolve(mixedPayment()));
    expect(api.initiate).toHaveBeenCalledOnce();
    expect(router.push).toHaveBeenCalledWith("/gateway");
  });

  it("keeps the original retry usable after a same-account authentication refresh", async () => {
    const pending = deferred<{ fundingCompleted: boolean; checkoutDestination: string }>();
    api.initiate.mockReturnValueOnce(pending.promise);
    const view = render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledOnce());
    state.loading = true; view.rerender(<BookingSessionDetail />);
    await act(async () => pending.resolve({ fundingCompleted: false, checkoutDestination: "/stale" }));
    state.loading = false; view.rerender(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 80 IRR/);
    expect(router.push).not.toHaveBeenCalled();
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledTimes(2));
    expect(api.initiate.mock.calls[1]).toEqual(api.initiate.mock.calls[0]);
  });

  it("does not bind or submit after an account switch during preflight", async () => {
    const pending = deferred<AccountBookingSession>();
    api.session.mockResolvedValueOnce(session()).mockReturnValueOnce(pending.promise).mockImplementation(async () => session());
    const view = render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    state.userId = 2; view.rerender(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 80 IRR/);
    await act(async () => pending.resolve(session()));
    expect(api.initiate).not.toHaveBeenCalled();
    expect(getBoundPaymentFundingForCurrentAttempt(paymentAttemptScope("ORDER-1", 1), null)).toBeNull();
  });

  it("fails closed on a balance error or mismatched currency without blocking gateway-only payment", async () => {
    api.wallet.mockResolvedValue(balance(100, "USD"));
    render(<BookingSessionDetail />);
    await screen.findByText(/موجودی معتبر کیف پول برای ارز سفارش دریافت نشد/);
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank"));
  });

  it("does not select an empty wallet", async () => {
    api.wallet.mockResolvedValue(balance(0));
    render(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 0 IRR/);
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledWith("ORDER-1", expect.any(String), "bank"));
  });

  it.each(["account", "session"])("ignores a late wallet response after %s changes", async change => {
    const old = deferred<ReturnType<typeof balance>>();
    api.wallet.mockReturnValueOnce(old.promise).mockResolvedValue(balance(20));
    const view = render(<BookingSessionDetail />);
    await screen.findByRole("checkbox");
    if (change === "account") state.userId = 2; else state.code = "ORDER-2";
    view.rerender(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 20 IRR/);
    await act(async () => old.resolve(balance(999)));
    expect(screen.queryByText(/999 IRR/)).toBeNull();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it.each(["account", "session"])("ignores late payment completion and does not reuse funding after %s changes", async change => {
    const pending = deferred<{ fundingCompleted: boolean; checkoutDestination: string }>();
    api.initiate.mockReturnValueOnce(pending.promise);
    const view = render(<BookingSessionDetail />);
    await chooseWallet(); await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledOnce());
    if (change === "account") state.userId = 2; else state.code = "ORDER-2";
    view.rerender(<BookingSessionDetail />);
    await screen.findByText(/موجودی قابل استفاده: 80 IRR/);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    await act(async () => pending.resolve({ fundingCompleted: true, checkoutDestination: "/old" }));
    expect(router.push).not.toHaveBeenCalled();
    await pay();
    await vi.waitFor(() => expect(api.initiate).toHaveBeenCalledTimes(2));
    expect(api.initiate.mock.calls[1][1]).not.toBe(api.initiate.mock.calls[0][1]);
    expect(api.initiate.mock.calls[1]).toHaveLength(3);
  });

  it.each([false, true])("shows a confirmed wallet result without endless polling, including a historical failed gateway: %s", async previousFailed => {
    const confirmed = session({ payment: null, isWalletPaymentEligible: false });
    if (previousFailed) confirmed.payment = { paymentId: 9, status: "Failed", amount: 300, currency: "IRR", provider: "bank", appliedAtUtc: null };
    confirmed.summary.isPaymentReady = false; confirmed.summary.payableAmount = 0;
    confirmed.reservations[0].status = "Confirmed";
    api.session.mockResolvedValue(confirmed);
    const timer = vi.spyOn(window, "setTimeout");
    render(<BookingPaymentResult sessionCode="ORDER-1" mode="success" />);
    expect(await screen.findByText("پرداخت با موفقیت ثبت شد")).toBeTruthy();
    expect(screen.getByText("پرداخت تأییدشده")).toBeTruthy();
    expect(screen.queryByText("در حال نهایی‌سازی پرداخت")).toBeNull();
    expect(timer.mock.calls.filter(call => call[1] === 2000)).toHaveLength(0);
    timer.mockRestore();
  });

  it("preserves mixed confirmed/rejected results and reports the confirmed amount, not zero payable", async () => {
    const confirmed = session({ payment: null, isWalletPaymentEligible: false });
    confirmed.summary.isPaymentReady = false;
    confirmed.summary.payableAmount = 0;
    confirmed.summary.hasRejectedReservations = true;
    confirmed.reservations[0].status = "Confirmed";
    confirmed.reservations.push({ ...confirmed.reservations[0], reservationNumber: "R-2", status: "Rejected", finalAmount: 200 });
    api.session.mockResolvedValue(confirmed);
    render(<BookingPaymentResult sessionCode="ORDER-1" mode="success" />);
    expect(await screen.findByText("پرداخت با موفقیت ثبت شد")).toBeTruthy();
    expect(screen.getByText(/رزروهای ردشده در سابقه سفارش باقی می‌مانند/)).toBeTruthy();
    expect(screen.getByText("مبلغ پرداخت‌شده").parentElement?.textContent).toContain("300 IRR");
  });
});
