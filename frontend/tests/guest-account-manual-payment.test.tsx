import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuestReservationsList } from "@/components/account/GuestReservationsList";
import { GuestReservationPaymentAction } from "@/components/account/GuestReservationPaymentAction";

const api = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: false, workspaces: ["account"],
}) }));
vi.mock("@/components/reservations/vouchers/GuestVoucherAction", () => ({ GuestVoucherAction: () => null }));
vi.mock("@/lib/currency", () => ({ useSiteCurrencyLabel: () => "عنوان فعلی", formatCurrency: (amount: number) => String(amount) }));
const row = { reservationId: 42, reservationNumber: "R-42", source: "AdminCreated", bookingSessionId: 9,
  propertyName: "اقامتگاه آزمون", roomTypeName: "دبل", status: "ApprovedAwaitingPayment",
  checkInDate: "2030-01-01", checkOutDate: "2030-01-03", finalAmount: 1000, paidAmount: 300,
  remainingAmount: 700, currencyLabel: "عنوان زمان رزرو", isPaymentEligible: true,
};
beforeEach(() => { api.mockReset(); push.mockReset(); });

it("keeps the authoritative list balance and saved title and enters the existing token payment flow explicitly", async () => {
  api.mockImplementation(async (path: string) => path.endsWith("/payment-link")
    ? { paymentLink: "/account/reservations/R-42/payment?token=owned-token" }
    : { items: [row], totalPages: 1 });
  render(<GuestReservationsList />);
  await screen.findByText("اقامتگاه آزمون");
  expect(screen.getByText("باقی‌مانده (عنوان زمان رزرو)").parentElement?.textContent).toContain("700");
  expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "پرداخت" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/account/reservations/R-42/payment?token=owned-token"));
  expect(api).toHaveBeenCalledWith("/account/reservations/R-42/payment-link", { method: "POST" });
});

it.each(["pending receipt", "fully paid", "expired"])("does not offer account payment when the server blocks it: %s", async reason => {
  api.mockResolvedValue({ items: [{ ...row, isPaymentEligible: false,
    status: reason === "expired" ? "PaymentExpired" : row.status }], totalPages: 1 });
  render(<GuestReservationsList />);
  await screen.findByText("اقامتگاه آزمون");
  expect(screen.queryByRole("button", { name: "پرداخت" })).toBeNull();
  expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("preserves online order navigation instead of using an individual payment link", async () => {
  api.mockResolvedValue({ items: [{ ...row, source: "Website" }], totalPages: 1 });
  render(<GuestReservationsList />);
  expect((await screen.findByRole("link", { name: "پرداخت" })).getAttribute("href")).toBe("/account/reservations/R-42");
});

it("prevents repeated starts and permits retry after a server rejection", async () => {
  let reject!: (error: Error) => void;
  api.mockImplementationOnce(() => new Promise((_, failure) => { reject = failure; }));
  render(<GuestReservationPaymentAction reservationNumber="R-42" />);
  const button = screen.getByRole("button", { name: "ادامه پرداخت" });
  fireEvent.click(button); fireEvent.click(button);
  expect(api).toHaveBeenCalledTimes(1);
  reject(new Error("رسید هنوز در انتظار بررسی است."));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "رسید هنوز در انتظار بررسی است.");
  api.mockResolvedValue({ paymentLink: "/account/reservations/R-42/payment?token=retry-token" });
  fireEvent.click(button);
  await waitFor(() => expect(push).toHaveBeenCalledOnce());
});
