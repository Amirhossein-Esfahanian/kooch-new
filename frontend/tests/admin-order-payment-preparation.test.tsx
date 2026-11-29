import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ManualPaymentPreparation, type ManualPreparationPreview } from "@/components/reservations/ManualPaymentPreparation";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: api }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: (label?: string) => label || "عنوان فعلی" }));
const reservation = { id: 42, reservationId: 42, reservationNumber: "R-42", currencyLabel: "عنوان رزرو" } as ReservationTableItem;
let preview: ManualPreparationPreview;
beforeEach(() => {
  api.mockReset();
  preview = { bookingSessionId: 10, orderCode: "O-10", currencyLabel: "عنوان رزرو", canPrepare: true,
    blockingReason: null, eligibleCount: 2, eligibleAmount: 600, reservations: [
      { reservationId: 42, reservationNumber: "R-42", status: "Pending", amount: 200, eligible: true, exclusionReason: null },
      { reservationId: 43, reservationNumber: "R-43", status: "Pending", amount: 400, eligible: true, exclusionReason: null },
      { reservationId: 44, reservationNumber: "R-44", status: "Confirmed", amount: 500, eligible: false, exclusionReason: "قبلاً تأیید شده است." },
    ] };
  api.mockImplementation(async () => structuredClone(preview));
});

it("defaults to the unchanged current-reservation handler and displays authoritative members and snapshot", async () => {
  const prepare = vi.fn().mockResolvedValue(undefined);
  render(<ManualPaymentPreparation reservation={reservation} onPrepare={prepare} primary />);
  fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
  const dialog = await screen.findByRole("dialog", { name: "آماده‌سازی برای پرداخت" });
  await within(dialog).findByText("O-10");
  expect((within(dialog).getByRole("radio", { name: "فقط این رزرو" }) as HTMLInputElement).checked).toBe(true);
  const selected = within(dialog).getByRole("region", { name: "رزروهای انتخاب‌شده" });
  expect(within(selected).getByText("R-42")).toBeTruthy();
  expect(within(selected).queryByText("R-43")).toBeNull();
  expect(selected.textContent).toContain("عنوان رزرو");
  fireEvent.click(within(dialog).getByRole("button", { name: "تأیید آماده‌سازی" }));
  await waitFor(() => expect(prepare).toHaveBeenCalledExactlyOnceWith(reservation, undefined));
});

it("chooses only eligible authoritative IDs, exposes exclusions and prevents double submit", async () => {
  let finish!: () => void;
  const prepare = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  render(<ManualPaymentPreparation reservation={reservation} onPrepare={prepare} primary />);
  fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
  const group = await screen.findByRole("radio", { name: /تمام رزروهای واجد شرایط سفارش/ });
  fireEvent.click(group);
  const selected = screen.getByRole("region", { name: "رزروهای انتخاب‌شده" });
  expect(within(selected).getByText("R-42")).toBeTruthy(); expect(within(selected).getByText("R-43")).toBeTruthy();
  expect(within(selected).queryByText("R-44")).toBeNull();
  fireEvent.click(screen.getByText("رزروهای مستثنا و علت"));
  expect(screen.getByText(/قبلاً تأیید شده است/)).toBeTruthy();
  const confirm = screen.getByRole("button", { name: "تأیید آماده‌سازی" });
  fireEvent.click(confirm); fireEvent.click(confirm);
  expect(prepare).toHaveBeenCalledExactlyOnceWith(reservation, [42, 43]);
  finish();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.mock.calls).toEqual([["/admin/reservations/42/prepare-payment/order"]]);
});

it("blocks the group on combined-capacity failure but leaves the eligible individual choice usable", async () => {
  preview.canPrepare = false; preview.blockingReason = "ظرفیت گروه کافی نیست.";
  render(<ManualPaymentPreparation reservation={reservation} onPrepare={vi.fn()} primary />);
  fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
  fireEvent.click(await screen.findByRole("radio", { name: /تمام رزروهای واجد شرایط سفارش/ }));
  expect(screen.getByText("ظرفیت گروه کافی نیست.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "تأیید آماده‌سازی" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "فقط این رزرو" }));
  expect((screen.getByRole("button", { name: "تأیید آماده‌سازی" }) as HTMLButtonElement).disabled).toBe(false);
});

it("shows server errors, supports retry and cancel without preparation", async () => {
  api.mockRejectedValueOnce(new Error("دسترسی به سفارش ندارید."));
  const prepare = vi.fn();
  render(<ManualPaymentPreparation reservation={reservation} onPrepare={prepare} primary />);
  fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
  await screen.findByText("دسترسی به سفارش ندارید.");
  expect((screen.getByRole("button", { name: "تأیید آماده‌سازی" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "دریافت دوبارهٔ اعضا" }));
  await screen.findByText("O-10");
  fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(prepare).not.toHaveBeenCalled();
});

it("can prepare pending siblings without offering to modify an already prepared current reservation", async () => {
  preview.reservations[0].eligible = false;
  preview.reservations[0].status = "ApprovedAwaitingPayment";
  preview.reservations[0].exclusionReason = "این رزرو قبلاً آماده شده است.";
  preview.eligibleCount = 1; preview.eligibleAmount = 400;
  const prepare = vi.fn().mockResolvedValue(undefined);
  render(<ManualPaymentPreparation reservation={reservation} onPrepare={prepare} primary />);
  fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
  const group = await screen.findByRole("radio", { name: /تمام رزروهای واجد شرایط سفارش/ });
  expect((group as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("radio", { name: "فقط این رزرو" }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "تأیید آماده‌سازی" }));
  await waitFor(() => expect(prepare).toHaveBeenCalledExactlyOnceWith(reservation, [43]));
});
