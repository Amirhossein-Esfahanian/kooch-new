import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pathname: "/admin",
  authLoading: false,
  role: "SuperAdmin", permissions: [] as string[], userId: 7,
  push: vi.fn(), replace: vi.fn(), clearSession: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({
    authenticated: true, loading: mocks.authLoading, platformRole: mocks.role, platformPermissions: mocks.permissions,
    workspaces: ["account", "admin", "owner"],
    user: { userId: mocks.userId, fullName: "سارا رضایی", email: "sara@example.test" },
    clearSession: mocks.clearSession,
  }),
  resolveSessionDestination: (_session: unknown, workspace: string) => `/${workspace}`,
}));
vi.mock("@/components/owner/OwnerPropertyProvider", () => ({
  useOwnerProperty: () => ({
    activeMemberships: [{ propertyId: 11, propertyName: "خانه سرو" }],
    effectivePermissions: { Dashboard: { view: true }, Rooms: { view: true } },
    propertyId: 11, propertyName: "خانه سرو", routePropertyIsValid: true,
    switchProperty: vi.fn(),
  }),
}));
vi.mock("@/lib/site-settings", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/site-settings")>(),
  fetchPublicSiteSettings: async () => ({}),
}));
vi.mock("@/lib/account-notifications", () => ({
  getNotificationUnreadCount: async () => ({ unreadCount: 0 }),
  getNotifications: async () => ({ items: [] }),
  markAllNotificationsRead: vi.fn(), markNotificationRead: vi.fn(),
}));
vi.mock("@/components/KoochUserProfileDialog", () => ({
  KoochUserProfileDialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => open ? <div role="dialog" aria-label="تنظیمات حساب"><button onClick={() => onOpenChange(false)}>بستن تنظیمات</button></div> : null,
}));

import { AdminLayout, OwnerLayout } from "@/components/dashboard/DashboardLayouts";
import { KoochUserMenu } from "@/components/KoochUserMenu";
import { dashboardThemeStorageKey } from "@/lib/dashboard-theme";

function renderPanel(panel: "admin" | "owner", pathname?: string) {
  mocks.pathname = pathname ?? (panel === "admin" ? "/admin" : "/owner/properties/11");
  const Layout = panel === "admin" ? AdminLayout : OwnerLayout;
  return render(<Layout><div>محتوای صفحه</div></Layout>);
}

beforeEach(() => { vi.clearAllMocks(); mocks.authLoading = false; mocks.role = "SuperAdmin"; mocks.permissions = []; mocks.userId = 7; sessionStorage.clear(); });

describe("Admin sidebar grouping", () => {
  const expectedLightAssets: Record<string, string> = {
    "/admin": "gauge-high", "/admin/tasks": "tasks",
    "/admin/properties": "hotel", "/admin/property-members": "building-user", "/admin/amenities": "concierge-bell",
    "/admin/users": "user-gear", "/admin/guests": "user-group-simple",
    "/admin/reservations": "calendar-circle-user", "/admin/reviews": "comments-alt", "/admin/promotions": "gift-card",
    "/admin/settlements": "receipt", "/admin/wallet/withdrawals": "money-bill-transfer",
    "/admin/reports": "pie-chart", "/admin/activity-history": "history",
    "/admin/site-settings": "gear-complex-code", "/admin/reservation-settings": "folder-gear", "/admin/settings": "screwdriver-wrench",
  };

  it("uses all 17 approved Light mappings and scopes draw activation to individual links", async () => {
    renderPanel("admin");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    await waitFor(() => expect(nav.querySelectorAll("mask")).toHaveLength(17));
    const links = Array.from(nav.querySelectorAll("a"));
    const ids: string[] = [];
    for (const link of links) {
      const expected = expectedLightAssets[link.getAttribute("href")!];
      expect(expected).toBeTruthy();
      expect(link.hasAttribute("data-kooch-icon-draw-trigger")).toBe(true);
      const icon = link.firstElementChild as HTMLElement;
      expect(icon.style.getPropertyValue("--kooch-icon-size")).toBe("1.5rem");
      expect(icon.style.getPropertyValue("--draw-time")).toBe("640ms");
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.className).not.toContain("mirrorInRtl");
      expect((icon.firstElementChild as HTMLElement).style.mask).toContain(`/svgs/navigation/light/${expected}.svg`);
      expect(icon.querySelector('svg[aria-hidden="true"][focusable="false"]')).toBeTruthy();
      ids.push(icon.querySelector("mask")!.id);
    }
    expect(links).toHaveLength(17);
    expect(new Set(ids).size).toBe(17);
    expect(nav.querySelector("details[data-kooch-icon-draw-trigger], summary[data-kooch-icon-draw-trigger]")).toBeNull();
    expect(nav.hasAttribute("data-kooch-icon-draw-trigger")).toBe(false);
    const dashboard = within(nav).getByRole("link", { name: "داشبورد" });
    dashboard.focus();
    expect(document.activeElement).toBe(dashboard);
    expect(dashboard.getAttribute("aria-current")).toBe("page");
    expect(dashboard.className).toContain("text-white");
  });

  it("preserves per-link animations and dimensions in collapsed and mobile navigation", async () => {
    renderPanel("admin");
    fireEvent.click(screen.getByRole("button", { name: "جمع کردن منو" }));
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    await waitFor(() => expect(nav.querySelectorAll("mask")).toHaveLength(17));
    expect(nav.querySelectorAll("a[data-kooch-icon-draw-trigger] mask")).toHaveLength(17);
    expect(nav.querySelector("details")).toBeNull();
    expect(within(nav).getByRole("link", { name: "کارهای من" }).getAttribute("title")).toBe("کارهای من");
    fireEvent.click(screen.getByRole("button", { name: "نمایش منو" }));
    await waitFor(() => expect(nav.querySelectorAll("a[data-kooch-icon-draw-trigger] mask")).toHaveLength(17));
    expect(nav.querySelectorAll("details")).toHaveLength(6);
  });

  it("leaves Owner navigation icons and activation unchanged", () => {
    renderPanel("owner");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.querySelector("[data-kooch-icon-draw-trigger], mask")).toBeNull();
    expect((within(nav).getByRole("link", { name: "داشبورد" }).firstElementChild as HTMLElement).style.mask)
      .toContain("/svgs/tachometer-alt.svg");
  });

  it("keeps standalone entries first and assigns every authorized route exactly once", () => {
    renderPanel("admin");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.slice(0, 2).map(link => link.textContent)).toEqual(["داشبورد", "کارهای من"]);
    expect(links).toHaveLength(17);
    expect(new Set(links.map(link => link.getAttribute("href"))).size).toBe(17);
    expect(Array.from(nav.querySelectorAll("summary"), summary => summary.textContent)).toEqual([
      "اقامتگاه‌ها", "کاربران", "رزرو و فروش", "مالی", "نظارت", "تنظیمات",
    ]);
    const properties = within(nav).getByText("اقامتگاه‌ها").closest("details")!;
    expect(Array.from(properties.querySelectorAll("a"), link => link.textContent)).toEqual(["مدیریت اقامتگاه‌ها", "اعضای اقامتگاه‌ها", "مدیریت امکانات"]);
  });

  it("hides empty unauthorized groups without changing menu permission gates", () => {
    mocks.role = "AdminAssistant";
    renderPanel("admin");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(within(nav).queryByText("مالی")).toBeNull();
    expect(within(nav).queryByText("نظارت")).toBeNull();
    expect(within(nav).queryByText("مدیریت نظرات")).toBeNull();
    expect(within(nav).queryByText("کاربران مدیریتی سامانه")).toBeNull();
    expect(within(nav).getByText("مدیریت مهمان‌ها")).toBeTruthy();
  });

  it("expands active nested routes, persists other choices through navigation and remount", () => {
    const view = renderPanel("admin", "/admin/reservations/42");
    const sales = screen.getByText("رزرو و فروش").closest("details")!;
    expect(sales.open).toBe(true);
    const propertySummary = screen.getByText("اقامتگاه‌ها");
    fireEvent.click(propertySummary);
    expect(propertySummary.closest("details")!.open).toBe(true);
    mocks.pathname = "/admin/tasks";
    view.rerender(<AdminLayout>محتوای صفحه</AdminLayout>);
    expect(propertySummary.closest("details")!.open).toBe(true);
    view.unmount();
    renderPanel("admin", "/admin/reports");
    expect(screen.getByText("اقامتگاه‌ها").closest("details")!.open).toBe(true);
    expect(screen.getByText("نظارت").closest("details")!.open).toBe(true);
    expect(screen.getByRole("link", { name: "گزارش‌ها" }).getAttribute("aria-current")).toBe("page");
    const summary = screen.getByText("نظارت");
    expect(document.getElementById(summary.getAttribute("aria-controls")!)).toBeTruthy();
  });

  it("keeps all icons directly accessible when collapsed and restores groups for mobile", () => {
    renderPanel("admin");
    fireEvent.click(screen.getByRole("button", { name: "جمع کردن منو" }));
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.querySelector("details")).toBeNull();
    expect(within(nav).getAllByRole("link")).toHaveLength(17);
    const link = within(nav).getByRole("link", { name: "تسویه‌ها" });
    expect(link.getAttribute("title")).toBe("تسویه‌ها");
    expect(link.querySelector('[aria-hidden="true"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "نمایش منو" }));
    expect(nav.querySelectorAll("details")).toHaveLength(6);
  });

  it("isolates preferences by account and tolerates corrupted or unavailable storage", () => {
    sessionStorage.setItem("kooch:admin-navigation:7", "broken");
    const view = renderPanel("admin");
    fireEvent.click(screen.getByText("مالی"));
    expect(screen.getByText("مالی").closest("details")!.open).toBe(true);
    view.unmount();
    mocks.userId = 8;
    const second = renderPanel("admin");
    expect(screen.getByText("مالی").closest("details")!.open).toBe(false);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Unavailable"); });
    fireEvent.click(screen.getByText("مالی"));
    expect(screen.getByText("مالی").closest("details")!.open).toBe(true);
    spy.mockRestore();
    second.unmount();
  });
});

it.each([
  ["admin", "admin"], ["owner", "owner"], ["admin", "owner"], ["owner", "admin"],
] as const)("restores dark mode after %s to %s route remounts", (from, to) => {
  const view = renderPanel(from, from === "admin" ? "/admin" : "/owner/properties/11/dashboard");
  fireEvent.click(screen.getByRole("button", { name: "تغییر حالت روشن و تیره" }));
  expect(screen.getByText("محتوای صفحه").closest(".dark")).toBeTruthy();
  view.unmount();
  renderPanel(to, to === "admin" ? "/admin/tasks" : "/owner/properties/11/reservations");
  expect(screen.getByText("محتوای صفحه").closest(".dark")).toBeTruthy();
});

it.each(["admin", "owner"] as const)("keeps %s authorization loading in the saved theme", (panel) => {
  localStorage.setItem(dashboardThemeStorageKey, "dark");
  mocks.authLoading = true;
  renderPanel(panel);
  expect(screen.getByRole("status").className).toContain("dark");
  expect(screen.getByRole("status").className).toContain("bg-background");
  expect(screen.queryByRole("button", { name: "تغییر حالت روشن و تیره" })).toBeNull();
});

it.each(["admin", "owner"] as const)("renders a nonblank %s loading surface during server rendering", (panel) => {
  mocks.authLoading = true;
  mocks.pathname = panel === "admin" ? "/admin" : "/owner/properties/11/dashboard";
  const Layout = panel === "admin" ? AdminLayout : OwnerLayout;
  const html = renderToString(<Layout>content</Layout>);
  expect(html).toContain('data-dashboard-loading=""');
  expect(html).toContain('role="status"');
});

describe.each(["admin", "owner"] as const)("%s sidebar profile", (panel) => {
  it("moves one profile trigger to a footer outside the scrollable navigation", () => {
    renderPanel(panel);
    const trigger = screen.getByRole("button", { name: "منوی کاربر سارا رضایی" });
    const footer = trigger.closest("footer");
    const sidebar = screen.getByRole("complementary");
    const nav = within(sidebar).getByRole("navigation");
    expect(footer?.getAttribute("data-slot")).toBe("sidebar-profile");
    expect(footer?.className).toContain("shrink-0");
    expect(nav.className).toContain("flex-1");
    expect(nav.className).toContain("overflow-y-auto");
    expect(nav.contains(trigger)).toBe(false);
    expect(nav.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector("header")?.contains(trigger)).toBe(false);
    expect(screen.getAllByRole("button", { name: /منوی کاربر سارا/ })).toHaveLength(1);
    expect(within(trigger).getByText("سارا رضایی")).toBeTruthy();
    expect(within(trigger).getByText("sara@example.test")).toBeTruthy();
    expect(screen.getByPlaceholderText("جستجو در اقامتگاه، رزرو، کاربر...")).toBeTruthy();
    expect(screen.getByRole("button", { name: "اعلان‌ها" })).toBeTruthy();
  });

  it("keeps the collapsed trigger accessible and its menu above and inside the viewport bounds", () => {
    renderPanel(panel);
    fireEvent.click(screen.getByRole("button", { name: "جمع کردن منو" }));
    const trigger = screen.getByRole("button", { name: "منوی کاربر سارا رضایی" });
    expect(trigger.getAttribute("title")).toBe("سارا رضایی");
    expect(within(trigger).getByText("سارا رضایی").parentElement?.className).toContain("md:hidden");
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    ["bottom-full", "right-0", "max-h-[calc(100dvh-6rem)]", "max-w-[calc(100vw-2rem)]", "overflow-y-auto"].forEach((token) => expect(menu.className).toContain(token));
    expect(menu.className).not.toContain("top-12");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps a single profile inside the mobile drawer and closes it when the drawer closes", () => {
    renderPanel(panel);
    const sidebar = screen.getByRole("complementary");
    expect(sidebar.className).toContain("invisible");
    fireEvent.click(screen.getByRole("button", { name: "نمایش منو" }));
    expect(sidebar.className).not.toContain("invisible");
    const trigger = within(sidebar).getByRole("button", { name: /منوی کاربر سارا/ });
    expect(trigger.className).toContain("min-h-11");
    fireEvent.click(trigger);
    fireEvent.click(within(sidebar).getByRole("button", { name: "بستن منو" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(sidebar.className).toContain("invisible");
    expect(screen.getAllByRole("button", { name: /منوی کاربر سارا/ })).toHaveLength(1);
  });

  it("preserves keyboard navigation, workspace destinations, account settings and logout", () => {
    renderPanel(panel);
    const trigger = screen.getByRole("button", { name: /منوی کاربر سارا/ });
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "محیط مهمان" }));
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "خروج" }));
    fireEvent.keyDown(menu, { key: "Home" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "پنل اقامتگاه‌ها" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "پنل مدیریت" }));
    expect(mocks.push).toHaveBeenCalledWith("/admin");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "تنظیمات حساب" }));
    expect(screen.getByRole("dialog", { name: "تنظیمات حساب" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "بستن تنظیمات" }));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "خروج" }));
    expect(mocks.clearSession).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith("/login");
  });

  it("closes on outside pointers and Tab, and preserves theme controls", () => {
    renderPanel(panel);
    const trigger = screen.getByRole("button", { name: /منوی کاربر سارا/ });
    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByText("محتوای صفحه"));
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(screen.getByRole("button", { name: "تغییر حالت روشن و تیره" }));
    expect(trigger.closest(".dark")).toBeTruthy();
    fireEvent.click(trigger);
    expect(screen.getByRole("menu").className).toContain("bg-popover");
    fireEvent.click(screen.getByRole("button", { name: "اعلان‌ها" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

it("keeps public profile placement and trigger styling unchanged", () => {
  render(<KoochUserMenu />);
  const trigger = screen.getByRole("button", { name: /منوی کاربر سارا/ });
  expect(trigger.className).toContain("max-w-56");
  expect(trigger.closest("footer")).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByRole("menu").className).toContain("top-12");
  expect(screen.getByRole("button", { name: "بستن منوی کاربر" })).toBeTruthy();
});

it("shares Admin and Owner header appearance and interactive states without changing their canvases", () => {
  function captureHeader(panel: "admin" | "owner") {
    localStorage.setItem(dashboardThemeStorageKey, "light");
    const view = renderPanel(panel);
    const search = screen.getByPlaceholderText("جستجو در اقامتگاه، رزرو، کاربر...");
    const header = search.closest("header")!;
    const shell = header.parentElement!.parentElement!.parentElement!;
    const sidebar = screen.getByRole("complementary");
    const initialSidebarClasses = sidebar.className;
    const styles = () => ({
      header: header.className,
      layout: header.firstElementChild?.className,
      search: search.className,
      searchContainer: search.parentElement?.className,
      controls: within(header).getAllByRole("button").map((button) => button.className),
    });
    expect(header.className).toContain("bg-transparent");
    expect(header.className).not.toContain("border-b");
    expect(shell.className).toContain(panel === "admin" ? "bg-background" : "bg-slate-100");
    expect(within(header).queryByRole("button", { name: /منوی کاربر/ })).toBeNull();
    const light = styles();
    fireEvent.change(search, { target: { value: "رزرو" } });
    expect((search as HTMLInputElement).value).toBe("رزرو");
    fireEvent.click(within(header).getByRole("button", { name: "پیام‌ها" }));
    const activeMessages = within(header).getByRole("button", { name: "پیام‌ها" }).className;
    fireEvent.click(within(header).getByRole("button", { name: "پیام‌ها" }));
    expect(sidebar.className).toBe(initialSidebarClasses);
    fireEvent.click(within(header).getByRole("button", { name: "تغییر حالت روشن و تیره" }));
    expect(shell.className).toContain("dark");
    const dark = styles();
    expect(header.className).toBe(light.header);
    view.unmount();
    return { light, dark, activeMessages };
  }
  expect(captureHeader("owner")).toEqual(captureHeader("admin"));
});
