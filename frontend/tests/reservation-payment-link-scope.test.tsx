import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ReservationPaymentLinkScope, type OrderLinkQuote } from "@/components/reservations/ReservationPaymentLinkScope";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "عنوان رزرو" }));
const reservation: ReservationTableItem = { id: 37, reservationNumber: "R-37", propertyName: "اقامتگاه آزمون",
  source: "AdminCreated", status: "ApprovedAwaitingPayment", currencyLabel: "عنوان رزرو", currency: "IRR", finalAmount: 200,
  remainingAmount: 200, bookingSessionId: 9, bookingSessionCode: "O-9", linkedReservationCount: 3,
  checkInDate: "2035-04-01", checkOutDate: "2035-04-03", allowedStatusTransitions: [] };
let quote: OrderLinkQuote;
beforeEach(() => {
  quote = { bookingSessionId: 9, orderCode: "O-9", currencyLabel: "عنوان رزرو", totalAmount: 400,
    expiresAtUtc: "2098-12-31T12:00:00Z", canCreate: true, blockingReason: null, quoteHash: "server-quote-hash",
    members: [37, 38, 39].map((id, index) => ({ reservationId: id, reservationNumber: `R-${id}`, included: index !== 2,
      amount: 200, currencyLabel: "عنوان رزرو", exclusionReason: index === 2 ? "رزرو لغو شده است." : null })) };
  api.mockReset(); api.mockImplementation(async () => quote);
});
async function show(onCreate = vi.fn().mockResolvedValue(undefined), canLinkCurrent = true) {
  const view = render(<ReservationPaymentLinkScope reservation={reservation} canLinkCurrent={canLinkCurrent} primary onCreate={onCreate} />);
  fireEvent.click(screen.getByRole("button", { name: "ارسال لینک پرداخت" }));
  await screen.findByRole("dialog", { name: "دامنهٔ لینک پرداخت" });
  return { ...view, onCreate };
}
it("defaults to the existing single-reservation handler without sending a group quote", async () => {
  const { onCreate } = await show();
  expect((screen.getByRole("radio", { name: "فقط این رزرو" }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "ایجاد لینک پرداخت" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledExactlyOnceWith(reservation, undefined));
});
it("shows authoritative membership, exclusions, deadline and amount and sends only the exact quote hash", async () => {
  const { onCreate } = await show();
  fireEvent.click(screen.getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" }));
  await screen.findByText("R-38");
  expect(screen.getByText(/رزرو لغو شده است/)).toBeTruthy();
  expect(screen.getByText(/۲ از ۳ رزرو/)).toBeTruthy();
  expect(screen.getByText(/مهلت لینک/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "ایجاد لینک پرداخت" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledExactlyOnceWith(reservation, "server-quote-hash"));
});
it("keeps conflicts visible and prevents partial order link creation", async () => {
  quote.canCreate = false; quote.blockingReason = "R-38: رسید دستی حل‌نشده دارد.";
  const { onCreate } = await show();
  fireEvent.click(screen.getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" }));
  await screen.findByText(quote.blockingReason);
  const button = screen.getByRole("button", { name: "ایجاد لینک پرداخت" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true); fireEvent.click(button); expect(onCreate).not.toHaveBeenCalled();
});
it("can offer the remaining order when the current reservation cannot receive an individual link", async () => {
  await show(undefined, false);
  await screen.findByText("R-38");
  expect((screen.getByRole("radio", { name: "فقط این رزرو" }) as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" }) as HTMLInputElement).checked).toBe(true);
});
it("keeps server rejection visible and requires an explicit refreshed quote", async () => {
  const { onCreate } = await show(vi.fn().mockRejectedValue(new Error("اعضای سفارش تغییر کرده‌اند.")));
  fireEvent.click(screen.getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" }));
  await screen.findByText("R-38"); fireEvent.click(screen.getByRole("button", { name: "ایجاد لینک پرداخت" }));
  await screen.findByText("اعضای سفارش تغییر کرده‌اند."); expect(onCreate).toHaveBeenCalledTimes(1);
  quote = { ...quote, quoteHash: "fresh-hash" };
  fireEvent.click(screen.getByRole("button", { name: "دریافت دوبارهٔ اعضا" }));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
});
it("reuses the link copy control after creation without another submit button", async () => {
  const copied = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
  const { rerender, onCreate } = await show();
  fireEvent.click(screen.getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" }));
  await screen.findByText("R-38"); fireEvent.click(screen.getByRole("button", { name: "ایجاد لینک پرداخت" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  const url = "/account/reservations/R-37/payment?token=exact-order-token";
  rerender(<ReservationPaymentLinkScope reservation={reservation} canLinkCurrent primary onCreate={onCreate}
    paymentLink={{ reservationId: 37, paymentLink: url, expiresAtUtc: "2098-12-31T12:00:00Z" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "کپی لینک" }));
  await waitFor(() => expect(copied).toHaveBeenCalledExactlyOnceWith(url));
  expect(screen.queryByRole("button", { name: "ایجاد لینک پرداخت" })).toBeNull();
});
it("offers the new scope only from the authorized Admin variant, not the shared Owner dialog", async () => {
  const view = render(<ReservationDetailsDialog presentation="page" allowOrderPaymentLink open reservation={reservation}
    onOpenChange={vi.fn()} onSendPaymentLink={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "پرداخت و بازپرداخت" }));
  fireEvent.click(screen.getByRole("button", { name: "لینک پرداخت سفارش" }));
  const dialog = await screen.findByRole("dialog", { name: "دامنهٔ لینک پرداخت" });
  expect(within(dialog).getByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" })).toBeTruthy();
  view.unmount();
  render(<ReservationDetailsDialog open reservation={reservation} onOpenChange={vi.fn()} onSendPaymentLink={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "ارسال لینک پرداخت" }));
  expect(screen.queryByRole("radio", { name: "کل ماندهٔ قابل پرداخت سفارش" })).toBeNull();
});
