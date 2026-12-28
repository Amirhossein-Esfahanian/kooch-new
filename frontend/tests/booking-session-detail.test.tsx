import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountBookingSession } from "@/lib/booking-sessions";
import { getPaymentIdempotencyKeyForCurrentAttempt } from "@/lib/payment-idempotency";
import { formatBookingDeadline } from "@/components/booking/booking-display";

const navigation = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
}));
const authState = vi.hoisted(() => ({ authenticated: true }));
const bookingApi = vi.hoisted(() => ({
  fetch: vi.fn(),
  fetchProviders: vi.fn(),
  initiate: vi.fn(),
  acknowledge: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ sessionCode: "BS-1405-001" }),
  useRouter: () => navigation.router,
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({
    authenticated: authState.authenticated,
    loading: false,
    user: {
      fullName: "سارا احمدی",
      phoneNumber: "09121234567",
      email: "sara@example.test",
    },
  }),
}));
vi.mock("@/lib/booking-sessions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/booking-sessions")>();
  return {
    ...actual,
    fetchAccountBookingSession: bookingApi.fetch,
    fetchAccountPaymentProviders: bookingApi.fetchProviders,
    initiateAccountBookingSessionPayment: bookingApi.initiate,
    acknowledgeReceptionCoordination: bookingApi.acknowledge,
  };
});
vi.mock("@/lib/site-settings", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/site-settings")>(),
  fetchPublicSiteSettings: bookingApi.settings,
}));
vi.mock("@/lib/currency", () => ({
  formatCurrency: (value: number) => `${value.toLocaleString("fa-IR")} تومان`,
  useSiteCurrencyLabel: () => "تومان",
}));

import AccountBookingSessionPage from "@/app/account/booking-sessions/[sessionCode]/page";
import { BookingSessionDetail } from "@/components/booking/BookingSessionDetail";

vi.mock("@/components/booking/CheckoutIdentityStep", () => ({
  CheckoutIdentityStep: ({ allowAlternateLogin }: { allowAlternateLogin: boolean }) =>
    <div>ورود برای مشاهده رزرو{allowAlternateLogin ? "ورود جایگزین" : ""}</div>,
}));

function response(): AccountBookingSession {
  const approvalDeadline = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  return {
    sessionCode: "BS-1405-001",
    displayCodeLabel: "کد سفارش",
    property: { propertyId: 1, name: "خانه کاشان", slug: "kashan-house" },
    primaryGuest: {
      firstName: "مریم",
      lastName: "کریمی",
      mobile: "09129876543",
      email: "maryam@example.test",
    },
    currency: "IRR",
    expectedArrivalTime: "14:30:00",
    expectedArrivalDayOffset: 0,
    specialRequest: "اتاق آرام لطفاً",
    totalAmount: 4_000_000,
    summary: {
      derivedStatus: "AwaitingApprovals",
      reservationCount: 2,
      totalAmount: 4_000_000,
      originalTotalAmount: 4_000_000,
      earliestCheckInDate: "2026-08-10",
      latestCheckOutDate: "2026-08-12",
      isPaymentReady: false,
      canContinueWithApprovedReservations: false,
      payableReservationCount: 0,
      payableAmount: 0,
      continuationPaymentDeadlineUtc: null,
      hasPendingApprovals: true,
      hasRejectedReservations: false,
      hasInconsistentPaymentDeadlines: false,
      earliestPaymentDeadlineUtc: null,
      earliestApprovalDeadlineUtc: approvalDeadline,
      statusCounts: [{ status: "PendingApproval", count: 2 }],
    },
    commonPaymentDeadlineUtc: null,
    payment: null,
    reservations: [
      { reservationNumber: "R-001", roomTypeId: 10, roomTypeName: "شاه‌نشین", roomId: 101, roomName: "اتاق ۱۰۱", checkInDate: "2026-08-10", checkOutDate: "2026-08-12", status: "PendingApproval", approvalExpiresAtUtc: approvalDeadline, paymentExpiresAtUtc: null, finalAmount: 2_000_000, currency: "IRR" },
      { reservationNumber: "R-002", roomTypeId: 10, roomTypeName: "شاه‌نشین", roomId: 102, roomName: "اتاق ۱۰۲", checkInDate: "2026-08-10", checkOutDate: "2026-08-12", status: "PendingApproval", approvalExpiresAtUtc: approvalDeadline, paymentExpiresAtUtc: null, finalAmount: 2_000_000, currency: "IRR" },
    ],
  };
}

function readyResponse(deadline = new Date(Date.now() + 10 * 60 * 1000).toISOString()): AccountBookingSession {
  const ready = response();
  ready.summary.hasPendingApprovals = false;
  ready.summary.isPaymentReady = true;
  ready.summary.payableAmount = ready.totalAmount;
  ready.summary.payableReservationCount = ready.reservations.length;
  ready.summary.earliestApprovalDeadlineUtc = null;
  ready.summary.earliestPaymentDeadlineUtc = deadline;
  ready.commonPaymentDeadlineUtc = deadline;
  ready.reservations = ready.reservations.map((reservation) => ({
    ...reservation,
    status: "ApprovedAwaitingPayment",
    paymentExpiresAtUtc: deadline,
  }));
  return ready;
}

function instantReadyResponse(deadline = new Date(Date.now() + 10 * 60 * 1000).toISOString()): AccountBookingSession {
  const ready = readyResponse(deadline);
  ready.reservations = ready.reservations.map((reservation) => ({
    ...reservation,
    approvalExpiresAtUtc: null,
  }));
  return ready;
}

function mixedResponse(deadline = new Date(Date.now() + 10 * 60 * 1000).toISOString()): AccountBookingSession {
  const mixed = readyResponse(deadline);
  mixed.summary.derivedStatus = "Mixed";
  mixed.summary.isPaymentReady = false;
  mixed.summary.canContinueWithApprovedReservations = true;
  mixed.summary.payableReservationCount = 1;
  mixed.summary.payableAmount = 2_000_000;
  mixed.summary.continuationPaymentDeadlineUtc = deadline;
  mixed.summary.hasRejectedReservations = true;
  mixed.summary.earliestPaymentDeadlineUtc = deadline;
  mixed.commonPaymentDeadlineUtc = null;
  mixed.reservations[1] = {
    ...mixed.reservations[1],
    status: "Rejected",
    paymentExpiresAtUtc: null,
  };
  return mixed;
}

describe("account booking session detail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.authenticated = true;
    sessionStorage.clear();
    bookingApi.settings.mockResolvedValue({ "site.bookingSupportPhone": "+982112345678" });
    bookingApi.fetch.mockResolvedValue(response());
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
    ]);
    bookingApi.initiate.mockResolvedValue({
      paymentId: 10,
      status: "Pending",
      checkoutDestination: "/booking/sessions/BS-1405-001/mock-payment",
    });
  });

  it.each([0, 1, null, undefined, "2"])("Direct rejects untrusted or non-Direct channel %s", async (commissionType) => {
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), commissionType });
    render(<BookingSessionDetail directProperty={{ id: 1, slug: "kashan-house", name: "خانه کاشان" }} />);
    expect(await screen.findByText("سفارش رزرو پیدا نشد.")).toBeTruthy();
    expect(screen.queryByText("R-001")).toBeNull();
    expect(bookingApi.fetchProviders).not.toHaveBeenCalled();
    expect(bookingApi.initiate).not.toHaveBeenCalled();
  });

  it.each([
    { id: 2, slug: "kashan-house", name: "دیگر" },
    { id: 1, slug: "different-house", name: "دیگر" },
  ])("Direct rejects mismatched Property %s", async (directProperty) => {
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), commissionType: 2 });
    render(<BookingSessionDetail directProperty={directProperty} />);
    expect(await screen.findByText("سفارش رزرو پیدا نشد.")).toBeTruthy();
    expect(bookingApi.fetchProviders).not.toHaveBeenCalled();
  });

  it("Direct reuses authoritative details and gateway initiation without account or wallet links", async () => {
    bookingApi.fetch.mockResolvedValue({ ...instantReadyResponse(), commissionType: 2 });
    const property = { id: 1, slug: "kashan-house", name: "خانه کاشان" };
    const view = render(<BookingSessionDetail directProperty={property} />);
    expect(await screen.findByRole("heading", { name: "جزئیات اقامت" })).toBeTruthy();
    expect(screen.getAllByText("۴٬۰۰۰٬۰۰۰ تومان").length).toBeGreaterThan(0);
    expect(screen.getByText("مهلت پرداخت")).toBeTruthy();
    expect(screen.getByRole("link", { name: "خانه کاشان" }).getAttribute("href")).toBe("/book/kashan-house");
    expect(screen.queryByText("سفارش‌های من")).toBeNull();
    expect(screen.queryByText(/کیف پول|شارژ کیف|Marketplace/)).toBeNull();
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت" }))[0]);
    await screen.findByRole("heading", { name: "جزئیات اقامت" });
    expect(bookingApi.initiate).toHaveBeenCalledWith("BS-1405-001", expect.any(String), "saman");
    view.unmount();
    render(<BookingSessionDetail directProperty={property} />);
    expect(await screen.findByRole("heading", { name: "جزئیات اقامت" })).toBeTruthy();
    expect(bookingApi.fetch).toHaveBeenCalledTimes(3); // Initial load, pre-submit review and reload.
  });

  it("Direct preserves backend ownership denial without exposing session data", async () => {
    bookingApi.fetch.mockRejectedValue(new Error("Booking session not found."));
    render(<BookingSessionDetail directProperty={{ id: 1, slug: "kashan-house", name: "خانه کاشان" }} />);
    expect(await screen.findByText("Booking session not found.")).toBeTruthy();
    expect(screen.queryByText("R-001")).toBeNull();
    expect(bookingApi.fetchProviders).not.toHaveBeenCalled();
  });

  it("Direct keeps unauthenticated entry inline without fetching private data or navigating to login", async () => {
    authState.authenticated = false;
    render(<BookingSessionDetail directProperty={{ id: 1, slug: "kashan-house", name: "خانه کاشان" }} />);
    expect(await screen.findByText("ورود برای مشاهده رزرو")).toBeTruthy();
    expect(bookingApi.fetch).not.toHaveBeenCalled();
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it("Direct hides already loaded private details immediately after shared logout", async () => {
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), commissionType: 2 });
    const property = { id: 1, slug: "kashan-house", name: "خانه کاشان" };
    const view = render(<BookingSessionDetail directProperty={property} />);
    expect(await screen.findByRole("heading", { name: "جزئیات اقامت" })).toBeTruthy();
    authState.authenticated = false;
    view.rerender(<BookingSessionDetail directProperty={property} />);
    expect(screen.getByText("ورود برای مشاهده رزرو")).toBeTruthy();
    expect(screen.queryByText("R-001")).toBeNull();
  });

  it("shows the session code and each independent reservation", async () => {
    render(<AccountBookingSessionPage />);
    expect((await screen.findAllByText("BS-1405-001")).length).toBeGreaterThan(0);
    const sessionCode = screen.getByRole("heading", {
      level: 1,
      name: "BS-1405-001",
    }).firstElementChild;
    expect(sessionCode?.className).toContain("[overflow-wrap:anywhere]");
    const section = screen.getByRole("heading", { name: "رزروهای این سفارش" }).closest("section");
    expect(section).toBeTruthy();
    expect(within(section!).getByText("R-001")).toBeTruthy();
    expect(within(section!).getByText("R-002")).toBeTruthy();
    expect(bookingApi.fetch).toHaveBeenCalledWith("BS-1405-001");
  });

  it("blocks desktop/mobile payment until the server acknowledges and preserves Instant presentation", async () => {
    const required = { ...instantReadyResponse(), receptionCoordinationRequired: true, receptionCoordinationAcknowledgedAtUtc: null };
    bookingApi.fetch.mockResolvedValue(required);
    let complete!: (value: AccountBookingSession) => void;
    bookingApi.acknowledge.mockImplementation(() => new Promise<AccountBookingSession>((resolve) => { complete = resolve; }));
    render(<AccountBookingSessionPage />);
    expect(await screen.findByText("هماهنگی ورود با پشتیبانی کوچ")).toBeTruthy();
    expect((await screen.findByRole("link", { name: /تماس با پشتیبانی کوچ/ })).getAttribute("href")).toBe("tel:+982112345678");
    const buttons = await screen.findAllByRole("button", { name: "پرداخت" });
    expect(buttons.every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(buttons[0]);
    expect(bookingApi.initiate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "برای ورود در این ساعت با پشتیبانی کوچ هماهنگ کرده‌ام." }));
    fireEvent.click(screen.getByRole("button", { name: "ثبت هماهنگی" }));
    expect(bookingApi.acknowledge).toHaveBeenCalledExactlyOnceWith("BS-1405-001");
    expect((screen.getByRole("button", { name: "در حال ثبت هماهنگی..." }) as HTMLButtonElement).disabled).toBe(true);
    expect(buttons.every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    complete({ ...required, receptionCoordinationAcknowledgedAtUtc: "2026-10-13T12:00:00Z" });
    expect(await screen.findByText(/اعلام هماهنگی شما ثبت شد/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "پرداخت" }).every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText("رزرو ثبت شد؛ پرداخت را تکمیل کنید")).toBeTruthy();
    expect(screen.queryByText("اقامتگاه درخواست شما را تأیید کرد")).toBeNull();
  });

  it("keeps payment blocked after acknowledgement failure and offers retry", async () => {
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), receptionCoordinationRequired: true });
    bookingApi.acknowledge.mockRejectedValue(new Error("ثبت هماهنگی انجام نشد"));
    render(<AccountBookingSessionPage />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /هماهنگ کرده‌ام/ }));
    fireEvent.click(screen.getByRole("button", { name: "ثبت هماهنگی" }));
    expect(await screen.findByText("ثبت هماهنگی انجام نشد")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "پرداخت" }).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByText(/اعلام هماهنگی شما ثبت شد/)).toBeNull();
  });

  it.each([{}, { "property.phone": "02199999999" }])("has no fake contact or acknowledgement path without platform support: %j", async (settings) => {
    bookingApi.settings.mockResolvedValue(settings);
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), receptionCoordinationRequired: true });
    render(<AccountBookingSessionPage />);
    expect(await screen.findByText(/شماره تماس پشتیبانی کوچ فعلاً در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /تماس با پشتیبانی/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /هماهنگ کرده‌ام/ })).toBeNull();
    expect((await screen.findAllByRole("button", { name: "پرداخت" })).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
  });

  it("handles public settings load failure without unlocking acknowledgement or payment", async () => {
    bookingApi.settings.mockRejectedValue(new Error("offline"));
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), receptionCoordinationRequired: true });
    render(<AccountBookingSessionPage />);
    expect(await screen.findByText(/شماره تماس پشتیبانی کوچ فعلاً در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ثبت هماهنگی" })).toBeNull();
  });

  it("uses persisted acknowledgement after reload even when support phone is unavailable", async () => {
    bookingApi.settings.mockResolvedValue({});
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), receptionCoordinationRequired: true, receptionCoordinationAcknowledgedAtUtc: "2026-10-13T12:00:00Z" });
    render(<AccountBookingSessionPage />);
    expect(await screen.findByText(/اعلام هماهنگی شما ثبت شد/)).toBeTruthy();
    expect((await screen.findAllByRole("button", { name: "پرداخت" })).every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByRole("checkbox", { name: /هماهنگ کرده‌ام/ })).toBeNull();
    expect(bookingApi.acknowledge).not.toHaveBeenCalled();
  });

  it("can acknowledge while PendingApproval without enabling payment or changing approval UX", async () => {
    const pending = { ...response(), receptionCoordinationRequired: true };
    bookingApi.fetch.mockResolvedValue(pending);
    bookingApi.acknowledge.mockResolvedValue({ ...pending, receptionCoordinationAcknowledgedAtUtc: "2026-10-13T12:00:00Z" });
    render(<AccountBookingSessionPage />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /هماهنگ کرده‌ام/ }));
    fireEvent.click(screen.getByRole("button", { name: "ثبت هماهنگی" }));
    expect(await screen.findByText(/اعلام هماهنگی شما ثبت شد/)).toBeTruthy();
    expect(screen.getByText("در انتظار تأیید اقامتگاه")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "پرداخت" })).toBeNull();
  });

  it("does not show coordination for a session that does not require it", async () => {
    bookingApi.fetch.mockResolvedValue({ ...readyResponse(), receptionCoordinationRequired: false });
    render(<AccountBookingSessionPage />);
    expect((await screen.findAllByRole("button", { name: "پرداخت" })).every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByText("هماهنگی ورود با پشتیبانی کوچ")).toBeNull();
  });

  it("shows the OnRequest waiting state without a payment action", async () => {
    render(<AccountBookingSessionPage />);
    expect(await screen.findByText("در انتظار تأیید اقامتگاه")).toBeTruthy();
    expect(screen.getByText("درخواست رزرو برای اقامتگاه ارسال شده است. پس از تأیید، امکان پرداخت برای شما فعال می‌شود.")).toBeTruthy();
    expect(screen.getByText("⌛ نیازمند تأیید اقامتگاه")).toBeTruthy();
    expect(screen.getByText("مهلت پاسخ اقامتگاه")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/[۰-۹]/);
    expect(screen.queryByRole("button", { name: /پرداخت/ })).toBeNull();
    expect(screen.queryByText("مهلت پرداخت")).toBeNull();
  });

  it("refreshes backend state when the approval countdown expires", async () => {
    const expired = response();
    const expiredDeadline = new Date(Date.now() - 1_000).toISOString();
    expired.summary.earliestApprovalDeadlineUtc = expiredDeadline;
    expired.reservations = expired.reservations.map((reservation) => ({
      ...reservation,
      approvalExpiresAtUtc: expiredDeadline,
    }));
    const rejected = response();
    rejected.summary.hasPendingApprovals = false;
    rejected.summary.hasRejectedReservations = true;
    rejected.summary.earliestApprovalDeadlineUtc = null;
    rejected.reservations = rejected.reservations.map((reservation) => ({
      ...reservation,
      status: "Rejected",
    }));
    bookingApi.fetch
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(rejected);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("درخواست رزرو تأیید نشد")).toBeTruthy();
    await vi.waitFor(() =>
      expect(bookingApi.fetch.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
  });

  it("shows payment only when ready and initiates server-side checkout", async () => {
    bookingApi.fetchProviders.mockResolvedValue([{ value: "internal-test", label: "درگاه آزمایشی" }]);
    const ready = instantReadyResponse();
    bookingApi.fetch.mockResolvedValue(ready);
    render(<AccountBookingSessionPage />);

    const buttons = await screen.findAllByRole("button", { name: "پرداخت آزمایشی" });
    expect(screen.getByText("رزرو ثبت شد؛ پرداخت را تکمیل کنید")).toBeTruthy();
    expect(screen.queryByText("رزرو قطعی شد")).toBeNull();
    expect(
      screen.getByText(
        "ظرفیت این رزرو تا پایان مهلت پرداخت برای شما نگه داشته شده است.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("مهلت پرداخت")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/[۰-۹]/);
    buttons[0].click();

    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    expect(bookingApi.initiate).toHaveBeenCalledWith(
      "BS-1405-001",
      expect.any(String),
      "internal-test",
    );
    expect(navigation.router.push).toHaveBeenCalledWith(
      "/booking/sessions/BS-1405-001/mock-payment",
    );
    expect(screen.getByTestId("session-payment-mobile-action")).toBeTruthy();
  });

  it("loads and renders only providers returned by the account catalog", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
      { value: "mellat", label: "درگاه ملت" },
    ]);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByRole("radio", { name: "درگاه سامان" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "درگاه ملت" })).toBeTruthy();
    expect(screen.queryByText("درگاه آزمایشی")).toBeNull();
    expect(bookingApi.fetchProviders).toHaveBeenCalledOnce();
  });

  it("passes the selected catalog provider to payment initiation", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
      { value: "mellat", label: "درگاه ملت" },
    ]);
    render(<AccountBookingSessionPage />);

    fireEvent.click(await screen.findByRole("radio", { name: "درگاه ملت" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت" }))[0]);

    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    expect(bookingApi.initiate.mock.calls[0][2]).toBe("mellat");
  });

  it("automatically selects a single backend provider", async () => {
    bookingApi.fetchProviders.mockResolvedValue([{ value: "internal-test", label: "درگاه آزمایشی" }]);
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    render(<AccountBookingSessionPage />);

    const provider = await screen.findByRole("radio", { name: /پرداخت آزمایشی/ });
    expect((provider as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("فقط برای محیط توسعه؛ هیچ تراکنش بانکی واقعی انجام نمی‌شود.")).toBeTruthy();
    expect(screen.queryByText(/روش پرداخت فعالی در دسترس نیست/)).toBeNull();
  });

  it("shows a compact error and prevents payment when the catalog fails", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockRejectedValue(new Error("offline"));
    render(<AccountBookingSessionPage />);

    expect(await screen.findByText(/روش‌های پرداخت دریافت نشدند/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "پرداخت" })).toBeNull();
  });

  it("uses the same selected provider from the mobile payment action", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
      { value: "mellat", label: "درگاه ملت" },
    ]);
    render(<AccountBookingSessionPage />);

    fireEvent.click(await screen.findByRole("radio", { name: "درگاه سامان" }));
    const mobileAction = await screen.findByTestId("session-payment-mobile-action");
    fireEvent.click(within(mobileAction).getByRole("button", { name: "پرداخت" }));

    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    expect(bookingApi.initiate.mock.calls[0][2]).toBe("saman");
  });

  it("keeps the provider coupled to a network retry of the same attempt", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
      { value: "mellat", label: "درگاه ملت" },
    ]);
    bookingApi.initiate.mockRejectedValue(new Error("network"));
    render(<AccountBookingSessionPage />);

    fireEvent.click(await screen.findByRole("radio", { name: "درگاه سامان" }));
    const paymentButton = (await screen.findAllByRole("button", { name: "پرداخت" }))[0];
    fireEvent.click(paymentButton);
    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("network")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت" }))[0]);
    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledTimes(2));

    expect(bookingApi.initiate.mock.calls[1][1]).toBe(
      bookingApi.initiate.mock.calls[0][1],
    );
    expect(bookingApi.initiate.mock.calls[1][2]).toBe("saman");
  });

  it("shows the approved OnRequest continuation with the persisted payment deadline", async () => {
    const deadline = new Date(Date.now() + 12 * 60 * 1000).toISOString();
    bookingApi.fetch.mockResolvedValue(readyResponse(deadline));

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("اقامتگاه درخواست شما را تأیید کرد")).toBeTruthy();
    expect(screen.getByText("برای تکمیل رزرو، پرداخت را تا پایان مهلت انجام دهید.")).toBeTruthy();
    expect(screen.getByText("مهلت پرداخت")).toBeTruthy();
    expect(screen.getByText(formatBookingDeadline(deadline))).toBeTruthy();
    expect(screen.getByRole("timer")).toBeTruthy();
    expect(await screen.findAllByRole("button", { name: "پرداخت" })).toHaveLength(2);
  });

  it("refreshes PendingApproval into the authoritative payment-ready state", async () => {
    bookingApi.fetch
      .mockResolvedValueOnce(response())
      .mockResolvedValue(readyResponse());
    const nativeSetTimeout = window.setTimeout.bind(window);
    const intervalSpy = vi.spyOn(window, "setInterval").mockImplementation((handler, delay) => {
      if (delay === 8_000) {
        nativeSetTimeout(() => (handler as () => void)(), 0);
      }
      return undefined as unknown as ReturnType<typeof window.setInterval>;
    });

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("در انتظار تأیید اقامتگاه")).toBeTruthy();
    expect(await screen.findByText("اقامتگاه درخواست شما را تأیید کرد")).toBeTruthy();
    expect(await screen.findAllByRole("button", { name: "پرداخت" })).toHaveLength(2);
    intervalSpy.mockRestore();
  });

  it("shows a fully confirmed order without a payment action", async () => {
    const confirmed = instantReadyResponse();
    confirmed.summary.isPaymentReady = false;
    confirmed.summary.earliestPaymentDeadlineUtc = null;
    confirmed.commonPaymentDeadlineUtc = null;
    confirmed.reservations = confirmed.reservations.map((reservation) => ({
      ...reservation,
      status: "Confirmed",
      paymentExpiresAtUtc: null,
    }));
    confirmed.payment = {
      paymentId: 30,
      status: "Successful",
      amount: 4_000_000,
      currency: "IRR",
      provider: "internal-test",
      appliedAtUtc: new Date().toISOString(),
    };
    bookingApi.fetch.mockResolvedValue(confirmed);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("رزرو شما تأیید شده است")).toBeTruthy();
    expect(screen.getByText("پرداخت موفق")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /پرداخت/ })).toBeNull();
  });

  it("shows a fully rejected request as historical and non-payable", async () => {
    const rejected = response();
    rejected.summary.hasPendingApprovals = false;
    rejected.summary.hasRejectedReservations = true;
    rejected.summary.earliestApprovalDeadlineUtc = null;
    rejected.reservations = rejected.reservations.map((reservation) => ({
      ...reservation,
      status: "Rejected",
    }));
    bookingApi.fetch.mockResolvedValue(rejected);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("درخواست رزرو تأیید نشد")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /پرداخت/ })).toBeNull();
  });

  it("uses a new logical idempotency key after a definitive failed payment", async () => {
    const ready = readyResponse();
    ready.payment = {
      paymentId: 77,
      status: "Failed",
      amount: ready.totalAmount,
      currency: ready.currency,
      provider: "internal-test",
      appliedAtUtc: null,
    };
    sessionStorage.setItem(
      "kooch_booking_session_payment_BS-1405-001",
      "failed-attempt-key",
    );
    bookingApi.fetchProviders.mockResolvedValue([
      { value: "saman", label: "درگاه سامان" },
      { value: "mellat", label: "درگاه ملت" },
    ]);
    bookingApi.fetch.mockResolvedValue(ready);
    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("تلاش قبلی پرداخت ناموفق بود")).toBeTruthy();
    fireEvent.click(await screen.findByRole("radio", { name: "درگاه ملت" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "تلاش مجدد برای پرداخت" }))[0]);

    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    const newAttemptKey = bookingApi.initiate.mock.calls[0][1];
    expect(newAttemptKey).not.toBe("failed-attempt-key");
    expect(bookingApi.initiate.mock.calls[0][2]).toBe("mellat");
    expect(sessionStorage.getItem(
      "kooch_booking_session_failed_payment_BS-1405-001",
    )).toBe("77");
  });

  it("keeps the new key stable for a network retry of the same logical attempt", () => {
    const firstKey = getPaymentIdempotencyKeyForCurrentAttempt(
      "BS-1405-001",
      77,
    );
    const retryKey = getPaymentIdempotencyKeyForCurrentAttempt(
      "BS-1405-001",
      77,
    );

    expect(retryKey).toBe(firstKey);
  });

  it("does not offer failed-payment retry after the persisted deadline expires", async () => {
    const expired = readyResponse(new Date(Date.now() - 1_000).toISOString());
    expired.payment = {
      paymentId: 78,
      status: "Failed",
      amount: expired.totalAmount,
      currency: expired.currency,
      provider: "internal-test",
      appliedAtUtc: null,
    };
    bookingApi.fetch.mockResolvedValue(expired);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("مهلت پرداخت گذشته است")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "تلاش مجدد برای پرداخت" })).toBeNull();
  });

  it("does not expose a payment action when the provider catalog is empty", async () => {
    bookingApi.fetchProviders.mockResolvedValue([]);
    bookingApi.fetch.mockResolvedValue(readyResponse());

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText(/روش پرداخت فعالی در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "پرداخت" })).toBeNull();
  });

  it("groups a closed mixed outcome and continues with every approved reservation together", async () => {
    bookingApi.fetch.mockResolvedValue(mixedResponse());

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("بخشی از درخواست رزرو تأیید شده است")).toBeTruthy();
    expect(screen.getByText("تأییدشده و قابل پرداخت")).toBeTruthy();
    expect(screen.getByText("ردشده")).toBeTruthy();
    expect(within(screen.getByTestId("payable-reservations")).getByText("R-001")).toBeTruthy();
    expect(within(screen.getByTestId("rejected-reservations")).getByText("R-002")).toBeTruthy();
    expect(screen.getByText("مبلغ اولیه سفارش")).toBeTruthy();
    expect(screen.getAllByText("مبلغ قابل پرداخت")).not.toHaveLength(0);
    expect(screen.getByText("۱ رزرو")).toBeTruthy();
    expect(
      await screen.findAllByRole("button", {
        name: "ادامه با رزروهای تأییدشده",
      }),
    ).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^پرداخت R-/ })).toBeNull();
  });

  it("uses the existing session payment initiation without sending reservation ids", async () => {
    bookingApi.fetchProviders.mockResolvedValue([{ value: "internal-test", label: "درگاه آزمایشی" }]);
    bookingApi.fetch.mockResolvedValue(mixedResponse());
    render(<AccountBookingSessionPage />);

    const buttons = await screen.findAllByRole("button", { name: "پرداخت آزمایشی" });
    buttons[0].click();

    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    expect(bookingApi.initiate.mock.calls[0]).toHaveLength(3);
    expect(bookingApi.initiate.mock.calls[0][0]).toBe("BS-1405-001");
    expect(bookingApi.initiate.mock.calls[0][2]).toBe("internal-test");
  });

  it("prevents duplicate test-payment initiation across desktop and mobile controls", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([{ value: "internal-test", label: "درگاه آزمایشی" }]);
    bookingApi.initiate.mockImplementation(() => new Promise(() => {}));
    render(<AccountBookingSessionPage />);

    const buttons = await screen.findAllByRole("button", { name: "پرداخت آزمایشی" });
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledOnce());
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(navigation.router.push).not.toHaveBeenCalled();
  });

  it("preserves a recoverable test-payment initiation error", async () => {
    bookingApi.fetch.mockResolvedValue(instantReadyResponse());
    bookingApi.fetchProviders.mockResolvedValue([{ value: "internal-test", label: "درگاه آزمایشی" }]);
    bookingApi.initiate.mockRejectedValueOnce(new Error("شروع پرداخت آزمایشی ناموفق بود"));
    render(<AccountBookingSessionPage />);

    fireEvent.click((await screen.findAllByRole("button", { name: "پرداخت آزمایشی" }))[0]);
    expect(await screen.findByText("شروع پرداخت آزمایشی ناموفق بود")).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "پرداخت آزمایشی" });
    expect(buttons.every((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(buttons[0]);
    await vi.waitFor(() => expect(bookingApi.initiate).toHaveBeenCalledTimes(2));
    expect(bookingApi.initiate.mock.calls[1]).toEqual(bookingApi.initiate.mock.calls[0]);
  });

  it("offers one session-level continuation scope for two approved children", async () => {
    const mixed = mixedResponse();
    mixed.totalAmount = 6_000_000;
    mixed.summary.reservationCount = 3;
    mixed.summary.totalAmount = 6_000_000;
    mixed.summary.originalTotalAmount = 6_000_000;
    mixed.summary.payableReservationCount = 2;
    mixed.summary.payableAmount = 4_000_000;
    mixed.reservations.push({
      ...mixed.reservations[0],
      reservationNumber: "R-003",
      roomId: 103,
      roomName: "اتاق ۱۰۳",
    });
    bookingApi.fetch.mockResolvedValue(mixed);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("۲ رزرو")).toBeTruthy();
    expect(within(screen.getByTestId("payable-reservations")).getAllByText(/R-00[13]/)).toHaveLength(2);
    expect(
      await screen.findAllByRole("button", {
        name: "ادامه با رزروهای تأییدشده",
      }),
    ).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /R-001|R-003/ })).toBeNull();
  });

  it("waits when a mixed OnRequest session still has an unresolved child", async () => {
    const open = mixedResponse();
    open.summary.canContinueWithApprovedReservations = false;
    open.summary.payableReservationCount = 0;
    open.summary.payableAmount = 0;
    open.summary.continuationPaymentDeadlineUtc = null;
    open.summary.hasRejectedReservations = false;
    open.summary.hasPendingApprovals = true;
    open.reservations[1] = { ...open.reservations[1], status: "PendingApproval" };
    bookingApi.fetch.mockResolvedValue(open);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("در انتظار تأیید اقامتگاه")).toBeTruthy();
    expect(screen.getByText(/پرداخت تا مشخص‌شدن وضعیت همه رزروها/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ادامه با رزروهای تأییدشده" })).toBeNull();
  });

  it("removes continuation immediately at expiry and refreshes authoritative state", async () => {
    const deadline = new Date(Date.now() - 1_000).toISOString();
    const expiredLocally = mixedResponse(deadline);
    const expiredOnServer = mixedResponse(deadline);
    expiredOnServer.summary.canContinueWithApprovedReservations = false;
    expiredOnServer.summary.payableReservationCount = 0;
    expiredOnServer.summary.payableAmount = 0;
    expiredOnServer.summary.continuationPaymentDeadlineUtc = null;
    expiredOnServer.reservations[0] = { ...expiredOnServer.reservations[0], status: "PaymentExpired" };
    bookingApi.fetch.mockResolvedValueOnce(expiredLocally).mockResolvedValueOnce(expiredOnServer);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("مهلت پرداخت گذشته است")).toBeTruthy();
    await vi.waitFor(() =>
      expect(bookingApi.fetch.mock.calls.length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.queryByRole("button", { name: "ادامه با رزروهای تأییدشده" })).toBeNull();
  });

  it("keeps mixed continuation safe when no provider is selectable", async () => {
    bookingApi.fetchProviders.mockResolvedValue([]);
    bookingApi.fetch.mockResolvedValue(mixedResponse());
    render(<AccountBookingSessionPage />);

    expect(await screen.findByText(/روش پرداخت فعالی در دسترس نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ادامه با رزروهای تأییدشده" })).toBeNull();
  });

  it("keeps confirmed and rejected children visible after a successful mixed payment", async () => {
    const successful = mixedResponse();
    successful.summary.canContinueWithApprovedReservations = false;
    successful.summary.payableReservationCount = 0;
    successful.summary.payableAmount = 0;
    successful.summary.continuationPaymentDeadlineUtc = null;
    successful.reservations[0] = { ...successful.reservations[0], status: "Confirmed" };
    successful.payment = {
      paymentId: 20,
      status: "Successful",
      amount: 2_000_000,
      currency: "IRR",
      provider: "internal-test",
      appliedAtUtc: new Date().toISOString(),
    };
    bookingApi.fetch.mockResolvedValue(successful);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("نتیجه این سفارش ترکیبی است")).toBeTruthy();
    expect(within(screen.getByTestId("payable-reservations")).getByText("تایید شده")).toBeTruthy();
    expect(within(screen.getByTestId("rejected-reservations")).getAllByText("ردشده")).not.toHaveLength(0);
    expect(screen.getAllByText("مبلغ پرداخت‌شده").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "ادامه با رزروهای تأییدشده" })).toBeNull();
  });

  it("refreshes server state after the payment deadline and keeps payment disabled", async () => {
    const deadline = new Date(Date.now() - 1_000).toISOString();
    const expiredLocally = readyResponse(deadline);
    const expiredOnServer = readyResponse(deadline);
    expiredOnServer.summary.isPaymentReady = false;
    expiredOnServer.summary.earliestPaymentDeadlineUtc = null;
    expiredOnServer.commonPaymentDeadlineUtc = null;
    expiredOnServer.reservations = expiredOnServer.reservations.map((reservation) => ({
      ...reservation,
      status: "PaymentExpired",
    }));
    bookingApi.fetch
      .mockResolvedValueOnce(expiredLocally)
      .mockResolvedValueOnce(expiredOnServer);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("مهلت پرداخت گذشته است")).toBeTruthy();
    expect(bookingApi.fetch.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: "پرداخت" })).toBeNull();
  });

  it("shows reservation dates only in the Persian calendar", async () => {
    render(<AccountBookingSessionPage />);

    expect(await screen.findAllByText(/۱۴۰۵/)).not.toHaveLength(0);
    expect(screen.queryByText(/2030-08-/)).toBeNull();
  });

  it("renders booking owner, primary guest, arrival time, and special request safely", async () => {
    render(<AccountBookingSessionPage />);

    expect(await screen.findByRole("heading", { name: "اطلاعات رزروکننده" })).toBeTruthy();
    expect(screen.getByText("سارا احمدی")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "مهمان اصلی" })).toBeTruthy();
    expect(screen.getByText("مریم کریمی")).toBeTruthy();
    expect(screen.getByText("۱۴:۳۰")).toBeTruthy();
    expect(screen.getByText("اتاق آرام لطفاً")).toBeTruthy();
    expect(screen.getAllByText("شاه‌نشین").length).toBeGreaterThan(0);
    expect(screen.getByText("۲ اتاق")).toBeTruthy();
  });

  it("uses a quiet fallback for missing arrival and omits an empty special request", async () => {
    const noOptionalDetails = response();
    noOptionalDetails.expectedArrivalTime = null;
    noOptionalDetails.specialRequest = null;
    bookingApi.fetch.mockResolvedValue(noOptionalDetails);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("مشخص نشده")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "درخواست ویژه" })).toBeNull();
  });

  it("identifies a specified arrival on the following calendar day", async () => {
    const nextDay = response();
    nextDay.expectedArrivalTime = "01:30:00";
    nextDay.expectedArrivalDayOffset = 1;
    bookingApi.fetch.mockResolvedValue(nextDay);

    render(<AccountBookingSessionPage />);

    expect(await screen.findByText("روز بعد، ۰۱:۳۰")).toBeTruthy();
  });
});
