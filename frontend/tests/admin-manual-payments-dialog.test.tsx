import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReservationDetailsDialog,
  type AdminManualPayment,
} from "@/components/reservations/ReservationDetailsDialog";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("@/lib/currency", async original => ({
  ...await original<typeof import("@/lib/currency")>(),
  useSiteCurrencyLabel: (snapshot?: string | null) => snapshot?.trim() || "تومان",
}));

const reservation: ReservationTableItem = {
  id: 12,
  reservationNumber: "RSV-12",
  propertyName: "اقامتگاه آزمون",
  roomTypeName: "اتاق آزمون",
  guestName: "مهمان آزمون",
  checkInDate: "2026-09-20",
  checkOutDate: "2026-09-22",
  status: "ApprovedAwaitingPayment",
  finalAmount: 250000,
  remainingAmount: 200000,
  currency: "IRR",
};

function payment(
  overrides: Partial<AdminManualPayment> = {},
): AdminManualPayment {
  return {
    paymentId: 41,
    reservationId: 12,
    amount: 200000,
    currency: "IRR",
    status: "Pending",
    method: "BankTransfer",
    verificationStatus: "PendingVerification",
    paymentDate: "2026-09-25",
    paymentTime: "12:30:00",
    referenceNumber: "REF-41",
    destinationBank: "بانک آزمون",
    destinationAccountReference: "ACC-1",
    notes: "یادداشت آزمون",
    submittedBy: "مدیر آزمون",
    submittedAtUtc: "2026-09-25T09:00:00Z",
    ...overrides,
  };
}

function renderDialog(props: Partial<ComponentProps<typeof ReservationDetailsDialog>> = {}) {
  return render(
    <ReservationDetailsDialog
      onOpenChange={vi.fn()}
      open
      reservation={reservation}
      {...props}
    />,
  );
}

beforeEach(() => { mocks.api.mockReset(); mocks.api.mockResolvedValue(reservation); });

describe("Admin manual payment reservation UI", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it("shows create only for an eligible reservation and exposes no evidence field", async () => {
    renderDialog({ onCreateManualPayment: vi.fn() });

    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));

    const createDialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    expect(within(createDialog).getByLabelText("مبلغ دریافت").textContent).toBe("۲۰۰٬۰۰۰ تومان");
    expect(within(createDialog).queryByRole("textbox", { name: /^مبلغ/ })).toBeNull();
    expect(within(createDialog).getByText("دویست هزار تومان")).toBeTruthy();
    expect(within(createDialog).queryByLabelText(/^واحد پول$/)).toBeNull();
    expect(within(createDialog).queryByLabelText("واحد پول ثابت")).toBeNull();
    expect(within(createDialog).queryByLabelText(/مدرک|فایل|رسید/)).toBeNull();
  });

  it("floats the payment calendar within dialog focus scope, flips upward and clamps horizontal position", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-single-density")
        ? { top: 0, right: 300, bottom: 320, left: 0, width: 300, height: 320 } as DOMRect
        : { top: window.innerHeight - 80, right: 220, bottom: window.innerHeight - 40, left: 20, width: 200, height: 40 } as DOMRect;
    });
    renderDialog({ onCreateManualPayment: vi.fn() });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    const trigger = within(dialog).getByRole("button", { name: /^تاریخ پرداخت/ });
    fireEvent.click(trigger);
    await waitFor(() => expect(document.querySelector('[data-single-density]')).toBeTruthy());
    const popup = document.querySelector<HTMLElement>('[data-single-density]')!;
    expect(dialog.closest('[data-slot="dialog-root"]')?.querySelector('[data-slot="dialog-overlays"]')?.contains(popup)).toBe(true);
    await waitFor(() => expect(popup.style.visibility).toBe("visible"));
    expect(popup.style.left).toBe("16px");
    expect(Number.parseFloat(popup.style.top)).toBeLessThan(window.innerHeight - 80);
    expect(popup.className).toContain("fixed");
    expect(popup.getAttribute("dir")).toBe("rtl");
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(document.querySelector('[data-single-density]')).toBeNull();
    expect(screen.getByRole("dialog", { name: "ثبت پرداخت دستی" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    fireEvent.click(trigger);
    fireEvent.pointerDown(within(dialog).getByLabelText(/^مبلغ/));
    expect(document.querySelector('[data-single-density]')).toBeNull();
    fireEvent.click(trigger);
    const day = document.querySelector<HTMLButtonElement>('button[data-calendar-date]:not([disabled])')!;
    fireEvent.click(day);
    expect(document.querySelector('[data-single-density]')).toBeNull();
  });

  it("does not show create for an ineligible reservation", async () => {
    render(
      <ReservationDetailsDialog
        onCreateManualPayment={vi.fn()}
        onOpenChange={vi.fn()}
        open
        reservation={{ ...reservation, status: "Confirmed" }}
      />,
    );
    await screen.findByRole("dialog", { name: "جزئیات رزرو" });
    expect(screen.queryByRole("button", { name: "ثبت پرداخت دستی" })).toBeNull();
  });

  it("submits only the manual payment fields with the authoritative reservation currency", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    renderDialog({ onCreateManualPayment: onCreate });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const createDialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    fireEvent.change(within(createDialog).getByLabelText("شماره پیگیری"), { target: { value: "  TRACK-1  " } });
    fireEvent.click(within(createDialog).getByRole("button", { name: "ثبت پرداخت" }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][1]).toEqual(expect.objectContaining({
      amount: 200000,
      currency: "IRR",
      method: "BankTransfer",
      referenceNumber: "TRACK-1",
    }));
    expect(onCreate.mock.calls[0][1]).not.toHaveProperty("evidenceFilePath");
  });

  it.each([200000, 200000.25])("submits the fixed authoritative balance with its snapshot title: %s", async amount => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const item = { ...reservation, remainingAmount: amount, currencyLabel: "واحد زمان رزرو" };
    mocks.api.mockResolvedValue(item);
    renderDialog({ onCreateManualPayment: onCreate, reservation: item });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    expect(within(dialog).getByLabelText("مبلغ دریافت").textContent).toContain(new Intl.NumberFormat("fa-IR").format(amount));
    expect(within(dialog).getByLabelText("مبلغ دریافت").textContent).toContain("واحد زمان رزرو");
    expect(within(dialog).queryByRole("spinbutton")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت پرداخت" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    expect(onCreate.mock.calls[0][1]).toMatchObject({ amount, currency: "IRR" });
  });

  it("requires fresh review after balance changes without losing receipt fields", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    mocks.api.mockResolvedValue({ ...reservation, remainingAmount: 150000 });
    renderDialog({ onCreateManualPayment: onCreate });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    fireEvent.change(within(dialog).getByLabelText("شماره پیگیری"), { target: { value: "KEEP" } });
    const submit = within(dialog).getByRole("button", { name: "ثبت پرداخت" });
    fireEvent.click(submit);
    await within(dialog).findByText(/مانده یا واحد پول تغییر کرده/);
    expect(onCreate).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText("مبلغ دریافت").textContent).toBe("۱۵۰٬۰۰۰ تومان");
    expect(within(dialog).getByLabelText("شماره پیگیری")).toHaveProperty("value", "KEEP");
    fireEvent.click(submit);
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    expect(onCreate.mock.calls[0][1]).toMatchObject({ amount: 150000, referenceNumber: "KEEP" });
  });

  it("never substitutes final price for an unknown outstanding balance", async () => {
    renderDialog({ onCreateManualPayment: vi.fn(), reservation: { ...reservation, remainingAmount: undefined } });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    expect(within(dialog).getByLabelText("مبلغ دریافت").textContent).toBe("نامشخص");
    expect(within(dialog).getByRole("button", { name: "ثبت پرداخت" })).toHaveProperty("disabled", true);
  });

  it("does not submit twice while the authoritative balance is being checked", async () => {
    let finish!: (value: ReservationTableItem) => void;
    mocks.api.mockReturnValue(new Promise<ReservationTableItem>(resolve => { finish = resolve; }));
    const onCreate = vi.fn().mockResolvedValue(undefined);
    renderDialog({ onCreateManualPayment: onCreate });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    fireEvent.submit(dialog.querySelector("form")!);
    fireEvent.submit(dialog.querySelector("form")!);
    expect(mocks.api).toHaveBeenCalledTimes(1);
    expect(onCreate).not.toHaveBeenCalled();
    finish(reservation);
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
  });

  it("does not register a receipt when the balance read fails", async () => {
    mocks.api.mockRejectedValue(new Error("دریافت مانده ناموفق بود"));
    const onCreate = vi.fn();
    renderDialog({ onCreateManualPayment: onCreate });
    fireEvent.click(await screen.findByRole("button", { name: "ثبت پرداخت دستی" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت پرداخت دستی" });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت پرداخت" }));
    await within(dialog).findByText("دریافت مانده ناموفق بود");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("requires confirmation before approving a pending payment", async () => {
    const onApprove = vi.fn().mockResolvedValue(undefined);
    renderDialog({ manualPayments: [payment()], onApproveManualPayment: onApprove });
    fireEvent.click(await screen.findByRole("button", { name: "تأیید پرداخت" }));

    expect(onApprove).not.toHaveBeenCalled();
    const confirmation = await screen.findByRole("alertdialog", { name: "تأیید پرداخت دستی" });
    fireEvent.click(within(confirmation).getByRole("button", { name: "تأیید پرداخت" }));
    await waitFor(() => expect(onApprove).toHaveBeenCalledWith(41));
  });

  it("requires a trimmed rejection reason and sends it", async () => {
    const onReject = vi.fn().mockResolvedValue(undefined);
    renderDialog({ manualPayments: [payment()], onRejectManualPayment: onReject });
    fireEvent.click(await screen.findByRole("button", { name: "رد پرداخت" }));
    const rejectionDialog = await screen.findByRole("dialog", { name: "رد پرداخت دستی" });
    fireEvent.click(within(rejectionDialog).getByRole("button", { name: "رد پرداخت" }));
    expect(await screen.findByText("دلیل رد پرداخت را وارد کنید.")).toBeTruthy();
    fireEvent.change(within(rejectionDialog).getByLabelText(/^دلیل رد/), { target: { value: "  اطلاعات نامعتبر  " } });
    fireEvent.click(within(rejectionDialog).getByRole("button", { name: "رد پرداخت" }));
    await waitFor(() => expect(onReject).toHaveBeenCalledWith(41, "اطلاعات نامعتبر"));
  });

  it("shows review metadata and hides terminal payment actions", async () => {
    renderDialog({
      manualPayments: [payment({
        status: "Failed",
        verificationStatus: "Rejected",
        rejectionReason: "قابل تطبیق نبود",
        rejectedBy: "مدیر دوم",
        rejectedAtUtc: "2026-09-25T10:00:00Z",
      })],
      onApproveManualPayment: vi.fn(),
      onRejectManualPayment: vi.fn(),
    });

    expect(await screen.findByText("رد شده")).toBeTruthy();
    expect(screen.getByText("قابل تطبیق نبود")).toBeTruthy();
    expect(screen.getByText(/مدیر دوم/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "تأیید پرداخت" })).toBeNull();
    expect(screen.queryByRole("button", { name: "رد پرداخت" })).toBeNull();
  });

  it("shows a successful approved payment without terminal actions", async () => {
    renderDialog({
      manualPayments: [payment({
        status: "Successful",
        verificationStatus: "Approved",
        verifiedBy: "مدیر تأییدکننده",
        verifiedAtUtc: "2026-09-25T10:00:00Z",
      })],
      onApproveManualPayment: vi.fn(),
      onRejectManualPayment: vi.fn(),
    });

    expect(await screen.findByText("تأیید شده")).toBeTruthy();
    expect(screen.getByText("موفق")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "تأیید پرداخت" })).toBeNull();
    expect(screen.queryByRole("button", { name: "رد پرداخت" })).toBeNull();
  });

  it("does not expose direct reservation confirmation through the payment section", async () => {
    renderDialog({ manualPayments: [payment()] });
    await screen.findByText("پرداخت‌های دستی");
    expect(screen.queryByRole("button", { name: "تأیید رزرو" })).toBeNull();
  });
});
