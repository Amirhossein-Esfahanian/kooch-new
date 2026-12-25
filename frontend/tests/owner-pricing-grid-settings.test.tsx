import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const access = vi.hoisted(() => ({ role: "SuperAdmin", memberPropertyId: 51, active: true, view: true, edit: true, platformPermissions: ["ManagePricing", "ManageAvailability"], workspaces: ["admin", "owner"] }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: false, platformRole: access.role, platformPermissions: access.platformPermissions, workspaces: access.workspaces,
  propertyMemberships: [{ propertyId: access.memberPropertyId, isActive: access.active, membershipStatus: "Active", effectivePermissions: { Pricing: { view: access.view, edit: access.edit } } }],
}) }));

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  currencyLabel: "تومان",
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/lib/owner-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner-api")>();
  return { ...actual, apiRequest: mocks.apiRequest };
});

vi.mock("@/lib/currency", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/currency")>();
  return { ...actual, useSiteCurrencyLabel: () => mocks.currencyLabel };
});

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/components/CalendarRangeGridEditor", () => ({
  CalendarRangeGridEditor: ({
    pricingCurrencyLabel,
    pricingMaxValue,
    pricingMinValue,
  }: {
    pricingCurrencyLabel?: string;
    pricingMaxValue?: number;
    pricingMinValue?: number;
  }) => (
    <div
      data-currency={pricingCurrencyLabel}
      data-maximum={pricingMaxValue}
      data-minimum={pricingMinValue}
      data-testid="pricing-editor"
    ><input aria-label="پیش‌نویس آزمایشی قیمت" defaultValue="" /><input aria-label="انتخاب آزمایشی تقویم" type="checkbox" /></div>
  ),
  CalendarSelectionEditor: () => null,
}));

vi.mock("@/components/pricing/RoomPricingMatrixEditor", () => ({
  default: () => null,
}));

vi.mock("@/components/pricing/PricingBulkEditDialog", () => ({
  default: ({ pricingCurrencyLabel }: { pricingCurrencyLabel?: string }) => (
    <div data-currency={pricingCurrencyLabel} data-testid="bulk-pricing-dialog" />
  ),
}));

import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import { KoochButtonAppearanceProvider } from "@/components/KoochButton";

function installApiResponses(
  managementResult: Record<string, string> | Error,
  calendarDate?: string,
  extraGuestPrice: number | null = 100,
  roomTypes = [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }],
) {
  mocks.apiRequest.mockImplementation((path: string) => {
    if (path === "/site-settings/management") {
      return managementResult instanceof Error
        ? Promise.reject(managementResult)
        : Promise.resolve(managementResult);
    }
    if (path === "/owner/properties/51") {
      return Promise.resolve({
        id: 51,
        name: "اقامتگاه تست",
        childPrice: 100,
        extraGuestPrice,
        hasSeparateForeignPricing: false,
      });
    }
    if (path === "/owner/properties/51/room-types") {
      return Promise.resolve(roomTypes);
    }
    if (path === "/owner/properties/51/pricing/history") {
      return Promise.resolve([]);
    }
    if (path.startsWith("/owner/properties/51/pricing?")) {
      return Promise.resolve({
        propertyId: 51,
        startDate: "2026-09-01",
        endDate: "2026-09-30",
        roomTypes: [
          {
            roomTypeId: 7,
            name: "اتاق تست",
            days: calendarDate ? [{ date: calendarDate, basePrice: 3_000_000 }] : [],
          },
        ],
      });
    }
    if (path.startsWith("/owner/properties/51/inventory?")) {
      return Promise.resolve({
        propertyId: 51,
        roomTypes: [{
          roomTypeId: 7,
          name: "اتاق تست",
          totalInventory: 3,
          days: calendarDate ? [{ date: calendarDate, availableCount: 2, status: "OnRequest" }] : [],
        }],
      });
    }
    return Promise.reject(new Error(`Unexpected API request: ${path}`));
  });
}

describe("OwnerPricingGrid operational settings", () => {
  beforeEach(() => {
    access.role = "SuperAdmin"; access.memberPropertyId = 51; access.active = true; access.view = true; access.edit = true;
    access.platformPermissions = ["ManagePricing", "ManageAvailability"]; access.workspaces = ["admin", "owner"];
    mocks.apiRequest.mockReset();
    mocks.currencyLabel = "تومان";
    mocks.push.mockReset();
  });

  describe("guest rules dialog deep link", () => {
    it.each(["owner", "admin"] as const)("waits for property and room warnings, then opens the read-only dialog once (%s)", async context => {
      access.role = context === "owner" ? "Owner" : "AdminAssistant";
      installApiResponses({});
      const request = mocks.apiRequest.getMockImplementation()!;
      let releaseProperty!: () => void;
      let releaseRooms!: () => void;
      mocks.apiRequest.mockImplementation((path: string) => {
        if (path === `/${context}/properties/51`) return new Promise(resolve => { releaseProperty = () => resolve(request("/owner/properties/51")); });
        if (path === "/owner/properties/51/room-types") return new Promise(resolve => { releaseRooms = () => resolve([{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }]); });
        return request(path);
      });
      const settingsTarget = `${context}.guest-pricing-rules` as const;
      const view = render(<OwnerPricingGrid context={context} propertyId={51} settingsTarget={settingsTarget} />);
      expect(screen.queryByRole("dialog", { name: "قوانین قیمت مهمانان" })).toBeNull();
      releaseProperty();
      await screen.findByRole("button", { name: "قوانین قیمت مهمانان" });
      expect(screen.queryByRole("dialog", { name: "قوانین قیمت مهمانان" })).toBeNull();
      releaseRooms();
      const dialog = await screen.findByRole("dialog", { name: "قوانین قیمت مهمانان" });
      expect(within(dialog).getByText("نرخ کودک")).toBeTruthy();
      expect(within(dialog).getByText("نرخ نفر اضافه")).toBeTruthy();
      expect(dialog.querySelector("input,select,textarea")).toBeNull();
      const reads = mocks.apiRequest.mock.calls.length;
      fireEvent.click(within(dialog).getByRole("button", { name: "بستن" }));
      view.rerender(<OwnerPricingGrid context={context} propertyId={51} settingsTarget={settingsTarget} />);
      expect(screen.queryByRole("dialog", { name: "قوانین قیمت مهمانان" })).toBeNull();
      expect(mocks.apiRequest.mock.calls.length).toBe(reads);
      expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method)).toBe(false);
    });

    it.each(["missing-tariff", "rooms-failed", "property-failed"])("falls back to the pricing page when unavailable: %s", async scenario => {
      installApiResponses({}, undefined, scenario === "missing-tariff" ? null : 100);
      const request = mocks.apiRequest.getMockImplementation()!;
      mocks.apiRequest.mockImplementation((path: string) => {
        if ((scenario === "rooms-failed" && path.endsWith("/room-types")) ||
            (scenario === "property-failed" && path === "/owner/properties/51")) return Promise.reject(new Error("unavailable"));
        return request(path);
      });
      render(<OwnerPricingGrid propertyId={51} settingsTarget="owner.guest-pricing-rules" />);
      await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => path.endsWith("/room-types"))).toBe(true));
      if (scenario === "missing-tariff") expect(await screen.findByText("نرخ نفر اضافه برای این اقامتگاه تعریف نشده است.")).toBeTruthy();
      else if (scenario === "rooms-failed") await screen.findByRole("button", { name: "قوانین قیمت مهمانان" });
      expect(screen.queryByRole("dialog", { name: "قوانین قیمت مهمانان" })).toBeNull();
      expect(mocks.push).not.toHaveBeenCalled();
      expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method)).toBe(false);
    });

    it.each(["view", "edit", "membership", "inactive", "platform", "workspace"])("preserves search authorization: %s", async scenario => {
      access.role = "AdminAssistant";
      if (scenario === "view") access.view = false;
      if (scenario === "edit") access.edit = false;
      if (scenario === "membership") access.memberPropertyId = 99;
      if (scenario === "inactive") access.active = false;
      if (scenario === "platform") access.platformPermissions = [];
      if (scenario === "workspace") access.workspaces = ["owner"];
      installApiResponses({});
      const request = mocks.apiRequest.getMockImplementation()!;
      mocks.apiRequest.mockImplementation((path: string) => request(path === "/admin/properties/51" ? "/owner/properties/51" : path));
      render(<OwnerPricingGrid context="admin" propertyId={51} settingsTarget="admin.guest-pricing-rules" />);
      await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => path.endsWith("/room-types"))).toBe(true));
      expect(screen.queryByRole("dialog", { name: "قوانین قیمت مهمانان" })).toBeNull();
    });

    it("preserves mounted editor drafts and selection across same-page opening and closing", async () => {
      installApiResponses({});
      const view = render(<OwnerPricingGrid propertyId={51} />);
      const draft = await screen.findByLabelText("پیش‌نویس آزمایشی قیمت");
      const selection = screen.getByLabelText("انتخاب آزمایشی تقویم");
      fireEvent.change(draft, { target: { value: "12345" } });
      fireEvent.click(selection);
      await screen.findByRole("button", { name: "قوانین قیمت مهمانان" });
      const reads = mocks.apiRequest.mock.calls.length;
      view.rerender(<OwnerPricingGrid propertyId={51} settingsTarget="owner.guest-pricing-rules" />);
      const dialog = await screen.findByRole("dialog", { name: "قوانین قیمت مهمانان" });
      fireEvent.click(within(dialog).getByRole("button", { name: "بستن" }));
      expect(screen.getByLabelText("پیش‌نویس آزمایشی قیمت")).toBe(draft);
      expect((draft as HTMLInputElement).value).toBe("12345");
      expect((selection as HTMLInputElement).checked).toBe(true);
      expect(mocks.apiRequest.mock.calls.length).toBe(reads);
      expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method)).toBe(false);
    });
  });

  it.each([7, 999])("opens the existing calendar with a scoped room preselection without changing write behavior (%s)", async roomTypeId => {
    installApiResponses({});
    const original = mocks.apiRequest.getMockImplementation()!;
    mocks.apiRequest.mockImplementation((path: string) => {
      if (path === "/admin/properties/51") return original("/owner/properties/51");
      if (path.startsWith("/owner/properties/51/pricing?")) return Promise.resolve({
        propertyId: 51, startDate: "2026-09-01", endDate: "2026-09-30",
        roomTypes: [{ roomTypeId: 7, name: "اتاق انتخاب‌شده", days: [] }, { roomTypeId: 8, name: "اتاق دیگر", days: [] }],
      });
      return original(path);
    });
    render(<OwnerPricingGrid context="admin" propertyId={51} initialRoomTypeId={roomTypeId} />);
    const clear = await screen.findByRole("button", { name: "نمایش همه اتاق‌ها" });
    if (roomTypeId === 7) expect(await screen.findByRole("heading", { name: "اتاق انتخاب‌شده" })).toBeTruthy();
    else expect(await screen.findByText("اتاق انتخاب‌شده در اطلاعات مجاز این اقامتگاه موجود نیست.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "اتاق دیگر" })).toBeNull();
    expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method)).toBe(false);
    fireEvent.click(clear);
    expect(mocks.push).toHaveBeenCalledWith("/admin/properties/51/pricing");
  });

  it.each(["owner", "admin"] as const)("preserves the history action and scopes charcoal to the Owner toolbar (%s)", async (context) => {
    installApiResponses({});
    render(<KoochButtonAppearanceProvider value="dashboard-light">
      <OwnerPricingGrid context={context} propertyId={51} />
    </KoochButtonAppearanceProvider>);
    const history = screen.getByRole("button", { name: "مشاهده سوابق تغییر قیمت" });
    expect(history.className).toContain(context === "owner" ? "kooch-admin-button-utility" : "kooch-admin-button-outline");
    fireEvent.click(history);
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith("/owner/properties/51/pricing/history"));
  });

  it("shows the extra guest warning only for an active capable RoomType with missing price", async () => {
    installApiResponses({}, undefined, null);
    const view = render(<OwnerPricingGrid propertyId={51} />);
    expect(await screen.findByText("نرخ نفر اضافه برای این اقامتگاه تعریف نشده است.")).toBeTruthy();
    expect(screen.queryByText("نرخ کودک برای این اقامتگاه تعریف نشده است.")).toBeNull();
    view.unmount();

    mocks.apiRequest.mockReset();
    installApiResponses({}, undefined, null, [{ isActive: false, allowExtraGuest: true, maxExtraGuests: 2 }]);
    render(<OwnerPricingGrid propertyId={51} />);
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith("/owner/properties/51/room-types"));
    expect(screen.queryByText("نرخ نفر اضافه برای این اقامتگاه تعریف نشده است.")).toBeNull();
  });

  it("gets price bounds from management and currency from the canonical helper", async () => {
    installApiResponses({
      "pricing.minPrice": "125000",
      "pricing.maxPrice": "9750000",
    });
    mocks.currencyLabel = "ریال آزمایشی";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<OwnerPricingGrid propertyId={51} />);

    const editor = await screen.findByTestId("pricing-editor");
    await waitFor(() =>
      expect(editor.getAttribute("data-currency")).toBe("ریال آزمایشی"),
    );
    expect(screen.getByText("ریال آزمایشی")).toBeTruthy();
    expect(screen.getByTestId("bulk-pricing-dialog").getAttribute("data-currency"))
      .toBe("ریال آزمایشی");
    expect(editor.getAttribute("data-minimum")).toBe("125000");
    expect(editor.getAttribute("data-maximum")).toBe("9750000");
    expect(mocks.apiRequest).toHaveBeenCalledWith(
      "/site-settings/management",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps price-bound fallbacks independently from the configured currency", async () => {
    installApiResponses(new Error("forbidden"));
    mocks.currencyLabel = "ریال آزمایشی";

    render(<OwnerPricingGrid context="admin" propertyId={51} />);

    const editor = await screen.findByTestId("pricing-editor");
    await waitFor(() =>
      expect(editor.getAttribute("data-currency")).toBe("ریال آزمایشی"),
    );
    expect(editor.getAttribute("data-minimum")).toBe("0");
    expect(editor.getAttribute("data-maximum")).toBe("1000000000");
    expect(
      mocks.apiRequest.mock.calls.some(
        ([, init]) => init?.method === "POST" || init?.method === "PUT",
      ),
    ).toBe(false);
  });

  it("uses the canonical currency fallback without changing management bounds", async () => {
    installApiResponses({
      "pricing.minPrice": "125000",
      "pricing.maxPrice": "9750000",
    });

    render(<OwnerPricingGrid propertyId={51} />);

    const editor = await screen.findByTestId("pricing-editor");
    await waitFor(() =>
      expect(editor.getAttribute("data-currency")).toBe("تومان"),
    );
    expect(editor.getAttribute("data-minimum")).toBe("125000");
    expect(editor.getAttribute("data-maximum")).toBe("9750000");
  });

  it("keeps calendar switching, month navigation and management day selection", async () => {
    const today = new Date();
    const calendarDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
    installApiResponses({ "pricing.minPrice": "0", "pricing.maxPrice": "10000000" }, calendarDate);
    render(<OwnerPricingGrid propertyId={51} />);

    expect(await screen.findByRole("button", { name: "نمایش پیش‌فرض" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "نمایش تقویم" }));
    expect(screen.getByRole("button", { name: "نمایش تقویم" }).getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByText("تقویم نرخ و موجودی")).toBeTruthy();
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => path.startsWith("/owner/properties/51/inventory?"))).toBe(true));
    expect(screen.getByText("شنبه")).toBeTruthy();
    expect(screen.getByText("جمعه")).toBeTruthy();
    expect(screen.getByText("۳٬۰۰۰")).toBeTruthy();
    expect(screen.getByText("۲/۳")).toBeTruthy();

    const day = screen.getByRole("button", { name: /اتاق تست،.*استعلامی.*۳٬۰۰۰٬۰۰۰ تومان/ });
    expect(day.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(day);
    expect(day.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("۱ روز انتخاب شده")).toBeTruthy();
    expect(screen.getByText("روز پایان بازه را انتخاب کنید.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "تکی" })).toBeNull();
    expect(screen.queryByRole("button", { name: "بازه‌ای" })).toBeNull();
    const selectAll = screen.getByRole("button", { name: "انتخاب همه" });
    expect(selectAll.className).toContain("!min-h-7");
    expect(selectAll.className).toContain("text-primary");
    fireEvent.click(selectAll);
    expect(screen.queryByText("روز پایان بازه را انتخاب کنید.")).toBeNull();
    expect(selectAll.getAttribute("aria-pressed")).toBe("true");
    const dates = screen.getAllByRole("button", { name: /^اتاق تست،/ });
    expect(dates.filter(button => !(button as HTMLButtonElement).disabled).every(button => button.getAttribute("aria-pressed") === "true")).toBe(true);
    expect(dates.filter(button => (button as HTMLButtonElement).disabled).every(button => button.getAttribute("aria-pressed") === "false")).toBe(true);
    fireEvent.click(selectAll);
    expect(selectAll.getAttribute("aria-pressed")).toBe("false");
    expect(day.getAttribute("aria-pressed")).toBe("false");
    expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method === "POST" || init?.method === "PUT")).toBe(false);

    const callsBeforeMonthChange = mocks.apiRequest.mock.calls.filter(([path]) => path.startsWith("/owner/properties/51/pricing?")).length;
    fireEvent.click(screen.getByRole("button", { name: "ماه بعد" }));
    await waitFor(() => expect(mocks.apiRequest.mock.calls.filter(([path]) => path.startsWith("/owner/properties/51/pricing?")).length).toBeGreaterThan(callsBeforeMonthChange));
    fireEvent.click(screen.getByRole("button", { name: "ماه قبل" }));
    await waitFor(() => expect(mocks.apiRequest.mock.calls.filter(([path]) => path.startsWith("/owner/properties/51/pricing?")).length).toBeGreaterThan(callsBeforeMonthChange + 1));
    fireEvent.click(screen.getByRole("button", { name: "نمایش جدول" }));
    expect(screen.getByRole("button", { name: "نمایش جدول" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "نمایش پیش‌فرض" }));
    expect(screen.getByRole("button", { name: "نمایش پیش‌فرض" }).getAttribute("aria-pressed")).toBe("true");
  });
});
