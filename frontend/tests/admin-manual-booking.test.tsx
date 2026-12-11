import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { ManualReservationDialog } from "@/components/reservations/ManualReservationDialog";
import { KoochDialog } from "@/components/KoochDialog";
import { ManualOrderSettlement } from "@/components/reservations/ManualOrderSettlement";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import { ApiRequestError } from "@/lib/owner-api";
import { installNativePopoverStub } from "./helpers/native-popover";
import { KoochSearchableSelect } from "@/components/KoochFormControls";

const mocks = vi.hoisted(() => ({ api: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("@/lib/owner-api", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success, warning: mocks.warning } }));
vi.mock("@/lib/currency", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: (snapshot?: string | null) => snapshot || "تومان",
}));
vi.mock("@/components/KoochDatePicker", () => ({ KoochDatePicker: ({ onChange }: {
  onChange: (value: { startDate: string; endDate: string }) => void;
}) => <><button type="button" onClick={() => onChange({ startDate: "2035-02-01", endDate: "2035-02-03" })}>انتخاب تاریخ آزمون</button>
  <button type="button" onClick={() => onChange({ startDate: "2035-02-05", endDate: "2035-02-07" })}>انتخاب تاریخ جدید</button></> }));

beforeEach(() => {
  installNativePopoverStub();
  vi.clearAllMocks();
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/admin/reservations/cancellation-policies?")) return [];
    if (path === "/admin/properties") return [{ id: 10, name: "اقامتگاه آزمون" }, { id: 11, name: "اقامتگاه دوم" }];
    if (path.startsWith("/admin/guests")) return [{ id: 40, firstName: "مهمان", lastName: "آزمون", mobile: "09123456789" }];
    if (path.startsWith("/admin/reservations/available-rooms")) return { options: [{
      roomTypeId: 20, name: "دبل", inventoryMode: "NamedRooms", availableCount: 3, bookingMode: "Instant",
      rooms: [30, 32, 33].map(roomId => ({
      id: roomId, roomTypeId: 20, name: `اتاق ${roomId}`, capacity: 2,
      bookingMode: "Instant", allowExtraGuest: false, maxExtraGuests: 0,
    })) }], excluded: [] };
    if (path.startsWith("/admin/reservations/effective-rules")) return {
      propertyId: 10, roomTypeId: 20, baseCapacity: 2, maxDeclaredChildren: 0,
      extraGuestAllowed: false, maxExtraGuests: 0, childRate: 0, ruleSource: "SiteDefault",
    };
    if (path === "/admin/reservations/price-preview") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const single = body.roomCount === 1;
      const allocations = Array.from({ length: body.roomCount }, (_, index) => ({ selectedRoomIndex: index,
        roomTypeId: 20, adults: Math.floor(body.adults / body.roomCount) + (index < body.adults % body.roomCount ? 1 : 0),
        childAges: index === (single ? 0 : 1) ? body.childAges : [], approveOverride: false,
        reason: null, ownerGuestSafetyConfirmed: false }));
      return {
      nightsCount: 2, roomCount: 3, baseAmount: 600, finalAmount: 600, currency: "IRR",
      childAmount: 0, extraGuestAmount: 0, discountAmount: 0,
      roomPrices: [1, 1, 1].map(adults => ({ adults, children: 0, finalAmount: 200, currency: "IRR" })),
      ...(single ? { roomCount: 1, baseAmount: 200, finalAmount: 200,
        roomPrices: [{ adults: body.adults, children: body.children, finalAmount: 200, currency: "IRR" }],
       } : {}),
      occupancyReviewHash: body.evaluateOccupancyOnly ? undefined : "server-review",
      occupancyEvaluation: { status: "Normal", canOverrideOccupancy: true, allocations, errors: [],
        units: allocations.map(unit => ({ selectedRoomIndex: unit.selectedRoomIndex, roomTypeId: unit.roomTypeId,
          status: "Normal", maxAdults: 2, maxChildren: 1, allowExtraGuest: false, maxExtraGuests: 0,
          adultCapacity: 2, childCapacity: 1, freeChildren: 0, childRateChildren: unit.childAges.length,
          adultEquivalentChildren: 0, additionalAdultEquivalentGuests: 0 })) },
    }; }
    if (path === "/admin/reservations") return {
      bookingSessionId: 15, sessionCode: "O-123456", totalAmount: 600, currency: "IRR",
      reservations: [30, 32, 33].map((roomId, index) => ({ id: index + 50,
        reservationNumber: `R-${100000 + index}`, propertyId: 10, roomName: `اتاق ${roomId}`, roomTypeName: "دبل", finalAmount: 200 })),
    };
    throw new Error(`Unexpected ${path}`);
  });
});

it("keeps required child ages inside the floating picker and guest type separate", async () => {
  render(<ManualReservationDialog context="admin" fixedPropertyId={10} onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  const wizard = await screen.findByRole("dialog", { name: "افزودن رزرو" });
  expect(wizard.className).toContain("max-w-3xl");
  const trigger = screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "افزایش بزرگسال" })).toBeNull();
  expect(screen.queryByLabelText("تعداد واحد")).toBeNull();
  expect(screen.queryByRole("button", { name: "افزایش تعداد اتاق" })).toBeNull();
  fireEvent.click(trigger);
  const panel = screen.getByRole("group", { name: "انتخاب مسافران و اتاق‌ها" });
  expect(panel.id).toBe(trigger.getAttribute("aria-controls"));
  fireEvent.click(within(panel).getByRole("button", { name: "افزایش بزرگسال" }));
  fireEvent.click(within(panel).getByRole("button", { name: "افزایش کودک" }));
  const age = screen.getByRole("combobox", { name: "سن کودک ۱" }) as HTMLSelectElement;
  expect(age.value).toBe(""); expect(age.required).toBe(true);
  expect(panel.contains(age)).toBe(true);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.change(age, { target: { value: "0" } });
  expect(panel.contains(screen.getByLabelText("نوع مهمان"))).toBe(false);
  age.focus();
  fireEvent.keyDown(age, { key: "Escape" });
  expect(screen.queryByRole("group", { name: "انتخاب مسافران و اتاق‌ها" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "سن کودک ۱" })).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(screen.getByRole("dialog", { name: "افزودن رزرو" })).toBe(wizard);
  expect(trigger.textContent).toContain("۲ بزرگسال، ۱ کودک");
  fireEvent.click(trigger);
  expect((screen.getByRole("combobox", { name: "سن کودک ۱" }) as HTMLSelectElement).value).toBe("0");
});

it.each(["priced", "zero", "missing"])("shows the exceptional surcharge as a subset and the server tariff warning (%s)", async tariff => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path !== "/admin/reservations/price-preview") return result;
    return { ...result, extraGuestAmount: tariff === "priced" ? 200 : 0,
      exceptionalGuestAmount: tariff === "priced" ? 100 : 0,
      finalAmount: tariff === "priced" ? 800 : 600,
      roomPrices: result.roomPrices.map((price: { finalAmount: number }, index: number) => ({ ...price,
        finalAmount: tariff === "priced" && index === 0 ? 400 : price.finalAmount })),
      pricingWarnings: tariff === "missing" ? [0, 0, 1].map(selectedRoomIndex => ({ code: "MissingExceptionalGuestTariff", roomTypeId: 20,
        dates: ["2035-02-01", "2035-02-02"], selectedRoomIndex })) : undefined };
  });
  await openStay();
  await selectRooms();
  const surcharge = await screen.findByText(/سهم استثنای ظرفیت از هزینه نفر اضافه:/);
  expect(surcharge.textContent).toContain(tariff === "priced" ? "۱۰۰ تومان" : "۰ تومان");
  const warning = /تعرفهٔ نفر اضافهٔ اقامتگاه ثبت نشده است/;
  if (tariff === "missing") {
    expect(screen.getAllByText(warning)).toHaveLength(1);
    expect(screen.getByText(warning).textContent).toContain("واحدهای ۱، ۲");
  }
  else expect(screen.queryByText(warning)).toBeNull();
  await openReview();
  expect(screen.getByRole("region", { name: "مهمان و اقامت" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "قیمت و تخصیص اتاق‌ها" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "تنظیمات رزرو" })).toBeTruthy();
  expect(screen.getByText(/سهم استثنای ظرفیت از هزینه نفر اضافه:/)).toBeTruthy();
  expect(Boolean(screen.queryByText(warning))).toBe(tariff === "missing");
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

it("does not disguise a failed availability request as empty inventory", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.startsWith("/admin/reservations/available-rooms")
    ? Promise.reject(new Error("Availability service unavailable")) : original(path, ...args));
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByText("Availability service unavailable")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  mocks.api.mockImplementation(original);
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره برای دریافت اتاق‌ها" }));
  expect(await screen.findByRole("region", { name: "اتاق‌های موجود" })).toBeTruthy();
  expect(screen.queryByText("Availability service unavailable")).toBeNull();
});

function openGuestCounts() {
  const trigger = screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ });
  if (trigger.getAttribute("aria-expanded") === "false") fireEvent.click(trigger);
}

async function openStay(onCreated = vi.fn(), fixedPropertyId: number | null = 10, onReviewCreatedReservation?: (id: number) => void,
  canReviewCreatedReservation = (_propertyId: number) => true, canReceive = false, canNegotiate = false) {
  render(<ManualReservationDialog context="admin" fixedPropertyId={fixedPropertyId ?? undefined} onCreated={onCreated}
    onReviewCreatedReservation={onReviewCreatedReservation} canReviewCreatedReservation={canReviewCreatedReservation}
    canRecordReceivedPayment={() => canReceive} canNegotiatePrice={() => canNegotiate} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  if (fixedPropertyId === null) {
    fireEvent.click(await screen.findByRole("button", { name: /^اقامتگاه/ }));
    fireEvent.click(await screen.findByRole("button", { name: "اقامتگاه آزمون" }));
  }
  fireEvent.click(await screen.findByRole("button", { name: "انتخاب تاریخ آزمون" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب مهمان" }));
  fireEvent.change(await screen.findByPlaceholderText("نام، موبایل یا ایمیل"), { target: { value: "آزمون" } });
  fireEvent.click(await screen.findByRole("button", { name: /مهمان آزمون/ }));
  fireEvent.click(screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ }));
  fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد اتاق" }));
  fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد اتاق" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
}

async function selectRooms() {
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const rooms = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  fireEvent.click(await within(rooms).findByRole("button", { name: /انتخاب همه/ }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
}

async function openReview() {
  fireEvent.click(screen.getByRole("button", { name: "بررسی نهایی" }));
  await waitFor(() => expect(screen.queryByText("در حال دریافت شرایط لغو...")).toBeNull());
}

function reviewRoomUnits() {
  const list = screen.getByRole("list", { name: "قیمت اتاق‌های انتخاب‌شده" });
  for (const summary of Array.from(list.querySelectorAll("summary"))) {
    if (!(summary.parentElement as HTMLDetailsElement).open) fireEvent.click(summary);
  }
  return within(list).getAllByRole("group", { name: /^واحد / });
}

function enableNegotiatedUnit(index: number) {
  const units = screen.getAllByRole("group", { name: /^قیمت واحد /, hidden: true });
  const details = units[index].closest("details")!;
  if (!details.open) fireEvent.click(screen.getByRole("button", { name: /^ویرایش قیمت / }));
}

it("selects a guest created by the shared dialog without losing reservation criteria", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, init?: RequestInit) => path === "/admin/guests" && init?.method === "POST"
    ? Promise.resolve({ id: 70, firstName: "جدید", lastName: "آزمون", fullName: "جدید آزمون", mobile: "09120000001" }) : original(path, init));
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "افزودن مهمان" }));
  const guest = await screen.findByRole("dialog", { name: "افزودن مهمان" });
  for (const [label, value] of [[/^نام\*/, "جدید"], [/نام خانوادگی/, "آزمون"], [/موبایل/, "09120000001"], [/کد ملی/, "0012345679"]] as const)
    fireEvent.change(within(guest).getByRole("textbox", { name: label }), { target: { value } });
  fireEvent.submit(guest.querySelector("form")!);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "افزودن مهمان" })).toBeNull());
  expect(screen.getByRole("button", { name: /جدید آزمون/ })).toBeTruthy();
  expect(mocks.api.mock.calls.filter(([path, init]) => path.startsWith("/admin/guests") && init?.method !== "POST")).toHaveLength(1);
  await selectRooms(); await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(true));
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload).toMatchObject({ guestId: 70, propertyId: 10, checkInDate: "2035-02-01", checkOutDate: "2035-02-03", adults: 3, roomCount: 3 });
});

async function openGuestSearch() {
  render(<ManualReservationDialog context="admin" fixedPropertyId={10} onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  await screen.findByRole("dialog", { name: "افزودن رزرو" });
  fireEvent.click(screen.getByRole("button", { name: "انتخاب مهمان" }));
  return screen.findByPlaceholderText("نام، موبایل یا ایمیل");
}
function guestSearchRequests() { return mocks.api.mock.calls.filter(([path]) => path.startsWith("/admin/guests?")); }

it("guest search requires three trimmed characters, clears short queries and hides cached results on reopening", async () => {
  const search = await openGuestSearch();
  expect(await screen.findByText("برای جستجوی مهمان حداقل ۳ کاراکتر وارد کنید.")).toBeTruthy();
  fireEvent.change(search, { target: { value: " آ " } });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
  expect(guestSearchRequests()).toHaveLength(0);
  fireEvent.change(search, { target: { value: "آز" } });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
  expect(guestSearchRequests()).toHaveLength(0);
  fireEvent.change(search, { target: { value: "آزم" } });
  fireEvent.change(search, { target: { value: "آزمون" } });
  await screen.findByRole("button", { name: /مهمان آزمون/ });
  expect(guestSearchRequests()).toHaveLength(1);
  expect(new URL(guestSearchRequests()[0][0], "http://test").searchParams.get("query")).toBe("آزمون");
  fireEvent.change(search, { target: { value: "آز" } });
  expect(screen.queryByRole("button", { name: /مهمان آزمون/ })).toBeNull();
  expect(screen.getByText("برای جستجوی مهمان حداقل ۳ کاراکتر وارد کنید.")).toBeTruthy();
  fireEvent.change(search, { target: { value: "آزمون" } });
  fireEvent.click(await screen.findByRole("button", { name: /مهمان آزمون/ }));
  const count = guestSearchRequests().length;
  fireEvent.click(screen.getByRole("button", { name: /مهمان آزمون/ }));
  expect(await screen.findByText("برای جستجوی مهمان حداقل ۳ کاراکتر وارد کنید.")).toBeTruthy();
  expect(guestSearchRequests()).toHaveLength(count);
});

it.each(["مهمان", "آزمون", "091234", "guest@example", "001234", "AB123"])("guest search preserves matching by existing field: %s", async query => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, init?: RequestInit) => path.startsWith("/admin/guests?")
    ? Promise.resolve([{ id: 40, firstName: "مهمان", lastName: "آزمون", mobile: "09123456789", email: "guest@example.test", nationalCode: "0012345679", passportNumber: "AB12345" },
      { id: 41, firstName: "نامرتبط", lastName: "دیگر" }]) : original(path, init));
  const search = await openGuestSearch();
  fireEvent.change(search, { target: { value: query } });
  expect(await screen.findByRole("button", { name: /مهمان آزمون/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /نامرتبط دیگر/ })).toBeNull();
  expect(new URL(guestSearchRequests()[0][0], "http://test").searchParams.get("query")).toBe(query);
});

it("guest search ignores stale responses after a new query or query clearing", async () => {
  const original = mocks.api.getMockImplementation()!;
  const pending: Array<(items: unknown[]) => void> = [];
  mocks.api.mockImplementation((path: string, init?: RequestInit) => path.startsWith("/admin/guests?")
    ? new Promise(resolve => pending.push(resolve)) : original(path, init));
  const search = await openGuestSearch();
  fireEvent.change(search, { target: { value: "Alpha" } });
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(screen.getByText("در حال جستجوی مهمان…")).toBeTruthy();
  fireEvent.change(search, { target: { value: "Beta" } });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1]([{ id: 2, firstName: "Beta", lastName: "Guest" }]));
  expect(await screen.findByRole("button", { name: /Beta Guest/ })).toBeTruthy();
  await act(async () => pending[0]([{ id: 1, firstName: "Alpha", lastName: "Guest" }]));
  expect(screen.getByRole("button", { name: /Beta Guest/ })).toBeTruthy();
  fireEvent.change(search, { target: { value: "Gamma" } });
  await waitFor(() => expect(pending).toHaveLength(3));
  fireEvent.change(search, { target: { value: "" } });
  await act(async () => pending[2]([{ id: 3, firstName: "Gamma", lastName: "Guest" }]));
  expect(screen.queryByRole("button", { name: /Gamma Guest|Beta Guest/ })).toBeNull();
  expect(screen.getByText("برای جستجوی مهمان حداقل ۳ کاراکتر وارد کنید.")).toBeTruthy();
});

it("guest search distinguishes request failure from an empty matching response", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, init?: RequestInit) => path.startsWith("/admin/guests?")
    ? Promise.reject(new Error("unavailable")) : original(path, init));
  const search = await openGuestSearch();
  fireEvent.change(search, { target: { value: "آزمون" } });
  expect(await screen.findByText("جستجوی مهمان انجام نشد. دوباره تلاش کنید.")).toBeTruthy();
  mocks.api.mockImplementation((path: string, init?: RequestInit) => path.startsWith("/admin/guests?") ? Promise.resolve([]) : original(path, init));
  fireEvent.change(search, { target: { value: "دیگر" } });
  expect(await screen.findByText("مهمانی پیدا نشد.")).toBeTruthy();
});

it("guest search threshold remains opt-in without changing ordinary shared select behavior", async () => {
  const selected = vi.fn();
  render(<KoochSearchableSelect options={[{ value: 1, label: "گزینه موجود" }]} value="" onChange={selected} />);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب کنید" }));
  fireEvent.click(await screen.findByRole("button", { name: "گزینه موجود" }));
  expect(selected).toHaveBeenCalledWith("1");
  expect(guestSearchRequests()).toHaveLength(0);
});

it.each(["TypeBasedInventory", "NamedRooms"])("keeps occupancy colors and order at the selection limit and hides standard exception controls (%s)", async mode => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (!path.includes("available-rooms")) return original(path, init);
    return { options: [[20, "مناسب", "Normal"], [21, "استثنایی", "Exceptional"], [22, "کوچک", "Invalid"]].map(([id, name, status]) => ({
      roomTypeId: id, name, inventoryMode: mode, availableCount: 2, baseCapacity: 3, maxExtraGuests: 0,
      bookingMode: "Instant", eligibility: { status, reasons: [] }, rooms: mode === "NamedRooms"
        ? [{ id, name, roomTypeId: id, capacity: 3, allowExtraGuest: false, maxExtraGuests: 0, bookingMode: "Instant" }] : [] })), excluded: [] };
  });
  await openStay(); openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  const statuses = () => [...available.querySelectorAll("[data-room-eligibility]")].map(node => node.getAttribute("data-room-eligibility"));
  expect(statuses()).toEqual(["Normal", "Exceptional", "Invalid"]);
  for (const [status, token] of [["Normal", "--theme-success"], ["Exceptional", "--theme-warning"], ["Invalid", "--destructive"]]) {
    const icon = available.querySelector<HTMLElement>(`[data-room-eligibility="${status}"] [role="img"]`);
    expect(icon?.style.backgroundColor).toBe(`var(${token})`);
    expect(icon?.style.mask).toContain("/svgs/");
  }
  fireEvent.click(within(available).getByRole("button", { name: mode === "NamedRooms" ? "مناسب" : "افزایش تعداد مناسب" }));
  await waitFor(() => expect(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms"))).toHaveLength(2));
  await waitFor(() => expect(statuses()).toEqual(["Normal", "Exceptional", "Invalid"]));
  expect((within(available).getByRole("button", { name: mode === "NamedRooms" ? "استثنایی" : "افزایش تعداد استثنایی" }) as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ })).toBeNull();
  expect(screen.queryByText("تخصیص عادی")).toBeNull();
  const remove = within(available).getByRole("button", { name: mode === "NamedRooms" ? "مناسب" : "حذف مناسب" });
  expect((remove as HTMLButtonElement).disabled).toBe(false);
});

it("only offers server-identified contributing groups for a real mixed-room deficit", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes("available-rooms")) return { options: [20, 21].map(id => ({ roomTypeId: id,
      name: id === 20 ? "عادی" : "کمک‌کننده", inventoryMode: "TypeBasedInventory", availableCount: id === 20 ? 2 : 1,
      baseCapacity: 1, maxExtraGuests: 0, bookingMode: "Instant", rooms: [], eligibility: { status: "Undetermined", reasons: [] } })), excluded: [] };
    if (path === "/admin/reservations/price-preview") return { occupancyEvaluation: {
      status: "Invalid", canOverrideOccupancy: true, overrideContributingRoomTypeIds: [21], units: [], errors: ["CapacityExceeded"] } };
    return original(path, init);
  });
  await openStay(); openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await selectType("عادی"); await selectType("عادی"); await selectType("کمک‌کننده");
  const choice = await screen.findByRole("checkbox", { name: "اختصاص نفر اضافه بر ظرفیت اتاق — کمک‌کننده" });
  expect(choice).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "اختصاص نفر اضافه بر ظرفیت اتاق — عادی" })).toBeNull();
  expect(screen.queryByText("تخصیص عادی")).toBeNull();
});

it.each(["TypeBasedInventory", "NamedRooms"])("renders server option eligibility before selection with stable ordering and removal (%s)", async mode => {
  const original = mocks.api.getMockImplementation()!;
  const rows = [
    [20, "نامعتبر", "Invalid"], [21, "نامشخص", "Undetermined"], [22, "استثنایی", "Exceptional"],
    [23, "عادی اول", "Normal"], [24, "عادی دوم", "Normal"],
  ] as const;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (!path.includes("available-rooms")) return original(path, init);
    const params = new URL(path, "http://test").searchParams;
    const selected = params.has("roomIds") || params.has("roomTypeSelections[0].roomTypeId");
    return { options: rows.map(([id, name, status]) => ({ roomTypeId: id, name, inventoryMode: mode,
      baseCapacity: 2, maxExtraGuests: 0, availableCount: 2, bookingMode: "Instant",
      eligibility: { status: selected ? "Invalid" : status, reasons: [] }, rooms: mode === "NamedRooms"
        ? [{ id, name, roomTypeId: id, capacity: 2, allowExtraGuest: false, maxExtraGuests: 0, bookingMode: "Instant" }] : [] })), excluded: [] };
  });
  await openStay();
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  const statuses = () => [...available.querySelectorAll("[data-room-eligibility]")].map(node => node.getAttribute("data-room-eligibility"));
  expect(statuses()).toEqual(["Normal", "Normal", "Exceptional", "Undetermined", "Invalid"]);
  expect(within(available).getByRole("img", { name: "تخصیص استثنایی" })).toBeTruthy();
  expect(within(available).getByRole("img", { name: "تخصیص نامعتبر" })).toBeTruthy();
  const hint = within(available).getByRole("button", { name: "وضعیت تخصیص استثنایی: تخصیص استثنایی" });
  expect(screen.queryByText("امکان تخصیص استثنایی؛ انتخاب صریح و تأیید لازم است.")).toBeNull();
  fireEvent.mouseEnter(hint);
  expect(await screen.findByRole("tooltip")).toHaveProperty("textContent", "امکان تخصیص استثنایی؛ انتخاب صریح و تأیید لازم است.");
  fireEvent.keyDown(hint, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(hint);
  expect(await screen.findByRole("tooltip")).toBeTruthy();
  fireEvent.keyDown(hint, { key: "Escape" });
  fireEvent.blur(hint);
  fireEvent.focus(hint);
  expect(await screen.findByRole("tooltip")).toBeTruthy();
  fireEvent.keyDown(hint, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "افزودن رزرو" })).toBeTruthy();
  expect(hint.closest("[data-eligibility]")?.querySelector("[dir='ltr']")?.children).toHaveLength(3);
  const invalid = within(available).getByRole("button", { name: mode === "NamedRooms" ? "نامعتبر" : "افزایش تعداد نامعتبر" }) as HTMLButtonElement;
  expect(invalid.disabled).toBe(true);
  const unknown = within(available).getByRole("button", { name: mode === "NamedRooms" ? "نامشخص" : "افزایش تعداد نامشخص" }) as HTMLButtonElement;
  expect(unknown.disabled).toBe(false);
  const request = mocks.api.mock.calls.find(([path]) => path.includes("available-rooms"))![0];
  const params = new URL(request, "http://test").searchParams;
  expect(params.get("adults")).toBe("3"); expect(params.get("children")).toBe("1");
  expect(params.get("requestedRoomCount")).toBe("3"); expect(params.getAll("childAges")).toEqual(["8"]);
  fireEvent.click(unknown);
  await waitFor(() => expect(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms"))).toHaveLength(2));
  await waitFor(() => expect(statuses().every(status => status === "Invalid")).toBe(true));
  const removal = mode === "NamedRooms" ? within(available).getByRole("button", { name: "نامشخص" })
    : within(available).getByRole("button", { name: "حذف نامشخص" });
  expect((removal as HTMLButtonElement).disabled).toBe(false);
  expect(removal.closest("[dir='ltr']")?.children).toHaveLength(3);
  const latest = new URL(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms")).at(-1)![0], "http://test").searchParams;
  expect(latest.get(mode === "NamedRooms" ? "roomIds" : "roomTypeSelections[0].roomTypeId")).toBe("21");
  fireEvent.change(screen.getByPlaceholderText(mode === "NamedRooms" ? "جستجوی اتاق..." : "جستجوی نوع اتاق..."), { target: { value: "عادی" } });
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms"))).toHaveLength(2);
});

it("keeps mixed-room options undetermined when the selected combination is invalid and ignores stale option responses", async () => {
  const original = mocks.api.getMockImplementation()!;
  const pending: Array<(value: unknown) => void> = [];
  let first = true;
  const result = (status: string) => ({ options: [{ roomTypeId: 20, name: "دبل", inventoryMode: "TypeBasedInventory",
    availableCount: 3, baseCapacity: 2, bookingMode: "Instant", rooms: [], eligibility: { status, reasons: [] } }], excluded: [] });
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes("available-rooms")) {
      if (first) { first = false; return result("Undetermined"); }
      return new Promise(resolve => pending.push(resolve));
    }
    if (path === "/admin/reservations/price-preview") return { occupancyEvaluation: {
      status: "Invalid", units: [], errors: ["CapacityExceeded"], canOverrideOccupancy: true } };
    return original(path, init);
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  await selectType("دبل");
  await waitFor(() => expect(pending).toHaveLength(1));
  await selectType("دبل");
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1](result("Undetermined")));
  await act(async () => pending[0](result("Invalid")));
  expect(available.querySelector("[data-room-eligibility]")?.getAttribute("data-room-eligibility")).toBe("Undetermined");
  expect((screen.getByRole("button", { name: "افزایش تعداد دبل" }) as HTMLButtonElement).disabled).toBe(false);
  await selectType("دبل");
  expect(await screen.findByText("ترکیب انتخاب‌شده با ظرفیت مهمانان سازگار نیست.")).toBeTruthy();
  expect(available.querySelector("[data-room-eligibility]")?.getAttribute("data-room-eligibility")).not.toBe("Invalid");
});

it("keeps compact review grouped, unit details collapsed and negotiated inputs opt-in", async () => {
  await openStay(vi.fn(), 10, undefined, () => true, false, true);
  await selectRooms(); await openReview();
  const review = screen.getByRole("region", { name: "خلاصه سفارش دستی" });
  const list = within(review).getByRole("list", { name: "قیمت اتاق‌های انتخاب‌شده" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect(within(list).getByRole("heading", { name: "دبل × ۳" })).toBeTruthy();
  const details = list.querySelector("details")!;
  expect(details.open).toBe(false);
  expect(details.className).toContain("animated");
  expect(list.querySelectorAll("details[open]")).toHaveLength(0);
  expect(screen.queryByRole("textbox", { name: "مبلغ توافقی" })).toBeNull();
  expect(within(review).getAllByText("مبلغ کل سفارش")).toHaveLength(1);
  expect(within(review).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۶۰۰ تومان");
  enableNegotiatedUnit(1);
  const toggle = screen.getByRole("button", { name: /^ویرایش قیمت / });
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(toggle.title).toBe("بستن ویرایش قیمت");
  expect(toggle.classList.contains("bg-primary")).toBe(false);
  expect(toggle.className).toContain("priceToggle");
  expect(toggle.parentElement?.classList.contains("gap-2")).toBe(true);
  expect(toggle.querySelector<HTMLElement>("span[style]")?.style.backgroundColor).toBe("var(--primary)");
  expect(screen.getAllByRole("textbox", { name: "مبلغ توافقی" })).toHaveLength(3);
  expect(details.open).toBe(false);
  const amount = screen.getAllByRole("textbox", { name: "مبلغ توافقی" })[1] as HTMLInputElement;
  expect(amount.value).toBe("۲۰۰");
  fireEvent.change(amount, { target: { value: "250" } });
  fireEvent.change(screen.getByLabelText(/توضیح نرخ توافقی/), { target: { value: "دلیل محفوظ" } });
  const edit = screen.getByRole("button", { name: /^ویرایش قیمت / });
  fireEvent.click(edit);
  expect(edit.getAttribute("aria-pressed")).toBe("false");
  expect(edit.title).toBe("ویرایش قیمت");
  expect(screen.queryByRole("textbox", { name: "مبلغ توافقی" })).toBeNull();
  fireEvent.click(edit);
  expect((screen.getAllByRole("textbox", { name: "مبلغ توافقی" })[1] as HTMLInputElement).value).toBe("۲۵۰");
  expect((screen.getByLabelText(/توضیح نرخ توافقی/) as HTMLTextAreaElement).value).toBe("دلیل محفوظ");
  fireEvent.click(screen.getByRole("button", { name: /بازگردانی قیمت.*واحد ۲/ }));
  expect((screen.getAllByRole("textbox", { name: "مبلغ توافقی" })[1] as HTMLInputElement).value).toBe("۲۰۰");
  expect(screen.queryByLabelText(/توضیح نرخ توافقی/)).toBeNull();
});

it("keeps wizard open on Escape and backdrop, with explicit Cancel and close controls", async () => {
  await openStay();
  const dialog = screen.getByRole("dialog", { name: "افزودن رزرو" });
  for (const label of within(dialog).getAllByText(/اقامتگاه|بازه اقامت/).filter(node => node.tagName === "LABEL")) {
    if (label.querySelector(".text-destructive")) expect(label.firstElementChild?.textContent).toBe("*");
  }
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "بستن دیالوگ" }));
  expect(screen.getByRole("dialog", { name: "افزودن رزرو" })).toBe(dialog);
  fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  await screen.findByRole("dialog");
  fireEvent.click(screen.getByRole("button", { name: /^بستن$/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("preserves shared dialog dismissal defaults", async () => {
  const change = vi.fn();
  render(<KoochDialog open onOpenChange={change} title="دیالوگ معمولی">محتوا</KoochDialog>);
  await screen.findByRole("dialog", { name: "دیالوگ معمولی" });
  fireEvent.keyDown(document, { key: "Escape" });
  expect(change).toHaveBeenCalledWith(false);
  change.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "بستن دیالوگ" }));
  expect(change).toHaveBeenCalledWith(false);
});

it("keeps one immutable reference price per unit and omits money from occupancy details", async () => {
  await openStay(vi.fn(), 10, undefined, () => true, false, true);
  await selectRooms(); await openReview();
  enableNegotiatedUnit(0);
  const prices = screen.getAllByRole("group", { name: /^قیمت واحد / });
  const unit = prices[0];
  const reference = unit.querySelector("dd")!;
  expect(reference.classList.contains("font-medium")).toBe(true);
  expect(reference.previousElementSibling?.classList.contains("text-muted-foreground")).toBe(true);
  const reset = within(unit).getByRole("button", { name: /بازگردانی قیمت/ }) as HTMLButtonElement;
  expect(reset.getAttribute("type")).toBe("button");
  expect(reset.querySelector("span[style]")).toBeTruthy();
  expect(reset.closest(".absolute")?.classList.contains("right-1")).toBe(true);
  expect(reset.disabled).toBe(true);
  expect(within(unit).getAllByText("قیمت محاسبه‌شده")).toHaveLength(1);
  expect(reference.textContent).toBe("۲۰۰ تومان");
  expect(unit.classList.contains("items-start")).toBe(true);
  expect(unit.classList.contains("sm:grid-cols-2")).toBe(true);
  expect(reference.closest("dl")?.parentElement?.contains(reset)).toBe(false);
  fireEvent.change(within(unit).getByRole("textbox", { name: "مبلغ توافقی" }), { target: { value: "250" } });
  expect(reset.disabled).toBe(false);
  fireEvent.mouseEnter(reset.parentElement!);
  expect(screen.getByRole("tooltip").textContent).toBe("بازگردانی قیمت");
  fireEvent.keyDown(reset, { key: "Escape" });
  const explanation = within(unit).getByRole("textbox", { name: "توضیح نرخ توافقی" });
  expect(explanation.getAttribute("rows")).toBe("2");
  expect(explanation.classList.contains("!min-h-16")).toBe(true);
  expect(explanation.parentElement?.classList.contains("sm:col-span-2")).toBe(true);
  expect(reference.textContent).toBe("۲۰۰ تومان");
  expect(screen.getByText("نرخ توافقی")).toBeTruthy();
  const row = unit.closest("li")!;
  expect(row.querySelector("strong")?.textContent).toBe("۶۵۰ تومان");
  for (const occupancy of reviewRoomUnits()) expect(occupancy.textContent).not.toContain("تومان");
  const second = within(prices[1]).getByRole("textbox", { name: "مبلغ توافقی" });
  fireEvent.change(second, { target: { value: "150" } });
  fireEvent.click(reset);
  expect((within(unit).getByRole("textbox", { name: "مبلغ توافقی" }) as HTMLInputElement).value).toBe("۲۰۰");
  expect((second as HTMLInputElement).value).toBe("۱۵۰");
  expect(reset.disabled).toBe(true);
  fireEvent.change(within(unit).getByRole("textbox", { name: "مبلغ توافقی" }), { target: { value: "200.00" } });
  expect(reset.disabled).toBe(true);
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

it("keeps negotiated amounts, reasons and confirmation independent for identical room types", async () => {
  await openStay(vi.fn(), 10, undefined, () => true, false, true);
  await selectRooms(); await openReview();
  for (const [index, amount] of [[0, "150"], [1, "250"]] as const) {
    enableNegotiatedUnit(index);
    const unit = screen.getAllByRole("group", { name: /^قیمت واحد / })[index];
    fireEvent.change(within(unit).getByLabelText("مبلغ توافقی"), { target: { value: amount } });
    fireEvent.change(within(unit).getByLabelText(/توضیح نرخ توافقی/), { target: { value: `توافق واحد ${index + 1}` } });
  }
  expect(screen.queryByRole("button", { name: /تأیید نرخ توافقی/ })).toBeNull();
  const editor = screen.getByRole("button", { name: /^ویرایش قیمت / });
  fireEvent.click(editor); fireEvent.click(editor);
  expect((screen.getAllByLabelText(/توضیح نرخ توافقی/)[0] as HTMLTextAreaElement).value).toBe("توافق واحد 1");
  const submit = screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(true));
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload.negotiatedPrices.map((price: { unitIndex: number; finalAmount: number; reason: string; confirmed: boolean }) =>
    [price.unitIndex, price.finalAmount, price.reason, price.confirmed])).toEqual([
    [0, 150, "توافق واحد 1", true], [1, 250, "توافق واحد 2", true],
  ]);
  expect(payload.reviewedRoomAmounts).toEqual([200, 200, 200]);
});

it("opens a single-unit price directly without occupancy details or new preview requests", async () => {
  await openStay(vi.fn(), 10, undefined, () => true, false, true);
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  fireEvent.click(within(available).getByRole("button", { name: "اتاق ۳۰" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  const count = () => mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview").length;
  const before = count();
  fireEvent.click(screen.getByRole("button", { name: /^ویرایش قیمت / }));
  expect(screen.getAllByRole("textbox", { name: "مبلغ توافقی" })).toHaveLength(1);
  const amount = screen.getByRole("textbox", { name: "مبلغ توافقی" });
  expect((amount as HTMLInputElement).value).toBe("۲۰۰");
  fireEvent.change(amount, { target: { value: "150" } });
  const reason = screen.getByLabelText(/توضیح نرخ توافقی/);
  reason.focus();
  for (const value of ["ت", "توافق", "توافق با مهمان"]) fireEvent.change(reason, { target: { value } });
  expect(document.activeElement).toBe(reason);
  expect(screen.getByLabelText(/توضیح نرخ توافقی/)).toBe(reason);
  expect(count()).toBe(before);
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(false);
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

async function openSharedExceptionReview() {
  let changed = false;
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.includes("available-rooms")) return { options: [
      { roomTypeId: 20, name: "دبل", inventoryMode: "NamedRooms", availableCount: 1, bookingMode: "Instant",
        rooms: [{ id: 30, roomTypeId: 20, name: "اتاق 30", capacity: 2, bookingMode: "Instant", allowExtraGuest: false, maxExtraGuests: 0 }] },
      { roomTypeId: 21, name: "سوئیت", inventoryMode: "TypeBasedInventory", availableCount: 2,
        bookingMode: "Instant", rooms: [], baseCapacity: 2, maxExtraGuests: 0 },
    ], excluded: [] };
    if (path !== "/admin/reservations/price-preview") return original(path, init);
    const body = JSON.parse(String(init?.body));
    const groups = body.occupancyGroups ?? [];
    const valid = groups.length === 2;
    const allocations = (changed ? [2, 3, 3] : [3, 3, 2]).map((adults, index) => {
      const roomTypeId = index === 0 ? 20 : 21;
      const group = groups.find((item: { roomTypeId: number }) => item.roomTypeId === roomTypeId);
      return { selectedRoomIndex: index, roomTypeId, adults, childAges: [], approveOverride: adults === 3,
        reason: adults === 3 ? group?.reason : null, ownerGuestSafetyConfirmed: adults === 3 && Boolean(group?.ownerGuestSafetyConfirmed) };
    });
    return { nightsCount: 2, roomCount: 3, baseAmount: 600, extraGuestAmount: 200, exceptionalGuestAmount: 200,
      childAmount: 0, discountAmount: 0, finalAmount: 800, currency: "IRR",
      occupancyReviewHash: body.evaluateOccupancyOnly ? undefined : changed ? "changed-review" : "original-review",
      roomPrices: valid ? allocations.map(unit => ({ adults: unit.adults, children: 0,
        finalAmount: unit.adults === 3 ? 300 : 200, exceptionalGuestAmount: unit.adults === 3 ? 100 : null, currency: "IRR" })) : undefined,
      occupancyEvaluation: { status: valid ? "Exceptional" : "Invalid", canOverrideOccupancy: true, overrideContributingRoomTypeIds: [20, 21],
        allocations: valid ? allocations : [], errors: valid ? [] : ["CapacityExceeded"],
        units: valid ? allocations.map(unit => ({ selectedRoomIndex: unit.selectedRoomIndex, roomTypeId: unit.roomTypeId,
          status: unit.approveOverride ? "Exceptional" : "Normal", additionalAdultEquivalentGuests: unit.approveOverride ? 1 : 0,
          maxAdults: 2, maxChildren: 0, allowExtraGuest: false, maxExtraGuests: 0, adultCapacity: 2,
          childCapacity: 0, freeChildren: 0, childRateChildren: 0, adultEquivalentChildren: 0 })) : [] } };
  });
  await openStay(); openGuestCounts();
  for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  fireEvent.click(within(available).getByRole("button", { name: /انتخاب همه/ }));
  for (let i = 0; i < 2; i++) fireEvent.click(within(available).getByRole("button", { name: "افزایش تعداد سوئیت" }));
  const choices = await screen.findAllByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ });
  expect(choices).toHaveLength(2);
  for (const choice of choices) fireEvent.click(choice);
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  return () => { changed = true; };
}

async function confirmSharedException() {
  fireEvent.change(screen.getByLabelText(/دلیل استثنای ظرفیت سفارش/), { target: { value: "هماهنگی مشترک" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /هماهنگی مالک و مهمان برای تخصیص استثنایی سفارش/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /قانونی و ایمن بودن اقامت در واحدهای استثنایی/ }));
  await waitFor(() => expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(false));
}

it("keeps prices and textarea identity stable through repeated exception reason typing without preview requests", async () => {
  await openSharedExceptionReview();
  const review = screen.getByRole("region", { name: "خلاصه سفارش دستی" });
  const reason = screen.getByLabelText(/دلیل استثنای ظرفیت سفارش/) as HTMLTextAreaElement;
  const body = reason.closest("[data-slot='dialog-body']") as HTMLElement;
  const previews = () => mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview").length;
  const before = previews();
  const submit = screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  expect(within(review).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۸۰۰ تومان");
  act(() => reason.focus());
  body.scrollTop = 180;
  for (const text of ["ه", "هم", "هماهنگی", "هماهنگی با مالک", "هماهنگی با مالک و مهمان"]) {
    fireEvent.change(reason, { target: { value: text } });
    reason.setSelectionRange(text.length, text.length);
    expect(screen.getByLabelText(/دلیل استثنای ظرفیت سفارش/)).toBe(reason);
    expect(document.activeElement).toBe(reason);
    expect(reason.selectionStart).toBe(text.length);
    expect(body.scrollTop).toBe(180);
    expect(within(review).queryByText("قیمت آماده نیست")).toBeNull();
    expect(within(review).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۸۰۰ تومان");
    expect(submit.disabled).toBe(true);
  }
  fireEvent.click(screen.getByRole("checkbox", { name: /هماهنگی مالک و مهمان برای تخصیص استثنایی سفارش/ }));
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /قانونی و ایمن بودن اقامت در واحدهای استثنایی/ }));
  expect(submit.disabled).toBe(false);
  fireEvent.change(reason, { target: { value: "" } });
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  fireEvent.submit(document.getElementById("manual-reservation-form")!);
  await act(async () => { await Promise.resolve(); });
  expect(previews()).toBe(before);
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
  expect(within(review).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۸۰۰ تومان");
});

it.each(["price", "currency", "allocation"])("requires renewed review instead of creating with stale exceptional %s", async changed => {
  await openSharedExceptionReview();
  await confirmSharedException();
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    const response = await original(path, init);
    if (path !== "/admin/reservations/price-preview" || JSON.parse(String(init?.body)).evaluateOccupancyOnly) return response;
    if (changed === "price") return { ...response, finalAmount: response.finalAmount + 10 };
    if (changed === "currency") return { ...response, currency: "USD" };
    return { ...response, occupancyEvaluation: { ...response.occupancyEvaluation,
      allocations: response.occupancyEvaluation.allocations.map((unit: { adults: number }, index: number) => ({ ...unit, adults: unit.adults + (index === 0 ? 1 : -1) })) } };
  });
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  expect(await screen.findByText(/قیمت، ارز یا تخصیص مهمانان تغییر کرده است/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "بررسی نهایی" })).toBeTruthy();
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

it("uses one order exception reason and confirmations only for actual exceptional units, without double counting", async () => {
  await openSharedExceptionReview();
  for (const name of [/هماهنگی مالک و مهمان برای/, /قانونی و ایمن بودن/]) {
    const label = screen.getByRole("checkbox", { name }).closest("label");
    expect(label?.querySelector(".text-destructive")?.textContent).toBe("*");
  }
  expect(screen.getByLabelText(/دلیل استثنای/).classList.contains("!min-h-16")).toBe(true);
  expect(screen.getAllByLabelText(/دلیل استثنای/)).toHaveLength(1);
  expect(screen.getAllByRole("checkbox", { name: /هماهنگی مالک و مهمان برای/ })).toHaveLength(1);
  expect(screen.getAllByRole("checkbox", { name: /قانونی و ایمن بودن/ })).toHaveLength(1);
  const review = screen.getByRole("region", { name: "خلاصه سفارش دستی" });
  expect(within(review).getByText(/سهم استثنای ظرفیت از هزینه نفر اضافه/).textContent).toContain("۲۰۰ تومان");
  expect(within(review).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۸۰۰ تومان");
  expect(within(review).getAllByRole("listitem")).toHaveLength(2);
  await confirmSharedException();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(true));
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload.unitGuestAllocations.map((unit: { approveOverride: boolean; reason: string | null; ownerGuestSafetyConfirmed: boolean }) =>
    [unit.approveOverride, unit.reason, unit.ownerGuestSafetyConfirmed])).toEqual([
    [true, "هماهنگی مشترک", true], [true, "هماهنگی مشترک", true], [false, null, false],
  ]);
  expect(payload.reviewedRoomAmounts).toEqual([300, 300, 200]);
  expect(payload.occupancyReviewHash).toBe("original-review");
});

it("invalidates order safety confirmations when the server exceptional allocation changes", async () => {
  const changeAllocation = await openSharedExceptionReview();
  await confirmSharedException();
  changeAllocation();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  expect((screen.getByLabelText(/دلیل استثنای ظرفیت سفارش/) as HTMLTextAreaElement).value).toBe("هماهنگی مشترک");
  expect((screen.getByRole("checkbox", { name: /هماهنگی مالک و مهمان برای تخصیص استثنایی سفارش/ }) as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("checkbox", { name: /قانونی و ایمن بودن اقامت در واحدهای استثنایی/ }) as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

it.each([false, true])("blocks step one with fewer actual adults than rooms, including explicit allocation=%s", async explicit => {
  await openStay();
  if (explicit) {
    await selectRooms();
    fireEvent.click(screen.getByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ }));
    fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  }
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش بزرگسال" }));
  const message = "تعداد بزرگسالان نباید کمتر از تعداد اتاق‌ها باشد.";
  expect(screen.getByText(message).getAttribute("role")).toBe("alert");
  const trigger = screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ });
  expect(trigger.getAttribute("aria-invalid")).toBe("true");
  expect(trigger.getAttribute("aria-describedby")).toBe(screen.getByText(message).id);
  const next = screen.getByRole("button", { name: "انتخاب اتاق‌ها" });
  expect((next as HTMLButtonElement).disabled).toBe(true);
  const requests = mocks.api.mock.calls.filter(([path]) => path.startsWith("/admin/reservations/available-rooms")).length;
  fireEvent.click(next);
  expect(mocks.api.mock.calls.filter(([path]) => path.startsWith("/admin/reservations/available-rooms")).length).toBe(requests);
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  expect(screen.queryByText(message)).toBeNull();
  expect(trigger.getAttribute("aria-invalid")).not.toBe("true");
  expect((next as HTMLButtonElement).disabled).toBe(false);
});

it("clears the adult-room validation when the requested room count is reduced", async () => {
  await openStay();
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش بزرگسال" }));
  expect(screen.getByText("تعداد بزرگسالان نباید کمتر از تعداد اتاق‌ها باشد.")).toBeTruthy();
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  expect(screen.queryByText("تعداد بزرگسالان نباید کمتر از تعداد اتاق‌ها باشد.")).toBeNull();
  expect((screen.getByRole("button", { name: "انتخاب اتاق‌ها" }) as HTMLButtonElement).disabled).toBe(false);
});

it.each(["NamedRooms", "TypeBasedInventory"])("automatically allocates a selected %s group and requires review consent", async inventoryMode => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (path.includes("available-rooms") && inventoryMode === "TypeBasedInventory") return { options: [{
      roomTypeId: 20, name: "دبل", inventoryMode, availableCount: 3, bookingMode: "Instant",
      rooms: [], baseCapacity: 2, maxExtraGuests: 0 }], excluded: [] };
    if (path.includes("available-rooms")) {
      const available = await original(path, init);
      return { ...available, options: available.options.map((option: { rooms: unknown[] }) => ({ ...option,
        availableCount: 2, rooms: option.rooms.slice(0, 2) })) };
    }
    if (path !== "/admin/reservations/price-preview") return original(path, init);
    const selected = body.occupancyGroups?.[0];
    const valid = Boolean(selected);
    const allocations = [3, 2].map((adults, index) => ({ selectedRoomIndex: index, roomTypeId: 20, adults,
      childAges: [], approveOverride: index === 0, reason: index === 0 ? selected?.reason : null,
      ownerGuestSafetyConfirmed: index === 0 && Boolean(selected?.ownerGuestSafetyConfirmed) }));
    return { nightsCount: 2, roomCount: 2, baseAmount: 400, extraGuestAmount: 100, exceptionalGuestAmount: 100,
      childAmount: 0, discountAmount: 0, finalAmount: 500, currency: "IRR",
      roomPrices: valid ? [300, 200].map((finalAmount, index) => ({ adults: allocations[index].adults, children: 0,
        finalAmount, currency: "IRR", exceptionalGuestAmount: index === 0 ? 100 : undefined })) : undefined,
      occupancyReviewHash: body.evaluateOccupancyOnly ? undefined : "server-group-review",
      occupancyEvaluation: { status: valid ? "Exceptional" : "Invalid", canOverrideOccupancy: true, overrideContributingRoomTypeIds: [20],
        allocations: valid ? allocations : [], errors: valid ? [] : ["CapacityExceeded"],
        units: valid ? allocations.map((unit, index) => ({ selectedRoomIndex: index, roomTypeId: 20,
          status: index === 0 ? "Exceptional" : "Normal", additionalAdultEquivalentGuests: index === 0 ? 1 : 0,
          maxAdults: 2, maxChildren: 0, allowExtraGuest: false, maxExtraGuests: 0,
          adultCapacity: 2, childCapacity: 0, freeChildren: 0, childRateChildren: 0, adultEquivalentChildren: 0 })) : [] } };
  });
  const receive = inventoryMode === "TypeBasedInventory";
  await openStay(vi.fn(), 10, undefined, () => true, receive);
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  openGuestCounts();
  for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  if (inventoryMode === "NamedRooms") fireEvent.click(within(available).getByRole("button", { name: /انتخاب همه/ }));
  else for (let i = 0; i < 2; i++) fireEvent.click(within(available).getByRole("button", { name: "افزایش تعداد دبل" }));
  const choice = await screen.findByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ });
  expect(screen.getAllByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ })).toHaveLength(1);
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /تخصیص مهمانان به تفکیک/ })).toBeNull();
  fireEvent.click(choice);
  const warning = await screen.findByText(/۱ مهمان استثنایی؛ هزینه:/);
  expect(warning.textContent).toContain("۱۰۰ تومان");
  expect(warning.closest(".border-warning")).toBeTruthy();
  if (inventoryMode === "TypeBasedInventory") {
    const quotes = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview").length;
    fireEvent.change(screen.getByPlaceholderText("جستجوی نوع اتاق..."), { target: { value: "نام دیگر" } });
    expect((choice as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("جستجوی نوع اتاق..."), { target: { value: "" } });
    expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview")).toHaveLength(quotes);
  }
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(choice);
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true));
  fireEvent.click(choice);
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  expect(screen.getByText(/واحد ۱: ۳ بزرگسال، ۰ کودک/)).toBeTruthy();
  expect(screen.getByText(/واحد ۲: ۲ بزرگسال، ۰ کودک/)).toBeTruthy();
  const submit = screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" });
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/دلیل استثنای/), { target: { value: "هماهنگی انجام شد" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /هماهنگی مالک و مهمان برای/ }));
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /قانونی و ایمن بودن اقامت در/ }));
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  if (receive) {
    fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
    fireEvent.click(screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  } else fireEvent.click(submit);
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(true));
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload.occupancyReviewHash).toBe("server-group-review");
  expect(payload.unitGuestAllocations.map((unit: { adults: number }) => unit.adults)).toEqual([3, 2]);
  expect(payload.unitGuestAllocations[0]).toMatchObject({ approveOverride: true, reason: "هماهنگی انجام شد",
    ownerGuestSafetyConfirmed: true });
  expect(payload.unitGuestAllocations[1].approveOverride).toBe(false);
  expect(payload.adults).toBe(5);
  if (receive) expect(payload.receivedPayment.confirmedAmount).toBe(500);
});

it("keeps denied invalid allocations unavailable and ignores stale evaluations after guest changes", async () => {
  const original = mocks.api.getMockImplementation()!;
  let resolveQuote!: (value: unknown) => void;
  mocks.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/admin/reservations/price-preview") return new Promise(resolve => { resolveQuote = resolve; });
    return original(path, init);
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const available = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  fireEvent.click(within(available).getByRole("button", { name: /انتخاب همه/ }));
  await waitFor(() => expect(resolveQuote).toBeTypeOf("function"));
  const stale = resolveQuote;
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  openGuestCounts(); fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  expect(screen.queryByText(/ترکیب انتخاب‌شده با ظرفیت/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await waitFor(() => expect(resolveQuote).not.toBe(stale));
  await act(async () => resolveQuote({ occupancyEvaluation: { status: "Invalid", canOverrideOccupancy: false,
    allocations: [], units: [], errors: ["CapacityExceeded"] } }));
  expect(await screen.findByText(/ترکیب انتخاب‌شده با ظرفیت مهمانان سازگار نیست/)).toBeTruthy();
  await act(async () => stale({ occupancyEvaluation: { status: "Normal", canOverrideOccupancy: true,
    allocations: [], units: [] } }));
  expect(screen.queryByRole("checkbox", { name: /اختصاص نفر اضافه بر ظرفیت اتاق/ })).toBeNull();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
});

it("preserves server-allocated child ages and normal multi-room selections when returning from review", async () => {
  await openStay(); openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "8" } });
  await selectRooms(); await openReview();
  expect(screen.getByText(/واحد ۲: ۱ بزرگسال، ۱ کودک/).textContent).toContain("سن: ۸");
  expect(screen.queryByLabelText(/دلیل استثنای/)).toBeNull();
  expect(screen.queryByRole("combobox", { name: /اتاق کودک/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  expect(screen.getByText(/واحد ۲: ۱ بزرگسال، ۱ کودک/).textContent).toContain("سن: ۸");
  const calls = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview");
  expect(JSON.parse(calls.at(-1)![1].body).childAges).toEqual([8]);
  expect(JSON.parse(calls.at(-1)![1].body).occupancyGroups).toEqual([]);
});

it.each([false, true])("negotiated pricing requires explanation and confirms only at final submission; immediate receipt: %s", async receive => {
  await openStay(vi.fn(), 10, undefined, () => true, receive, true);
  await selectRooms(); await openReview();
  expect(screen.queryByRole("textbox", { name: "مبلغ توافقی" })).toBeNull();
  enableNegotiatedUnit(0);
  const amount = screen.getAllByLabelText("مبلغ توافقی")[0];
  fireEvent.change(amount, { target: { value: "۱۵۰" } });
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /تأیید نرخ توافقی/ })).toBeNull();
  fireEvent.change(screen.getByLabelText(/توضیح نرخ توافقی/), { target: { value: "توافق با مهمان" } });
  expect(screen.getByText("با ثبت نهایی، مبلغ و توضیح نرخ‌های توافقی را تأیید می‌کنید.")).toBeTruthy();
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
  if (receive) fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  fireEvent.click(screen.getByRole("button", { name: receive ? "ثبت دریافت کامل و تأیید رزرو" : "ثبت رزرو بدون دریافت وجه" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([path, init]) => path === "/admin/reservations" && init?.method === "POST")).toBe(true));
  const payload = JSON.parse(mocks.api.mock.calls.find(([path, init]) => path === "/admin/reservations" && init?.method === "POST")![1].body);
  expect(payload.negotiatedPrices).toEqual([{ unitIndex: 0, roomTypeId: 20, roomId: 30, originalAmount: 200,
    finalAmount: 150, currency: "IRR", reason: "توافق با مهمان", confirmed: true }]);
  expect(payload.reviewedRoomAmounts).toEqual([200, 200, 200]);
  if (receive) expect(payload.receivedPayment.confirmedAmount).toBe(550);
  else { expect(payload.receivedPayment).toBeUndefined(); expect(payload.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/); }
});

it("negotiated pricing rejects zero and keeps final submission blocked without a valid explanation", async () => {
  await openStay(vi.fn(), 10, undefined, () => true, false, true);
  await selectRooms(); await openReview();
  enableNegotiatedUnit(0);
  const amount = screen.getAllByLabelText("مبلغ توافقی")[0];
  fireEvent.change(amount, { target: { value: "0" } });
  expect(screen.getByText("مبلغ باید مثبت و حداکثر دارای دو رقم اعشار باشد.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(amount, { target: { value: "150" } });
  fireEvent.change(screen.getByLabelText(/توضیح نرخ توافقی/), { target: { value: "دلیل" } });
  fireEvent.change(amount, { target: { value: "160" } });
  expect(screen.queryByText("نرخ توافقی تأیید شد.")).toBeNull();
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.change(screen.getByLabelText(/توضیح نرخ توافقی/), { target: { value: "   " } });
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(amount, { target: { value: "" } });
  expect((screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLButtonElement).disabled).toBe(false);
});

it("defaults to no cancellation policy and submits only a reviewed property-scoped selection", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.startsWith("/admin/reservations/cancellation-policies?")
    ? Promise.resolve([{ id: 7, reviewHash: "reviewed-terms", policy: {
      name: "شرایط توافق‌شده", description: "متن زمان ثبت", freeCancellationDays: 0, penaltyPercentage: null,
    } }]) : original(path, ...args));
  await openStay();
  await selectRooms();
  await openReview();
  const select = await screen.findByRole("combobox", { name: "شرایط لغو" }) as HTMLSelectElement;
  await screen.findByRole("option", { name: "شرایط توافق‌شده" });
  expect(select.value).toBe("");
  expect(screen.getByText("برای این رزرو شرایط لغو اختصاصی تعیین نشده است.")).toBeTruthy();
  fireEvent.change(select, { target: { value: "7" } });
  expect(screen.getByText("متن زمان ثبت")).toBeTruthy();
  expect(screen.getByText(/مهلت ثبت‌شدهٔ لغو رایگان: ۰ روز/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const create = mocks.api.mock.calls.find(([path, options]) => path === "/admin/reservations" && options?.method === "POST")!;
  expect(JSON.parse(create[1].body)).toMatchObject({ cancellationPolicyId: 7, cancellationPolicyReviewHash: "reviewed-terms" });
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations/cancellation-policies?propertyId=10")).toBe(true);
});

async function selectType(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `افزایش تعداد ${name}` }));
}

it("shows one prerequisite hint without field errors and clears it when step one is complete", async () => {
  render(<ManualReservationDialog context="admin" onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  const next = await screen.findByRole("button", { name: "انتخاب اتاق‌ها" }) as HTMLButtonElement;
  const hint = () => document.getElementById(next.getAttribute("aria-describedby") ?? "");
  expect(next.disabled).toBe(true);
  expect(hint()?.textContent).toBe("اقامتگاه را انتخاب کنید.");
  expect(document.querySelector("[aria-invalid=true]")).toBeNull();
  const property = await screen.findByRole("button", { name: /^اقامتگاه/ });
  expect(property.closest("[class*='md:col-span-2']")).not.toBeNull();
  fireEvent.click(property);
  fireEvent.click(await screen.findByRole("button", { name: "اقامتگاه آزمون" }));
  expect(hint()?.textContent).toBe("مهمان را انتخاب کنید.");
  const guest = screen.getByRole("button", { name: "انتخاب مهمان" });
  expect(guest.closest("[class*=guestRow]")?.contains(screen.getByRole("button", { name: "افزودن مهمان" }))).toBe(true);
  fireEvent.click(guest);
  fireEvent.change(await screen.findByPlaceholderText("نام، موبایل یا ایمیل"), { target: { value: "آزمون" } });
  fireEvent.click(await screen.findByRole("button", { name: /مهمان آزمون/ }));
  expect(hint()?.textContent).toBe("تاریخ ورود و خروج را انتخاب کنید.");
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ آزمون" }));
  expect(next.disabled).toBe(false);
  expect(next.getAttribute("aria-describedby")).toBeNull();
  expect(document.getElementById("manual-stay-hint")).toBeNull();
  expect((screen.getByLabelText("نوع مهمان") as HTMLSelectElement).className).toContain("h-[52px]");
  expect(screen.queryByText(/سن واقعی هر کودک لازم است/)).toBeNull();
  expect(mocks.api.mock.calls.some(([path]) => path.includes("available-rooms"))).toBe(false);
});

it("keeps child-age validation active when the floating picker closes", async () => {
  await openStay();
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  expect(screen.getByText(/سن واقعی هر کودک لازم است/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ }));
  const next = screen.getByRole("button", { name: "انتخاب اتاق‌ها" }) as HTMLButtonElement;
  expect(next.disabled).toBe(true);
  expect(document.getElementById(next.getAttribute("aria-describedby")!)?.textContent)
    .toBe("سن هر کودک را در انتخابگر مهمانان وارد کنید.");
  expect(screen.queryByRole("button", { name: "افزایش کودک" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "سن کودک ۱" })).toBeNull();
  openGuestCounts();
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "0" } });
  expect(next.disabled).toBe(false);
  expect(document.getElementById("manual-stay-hint")).toBeNull();
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations")).toBe(false);
});

it("allocates the requested total across named and TypeBased rooms with one authoritative mixed preview", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path.includes("available-rooms")) return { options: [{ ...result.options[0], rooms: result.options[0].rooms.slice(0, 1) },
      { roomTypeId: 21, name: "سوئیت", inventoryMode: "TypeBasedInventory", availableCount: 2, bookingMode: "OnRequest", rooms: [] }], excluded: [] };
    if (path.includes("effective-rules")) return { ...result, roomTypeId: Number(new URL(path, "http://test").searchParams.get("roomTypeId")) };
    if (path === "/admin/reservations/price-preview") return { ...result, finalAmount: 1000,
      roomPrices: [200, 400, 400].map(finalAmount => ({ adults: 1, children: 0, finalAmount, currency: "IRR" })) };
    return result;
  });
  await openStay(vi.fn(), 10, undefined, undefined, true);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByRole("region", { name: "اتاق‌های موجود" });
  fireEvent.click(await screen.findByRole("button", { name: /انتخاب همه/ }));
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  await selectType("سوئیت");
  fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد سوئیت" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  const preview = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview").at(-1)!;
  expect(JSON.parse(preview[1].body)).toMatchObject({ roomCount: 3, roomIds: [30], roomTypeSelections: [{ roomTypeId: 21, quantity: 2 }] });
  await openReview();
  expect(reviewRoomUnits()).toHaveLength(3);
  expect(screen.queryByLabelText("ثبت دریافت کامل و تأیید رزرو")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload).toMatchObject({ roomCount: 3, roomIds: [30], roomTypeSelections: [{ roomTypeId: 21, quantity: 2 }] });
  expect(payload.status).toBeUndefined(); // Existing server derives each room's manual initial status.
  expect(payload.receivedPayment).toBeUndefined();
});

it("changing the requested room total clears stale allocations and requires a matching new selection", async () => {
  await openStay(); await selectRooms();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
  expect(screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ }).textContent).toContain("۲ اتاق");
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByText(/۰ از ۲ اتاق انتخاب شده/);
  expect(screen.getByRole("heading", { name: "خلاصه قیمت" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
});

it("keeps numeric amounts and internal codes unchanged while using the configured display title across preview and settlement", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path === "/admin/manual-payments/orders/15") return { sessionCode: "O-123456", currency: "IRR",
      totalAmount: 5_000_000, remainingAmount: 5_000_000, canSettle: true, unavailableReason: null };
    if (path === "/admin/manual-payments/orders/15/settle") return {};
    const result = await original(path, ...args);
    if (path === "/admin/reservations/price-preview") return { ...result, baseAmount: 5_000_000, finalAmount: 5_000_000,
      roomPrices: result.roomPrices.map((price: object, index: number) => ({ ...price, finalAmount: [2_000_000, 2_000_000, 1_000_000][index] })) };
    if (path === "/admin/reservations") return { ...result, totalAmount: 5_000_000,
      reservations: result.reservations.map((reservation: object, index: number) => ({ ...reservation, finalAmount: [2_000_000, 2_000_000, 1_000_000][index] })) };
    return result;
  });
  await openStay(); await selectRooms();
  expect(screen.getByText("مبلغ کل").parentElement?.textContent).toContain("۵٬۰۰۰٬۰۰۰ تومان");
  expect(screen.getByText("قیمت پایه").parentElement?.textContent).toContain("۵٬۰۰۰٬۰۰۰ تومان");
  expect(screen.queryByText(/IRR/)).toBeNull();
  await openReview();
  expect(within(screen.getByRole("region", { name: "خلاصه سفارش دستی" })).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۵٬۰۰۰٬۰۰۰ تومان");
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  expect(within(result).getByText(/مبلغ کل سفارش/).parentElement?.textContent).toContain("۵٬۰۰۰٬۰۰۰ تومان");
  fireEvent.click(within(result).getByText("بستن"));
  render(<ManualOrderSettlement bookingSessionId={15} onSettled={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "ثبت تسویهٔ کل سفارش" }));
  expect((await screen.findByLabelText("مبلغ دریافت کل سفارش")).textContent).toContain("۵٬۰۰۰٬۰۰۰ تومان");
  fireEvent.click(await screen.findByRole("button", { name: "تأیید دریافت کل مانده و ثبت تسویه" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path.endsWith("/15/settle"))).toBe(true));
  const receipt = mocks.api.mock.calls.find(([path]) => path.endsWith("/15/settle"))!;
  expect(JSON.parse(receipt[1].body)).toMatchObject({ confirmedAmount: 5_000_000, currency: "IRR" });
});

it("reviews localized dates with click-only mode information instead of a read-only status card", async () => {
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  const review = screen.getByRole("region", { name: "خلاصه سفارش دستی" });
  for (const [label, iso, localized] of [["ورود", "2035-02-01", "۱۲ بهمن ۱۴۱۳"], ["خروج", "2035-02-03", "۱۴ بهمن ۱۴۱۳"]]) {
    const date = within(review).getByText(label).parentElement!.querySelector("time")!;
    expect(date.getAttribute("dateTime")).toBe(iso);
    expect(date.textContent).toBe(localized);
  }
  expect(screen.queryByText("وضعیت پس از ثبت")).toBeNull();
  expect(screen.queryByText("در انتظار")).toBeNull();
  expect(screen.queryByRole("button", { name: "در انتظار" })).toBeNull();
  expect(screen.queryByRole("group", { name: "انتخاب وضعیت رزرو" })).toBeNull();
  expect(screen.queryByText(/آماده‌سازی برای پرداخت، اقدام جداگانه‌ای است/)).toBeNull();
  const info = screen.getByRole("button", { name: "توضیح نحوه ثبت رزرو" });
  fireEvent.focus(info);
  expect(info.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(info);
  expect(screen.getByText(/آماده‌سازی برای پرداخت، اقدام جداگانه‌ای است/)).toBeTruthy();
  const infoPanel = screen.getByRole("note");
  expect(infoPanel.getAttribute("popover")).toBe("manual");
  expect(screen.getByRole("dialog", { name: "افزودن رزرو" }).contains(infoPanel)).toBe(true);
  fireEvent.keyDown(screen.getByRole("radio", { name: "ثبت رزرو بدون دریافت وجه" }), { key: "Escape" });
  expect(screen.queryByRole("note")).toBeNull();
  expect(document.activeElement).toBe(info);
  expect(screen.getByRole("dialog", { name: "افزودن رزرو" })).toBeTruthy();
  fireEvent.click(info, { detail: 0 }); // Native keyboard activation produces a zero-detail click.
  expect(screen.getByRole("note")).toBeTruthy();
  expect(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" })).toBeTruthy();
  expect(within(review).getByText("مبلغ کل سفارش").parentElement!.textContent).toContain("۶۰۰ تومان");
  fireEvent.change(screen.getByLabelText("یادداشت داخلی"), { target: { value: "یادداشت محفوظ" } });
  fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  expect(screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "ثبت رزرو بدون دریافت وجه" })).toBeNull();
  expect(screen.getByText(/وجه کاملِ از قبل دریافت‌شده/)).toBeTruthy();
  fireEvent.click(info);
  expect(screen.queryByText(/وجه کاملِ از قبل دریافت‌شده/)).toBeNull();
  expect((screen.getByLabelText("یادداشت داخلی") as HTMLTextAreaElement).rows).toBe(2);
  fireEvent.click(screen.getByRole("radio", { name: "ثبت رزرو بدون دریافت وجه" }));
  expect(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" })).toBeTruthy();
  expect((screen.getByLabelText("یادداشت داخلی") as HTMLTextAreaElement).value).toBe("یادداشت محفوظ");
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
});

it("defaults to unchanged unpaid creation even for an authorized receipt actor", async () => {
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  expect((screen.getByRole("radio", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }) as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByLabelText("روش دریافت وجه")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload.status).toBe("Pending");
  expect(payload.receivedPayment).toBeUndefined();
  expect(payload.reviewedRoomAmounts).toBeUndefined();
  expect(payload.unitGuestAllocations).toBeUndefined();
  expect(payload.occupancyReviewHash).toBeUndefined();
});

it("records a full received receipt only on final submit and shows all confirmed reservation links", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    return path === "/admin/reservations" ? { ...result,
      reservations: result.reservations.map((room: object) => ({ ...room, status: "Confirmed" })) } : result;
  });
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  fireEvent.click(screen.getByRole("button", { name: "توضیح نحوه ثبت رزرو" }));
  expect(screen.getByText(/از مهمان وجهی برداشت نمی‌شود/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("روش دریافت وجه"), { target: { value: "CardToCard" } });
  fireEvent.change(screen.getByLabelText("شماره پیگیری (اختیاری)"), { target: { value: " REF-123 " } });
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
  const submit = screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" });
  fireEvent.click(submit); fireEvent.click(submit);
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const calls = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations");
  expect(calls).toHaveLength(1);
  expect(JSON.parse(calls[0][1].body)).toMatchObject({ status: "Pending", reviewedRoomAmounts: [200, 200, 200],
    receivedPayment: { confirmedAmount: 600, currency: "IRR", method: "CardToCard", referenceNumber: "REF-123",
      idempotencyKey: expect.any(String), paymentDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) } });
  expect(within(result).getAllByText("تایید شده")).toHaveLength(3);
  expect(within(result).getAllByRole("link")).toHaveLength(3);
  expect(within(result).getByText("O-123456")).toBeTruthy();
  expect(within(result).queryByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" })).toBeNull();
});

it("does not offer received payment without permission", async () => {
  await openStay(); await selectRooms();
  await openReview();
  expect(screen.queryByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" })).toBeNull();
});

it("keeps OnRequest on its current unpaid flow even with receipt permission", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    return path.startsWith("/admin/reservations/available-rooms") ? { ...result,
      options: result.options.map((option: { rooms: object[] }) => ({ ...option, bookingMode: "OnRequest",
        rooms: option.rooms.map(room => ({ ...room, bookingMode: "OnRequest" })) })) } : result;
  });
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  expect(screen.queryByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const payload = JSON.parse(mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")![1].body);
  expect(payload.status).toBe("PendingApproval");
  expect(payload.receivedPayment).toBeUndefined();
});

afterEach(() => vi.unstubAllGlobals());

it("retains the same receipt submission key on a failed request retry", async () => {
  vi.stubGlobal("crypto", { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  const original = mocks.api.getMockImplementation()!;
  let attempts = 0;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => {
    if (path === "/admin/reservations" && attempts++ === 0) return Promise.reject(new Error("response interrupted"));
    return original(path, ...args);
  });
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  fireEvent.click(screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  await screen.findByText("response interrupted");
  fireEvent.click(screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const calls = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations");
  expect(calls).toHaveLength(2);
  expect(calls[0][1].body).toBe(calls[1][1].body);
  expect(JSON.parse(calls[0][1].body).receivedPayment.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
});

it("requires a new review after a stale price or currency response without recording another receipt", async () => {
  const original = mocks.api.getMockImplementation()!;
  let stale = false;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path === "/admin/reservations") {
      stale = true;
      throw new ApiRequestError("قیمت یا ارز سفارش تغییر کرده است؛ دوباره بررسی کنید.", 409, { code: "ManualBookingReviewChanged" });
    }
    const result = await original(path, ...args);
    return path === "/admin/reservations/price-preview" && stale
      ? { ...result, finalAmount: 660, roomPrices: result.roomPrices.map((room: object) => ({ ...room, finalAmount: 220 })) } : result;
  });
  await openStay(vi.fn(), 10, undefined, undefined, true); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("radio", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  fireEvent.click(screen.getByRole("button", { name: "ثبت دریافت کامل و تأیید رزرو" }));
  expect(await screen.findByRole("heading", { name: "اتاق‌های قابل رزرو" })).toBeTruthy();
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  expect(within(screen.getByRole("region", { name: "خلاصه سفارش دستی" })).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۶۶۰ تومان");
  expect((screen.getByRole("radio", { name: "ثبت رزرو بدون دریافت وجه" }) as HTMLInputElement).checked).toBe(true);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(1);
});

it.each(["IRR", "USD"])("uses the saved display title without changing the amount or internal code: %s", async currency => {
  render(<ReservationDetailsDialog open onOpenChange={vi.fn()} reservation={{
    id: 50, reservationNumber: "R-100000", propertyId: 10, propertyName: "اقامتگاه آزمون",
    source: "AdminCreated", currency, currencyLabel: "عنوان رزرو", status: "Pending", checkInDate: "2035-02-01", checkOutDate: "2035-02-03",
    finalAmount: 5_000_000, remainingAmount: 5_000_000, allowedStatusTransitions: [],
  }} />);
  await screen.findByRole("dialog", { name: "جزئیات رزرو" });
  const finance = screen.getByRole("heading", { name: "مالی" }).closest("section")!;
  expect(within(finance).getByText("مبلغ نهایی").parentElement?.textContent)
    .toContain("۵٬۰۰۰٬۰۰۰ عنوان رزرو");
  expect(within(finance).queryByText(/تومان/)).toBeNull();
});

it("creates all selected rooms and shows every reservation and the authoritative order total", async () => {
  const refresh = vi.fn();
  await openStay(refresh);
  fireEvent.submit(document.getElementById("manual-reservation-form")!);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
  await selectRooms();
  fireEvent.submit(document.getElementById("manual-reservation-form")!);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
  await openReview();
  expect(screen.getByRole("region", { name: "خلاصه سفارش دستی" })).toBeTruthy();
  expect(reviewRoomUnits()).toHaveLength(3);
  const finalSubmit = await screen.findByRole("button", { name: "ثبت رزرو بدون دریافت وجه" });
  fireEvent.click(finalSubmit);
  fireEvent.click(finalSubmit);
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  expect(within(result).getByText("O-123456")).toBeTruthy();
  expect(within(result).getByText(/مبلغ کل سفارش/).parentElement?.textContent).toContain("۶۰۰");
  expect(within(result).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual([
    "/admin/reservations/50", "/admin/reservations/51", "/admin/reservations/52",
  ]);
  expect(refresh).toHaveBeenCalledOnce();
  const creates = mocks.api.mock.calls.filter(([path, options]) => path === "/admin/reservations" && options?.method === "POST");
  expect(creates).toHaveLength(1);
  expect(JSON.parse(creates[0][1].body).roomIds).toEqual([30, 32, 33]);
  expect(JSON.parse(creates[0][1].body).adults).toBe(3);
  expect(mocks.error).not.toHaveBeenCalled();
});

it("does not fetch before prerequisites and distinguishes genuinely empty availability", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.startsWith("/admin/reservations/available-rooms")
    ? Promise.resolve({ options: [], excluded: [] }) : original(path, ...args));
  render(<ManualReservationDialog context="admin" fixedPropertyId={10} onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  expect((await screen.findByRole("button", { name: "انتخاب اتاق‌ها" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.api.mock.calls.some(([path]) => path.includes("available-rooms"))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ آزمون" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب مهمان" }));
  fireEvent.change(await screen.findByPlaceholderText("نام، موبایل یا ایمیل"), { target: { value: "آزمون" } });
  fireEvent.click(await screen.findByRole("button", { name: /مهمان آزمون/ }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByText("برای این اقامتگاه در بازهٔ انتخاب‌شده اتاق قابل رزرو نیست.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  expect(screen.getByRole("button", { name: "انتخاب تاریخ آزمون" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "تلاش دوباره برای دریافت اتاق‌ها" })).toBeNull();
});

it("shows real loading and ignores a late response for the previous dates", async () => {
  const original = mocks.api.getMockImplementation()!;
  let finishOld!: (rooms: unknown[]) => void;
  let finishNew!: (rooms: unknown[]) => void;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => {
    if (path.includes("available-rooms") && path.includes("2035-02-01"))
      return new Promise(resolve => { finishOld = resolve; });
    if (path.includes("available-rooms")) return new Promise(resolve => { finishNew = resolve; });
    return original(path, ...args);
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByText("در حال دریافت اتاق‌های موجود…")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ جدید" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await act(async () => finishOld([{ id: 99, name: "اتاق پاسخ منقضی", capacity: 2, roomTypeId: 20, bookingMode: "Instant" }]));
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  expect(screen.getByText("در حال دریافت اتاق‌های موجود…")).toBeTruthy();
  await act(async () => finishNew(await original("/admin/reservations/available-rooms")));
  expect(await screen.findByRole("region", { name: "اتاق‌های موجود" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: /اتاق ۳۰/ })).toBeTruthy();
  expect(screen.queryByText("اتاق پاسخ منقضی")).toBeNull();
  const calls = mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms"));
  expect(calls).toHaveLength(2);
  for (const [path] of calls) {
    const query = new URL(path, "http://isolated.test").searchParams;
    expect(query.get("propertyId")).toBe("10");
    expect(query.has("roomTypeId")).toBe(false);
    expect(query.has("excludeReservationId")).toBe(false);
  }
});

it("revalidates occupancy/pricing after guest details change without discarding rooms", async () => {
  await openStay(); await selectRooms();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش بزرگسال" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  expect((screen.getByRole("button", { name: "انتخاب اتاق‌ها" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByRole("button", { name: "بررسی نهایی" });
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  const previews = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview");
  expect(JSON.parse(previews.at(-1)![1].body)).toMatchObject({ adults: 4, children: 1, childAges: [8], roomCount: 3 });
  await openReview();
  expect(reviewRoomUnits()).toHaveLength(3);
});

it("uses the OnRequest status and never offers confirmed creation", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const response = await original(path, ...args);
    return path.includes("available-rooms") ? { ...response, options: response.options.map((option: { rooms: object[] }) => ({
      ...option, bookingMode: "OnRequest", rooms: option.rooms.map(room => ({ ...room, bookingMode: "OnRequest" }))
    })) } : response;
  });
  await openStay(); await selectRooms();
  await openReview();
  expect(screen.queryByText("در انتظار تایید")).toBeNull();
  expect(screen.queryByRole("button", { name: "در انتظار تایید" })).toBeNull();
  expect(screen.queryByRole("button", { name: "تایید شده" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const create = mocks.api.mock.calls.find(([path]) => path === "/admin/reservations");
  expect(JSON.parse(create![1].body).status).toBe("PendingApproval");
});

it("preserves guests and eligible selections on Back and fresh date checks", async () => {
  await openStay();
  await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  openGuestCounts();
  expect(screen.getByRole("status", { name: "بزرگسال" }).textContent).toBe("۳");
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ جدید" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([path]) => path.includes("checkInDate=2035-02-05") && path.includes("checkOutDate=2035-02-07"))).toBe(true));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  expect(reviewRoomUnits()).toHaveLength(3);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
});

it("keeps the selected rooms on unchanged Back/Forward while checking current availability again", async () => {
  await openStay(); await selectRooms();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  const beforeReturn = mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms")).length;
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  expect(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms"))).toHaveLength(beforeReturn + 1);
  await openReview();
  expect(reviewRoomUnits()).toHaveLength(3);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
});

it("preserves all input after final submission fails", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path === "/admin/reservations"
    ? Promise.reject(new Error("Synthetic save failure")) : original(path, ...args));
  await openStay(); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  expect(await screen.findByText("Synthetic save failure")).toBeTruthy();
  expect(screen.getByRole("region", { name: "خلاصه سفارش دستی" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  openGuestCounts();
  expect(screen.getByRole("status", { name: "بزرگسال" }).textContent).toBe("۳");
});

it("shows each server-provided room amount instead of dividing the order total", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    return path === "/admin/reservations/price-preview" ? {
      ...result, finalAmount: 700,
      roomPrices: [200, 300, 200].map(finalAmount => ({ adults: 1, children: 0, finalAmount, currency: "IRR" })),
    } : result;
  });
  await openStay(); await selectRooms();
  await openReview();
  const rows = reviewRoomUnits();
  expect(rows.map(row => row.textContent)).toEqual([
    expect.stringContaining("۲۰۰"), expect.stringContaining("۳۰۰"), expect.stringContaining("۲۰۰"),
  ]);
  expect(screen.getByRole("region", { name: "خلاصه سفارش دستی" }).textContent).toContain("۷۰۰");
});

it("preserves guest identity, type, adults, children and ages on property/date changes but clears cross-property rooms", async () => {
  await openStay(vi.fn(), null); await selectRooms();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.change(screen.getByLabelText("نوع مهمان"), { target: { value: "Foreign" } });
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "4" } });
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۲" }), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: /^اقامتگاه/ }));
  fireEvent.click(await screen.findByRole("button", { name: "اقامتگاه دوم" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ جدید" }));
  openGuestCounts();
  expect(screen.getByRole("status", { name: "بزرگسال" }).textContent).toBe("۳");
  expect((screen.getByLabelText("نوع مهمان") as HTMLSelectElement).value).toBe("Foreign");
  openGuestCounts();
  expect(screen.getByRole("status", { name: "کودک" }).textContent).toBe("۲");
  expect((screen.getByRole("combobox", { name: "سن کودک ۱" }) as HTMLInputElement).value).toBe("4");
  expect((screen.getByRole("combobox", { name: "سن کودک ۲" }) as HTMLInputElement).value).toBe("8");
  expect(screen.getByRole("button", { name: /مهمان آزمون/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByRole("button", { name: "بررسی نهایی" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.api.mock.calls.filter(([path]) => path.includes("available-rooms")).at(-1)![0]).toContain("propertyId=11");
  expect(within(screen.getByRole("region", { name: "اتاق‌های انتخاب‌شده" })).queryByText("اتاق ۳۰")).toBeNull();
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(0);
});

it("retains eligible rooms but keeps the requested total when dates reduce named room availability", async () => {
  await openStay(); await selectRooms();
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path.includes("available-rooms")) return { ...result, options: result.options.map((option: { rooms: { id: number }[] }) => ({
      ...option, rooms: option.rooms.filter(room => room.id !== 32)
    })) };
    if (path === "/admin/reservations/price-preview") return {
      ...result, roomCount: 2, finalAmount: 400, roomPrices: result.roomPrices.slice(0, 2),
    };
    return result;
  });
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ جدید" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByText(/۲ از ۳ اتاق انتخاب شده/);
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.api.mock.calls.some(([path, options]) => path === "/admin/reservations/price-preview" &&
    JSON.parse(options.body).checkInDate === "2035-02-05")).toBe(false);
});

it("ignores a failed request after switching properties and does not advance until the new check succeeds", async () => {
  const original = mocks.api.getMockImplementation()!;
  let failOld!: (error: Error) => void;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.includes("available-rooms") && path.includes("propertyId=10")
    ? new Promise((_resolve, reject) => { failOld = reject; }) : original(path, ...args));
  await openStay(vi.fn(), null);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByText("در حال دریافت اتاق‌های موجود…");
  fireEvent.click(screen.getByRole("button", { name: /^اقامتگاه/ }));
  fireEvent.click(await screen.findByRole("button", { name: "اقامتگاه دوم" }));
  await act(async () => failOld(new Error("Old property failure")));
  expect(screen.queryByText("Old property failure")).toBeNull();
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByRole("button", { name: "بررسی نهایی" })).toBeTruthy();
});

it("does not advance a closed/reopened wizard from a previous availability response", async () => {
  const original = mocks.api.getMockImplementation()!;
  let finish!: (rooms: unknown[]) => void;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.includes("available-rooms")
    ? new Promise(resolve => { finish = resolve; }) : original(path, ...args));
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByText("در حال دریافت اتاق‌های موجود…");
  fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  await act(async () => finish(await original("/admin/reservations/available-rooms")));
  const next = await screen.findByRole("button", { name: "انتخاب اتاق‌ها" });
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  expect((next as HTMLButtonElement).disabled).toBe(true);
});

it.each([
  { baseCapacity: 2, maxExtraGuests: 3, base: "۲ نفر", extra: "۳ نفر" },
  { baseCapacity: 0, maxExtraGuests: 0, base: "۰ نفر", extra: "۰ نفر" },
  { baseCapacity: null, maxExtraGuests: null, base: "نامشخص", extra: "نامشخص" },
  { baseCapacity: undefined, maxExtraGuests: undefined, base: "نامشخص", extra: "نامشخص" },
])("displays availability capacities without per-row rules requests: $base / $extra", async values => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path.includes("available-rooms")) return { options: [{ roomTypeId: 20, name: "دبل",
      inventoryMode: "TypeBasedInventory", availableCount: 7, bookingMode: "Instant", rooms: [],
      baseCapacity: values.baseCapacity, maxExtraGuests: values.maxExtraGuests }], excluded: [] };
    return original(path, ...args);
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  const option = await screen.findByRole("region", { name: "اتاق‌های موجود" });
  expect(option.textContent).toContain(`ظرفیت پایه: ${values.base}`);
  expect(option.textContent).toContain(`نفر اضافه: ${values.extra}`);
  expect(option.textContent).toContain("۷ واحد موجود");
  expect(mocks.api.mock.calls.some(([path]) => path.includes("effective-rules"))).toBe(false);
});

it("selects a single type without auto-selection, removes it with trash and preserves it across steps", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path.includes("available-rooms")) return { options: [{ roomTypeId: 20, name: "دبل",
      inventoryMode: "TypeBasedInventory", availableCount: 2, bookingMode: "Instant", rooms: [] }], excluded: [] };
    const result = await original(path, ...args);
    if (path === "/admin/reservations/price-preview") return { ...result, roomCount: 1, finalAmount: 200, roomPrices: [result.roomPrices[0]] };
    return result;
  });
  await openStay();
  for (let index = 0; index < 2; index++) {
    fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد اتاق" }));
    fireEvent.click(screen.getByRole("button", { name: "کاهش بزرگسال" }));
  }
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByRole("region", { name: "اتاق‌های موجود" });
  expect(screen.getByRole("button", { name: "افزایش تعداد دبل" })).toBeTruthy();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByRole("status", { name: "تعداد دبل" })).toBeNull();
  expect(screen.queryByRole("list", { name: "خلاصه تخصیص اتاق‌ها" })).toBeNull();
  expect(screen.getByText("۰ از ۱ اتاق انتخاب شده")).toBeTruthy();
  expect(mocks.api.mock.calls.some(([path]) => path === "/admin/reservations/price-preview")).toBe(false);
  const option = screen.getByRole("region", { name: "اتاق‌های موجود" });
  expect(option.textContent).toContain("ظرفیت پایه: نامشخص");
  expect(option.textContent).toContain("نفر اضافه: نامشخص");
  expect(option.textContent).toContain("۲ واحد موجود");
  await selectType("دبل");
  const increase = screen.getByRole("button", { name: "افزایش تعداد دبل" });
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  const selected = screen.getByRole("region", { name: "اتاق‌های انتخاب‌شده" });
  expect(screen.getByRole("heading", { name: "خلاصه قیمت" })).toBeTruthy();
  expect(within(selected).queryByRole("heading", { name: "خلاصه قیمت" })).toBeNull();
  expect(within(selected).getByRole("button", { name: "حذف انتخاب دبل" })).toBeTruthy();
  expect(option.nextElementSibling).toBe(selected);
  expect(option.textContent).toContain("ظرفیت پایه: نامشخص");
  expect(option.textContent).toContain("نفر اضافه: نامشخص");
  expect((increase as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("list", { name: "خلاصه تخصیص اتاق‌ها" })).toBeNull();
  expect(screen.getByText("۱ از ۱ اتاق انتخاب شده")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "حذف دبل" }));
  expect(screen.queryByRole("button", { name: "حذف انتخاب دبل" })).toBeNull();
  expect(screen.queryByRole("status", { name: "تعداد دبل" })).toBeNull();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("جستجوی نوع اتاق...")));
  await selectType("دبل");
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  expect(screen.getByRole("status", { name: "تعداد دبل" }).textContent).toBe("۱");
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect((await screen.findByRole("status", { name: "تعداد دبل" })).textContent).toBe("۱");
});

it("limits mixed type counters by inventory and the shared requested total and summarizes each type", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path.includes("available-rooms")) return { options: [
      { roomTypeId: 20, name: "دبل", inventoryMode: "TypeBasedInventory", availableCount: 1, bookingMode: "Instant", rooms: [] },
      { roomTypeId: 21, name: "سوئیت", inventoryMode: "TypeBasedInventory", availableCount: 3, bookingMode: "Instant", rooms: [] },
      { roomTypeId: 22, name: "تک", inventoryMode: "TypeBasedInventory", availableCount: 2, bookingMode: "Instant", rooms: [] },
    ], excluded: [] };
    const result = await original(path, ...args);
    if (path.includes("effective-rules")) return { ...result, roomTypeId: Number(new URL(path, "http://test").searchParams.get("roomTypeId")) };
    return result;
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await selectType("دبل");
  const double = screen.getByRole("button", { name: "افزایش تعداد دبل" }) as HTMLButtonElement;
  expect(double.disabled).toBe(true);
  const search = screen.getByPlaceholderText("جستجوی نوع اتاق...");
  expect(screen.queryByRole("button", { name: "نوع اتاق" })).toBeNull();
  expect(screen.queryByRole("button", { name: "انتخاب همه" })).toBeNull();
  fireEvent.change(search, { target: { value: "سوئیت" } });
  expect(screen.getByRole("status", { name: "تعداد دبل" }).textContent).toBe("۱");
  await selectType("سوئیت");
  const suite = screen.getByRole("button", { name: "افزایش تعداد سوئیت" }) as HTMLButtonElement;
  expect(screen.getByText("۲ از ۳ اتاق انتخاب شده")).toBeTruthy();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(suite);
  expect(double.disabled).toBe(true); expect(suite.disabled).toBe(true);
  fireEvent.change(search, { target: { value: "تک" } });
  expect((screen.getByRole("button", { name: "افزایش تعداد تک" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(suite); // Disabled controls must not over-allocate.
  expect(screen.getByRole("status", { name: "تعداد سوئیت" }).textContent).toBe("۲");
  expect(screen.queryByRole("list", { name: "خلاصه تخصیص اتاق‌ها" })).toBeNull();
  const selected = screen.getByRole("region", { name: "اتاق‌های انتخاب‌شده" });
  expect(within(selected).getByRole("status", { name: "تعداد دبل" }).textContent).toBe("۱");
  expect(within(selected).getByRole("status", { name: "تعداد سوئیت" }).textContent).toBe("۲");
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.change(search, { target: { value: "سوئیت" } });
  fireEvent.click(screen.getByRole("button", { name: "کاهش تعداد سوئیت" }));
  expect((screen.getByRole("button", { name: "افزایش تعداد سوئیت" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText("۲ از ۳ اتاق انتخاب شده")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "کاهش تعداد سوئیت" })).toBeNull();
  fireEvent.change(search, { target: { value: "سوئیت" } });
  expect(screen.getByRole("status", { name: "تعداد سوئیت" }).textContent).toBe("۱");
  fireEvent.click(screen.getByRole("button", { name: "حذف انتخاب سوئیت" }));
  expect(screen.queryByRole("status", { name: "تعداد سوئیت" })).toBeNull();
  expect(screen.getByText("۱ از ۳ اتاق انتخاب شده")).toBeTruthy();
  fireEvent.change(search, { target: { value: "دبل" } });
  fireEvent.click(screen.getByRole("button", { name: "حذف انتخاب دبل" }));
  expect(screen.queryByRole("status", { name: "تعداد دبل" })).toBeNull();
  expect(screen.getByText("۰ از ۳ اتاق انتخاب شده")).toBeTruthy();
});

it("books TypeBased quantities without physical room IDs without a top warning for mixed availability", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.includes("available-rooms")
    ? Promise.resolve({ options: [{ roomTypeId: 20, name: "سوئیت تعدادی", inventoryMode: "TypeBasedInventory",
      availableCount: 3, bookingMode: "Instant", rooms: [] }], excluded: [{ roomTypeId: 21, name: "بدون نرخ",
      reason: "MissingNightlyPricing", missingDates: ["2035-02-02"] }] }) : original(path, ...args));
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByRole("region", { name: "اتاق‌های موجود" });
  expect(screen.queryByText("گزینه‌های غیرقابل رزرو")).toBeNull();
  expect(screen.queryByRole("button", { name: /^اتاق/ })).toBeNull();
  await selectType("سوئیت تعدادی");
  fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد سوئیت تعدادی" }));
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد سوئیت تعدادی" }));
  expect((screen.getByRole("button", { name: "افزایش تعداد سوئیت تعدادی" }) as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  const preview = mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations/price-preview").at(-1)!;
  expect(JSON.parse(preview[1].body)).toMatchObject({ forManualCreation: true, roomTypeId: 20, roomCount: 3 });
  await openReview();
  expect(reviewRoomUnits()).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  const create = mocks.api.mock.calls.find(([path]) => path === "/admin/reservations")!;
  expect(JSON.parse(create[1].body)).toMatchObject({ roomId: 0, roomIds: [], roomCount: 3,
    roomTypeSelections: [{ roomTypeId: 20, quantity: 3 }], adults: 3 });
});

it("stays on Step 1 with server reasons and missing dates when every option is blocked", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((path: string, ...args: unknown[]) => path.includes("available-rooms")
    ? Promise.resolve({ options: [], excluded: [
      { roomTypeId: 20, name: "بدون قیمت", reason: "MissingNightlyPricing", missingDates: ["2035-02-01"] },
      { roomTypeId: 21, name: "پر", reason: "NoAvailability", missingDates: [] },
      { roomTypeId: 22, name: "نام‌دار", reason: "NoEligibleNamedRooms", missingDates: [] }
    ] }) : original(path, ...args));
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect(await screen.findByText(/قیمت معتبر برای شب‌های/)).toBeTruthy();
  expect(screen.getByText(/اتاق نام‌دار فعال و آزاد/)).toBeTruthy();
  expect(screen.getByText(/موجودی قابل فروش ندارد/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "بررسی نهایی" })).toBeNull();
  expect(screen.getByRole("button", { name: "انتخاب تاریخ جدید" })).toBeTruthy();
});

it("preserves a TypeBased quantity on unchanged navigation and revalidates it when dates change", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    if (path.includes("available-rooms")) return { options: [{ roomTypeId: 20, name: "سوئیت تعدادی",
      inventoryMode: "TypeBasedInventory", availableCount: path.includes("2035-02-05") ? 2 : 3,
      bookingMode: "Instant", rooms: [] }], excluded: [] };
    const result = await original(path, ...args);
    if (path === "/admin/reservations/price-preview") {
      const count = JSON.parse((args[0] as { body: string }).body).roomCount as number;
      return { ...result, roomCount: count, finalAmount: count * 200, roomPrices: result.roomPrices.slice(0, count) };
    }
    return result;
  });
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await selectType("سوئیت تعدادی");
  for (let index = 0; index < 2; index++) fireEvent.click(screen.getByRole("button", { name: "افزایش تعداد سوئیت تعدادی" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect((await screen.findByRole("status", { name: "تعداد سوئیت تعدادی" })).textContent).toBe("۳");
  fireEvent.click(screen.getByRole("button", { name: "بازگشت" }));
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تاریخ جدید" }));
  openGuestCounts();
  expect(screen.getByRole("status", { name: "بزرگسال" }).textContent).toBe("۳");
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  expect((await screen.findByRole("status", { name: "تعداد سوئیت تعدادی" })).textContent).toBe("۲");
  expect(screen.getByText(/۲ از ۳ اتاق انتخاب شده/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(true);
});

it("keeps Step 2 compact before selection, with no second date request or large empty panels", async () => {
  await openStay();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب اتاق‌ها" }));
  await screen.findByRole("button", { name: "بررسی نهایی" });
  expect(screen.getByText(/نوع و تعداد واحد یا اتاق‌های نام‌دار را انتخاب کنید/)).toBeTruthy();
  expect(screen.queryByText("برای نمایش قوانین رزرو، ابتدا اتاق را انتخاب کنید.")).toBeNull();
  expect(screen.getByRole("heading", { name: "خلاصه قیمت" })).toBeTruthy();
  const breakdown = screen.getByLabelText("ریز قیمت اقامت");
  expect(Array.from(breakdown.querySelectorAll("dd")).map(cell => cell.textContent)).toEqual(Array(7).fill("—"));
  expect(screen.queryByRole("button", { name: "انتخاب تاریخ آزمون" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: /انتخاب همه/ }));
  expect(await screen.findByRole("heading", { name: "خلاصه قیمت" })).toBeTruthy();
  await waitFor(() => expect(breakdown.getAttribute("aria-busy")).toBe("false"));
  await waitFor(() => expect(within(breakdown).getByText("هزینه کودک").nextElementSibling?.textContent).not.toBe("—"));
  expect(within(breakdown).getByText("هزینه کودک").nextElementSibling?.textContent).toBe("۰ تومان");
  fireEvent.click(within(screen.getByRole("region", { name: "اتاق‌های موجود" })).getByRole("button", { name: "حذف همه" }));
  expect(Array.from(breakdown.querySelectorAll("dd")).map(cell => cell.textContent)).toEqual(Array(7).fill("—"));
});

it("keeps room rules collapsed per selected room, essential child warnings visible and pricing unique", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path.includes("effective-rules")) return { ...result, maxDeclaredChildren: 2,
      freeChildMaxAge: 4, halfPriceChildMinAge: 5, halfPriceChildMaxAge: 12, childPrice: 75,
      extraGuestPrice: 0 };
    return result;
  });
  await openStay();
  openGuestCounts();
  fireEvent.click(screen.getByRole("button", { name: "افزایش کودک" }));
  fireEvent.change(screen.getByRole("combobox", { name: "سن کودک ۱" }), { target: { value: "6" } });
  fireEvent.click(screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ }));
  await selectRooms();
  const selected = screen.getByRole("region", { name: "اتاق‌های انتخاب‌شده" });
  const details = Array.from(selected.querySelectorAll("details"));
  expect(details).toHaveLength(3);
  for (const detail of details) {
    expect(detail.open).toBe(false);
    expect(detail.querySelector("summary")?.textContent).toBe("قوانین اتاق");
    const room = detail.parentElement!;
    expect(room.textContent).toContain("سن بالاتر از ۱۲ سال به ظرفیت بزرگسال اضافه می‌شود.");
    expect(room.querySelector("p")?.closest("details")).toBeNull();
  }
  expect(screen.queryByText("قانون اعمال‌شده کودک")).toBeNull();
  expect(screen.getAllByRole("heading", { name: "خلاصه قیمت" })).toHaveLength(1);
  expect(within(selected).queryByRole("heading", { name: "خلاصه قیمت" })).toBeNull();
  expect(selected.parentElement?.nextElementSibling?.textContent).toContain("خلاصه قیمت");
  expect(screen.queryByRole("list", { name: "خلاصه تخصیص اتاق‌ها" })).toBeNull();
  expect(screen.getByText("۳ از ۳ اتاق انتخاب شده")).toBeTruthy();
  fireEvent.click(details[0].querySelector("summary")!);
  expect(details[0].open).toBe(true);
  expect(details[1].open).toBe(false);
  expect(details[0].textContent).toContain("۷۵");
  fireEvent.click(details[0].querySelector("summary")!);
  expect(details[0].open).toBe(false);
  expect((screen.getByRole("button", { name: "بررسی نهایی" }) as HTMLButtonElement).disabled).toBe(false);
});

it.each([true, false, undefined])("shows per-reservation next steps only with explicit payment-preparation capability (%s)", async capability => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path === "/admin/reservations") return { ...result, reservations: result.reservations.map((item: object, index: number) => ({
      ...item, status: ["Pending", "Confirmed", "PendingApproval"][index], canPrepareManualPayment: index === 0 ? capability : true,
    })) };
    return result;
  });
  await openStay(); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  expect(within(result).getAllByRole("heading", { name: "سفارش دستی ثبت شد" })).toHaveLength(1);
  expect(within(result).queryByRole("list", { name: "مراحل ایجاد رزرو" })).toBeNull();
  const rows = within(within(result).getByRole("list", { name: "رزروهای ایجادشده" })).getAllByRole("listitem");
  const instruction = "جزئیات رزرو را باز کنید، آماده‌سازی برای پرداخت را انجام دهید و پس از دریافت وجه، آن را ثبت کنید.";
  expect(rows[0].textContent?.includes(instruction)).toBe(capability === true);
  expect(rows[1].textContent).toContain("این رزرو تأیید شده است.");
  expect(rows[1].textContent).not.toContain("دریافت وجه");
  expect(rows[2].textContent).toContain("جزئیات رزرو را برای بررسی اقدامات در دسترس باز کنید.");
  rows.forEach((row, index) => {
    expect(within(row).getByRole("link", { name: `مشاهده جزئیات رزرو R-${100000 + index}` }).getAttribute("href"))
      .toBe(`/admin/reservations/${50 + index}`);
    expect(row.textContent).toContain("۲۰۰ تومان");
  });
  expect(within(result).getByText("مبلغ کل سفارش").parentElement?.textContent).toContain("۶۰۰ تومان");
  expect(within(result).getByText("بستن").closest("button")).toBeTruthy();
});

it("finishes in the same dialog and offers only the server-authorized per-reservation approval review", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    if (path === "/admin/reservations") return { ...result, reservations: result.reservations.map((item: object, index: number) => ({
      ...item, status: index === 0 ? "Pending" : "PendingApproval",
      allowedStatusTransitions: index === 1 ? [] : ["ApprovedAwaitingPayment"],
    })) };
    return result;
  });
  const reviewAction = vi.fn();
  await openStay(vi.fn(), 10, reviewAction); await selectRooms();
  const originalDialog = screen.getByRole("dialog", { name: "افزودن رزرو" });
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  expect(result).toBe(originalDialog);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(document.getElementById("manual-reservation-form")).toBeNull();
  expect(within(result).queryByRole("list", { name: "مراحل ایجاد رزرو" })).toBeNull();
  expect(result.querySelector("svg[aria-hidden=true] path")).not.toBeNull();
  const rows = within(result).getByRole("list", { name: "رزروهای ایجادشده" });
  expect(within(rows).getAllByRole("listitem").map(row => row.textContent)).toEqual([
    expect.stringContaining("در انتظار"), expect.stringContaining("در انتظار تایید"), expect.stringContaining("در انتظار تایید"),
  ]);
  expect(within(result).queryByRole("button", { name: "ثبت رزرو بدون دریافت وجه" })).toBeNull();
  expect(within(result).getByText("تعداد رزروها").parentElement?.textContent).toContain("۳");
  expect(within(result).getAllByRole("button", { name: /بررسی و تأیید رزرو/ })).toHaveLength(1);
  expect(within(result).queryByRole("button", { name: /پرداخت/ })).toBeNull();
  expect(within(result).getByText(/این اقدام مربوط به کل سفارش نیست/)).toBeTruthy();
  expect(reviewAction).not.toHaveBeenCalled();
  fireEvent.click(within(result).getByRole("button", { name: "بررسی و تأیید رزرو R-100002" }));
  expect(reviewAction).toHaveBeenCalledExactlyOnceWith(52);
  expect(mocks.api.mock.calls.some(([path]) => path.endsWith("/approve"))).toBe(false);
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(1);
});

it("preserves success after a list-refresh failure, without resubmit or fallback actions for Pending", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    return path === "/admin/reservations" ? { ...result, reservations: result.reservations.map((item: object) => ({
      ...item, status: "Pending", allowedStatusTransitions: ["Confirmed", "Cancelled"],
    })) } : result;
  });
  await openStay(vi.fn().mockRejectedValue(new Error("refresh failed")), 10, vi.fn()); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  await waitFor(() => expect(mocks.warning).toHaveBeenCalledOnce());
  expect(within(result).queryByRole("button", { name: /بررسی و تأیید|پرداخت/ })).toBeNull();
  expect(within(result).queryByText("refresh failed")).toBeNull();
  expect(within(result).getAllByRole("link")).toHaveLength(3);
  expect(document.getElementById("manual-reservation-form")).toBeNull();
  expect(mocks.error).not.toHaveBeenCalled();
  expect(mocks.api.mock.calls.filter(([path]) => path === "/admin/reservations")).toHaveLength(1);
  fireEvent.click(within(result).getByText("بستن"));
  fireEvent.click(screen.getByRole("button", { name: "افزودن رزرو" }));
  const next = await screen.findByRole("button", { name: "انتخاب اتاق‌ها" });
  expect((next as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("button", { name: /^مهمانان و اتاق‌ها:/ }).getAttribute("aria-expanded")).toBe("false");
});

it("does not offer approval review without property permission even when the status transition is valid", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await original(path, ...args);
    return path === "/admin/reservations" ? { ...result, reservations: result.reservations.map((item: object) => ({
      ...item, status: "PendingApproval", allowedStatusTransitions: ["ApprovedAwaitingPayment"],
    })) } : result;
  });
  const canReview = vi.fn(() => false);
  const reviewAction = vi.fn();
  await openStay(vi.fn(), 10, reviewAction, canReview); await selectRooms();
  await openReview();
  fireEvent.click(screen.getByRole("button", { name: "ثبت رزرو بدون دریافت وجه" }));
  const result = await screen.findByRole("dialog", { name: "سفارش دستی ثبت شد" });
  expect(canReview).toHaveBeenCalledWith(10);
  expect(within(result).queryByRole("button", { name: /بررسی و تأیید/ })).toBeNull();
  expect(within(result).getAllByRole("link")).toHaveLength(3);
  expect(reviewAction).not.toHaveBeenCalled();
});
