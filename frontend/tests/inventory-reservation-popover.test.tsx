import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useInventoryReservations } from "@/components/owner/useInventoryReservations";
import { CalendarRangeGridEditor } from "@/components/CalendarRangeGridEditor";
import { RoomPricingCalendar } from "@/components/pricing/RoomPricingCalendar";
import { OwnerInventoryGrid } from "@/components/owner/OwnerInventoryGrid";
import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import type { InventoryReservationSummaryResponse } from "@/lib/owner-api";
import { installNativePopoverStub } from "./helpers/native-popover";

const mocks = vi.hoisted(() => ({
  summaries: vi.fn(), api: vi.fn(), refresh: vi.fn(),
  session: { authenticated: true, loading: false, platformRole: "Client", platformPermissions: [] as string[],
    propertyMemberships: [{ propertyId: 10, isActive: true, membershipStatus: "Active", effectivePermissions: { Bookings: { view: true } } }] },
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => mocks.session }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(),
  getInventoryReservationSummaries: mocks.summaries, apiRequest: mocks.api }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));

const date = "2035-04-01";
function response(quantity = 2): InventoryReservationSummaryResponse {
  return { propertyId: 10, roomTypeId: 20, date, claimedCapacity: quantity,
    reservations: quantity ? [{ reservationId: 7, reservationNumber: "KCH-7", guestDisplayName: "مهمان مجاز",
      checkInDate: date, checkOutDate: "2035-04-03", claimedQuantity: quantity, status: "Confirmed" }] : [] };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function Harness({ propertyId = 10, claimed = 2, reservationCount = 1, scope = "month", context = "owner" as "owner" | "admin" }) {
  const reservations = useInventoryReservations(propertyId, context, scope, mocks.refresh);
  return <><CalendarRangeGridEditor days={[{ date, label: "۱", weekday: "شنبه" }, { date: "2035-04-02", label: "۲", weekday: "یکشنبه" }]}
    rows={[{ id: 20, label: "اتاق تست" }]} mode="inventory" valueLabel="موجودی باقی‌مانده" getCellValue={() => ({ availableCount: 0 })}
    renderCell={() => <span>موجودی صفر</span>} onApplyRange={vi.fn()}
    renderCellOverlay={(row, day) => reservations.indicator(Number(row.id), row.label, day, claimed, reservationCount)} />{reservations.overlay}</>;
}
const indicators = () => screen.getAllByRole("button", { name: /رزرو؛ رزروهای/ });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.authenticated = true; mocks.session.loading = false; mocks.session.platformRole = "Client";
  mocks.session.platformPermissions = [];
  mocks.session.propertyMemberships[0].propertyId = 10;
  mocks.session.propertyMemberships[0].effectivePermissions.Bookings.view = true;
  mocks.summaries.mockResolvedValue(response()); mocks.refresh.mockResolvedValue(undefined);
  mocks.api.mockImplementation((url: string) => {
    if (url.includes("/activities")) return Promise.resolve({ items: [], totalPages: 0 });
    return Promise.resolve({ id: 7, reservationId: 7, reservationNumber: "KCH-7", status: "Confirmed",
      propertyId: 10, propertyName: "اقامتگاه تست", roomTypeName: "اتاق تست", checkInDate: date, checkOutDate: "2035-04-03",
      allowedStatusTransitions: ["Cancelled", "Completed"], finalAmount: 100, source: "AdminCreated", canPrepareManualPayment: true });
  });
  installNativePopoverStub();
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
});

it("loads only on demand, shows claimed units rather than reservation count, and never selects a cell", async () => {
  render(<Harness />);
  expect(mocks.summaries).not.toHaveBeenCalled();
  expect(document.querySelector("button button")).toBeNull();
  expect(indicators()[0].querySelectorAll("[data-reservation-dot]")).toHaveLength(1);
  fireEvent.pointerDown(indicators()[0]); fireEvent.click(indicators()[0]);
  const popup = await screen.findByRole("dialog", { name: /رزروهای اتاق تست/ });
  expect(await within(popup).findByText("مهمان مجاز")).toBeTruthy();
  expect(within(popup).getByText("۲ واحد متعهد")).toBeTruthy();
  expect(within(popup).getByText("۲ واحد از این نوع اتاق")).toBeTruthy();
  expect(within(popup).getByText("تایید شده")).toBeTruthy();
  expect(within(popup).getByText(/ورود:.*خروج:/)).toBeTruthy();
  expect(mocks.summaries).toHaveBeenCalledExactlyOnceWith(10, 20, date, expect.any(AbortSignal));
  fireEvent.click(indicators()[0]);
  expect(mocks.summaries).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-calendar-selected="true"]')).toBeNull();
  expect(mocks.api).not.toHaveBeenCalled();
});

it("hides controls for zero claims, inventory-only permissions and another property", () => {
  const view = render(<Harness claimed={0} />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
  mocks.session.propertyMemberships[0].effectivePermissions.Bookings.view = false;
  view.rerender(<Harness />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
  mocks.session.propertyMemberships[0].effectivePermissions.Bookings.view = true;
  view.rerender(<Harness propertyId={11} />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
  expect(mocks.summaries).not.toHaveBeenCalled();
});

it.each([1, 5, 6, 12])("renders at most five dots and an overflow plus for %i distinct reservations", count => {
  render(<Harness claimed={count * 2} reservationCount={count} />);
  const control = indicators()[0];
  expect(control.querySelectorAll("[data-reservation-dot]")).toHaveLength(Math.min(count, 5));
  expect(control.textContent).toBe(count > 5 ? "+" : "");
  expect(control.getAttribute("aria-label")).toContain(`${count.toLocaleString("fa-IR")} رزرو؛`);
  expect([...control.querySelectorAll("[data-reservation-dot]")].every(dot => dot.classList.contains("bg-primary"))).toBe(true);
});

it("does not infer distinct reservation count from claimed capacity in an old response", () => {
  render(<Harness reservationCount={0} claimed={5} />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
});

it("honors AdminAssistant platform ceilings and SuperAdmin behavior", () => {
  mocks.session.platformRole = "AdminAssistant";
  const view = render(<Harness context="admin" />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
  mocks.session.platformPermissions = ["ManageReservations"];
  view.rerender(<Harness context="admin" />); expect(indicators()).toHaveLength(2);
  mocks.session.propertyMemberships[0].effectivePermissions.Bookings.view = false;
  view.rerender(<Harness context="admin" />);
  expect(screen.queryByRole("button", { name: /رزرو؛ رزروهای/ })).toBeNull();
  mocks.session.platformRole = "SuperAdmin";
  view.rerender(<Harness context="admin" />); expect(indicators()).toHaveLength(2);
});

it("keeps loading, empty and retryable error states and refreshes mismatches only once", async () => {
  const pending = deferred<InventoryReservationSummaryResponse>();
  mocks.summaries.mockReturnValueOnce(pending.promise);
  render(<Harness />); fireEvent.click(indicators()[0]);
  expect(await screen.findByText("در حال دریافت رزروها…")).toBeTruthy();
  await act(async () => pending.resolve(response(0)));
  expect(await screen.findByText("رزرو متعهدی برای این روز وجود ندارد.")).toBeTruthy();
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: "Escape" });
  mocks.summaries.mockRejectedValueOnce(new Error("دسترسی رد شد"));
  fireEvent.click(indicators()[0]);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("دسترسی رد شد"));
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
  expect(await screen.findByText("مهمان مجاز")).toBeTruthy();
  expect(mocks.summaries).toHaveBeenCalledTimes(3);
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

it("ignores stale room/date responses and aborts when changing month or property", async () => {
  const old = deferred<InventoryReservationSummaryResponse>();
  mocks.summaries.mockReturnValueOnce(old.promise);
  const view = render(<Harness />); fireEvent.click(indicators()[0]);
  const signal = mocks.summaries.mock.calls[0][3] as AbortSignal;
  fireEvent.click(indicators()[1]);
  expect(await screen.findByText("مهمان مجاز")).toBeTruthy();
  await act(async () => old.resolve({ ...response(), reservations: [{ ...response().reservations[0], guestDisplayName: "نتیجه قدیمی" }] }));
  expect(signal.aborted).toBe(true); expect(screen.queryByText("نتیجه قدیمی")).toBeNull();
  expect(mocks.summaries.mock.calls[1][2]).toBe("2035-04-02");
  view.rerender(<Harness scope="next-month" />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("supports hover transit, keyboard opening, outside click and Escape focus return", async () => {
  render(<Harness />);
  fireEvent.pointerEnter(indicators()[0], { pointerType: "mouse" });
  const popup = await screen.findByRole("dialog", { name: /رزروهای اتاق تست/ });
  fireEvent.pointerLeave(indicators()[0]); fireEvent.pointerEnter(popup);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(indicators()[0]);
  fireEvent.keyDown(indicators()[0], { key: "ArrowDown" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
  const outside = document.createElement("button"); document.body.append(outside); outside.focus();
  fireEvent.pointerDown(outside);
  expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(outside); outside.remove();
});

it.each(["owner", "admin"] as const)("opens existing read-only details with the correct %s endpoint and preserves selection", async context => {
  render(<Harness context={context} />);
  fireEvent.click(screen.getAllByRole("button", { name: "موجودی صفر" })[0]);
  const selected = document.querySelectorAll('[data-calendar-selected="true"]').length;
  fireEvent.click(indicators()[0]);
  fireEvent.click(await screen.findByRole("button", { name: "KCH-۷" }));
  const details = await screen.findByRole("dialog", { name: "جزئیات رزرو" });
  expect(screen.queryByRole("dialog", { name: /رزروهای اتاق تست/ })).toBeNull();
  expect(mocks.api).toHaveBeenCalledWith(context === "admin" ? "/admin/reservations/7" : "/owner/properties/10/reservations/7", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  for (const action of ["لغو رزرو", "تکمیل شده", "ثبت دریافت وجه", "آماده‌سازی برای پرداخت", "ارسال لینک پرداخت", "ویرایش"]) {
    expect(within(details).queryByRole("button", { name: action })).toBeNull();
  }
  fireEvent.click(within(details).getAllByRole("button", { name: "بستن" })[0]);
  expect(document.querySelectorAll('[data-calendar-selected="true"]').length).toBe(selected);
  expect(document.activeElement).toBe(indicators()[0]);
  expect(mocks.api.mock.calls.some(([, init]) => init?.method)).toBe(false);
});

it("keeps the existing pricing-calendar cell size and separate button markup", () => {
  const select = vi.fn();
  const { container } = render(<RoomPricingCalendar startOffset={0} rooms={[{ id: 20, name: "اتاق تست", onDaySelect: select,
    days: [{ date, dayLabel: "۱", dateLabel: date, priceLabel: "۱۰۰", priceAccessibleLabel: "۱۰۰ تومان", availableUnits: 0, status: "Unavailable" }] }]}
    renderDayOverlay={() => <button onClick={event => event.stopPropagation()}>رزروها</button>} />);
  fireEvent.click(screen.getByRole("button", { name: "رزروها" }));
  expect(select).not.toHaveBeenCalled(); expect(container.querySelector("button button")).toBeNull();
  expect(container.querySelector("button.min-h-16")).toBeTruthy();
});

it.each(["inventory", "pricing"])("integrates indicators in the real %s grid without eager summary reads", async kind => {
  mocks.api.mockImplementation(async (url: string) => {
    const inventoryDate = new URL(url, "http://test").searchParams.get("from") ?? date;
    if (url.includes("/inventory?")) return { propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: "TypeBasedInventory",
      days: [{ date: inventoryDate, claimedCapacity: 2, reservationCount: 1, availableCount: 0, status: "Unavailable" }] }] };
    if (url.includes("/pricing?")) return { propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [] }] };
    if (url.endsWith("/room-types")) return [];
    if (url.endsWith("/properties/10")) return { id: 10, name: "اقامتگاه تست" };
    return [];
  });
  render(kind === "inventory" ? <OwnerInventoryGrid propertyId={10} /> : <OwnerPricingGrid propertyId={10} initialRoomTypeId={20} />);
  await waitFor(() => expect(mocks.api.mock.calls.some(([url]) => url.includes("/inventory?"))).toBe(true));
  expect(await screen.findByRole("button", { name: /۱ رزرو؛/ })).toBeTruthy();
  expect(mocks.summaries).not.toHaveBeenCalled();
  expect(mocks.api.mock.calls.filter(([url]) => url.includes("/inventory?")).length).toBe(1);
});
