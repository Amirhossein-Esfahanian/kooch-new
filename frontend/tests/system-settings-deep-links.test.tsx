import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminReservationSettingsPage from "@/app/admin/reservation-settings/page";
import AdminSiteSettingsPage from "@/app/admin/site-settings/page";

const state = vi.hoisted(() => ({ query: "", request: vi.fn(), permissions: ["ManageSettings"], role: "AdminAssistant", workspaces: ["admin"], scroll: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: false, workspaces: state.workspaces, platformRole: state.role, platformPermissions: state.permissions,
}) }));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({ AdminLayout: ({ children, requiredPlatformPermission }: { children: React.ReactNode; requiredPlatformPermission?: string }) =>
  <div data-required-permission={requiredPlatformPermission}>{children}</div> }));
vi.mock("@/components/SharedUploader", () => ({ SharedUploader: () => <button type="button">بارگذاری تصویر</button> }));
vi.mock("@/components/admin/AdminGlobalCashbackSettings", () => ({ AdminGlobalCashbackSettings: () => <div /> }));
vi.mock("@/lib/owner-api", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/owner-api")>(), apiRequest: state.request }));

const child = { freeChildMaxAge: 6, halfPriceChildMinAge: 7, halfPriceChildMaxAge: 12, halfPriceChildRate: 50 };
const deadlines = { paymentWindowMinutes: 10, ownerApprovalWindowMinutes: 20, ownerApprovalReminderIntervalMinutes: 3 };
const site = [
  ["site.name", "نام سایت", "کوچ", "Text"],
  ["pricing.currencyLabel", "واحد پول", "تومان", "Text"],
  ["ReservationCommissionPercent", "کمیسیون رزرو", "5", "Number"],
  ["ReferralCommissionPercent", "کمیسیون معرفی", "3", "Number"],
  ["CommissionType3Percent", "کمیسیون نوع سوم", "2", "Number"],
  ["settlement.baseDate", "مبنای تسویه", "CheckOut", "Text"],
  ["settlement.offsetDays", "فاصله تسویه", "3", "Number"],
  ["home.heroTitle", "عنوان هیرو", "عنوان", "Text"],
  ["image.maxFileSizeMb", "حجم تصویر", "2", "Number"],
  ["site.defaultSeoTitle", "عنوان سئو", "کوچ", "Text"],
].map(([key, label, value, type], index) => ({ id: index + 1, key, label, value, type, group: "Test", description: null, sortOrder: index, isActive: true }));

function navigate(id: string, field?: string) {
  state.query = `setting=${id}${field ? `&field=${encodeURIComponent(field)}` : ""}`;
}
function control(field: string) {
  const element = document.querySelector<HTMLElement>(`[data-setting-field="${field}"]`);
  if (!element) throw new Error(`Missing field: ${field}`);
  return element.matches("input,select") ? element : element.querySelector<HTMLElement>("input,select")!;
}
function writes() { return state.request.mock.calls.filter(([, options]) => options?.method && options.method !== "GET"); }
const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
afterEach(() => {
  if (scrollDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

beforeEach(() => {
  state.query = ""; state.permissions = ["ManageSettings"]; state.role = "AdminAssistant"; state.workspaces = ["admin"];
  state.scroll.mockReset();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: state.scroll });
  state.request.mockReset();
  state.request.mockImplementation(async (path: string) => {
    if (path === "/admin/reservation-settings") return child;
    if (path === "/admin/reservation-settings/deadlines") return deadlines;
    if (path === "/admin/properties") return [];
    if (path === "/admin/site-settings") return site;
    if (path === "/admin/site-settings/pricing-bounds") return { minPrice: 100, maxPrice: 1000 };
    throw new Error(`Unexpected request ${path}`);
  });
});

describe("System settings deep links", () => {
  it("waits for asynchronous reservation data and navigates exact fields without refetching or losing drafts", async () => {
    navigate("admin.payment-deadline");
    const request = state.request.getMockImplementation()!;
    let release!: (value: typeof deadlines) => void;
    state.request.mockImplementation((path: string) => path === "/admin/reservation-settings/deadlines"
      ? new Promise(resolve => { release = resolve; }) : request(path));
    const view = render(<AdminReservationSettingsPage />);
    await screen.findByLabelText("حداکثر سن کودک رایگان");
    expect(state.scroll).not.toHaveBeenCalled();
    release(deadlines);
    await waitFor(() => expect(document.activeElement).toBe(control("paymentWindowMinutes")));
    expect((control("paymentWindowMinutes") as HTMLInputElement).value).toBe("10");
    fireEvent.change(control("paymentWindowMinutes"), { target: { value: "45" } });
    const reads = state.request.mock.calls.length;
    for (const [id, field] of [["owner-approval-deadline", "ownerApprovalWindowMinutes"], ["approval-reminder", "ownerApprovalReminderIntervalMinutes"], ["default-child-pricing", "halfPriceChildRate"]]) {
      navigate(`admin.${id}`, field);
      view.rerender(<AdminReservationSettingsPage />);
      await waitFor(() => expect(document.activeElement).toBe(control(field)));
    }
    expect((control("paymentWindowMinutes") as HTMLInputElement).value).toBe("45");
    expect(state.request.mock.calls.length).toBe(reads);
    expect(writes()).toHaveLength(0);
    expect(document.querySelector('[data-required-permission="ManageSettings"]')).toBeTruthy();
  });

  it("waits for site data and preserves independent unsaved values across same-page targets", async () => {
    navigate("admin.currency");
    const request = state.request.getMockImplementation()!;
    let release!: (value: typeof site) => void;
    state.request.mockImplementation((path: string) => path === "/admin/site-settings"
      ? new Promise(resolve => { release = resolve; }) : request(path));
    const view = render(<AdminSiteSettingsPage />);
    expect(state.scroll).not.toHaveBeenCalled();
    release(site);
    await waitFor(() => expect(document.activeElement).toBe(control("pricing.currencyLabel")));
    fireEvent.change(control("pricing.currencyLabel"), { target: { value: "ریال" } });
    const reads = state.request.mock.calls.length;
    for (const [id, field] of [["commission", "ReferralCommissionPercent"], ["settlement", "settlement.offsetDays"], ["site-identity", "site.name"], ["site-homepage", "home.heroTitle"], ["site-images", "image.maxFileSizeMb"], ["site-seo", "site.defaultSeoTitle"]]) {
      navigate(`admin.${id}`, field);
      view.rerender(<AdminSiteSettingsPage />);
      await waitFor(() => expect(document.activeElement).toBe(control(field)));
      expect(document.activeElement?.className).toContain("destination");
    }
    expect((control("pricing.currencyLabel") as HTMLInputElement).value).toBe("ریال");
    expect(state.request.mock.calls.length).toBe(reads);
    expect(writes()).toHaveLength(0);
  });

  it.each(["AdminReservationSettingsPage", "AdminSiteSettingsPage"])("does not focus unauthorized targets on %s", async page => {
    state.permissions = [];
    const reservation = page === "AdminReservationSettingsPage";
    navigate(reservation ? "admin.payment-deadline" : "admin.currency");
    render(reservation ? <AdminReservationSettingsPage /> : <AdminSiteSettingsPage />);
    await waitFor(() => expect(control(reservation ? "paymentWindowMinutes" : "pricing.currencyLabel")).toBeTruthy());
    expect(state.scroll).not.toHaveBeenCalled();
    expect(document.querySelector('[class*="destination"]')).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it.each([["admin.unknown", undefined], ["owner.currency", undefined], ["admin.currency", "site.name"], ["admin.payment-deadline", undefined], ["admin.currency", '"] input']])("ignores invalid/cross-page targets: %s %s", async (id, field) => {
    navigate(id!, field);
    render(<AdminSiteSettingsPage />);
    await screen.findByLabelText("واحد پول");
    expect(state.scroll).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it("falls back safely when a verified site field and its section are unavailable", async () => {
    state.request.mockResolvedValue([]);
    navigate("admin.settlement");
    render(<AdminSiteSettingsPage />);
    expect(await screen.findByText(/فیلد موردنظر در تنظیمات بارگذاری‌شده در دسترس نیست/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("preserves SuperAdmin access without a delegated ManageSettings grant", async () => {
    state.permissions = []; state.role = "SuperAdmin";
    navigate("admin.default-child-pricing", "halfPriceChildMaxAge");
    render(<AdminReservationSettingsPage />);
    await waitFor(() => expect(document.activeElement).toBe(control("halfPriceChildMaxAge")));
    expect(writes()).toHaveLength(0);
  });

  it("uses the latest target when navigation changes before site data arrives", async () => {
    navigate("admin.currency");
    const request = state.request.getMockImplementation()!;
    let release!: (value: typeof site) => void;
    state.request.mockImplementation((path: string) => path === "/admin/site-settings"
      ? new Promise(resolve => { release = resolve; }) : request(path));
    const view = render(<AdminSiteSettingsPage />);
    navigate("admin.settlement", "settlement.offsetDays");
    view.rerender(<AdminSiteSettingsPage />);
    release(site);
    await waitFor(() => expect(document.activeElement).toBe(control("settlement.offsetDays")));
    expect(control("pricing.currencyLabel").className).not.toContain("destination");
    expect(writes()).toHaveLength(0);
  });

  it("does not activate Admin deep links in the Owner workspace", async () => {
    state.workspaces = ["owner"]; state.role = "SuperAdmin";
    navigate("admin.currency");
    render(<AdminSiteSettingsPage />);
    expect(state.request).not.toHaveBeenCalled();
    expect(state.scroll).not.toHaveBeenCalled();
  });

  it("can focus loaded child settings even when the independent deadline request fails", async () => {
    const request = state.request.getMockImplementation()!;
    state.request.mockImplementation((path: string) => path === "/admin/reservation-settings/deadlines"
      ? Promise.reject(new Error("مهلت‌ها در دسترس نیست")) : request(path));
    navigate("admin.default-child-pricing");
    render(<AdminReservationSettingsPage />);
    await waitFor(() => expect(document.activeElement).toBe(control("freeChildMaxAge")));
    expect(writes()).toHaveLength(0);
  });

  it("keeps the existing reservation save payload after same-page deep-link navigation", async () => {
    navigate("admin.payment-deadline");
    const view = render(<AdminReservationSettingsPage />);
    await waitFor(() => expect(document.activeElement).toBe(control("paymentWindowMinutes")));
    fireEvent.change(control("paymentWindowMinutes"), { target: { value: "45" } });
    navigate("admin.approval-reminder");
    view.rerender(<AdminReservationSettingsPage />);
    expect(writes()).toHaveLength(0);
    fireEvent.submit(screen.getByRole("button", { name: "ذخیره مهلت‌ها" }).closest("form")!);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(JSON.parse(String(writes()[0][1].body))).toEqual({ ...deadlines, paymentWindowMinutes: 45 });
  });
});
