import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import type { AuthPropertyMembership, PropertyPermissionMatrix } from "@/components/auth/AuthSessionProvider";
import { DashboardGlobalSearch, type DashboardGlobalSearchProps } from "@/components/dashboard/DashboardGlobalSearch";
import { getDashboardSearchResults } from "@/lib/dashboard-search";

const navigation = vi.hoisted(() => ({ pathname: "/admin", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useRouter: () => ({ push: navigation.push }) }));

function props(workspace: "admin" | "owner" = "admin"): DashboardGlobalSearchProps {
  const permissions: PropertyPermissionMatrix = Object.fromEntries(["Properties", "Pricing", "Inventory", "Rooms"].map(group =>
    [group, { view: true, edit: true, create: false, delete: false, export: false }]));
  const member: AuthPropertyMembership = { propertyId: 11, propertyName: "خانه سرو", propertyRole: "Manager", membershipStatus: "Active", isActive: true, effectivePermissions: permissions };
  return { workspace, accountId: 7, darkMode: false, propertyName: "خانه سرو", context: {
    session: { authenticated: true, loading: false, workspaces: ["admin", "owner"], platformRole: "AdminAssistant",
      platformPermissions: ["ManageSettings", "ManageProperties", "ManageRooms", "ManagePricing", "ManageAvailability"], propertyMemberships: [member] },
    ownerProperty: { propertyId: 11, routePropertyIsValid: true, activeMemberships: [member], effectivePermissions: permissions },
    adminProperty: { propertyId: 11, properties: [{ id: 11 }] },
  } };
}
function input() { return screen.getByRole("combobox", { name: "جست‌وجوی صفحات، تنظیمات و اقامتگاه‌ها" }); }
function search(query: string) { fireEvent.change(input(), { target: { value: query } }); }

beforeEach(() => { navigation.pathname = "/admin"; navigation.push.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("Shared dashboard global search", () => {
  it.each([
    ["مدیریت مهمان‌ها", "/admin/guests"],
    ["مدیریت نظرات", "/admin/reviews"],
    ["کاربران مدیریتی سامانه", "/admin/users"],
    ["اعضای اقامتگاه‌ها", "/admin/property-members"],
  ])("uses the shared interactions submenu hierarchy for %s without changing its destination", (label, href) => {
    const value = props();
    value.context.session.platformRole = "SuperAdmin";
    render(<DashboardGlobalSearch {...value} />);
    search(label);
    const option = within(screen.getByRole("group", { name: "صفحات" })).getByRole("option");
    expect(option.textContent).toContain(label);
    expect(option.textContent).toContain("پنل مدیریت / مدیریت سامانه / کاربران و تعاملات");
    expect(option.textContent).not.toContain("عملیات روزانه");
    const result = getDashboardSearchResults(label, "admin", value.context).groups
      .find(group => group.id === "pages")!.items[0];
    expect(result.id).toBe(`page:${href}`);
    expect(result.href).toBe(href);
    fireEvent.click(option);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(href);
  });

  it("keeps results local, immediate, grouped and limited to nonempty real groups", () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    render(<DashboardGlobalSearch {...props()} />);
    fireEvent.focus(input());
    expect(screen.getByText("نام صفحه یا تنظیم موردنظر را جست‌وجو کنید.")).toBeTruthy();
    expect(screen.queryByRole("group")).toBeNull();
    search("رزرو");
    expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "تنظیمات" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "اقامتگاه‌ها" })).toBeNull();
    expect(screen.queryByRole("group", { name: "رزروها" })).toBeNull();
    search("عنوان ناموجود");
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("در حال جست‌وجوی اقامتگاه‌ها");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["admin", "owner"] as const)("shows approved icons, hierarchy and supported section/parent navigation in %s", workspace => {
    render(<DashboardGlobalSearch {...props(workspace)} />);
    search("نرخ کودک");
    const exact = screen.getByRole("option", { name: /^نرخ کودک/ });
    expect(exact.textContent).toContain("خانه سرو");
    expect(exact.textContent).toContain("رفتن به فیلد تنظیمات");
    expect(exact.querySelector('[aria-hidden="true"]')?.getAttribute("style")).toContain(workspace === "admin" ? "/svgs/navigation/light/hotel.svg" : "/svgs/hotel.svg");
    const information = screen.getByRole("option", { name: /^قوانین قیمت مهمانان/ });
    expect(information.textContent).toContain("بازکردن قوانین قیمت مهمانان؛ در صورت فراهم‌بودن شرایط نمایش");
    expect(information.textContent).toContain("فقط مشاهده");
    fireEvent.click(exact);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(`/${workspace}/properties/11?step=8&setting=${workspace}.child-rate&field=childPrice`);
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("opens by Ctrl+K, preserves input focus and navigates options/Enter exactly once", () => {
    render(<DashboardGlobalSearch {...props()} />);
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(input());
    expect(input().getAttribute("aria-expanded")).toBe("true");
    search("نرخ کودک");
    const options = screen.getAllByRole("option");
    expect(input().getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
    expect(input().getAttribute("aria-activedescendant")).toBe(options[0].id);
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(input().getAttribute("aria-activedescendant")).toBe(options[1].id);
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    fireEvent.keyDown(input(), { key: "Enter", repeat: true });
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/11?step=8&setting=admin.child-rate&field=childPrice");
    expect(document.activeElement).toBe(input());
  });

  it("Escape dismisses without navigation and outside click does not steal focus", () => {
    render(<><DashboardGlobalSearch {...props()} /><button>کنترل دیگر</button></>);
    act(() => input().focus());
    search("نرخ کودک");
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(input());
    search("نرخ کودک");
    const other = screen.getByRole("button", { name: "کنترل دیگر" });
    fireEvent.pointerDown(other);
    act(() => other.focus());
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("supports the physical Ctrl+K key in Persian layout without intercepting AltGr or composition", () => {
    render(<DashboardGlobalSearch {...props()} />);
    fireEvent.keyDown(document, { key: "ن", code: "KeyK", ctrlKey: true, altKey: true });
    fireEvent.keyDown(document, { key: "ن", code: "KeyK", ctrlKey: true, isComposing: true });
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(document, { key: "ن", code: "KeyK", ctrlKey: true });
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.activeElement).toBe(input());
  });

  it("keeps popup interactions open and supports Tab/blur without trapping focus", () => {
    render(<><DashboardGlobalSearch {...props()} /><button>بعدی</button></>);
    act(() => input().focus());
    search("نرخ کودک");
    fireEvent.pointerDown(screen.getAllByRole("option")[0]);
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(input(), { key: "Tab" });
    const next = screen.getByRole("button", { name: "بعدی" });
    fireEvent.blur(input(), { relatedTarget: next });
    act(() => next.focus());
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(next);
  });

  it("does not interfere with parent dialog focus traps or IME Enter", () => {
    render(<><DashboardGlobalSearch {...props()} /><div role="dialog" aria-modal="true"><input aria-label="ورودی پنجره" /></div></>);
    const dialogInput = screen.getByRole("textbox", { name: "ورودی پنجره" });
    act(() => dialogInput.focus());
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(dialogInput);
    expect(screen.queryByRole("listbox")).toBeNull();
    search("نرخ کودک");
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("filters global settings and SuperAdmin-only reviews using current permission resolution", () => {
    const value = props();
    value.context.session.platformPermissions = ["ManageReviews"];
    render(<DashboardGlobalSearch {...value} />);
    search("مهلت پرداخت");
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByRole("group", { name: "تنظیمات" })).toBeNull();
    search("مدیریت نظرات");
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByRole("button", { name: "انتخاب اقامتگاه" })).toBeNull();
  });

  it("uses valid Owner scope and excludes unauthorized property/group destinations", () => {
    const value = props("owner");
    value.context.ownerProperty!.effectivePermissions!.Pricing.view = false;
    render(<DashboardGlobalSearch {...value} />);
    search("قوانین قیمت مهمانان");
    expect(screen.queryByRole("option")).toBeNull();
    search("اتاق‌ها");
    const option = within(screen.getByRole("group", { name: "صفحات" })).getByRole("option", { name: /^اتاق‌ها/ });
    fireEvent.click(option);
    expect(navigation.push).toHaveBeenCalledWith("/owner/properties/11/rooms");
  });

  it("shows an indirect settings destination with the full selection hierarchy and no guessed scope", () => {
    const value = props();
    delete value.context.adminProperty;
    const fetcher = vi.spyOn(globalThis, "fetch");
    render(<DashboardGlobalSearch {...value} />);
    search("نرخ کودک");
    const result = screen.getByRole("option", { name: /^نرخ کودک/ });
    expect(result.textContent).toContain("پنل مدیریت / مدیریت اقامتگاه‌ها / انتخاب اقامتگاه / ویرایش اقامتگاه / نرخ کودک");
    expect(result.textContent).toContain("مسیر غیرمستقیم");
    expect(result.textContent).not.toContain("خانه سرو");
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.click(result);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("restores focus on Escape from a guidance action without reopening the popover", () => {
    const value = props("owner");
    value.context.ownerProperty = { ...value.context.ownerProperty!, propertyId: null, routePropertyIsValid: false };
    render(<DashboardGlobalSearch {...value} />);
    search("نرخ کودک");
    act(() => screen.getByRole("button", { name: "انتخاب اقامتگاه" }).focus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it("does not show property guidance when no authorized property or required permission exists", () => {
    const value = props();
    delete value.context.adminProperty;
    value.context.session.propertyMemberships = [];
    render(<DashboardGlobalSearch {...value} />);
    search("نرخ کودک");
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByText(/ابتدا اقامتگاه دارای دسترسی/)).toBeNull();
    expect(screen.queryByRole("button", { name: "انتخاب اقامتگاه" })).toBeNull();
  });

  it.each(["platform", "membership", "inactive", "management-page", "edit-only-target"])("does not expose indirect settings without all required permissions: %s", scenario => {
    const value = props();
    delete value.context.adminProperty;
    let query = "نرخ کودک";
    if (scenario === "platform") value.context.session.platformPermissions = [];
    if (scenario === "membership") value.context.session.propertyMemberships![0].effectivePermissions.Properties.view = false;
    if (scenario === "inactive") value.context.session.propertyMemberships![0].isActive = false;
    if (scenario === "management-page") {
      value.context.session.platformPermissions = ["ManagePricing"];
      query = "قوانین قیمت مهمانان";
    }
    if (scenario === "edit-only-target") {
      value.context.session.propertyMemberships![0].effectivePermissions.Pricing.edit = false;
      query = "قوانین قیمت مهمانان";
    }
    const result = getDashboardSearchResults(query, "admin", value.context);
    const items = result.groups.flatMap(group => group.items);
    const deniedId = query === "نرخ کودک" ? "setting:admin.child-rate" : "setting:admin.guest-pricing-rules";
    expect(items.some(item => item.id === deniedId)).toBe(false);
    if (scenario === "membership") {
      // Pricing remains independently authorized; denying Properties must not hide that destination.
      expect(items.some(item => item.id === "setting:admin.guest-pricing-rules")).toBe(true);
    } else expect(result.groups.find(group => group.id === "settings")).toBeUndefined();
  });

  it("keeps exact scoped links distinct from indirect links and never duplicates a target", () => {
    const value = props();
    const direct = getDashboardSearchResults("نرخ کودک", "admin", value.context, value.propertyName).groups
      .flatMap(group => group.items).filter(item => item.id === "setting:admin.child-rate");
    expect(direct).toHaveLength(1);
    expect(direct[0].href).toBe("/admin/properties/11?step=8&setting=admin.child-rate&field=childPrice");
    expect(direct[0].hierarchy).toBe("پنل مدیریت / مدیریت اقامتگاه‌ها / خانه سرو / نرخ کودک");
    expect(direct[0].hint).toContain("رفتن به فیلد تنظیمات");
    expect(direct[0].hierarchy).not.toContain("انتخاب اقامتگاه");
    delete value.context.adminProperty;
    const indirect = getDashboardSearchResults("نرخ کودک", "admin", value.context).groups.flatMap(group => group.items);
    expect(indirect.filter(item => item.id === "setting:admin.child-rate")).toHaveLength(1);
    expect(indirect[0].id).toBe("setting:admin.child-rate");
    expect(indirect.every(item => item.href === "/admin/properties")).toBe(true);
  });

  it("includes room selection in indirect room journeys and permits SuperAdmin without guessed IDs", () => {
    const value = props();
    delete value.context.adminProperty;
    value.context.session.platformRole = "SuperAdmin";
    value.context.session.platformPermissions = [];
    value.context.session.propertyMemberships = [];
    const items = getDashboardSearchResults("تعداد واحد فیزیکی", "admin", value.context).groups.flatMap(group => group.items);
    expect(items).toHaveLength(1);
    expect(items[0].hierarchy).toBe("پنل مدیریت / مدیریت اقامتگاه‌ها / انتخاب اقامتگاه / اتاق‌ها / انتخاب اتاق / تعداد واحد فیزیکی");
    expect(items[0].href).toBe("/admin/properties");
  });

  it("retains Owner selection guidance rather than introducing Admin indirect results", () => {
    const value = props("owner");
    value.context.ownerProperty = { ...value.context.ownerProperty!, propertyId: null, routePropertyIsValid: false };
    const result = getDashboardSearchResults("نرخ کودک", "owner", value.context);
    expect(result.groups).toEqual([]);
    expect(result.guidance).toEqual([{ id: "property", message: "برای جست‌وجوی تنظیمات اقامتگاه، ابتدا اقامتگاه دارای دسترسی را انتخاب کنید.", href: "/owner/select-property", action: "انتخاب اقامتگاه" }]);
  });

  it("requires validated room context and otherwise guides to the existing room page", () => {
    const value = props();
    const view = render(<DashboardGlobalSearch {...value} />);
    search("تعداد واحد فیزیکی");
    const indirect = screen.getByRole("option", { name: /^تعداد واحد فیزیکی/ });
    expect(indirect.textContent).toContain("انتخاب اتاق");
    expect(indirect.textContent).toContain("مسیر غیرمستقیم");
    value.context = { ...value.context, room: { roomTypeId: 101, roomTypes: [{ id: 101, propertyId: 22 }] } };
    view.rerender(<DashboardGlobalSearch {...value} />);
    expect(screen.getByRole("option", { name: /^تعداد واحد فیزیکی/ }).textContent).toContain("انتخاب اتاق");
    value.context = { ...value.context, room: { roomTypeId: 101, roomTypes: [{ id: 101, propertyId: 11 }] } };
    view.rerender(<DashboardGlobalSearch {...value} />);
    fireEvent.click(screen.getByRole("option", { name: /^تعداد واحد فیزیکی/ }));
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/11/rooms?setting=admin.physical-capacity&roomTypeId=101&field=totalInventory");
  });

  it.each(["admin", "owner"] as const)("navigates to room selection without inventing a room in %s", workspace => {
    render(<DashboardGlobalSearch {...props(workspace)} />);
    search("سیاست کودک اتاق");
    const result = screen.getByRole("option", { name: /^ظرفیت کودک اتاق/ });
    expect(result.textContent).toContain("انتخاب اتاق / ظرفیت کودک اتاق");
    fireEvent.click(result);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(`/${workspace}/properties/11/rooms`);
  });

  it("invalidates previous results on route/account/scope changes and immediately rechecks permission changes", () => {
    let value = props();
    const view = render(<DashboardGlobalSearch {...value} />);
    search("مهلت پرداخت");
    value = { ...value, context: { ...value.context, session: { ...value.context.session, platformPermissions: [] } } };
    view.rerender(<DashboardGlobalSearch {...value} />);
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(navigation.push).not.toHaveBeenCalled();
    value = { ...props("owner"), accountId: 8 };
    view.rerender(<DashboardGlobalSearch {...value} />);
    expect((input() as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("listbox")).toBeNull();
    search("اتاق‌ها");
    navigation.pathname = "/owner/properties/22";
    view.rerender(<DashboardGlobalSearch {...value} />);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it.each(["light", "dark"])("keeps semantic popup/input styles and existing responsive header sizing in %s", theme => {
    const view = render(<div className={theme === "dark" ? "dark" : undefined}><DashboardGlobalSearch {...props()} darkMode={theme === "dark"} /></div>);
    search("رزرو");
    const panel = screen.getByRole("listbox").parentElement!;
    expect(panel.style.position).toBe("fixed");
    expect(panel.dir).toBe("rtl");
    expect(input().parentElement?.className).toContain("md:max-w-md");
    expect(input().parentElement?.className).toContain("min-w-0");
    expect(view.container.contains(panel)).toBe(true);
    const css = postcss.parse(readFileSync("components/dashboard/DashboardGlobalSearch.module.css", "utf8"));
    const declarations: Record<string, string> = {};
    css.walkRules(".panel", rule => { rule.walkDecls(decl => { declarations[decl.prop] = decl.value; }); });
    expect(declarations).toMatchObject({ background: "var(--card)", color: "var(--foreground)", border: "1px solid var(--border)", "max-width": "calc(100vw - 32px)", overflow: "auto" });
  });

  it("uses the shared anchor positioning to clamp the popup in a narrow viewport", () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    try {
      render(<DashboardGlobalSearch {...props()} />);
      vi.spyOn(input().parentElement!, "getBoundingClientRect").mockReturnValue(new DOMRect(280, 100, 200, 36));
      search("نرخ کودک");
      const panel = screen.getByRole("listbox").parentElement!;
      expect(Number.parseFloat(panel.style.left)).toBeGreaterThanOrEqual(16);
      expect(Number.parseFloat(panel.style.left) + Number.parseFloat(panel.style.width)).toBeLessThanOrEqual(304);
    } finally { Object.defineProperty(window, "innerWidth", { configurable: true, value: previousWidth }); }
  });

  it("excludes Guest/public workspaces and does not render placeholder groups", () => {
    const value = props();
    value.context.session.workspaces = ["account"];
    expect(getDashboardSearchResults("کودک", "admin", value.context)).toEqual({ groups: [], guidance: [] });
    render(<DashboardGlobalSearch {...value} />);
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("listbox")).toBeNull();
    search("کودک");
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
  });
});
