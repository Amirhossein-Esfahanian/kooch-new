import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PricingBulkEditDialog, type PricingBulkEditPayload } from "@/components/pricing/PricingBulkEditDialog";
import { getCheckInCheckoutDates, parseLocalIsoDate } from "@/lib/date-utils";
vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));

async function open(start: string, end: string) {
  const submit = vi.fn();
  render(<PricingBulkEditDialog open rooms={[{ id: 1, label: "دبل", basePrice: 1000 }]} initialSelectedRoomIds={[1]}
    initialStartDate={start} initialEndDate={end} onOpenChange={vi.fn()} onSubmit={submit} />);
  await screen.findByRole("textbox", { name: "اتاق دبل" });
  return submit;
}
// Match the existing integration: expand exclusive boundaries, then select weekdays.
function submittedDays(payload: PricingBulkEditPayload) {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
  return getCheckInCheckoutDates(payload.startDate, payload.endDate)
    .filter(date => payload.weekdays.includes(names[parseLocalIsoDate(date).getDay()]));
}
it("uses bulk-pricing copy and hides visual date labels while preserving accessible names and placeholders", async () => {
  const submit = await open("", "");
  expect(screen.getByRole("heading", { name: "قیمت‌گذاری گروهی" })).toBeTruthy();
  expect(screen.getByText("بازه قیمت‌گذاری")).toBeTruthy();
  expect(screen.getByText("تعیین قیمت به‌صورت یکسان یا تک‌به‌تک")).toBeTruthy();
  for (const oldText of ["تعیین قیمت", "بازه ورود و خروج", "اعداد به صورت سه‌رقمی جدا می‌شوند.", "از تاریخ", "تا تاریخ"]) {
    expect(screen.queryByText(oldText, { exact: true })).toBeNull();
  }
  const start = screen.getByRole("button", { name: "از تاریخ: تاریخ شروع" });
  const end = screen.getByRole("button", { name: "تا تاریخ: تاریخ پایان" });
  expect(within(start).getByText("تاریخ شروع")).toBeTruthy();
  expect(within(end).getByText("تاریخ پایان")).toBeTruthy();
  expect(start.className).toContain("h-9 px-3 py-1.5");
  expect(end.className).toBe(start.className);
  fireEvent.click(start);
  expect(screen.getByRole("dialog", { name: "انتخاب بازه قیمت‌گذاری" })).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
});
it("keeps footer visual and focus order save/cancel/reset with the existing responsive sizing and actions", async () => {
  const submit = vi.fn(), onOpenChange = vi.fn();
  render(<PricingBulkEditDialog open rooms={[{ id: 1, label: "دبل", basePrice: 1000 }]} initialSelectedRoomIds={[1]}
    initialStartDate="2030-08-24" initialEndDate="2030-08-24" onOpenChange={onOpenChange} onSubmit={submit} />);
  const input = await screen.findByRole("textbox", { name: "اتاق دبل" });
  const save = screen.getByRole("button", { name: "ذخیره" });
  const cancel = screen.getByRole("button", { name: "انصراف" });
  const reset = screen.getByRole("button", { name: "پاک کردن فرم" });
  const footer = reset.parentElement!;
  expect(within(footer).getAllByRole("button")).toEqual([save, cancel, reset]);
  expect(save.parentElement).toBe(cancel.parentElement);
  expect(save.parentElement?.parentElement).toBe(footer);
  expect(footer.closest('[dir="rtl"]')).toBeTruthy();
  expect(footer.className).toContain("flex-col gap-3");
  expect(footer.className).toContain("sm:flex-row sm:items-center sm:justify-between");
  expect(save.parentElement?.className).toContain("flex-col gap-2 sm:flex-row");
  expect(save.parentElement?.className).not.toContain("reverse");
  for (const button of [save, cancel, reset]) {
    expect(button.className).toContain("w-full sm:w-auto");
    expect(button.className).toContain("min-h-10 px-4 py-2 text-sm");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.tabIndex).toBe(0);
    button.focus(); expect(document.activeElement).toBe(button);
  }
  expect(save.className).toContain("bg-primary");
  expect(cancel.className).toContain("border-border");
  expect(reset.className).toContain("border-border");
  fireEvent.change(input, { target: { value: "2000" } });
  fireEvent.click(reset);
  await waitFor(() => expect((screen.getByRole("textbox", { name: "اتاق دبل" }) as HTMLInputElement).value).toBe(""));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(cancel); expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
});
it.each([
  ["2030-08-24", "2030-08-24", "2030-08-25", ["2030-08-24"]],
  ["2030-08-24", "2030-08-26", "2030-08-27", ["2030-08-24", "2030-08-25", "2030-08-26"]],
  ["2030-12-31", "2031-01-01", "2031-01-02", ["2030-12-31", "2031-01-01"]],
  ["2032-02-28", "2032-03-01", "2032-03-02", ["2032-02-28", "2032-02-29", "2032-03-01"]],
] as const)("previews and submits both inclusive boundaries %s to %s", async (start, end, exclusive, days) => {
  const submit = await open(start, end);
  const count = days.length.toLocaleString("fa-IR");
  expect(screen.getByLabelText("روزهای قابل اعمال").textContent).toContain(`${count} روز از ${count} روز`);
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const payload = submit.mock.calls[0][0] as PricingBulkEditPayload;
  expect(payload).toMatchObject({ startDate: start, endDate: exclusive, roomPrices: [{ roomId: 1, roomLabel: "دبل", basePrice: 1000 }] });
  expect(submittedDays(payload)).toEqual(days);
});
it("keeps weekday filtering consistent between the count and existing exclusive callback", async () => {
  const submit = await open("2030-08-24", "2030-08-26");
  const group = screen.getByRole("group", { name: /روزهای هفته/ });
  fireEvent.click(within(group).getByRole("button", { name: "حذف همه" }));
  fireEvent.click(within(group).getByRole("checkbox", { name: "شنبه‌ها" }));
  expect(screen.getByLabelText("روزهای قابل اعمال").textContent).toContain("۱ روز از ۳ روز");
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].weekdays).toEqual(["Saturday"]);
  expect(submittedDays(submit.mock.calls[0][0])).toEqual(["2030-08-24"]);
});
it("rejects reversed dates without submitting", async () => {
  const submit = await open("2030-08-26", "2030-08-24");
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  expect(screen.getByText("تاریخ پایان نباید پیش از تاریخ شروع باشد.")).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("روزهای قابل اعمال")).toBeNull();
});
it("preserves past-date restrictions", async () => {
  const submit = await open("2000-01-01", "2000-01-01");
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  expect(screen.getByText("امکان تغییر قیمت روزهای گذشته وجود ندارد.")).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
});
it("converts the end only once through suspicious-price confirmation", async () => {
  const submit = await open("2030-12-31", "2030-12-31");
  fireEvent.change(screen.getByRole("textbox", { name: "اتاق دبل" }), { target: { value: "5000" } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "بله، ثبت شود" }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0]).toMatchObject({ startDate: "2030-12-31", endDate: "2031-01-01" });
  expect(submittedDays(submit.mock.calls[0][0])).toEqual(["2030-12-31"]);
});
