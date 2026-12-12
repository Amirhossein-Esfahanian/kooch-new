import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ platformRole: "SuperAdmin", platformPermissions: [] }) }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({ AdminLayout: ({ children }: { children: ReactNode }) => children }));
import { PromotionWorkspace } from "@/components/promotions/PromotionWorkspace";
import { PricingBulkEditDialog } from "@/components/pricing/PricingBulkEditDialog";
import WelcomePage from "@/app/admin/welcome-gifts/page";
import { formatCalendarInput } from "@/lib/date-utils";

beforeEach(() => { vi.clearAllMocks(); mocks.api.mockResolvedValue([]); });
function day(iso: string) {
  const node = document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`);
  expect(node, iso).toBeTruthy(); return node!;
}
it("keeps invalid/uncommitted promotion text in its step and applies valid inclusive dates", async () => {
  render(<PromotionWorkspace admin />);
  fireEvent.click(await screen.findByRole("button", { name: /پروموشن جدید/ }));
  fireEvent.change(await screen.findByRole("textbox", { name: /عنوان پروموشن/ }), { target: { value: "پروموشن آزمون" } });
  fireEvent.change(screen.getByLabelText("درصد تخفیف"), { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "ادامه" }));
  const start = await screen.findByRole("textbox", { name: /^تاریخ شروع/ });
  fireEvent.change(start, { target: { value: "۱۳۷۰/۰۱/" } });
  fireEvent.click(screen.getByRole("button", { name: "ادامه" }));
  expect(screen.getByRole("textbox", { name: "تاریخ شروع" })).toBe(start);
  expect((start as HTMLInputElement).validationMessage).not.toBe("");
  fireEvent.change(start, { target: { value: "۱۳۷۰/۰۱/۰۱" } });
  fireEvent.keyDown(start, { key: "Enter" });
  const end = screen.getByRole("textbox", { name: "تاریخ پایان" });
  fireEvent.change(end, { target: { value: "۱۳۷۰/۰۱/۰۱" } });
  fireEvent.keyDown(end, { key: "Enter" });
  expect((start as HTMLInputElement).value).toBe("۱۳۷۰/۰۱/۰۱");
  expect((end as HTMLInputElement).value).toBe("۱۳۷۰/۰۱/۰۱");
  fireEvent.click(screen.getByRole("button", { name: "ادامه" }));
  expect(screen.queryByRole("textbox", { name: "تاریخ شروع" })).toBeNull();
  expect(mocks.api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});
it("protects welcome-gift submission from incomplete dates and preserves its ISO payload", async () => {
  const campaign = { id: 7, title: "هدیه آزمون", amount: 1000, startDate: "2030-08-20", endDate: "2030-08-22", maxRecipients: 10, grantedCount: 0, validityDays: 30, isActive: true };
  mocks.api.mockImplementation((_path, init) => Promise.resolve(init?.method ? campaign : [campaign]));
  render(<WelcomePage />);
  fireEvent.click(await screen.findByRole("button", { name: "ویرایش هدیه آزمون" }));
  const start = await screen.findByRole("textbox", { name: /^تاریخ شروع/ });
  fireEvent.change(start, { target: { value: "۱۴۰۹/۰۱/" } });
  fireEvent.submit(start.closest("form")!);
  expect(mocks.api.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  fireEvent.change(start, { target: { value: "۱۴۰۹/۰۱/۰۱" } });
  fireEvent.keyDown(start, { key: "Enter" });
  fireEvent.blur(start);
  fireEvent.submit(start.closest("form")!);
  await waitFor(() => expect(mocks.api.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1));
  const body = JSON.parse(mocks.api.mock.calls.find(([, init]) => init?.method === "PUT")![1].body);
  expect(body).toMatchObject({ startDate: "2030-03-21", endDate: campaign.endDate, amount: 1000, title: campaign.title });
});
it.each([false, true])("bulk fallback keeps explicit confirmation and independent endpoints (same day=%s)", async sameDay => {
  const submit = vi.fn();
  render(<PricingBulkEditDialog open rooms={[{ id: 1, label: "دبل", basePrice: 1000 }]} initialSelectedRoomIds={[1]}
    initialStartDate="2030-08-24" initialEndDate="2030-08-26" onOpenChange={vi.fn()} onSubmit={submit} />);
  const end = await screen.findByRole("button", { name: /تا تاریخ:/ });
  fireEvent.click(end);
  const selected = sameDay ? "2030-08-24" : "2030-08-25";
  fireEvent.click(day(selected));
  expect(end.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "تایید بازه" }));
  expect(end.getAttribute("aria-expanded")).toBe("false");
  expect(end.textContent).toContain(formatCalendarInput(selected, "jalali"));
  if (sameDay) {
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][0]).toMatchObject({ startDate: "2030-08-24", endDate: "2030-08-25" });
  }
});
