import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";
import { formatCalendarInput, formatLocalIsoDate } from "@/lib/date-utils";
const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));
const reservation: ReservationTableItem = { id: 12, reservationNumber: "R-12", propertyName: "اقامتگاه", roomTypeName: "دبل", guestName: "مهمان",
  checkInDate: "2026-01-01", checkOutDate: "2026-01-02", status: "ApprovedAwaitingPayment", finalAmount: 1000, remainingAmount: 1000, currency: "IRR" };
beforeEach(() => { vi.clearAllMocks(); mocks.api.mockResolvedValue(reservation); });
function changeDate(input: HTMLElement, iso: string) {
  fireEvent.change(input, { target: { value: formatCalendarInput(iso, "jalali") } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
}
it("keeps refund initialization and minute-local UTC conversion, protecting stale date submission", async () => {
  const refund = vi.fn().mockResolvedValue(undefined);
  render(<ReservationDetailsDialog open onOpenChange={vi.fn()} onRefund={refund} reservation={{ ...reservation, status: "Cancelled", cancellationFinancial: {
    paidCancellation: true, grossPaidAmount: 1000, currency: "IRR", mode: "ManualOverride", guestRefundAmount: 500,
    finalPropertyShare: 300, finalKoochShare: 200, refundPending: true, alreadyHandledByLegacyRefundV1: false,
  } }} />);
  fireEvent.click(await screen.findByRole("button", { name: "ثبت بازپرداخت" }));
  const dialog = await screen.findByRole("dialog", { name: "ثبت بازپرداخت" });
  const date = within(dialog).getByRole("textbox", { name: /تاریخ بازپرداخت/ }) as HTMLInputElement;
  const time = within(dialog).getByLabelText(/زمان بازپرداخت/) as HTMLInputElement;
  const now = new Date();
  expect(date.value).toBe(formatCalendarInput(formatLocalIsoDate(now), "jalali"));
  expect(time.value).toBe(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
  fireEvent.change(time, { target: { value: "00:15" } });
  changeDate(date, "2026-01-01");
  expect(time.value).toBe("00:15");
  fireEvent.change(within(dialog).getByLabelText(/مرجع انتقال/), { target: { value: "000123" } });
  fireEvent.change(within(dialog).getByLabelText(/دلیل بازپرداخت/), { target: { value: "بازپرداخت آزمون" } });
  fireEvent.change(date, { target: { value: "۱۴۰۴/۱۰/" } });
  fireEvent.submit(dialog.querySelector("form")!);
  expect(refund).not.toHaveBeenCalled();
  fireEvent.keyDown(date, { key: "Escape" });
  fireEvent.submit(dialog.querySelector("form")!);
  await waitFor(() => expect(refund).toHaveBeenCalledOnce());
  expect(refund.mock.calls[0][1]).toMatchObject({ referenceNumber: "000123", refundedAt: new Date("2026-01-01T00:15:00").toISOString() });
});
it.each([false, true])("preserves manual receipt ISO date and optional separate time without UTC conversion (time=%s)", async withTime => {
  const create = vi.fn().mockResolvedValue(undefined);
  render(<ReservationDetailsDialog open onOpenChange={vi.fn()} reservation={reservation} onCreateManualPayment={create} />);
  fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
  const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
  const date = within(dialog).getByRole("textbox", { name: /تاریخ پرداخت/ }) as HTMLInputElement;
  expect(date.value).toBe(formatCalendarInput(formatLocalIsoDate(new Date()), "jalali"));
  if (withTime) {
    fireEvent.click(within(dialog).getByText("جزئیات اختیاری"));
    fireEvent.change(within(dialog).getByLabelText(/ساعت پرداخت/), { target: { value: "12:34" } });
  }
  changeDate(date, "2026-01-01");
  fireEvent.change(date, { target: { value: "۱۴۰۴/۱۰/۰۲" } });
  fireEvent.submit(dialog.querySelector("form")!);
  expect(create).not.toHaveBeenCalled();
  fireEvent.keyDown(date, { key: "Escape" });
  fireEvent.submit(dialog.querySelector("form")!);
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][1]).toMatchObject({ amount: 1000, currency: "IRR", paymentDate: "2026-01-01", paymentTime: withTime ? "12:34" : null });
});
