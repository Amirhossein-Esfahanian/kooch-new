import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import tailwindConfig from "../tailwind.config";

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
import adminSidebarStyles from "@/components/dashboard/AdminSidebar.module.css";

function renderPanel(panel: "admin" | "owner", pathname?: string) {
  mocks.pathname = pathname ?? (panel === "admin" ? "/admin" : "/owner/properties/11");
  const Layout = panel === "admin" ? AdminLayout : OwnerLayout;
  return render(<Layout><div>محتوای صفحه</div></Layout>);
}

beforeEach(() => { vi.clearAllMocks(); mocks.authLoading = false; mocks.role = "SuperAdmin"; mocks.permissions = []; mocks.userId = 7; sessionStorage.clear(); });

describe("Admin sidebar grouping", () => {
  it.each(["light", "dark"])("keeps compiled CSS neutral at active parent/child rows in %s", async theme => {
    window.history.replaceState(null, "", "/admin/site-settings");
    localStorage.setItem(dashboardThemeStorageKey, theme);
    renderPanel("admin", "/admin/site-settings");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const parent = within(nav).getByText("تنظیمات سامانه").closest("summary")!;
    const child = within(nav).getByRole("link", { name: "تنظیمات سایت" });
    const sibling = within(nav).getByRole("link", { name: "تنظیمات رزرو" });
    const compiled = await postcss([tailwindcss({ ...tailwindConfig,
      content: [{ raw: nav.outerHTML, extension: "html" }],
    })]).process(readFileSync("app/globals.css", "utf8"), { from: "app/globals.css" });
    const style = document.createElement("style");
    const moduleCss = postcss.parse(readFileSync("components/dashboard/AdminSidebar.module.css", "utf8"));
    moduleCss.walkRules(rule => {
      rule.selector = rule.selector.replace(/\.([a-zA-Z][\w-]*)/g, (_, name: string) => `.${adminSidebarStyles[name]}`);
    });
    document.head.append(style);
    try {
      // Real generated utilities and the full global stylesheet, in source order.
      // JSDOM retains var() values: this checks cascade, not browser appearance.
      expect(document.documentElement.dataset.dashboardWorkspace).toBe("admin");
      for (const moduleFirst of [true, false]) {
        style.textContent = moduleFirst ? `${moduleCss}\n${compiled.css}` : `${compiled.css}\n${moduleCss}`;
        expect(getComputedStyle(parent).backgroundColor).toBe("var(--admin-sidebar-parent-active)");
        expect(getComputedStyle(child).backgroundColor).toBe("var(--admin-sidebar-active)");
        const sidebar = screen.getByRole("complementary");
        expect(getComputedStyle(sidebar).backgroundColor).toBe("var(--admin-sidebar-surface)");
        expect(getComputedStyle(sidebar).getPropertyValue("--admin-sidebar-surface").replace(/,\s*/g, ",")).toBe(theme === "light"
          ? "color-mix(in srgb,var(--border) 95%,var(--background))" : "var(--card)");
        for (const row of [parent, child, sibling]) {
          expect(getComputedStyle(row).color).toBe("var(--foreground)");
          expect(getComputedStyle(row).fontSize).toBe("13px");
          expect(getComputedStyle(row).fontWeight).toBe("500");
          expect(getComputedStyle(row).borderRadius).toBe("0.375rem");
        }
        const chevron = parent.lastElementChild!.querySelector("svg")!;
        expect(getComputedStyle(chevron).width).toBe("12px");
        expect(getComputedStyle(chevron).height).toBe("12px");
      }
    } finally {
      style.remove();
      window.history.replaceState(null, "", "/");
    }
  });

  it("derives darker Light and readable Dark active shades from the actual sidebar/theme tokens", () => {
    const moduleCss = postcss.parse(readFileSync("components/dashboard/AdminSidebar.module.css", "utf8"));
    const globals = postcss.parse(readFileSync("app/globals.css", "utf8"));
    const values = (root: postcss.Root, selector: string) => {
      const result: Record<string, string> = {};
      root.walkRules(rule => {
        if (rule.selector.startsWith(selector)) rule.walkDecls(declaration => { result[declaration.prop] = declaration.value; });
      });
      return result;
    };
    const surface = values(moduleCss, ".sidebar");
    expect(surface["--admin-sidebar-surface"]).toBe("color-mix(in srgb, var(--border) 95%, var(--background))");
    expect(surface["--admin-sidebar-active"]).toBe("color-mix(in srgb, var(--admin-sidebar-surface) 93%, var(--foreground))");
    expect(surface["--admin-sidebar-parent-active"]).toBe("color-mix(in srgb, var(--admin-sidebar-surface) 94%, var(--foreground))");
    expect(values(moduleCss, ".darkSidebar")["--admin-sidebar-surface"]).toBe("var(--card)");
    const rgb = (hex: string) => hex.slice(1).match(/../g)!.map(value => parseInt(value, 16));
    const mix = (base: number[], tint: number[], weight: number) => base.map((value, i) => value * weight + tint[i] * (1 - weight));
    const average = (channels: number[]) => channels.reduce((sum, value) => sum + value, 0) / 3;
    const luminance = (channels: number[]) => channels.map(value => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
    const lightRule = globals.nodes.find(node => node.type === "rule" && node.selector === ":root") as postcss.Rule;
    const light = values(postcss.root({ nodes: [lightRule.clone()] }), ":root");
    const dark = values(globals, ".dark,");
    for (const theme of [light, dark]) {
      const base = theme === light ? mix(rgb(light["--border"]), rgb(light["--background"]), .95) : rgb(dark["--card"]);
      const foreground = rgb(theme["--foreground"]);
      for (const weight of [.93, .94]) {
        const selected = mix(base, foreground, weight);
        if (theme === light) {
          const shade = 1 - average(selected) / average(base);
          expect(shade).toBeGreaterThanOrEqual(.05);
          expect(shade).toBeLessThanOrEqual(.07);
          expect(selected.every((channel, i) => channel < base[i])).toBe(true);
        } else expect(selected.every((channel, i) => channel > base[i])).toBe(true);
        const contrasts = [luminance(foreground), luminance(selected)].sort((a, b) => b - a);
        expect((contrasts[0] + .05) / (contrasts[1] + .05)).toBeGreaterThanOrEqual(4.5);
      }
    }
    moduleCss.walkDecls(declaration => {
      expect(["color", "font-weight"].includes(declaration.prop)).toBe(false);
    });
  });

  it("uses down for expanded and left for collapsed RTL submenus without changing the shared chevron", () => {
    renderPanel("admin");
    const summary = screen.getByText("کاربران و تعاملات").closest("summary")!;
    const chevron = summary.lastElementChild!;
    expect(chevron.className).toContain("rotate-90");
    expect(chevron.querySelector("svg")!.classList.contains("rotate-180")).toBe(false);
    expect(chevron.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(summary);
    expect(chevron.className).toContain("rotate-0");
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(chevron.className).toContain("motion-reduce:transition-none");
    fireEvent.click(summary);
    expect(chevron.className).toContain("rotate-90");
  });

  it("scopes stable hover/focus scrollbars to Admin without disabling native scrolling", () => {
    const css = postcss.parse(readFileSync("components/dashboard/AdminSidebar.module.css", "utf8"));
    const declarations = (selector: string) => {
      const values: Record<string, string> = {};
      css.walkRules(rule => {
        if (rule.selector === selector && rule.parent?.type !== "atrule")
          rule.walkDecls(declaration => { values[declaration.prop] = declaration.value; });
      });
      return values;
    };
    expect(declarations(".navigation")).toEqual({ "scrollbar-gutter": "stable", "scrollbar-width": "thin", "scrollbar-color": "transparent transparent" });
    expect(declarations(".navigation:hover,\n.navigation:focus-within")["scrollbar-color"])
      .toBe("color-mix(in srgb, var(--muted-foreground) 45%, transparent) transparent");
    expect(declarations(".navigation::-webkit-scrollbar").width).toBe("6px");
    expect(declarations(".navigation::-webkit-scrollbar-button")).toEqual({ display: "none", width: "0", height: "0" });
    const webkit = css.nodes.find(node => node.type === "atrule" && node.params === "selector(::-webkit-scrollbar)") as postcss.AtRule;
    const webkitRule = webkit.nodes![0] as postcss.Rule;
    expect(webkitRule.selector.split(",").map(selector => selector.trim()))
      .toEqual([".navigation", ".navigation:hover", ".navigation:focus-within"]);
    expect(webkitRule.nodes.map(node => node.type === "decl" ? [node.prop, node.value] : []))
      .toEqual([["scrollbar-width", "auto"], ["scrollbar-color", "auto"]]);
    const view = renderPanel("admin");
    let nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.classList.contains(adminSidebarStyles.navigation)).toBe(true);
    expect(nav.className).toContain("overflow-y-auto");
    const link = within(nav).getByRole("link", { name: "داشبورد" });
    link.focus(); expect(document.activeElement).toBe(link);
    view.unmount();
    renderPanel("owner");
    nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.classList.contains(adminSidebarStyles.navigation)).toBe(false);
    expect(nav.className).toContain("overflow-y-auto");
  });

  const expectedLightAssets: Record<string, string> = {
    "/admin": "gauge-high", "/admin/tasks": "tasks",
    "/admin/properties": "hotel", "/admin/property-members": "building-user", "/admin/amenities": "concierge-bell",
    "/admin/users": "user-gear", "/admin/guests": "user-group-simple",
    "/admin/reservations": "calendar-circle-user", "/admin/reviews": "comments-alt", "/admin/promotions": "gift-card",
    "/admin/settlements": "receipt", "/admin/wallet/withdrawals": "money-bill-transfer",
    "/admin/reports": "pie-chart", "/admin/activity-history": "history",
    "/admin/site-settings": "gear-complex-code", "/admin/reservation-settings": "folder-gear", "/admin/settings": "screwdriver-wrench",
  };

  it("retains all 17 approved Light mappings in icon-only mode and scopes draw activation to individual links", async () => {
    renderPanel("admin");
    fireEvent.click(screen.getByRole("button", { name: "جمع کردن منو" }));
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    await waitFor(() => expect(nav.querySelectorAll("mask")).toHaveLength(17));
    const links = Array.from(nav.querySelectorAll("a"));
    const ids: string[] = [];
    for (const link of links) {
      const expected = expectedLightAssets[link.getAttribute("href")!];
      expect(expected).toBeTruthy();
      expect(link.hasAttribute("data-kooch-icon-draw-trigger")).toBe(true);
      const icon = link.firstElementChild as HTMLElement;
      expect(icon.style.getPropertyValue("--kooch-icon-size")).toBe("20px");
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
    expect(dashboard.classList.contains(adminSidebarStyles.active)).toBe(true);
    expect(dashboard.className).toContain("font-medium");
    expect(dashboard.className).not.toContain("text-white");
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
    await waitFor(() => expect(nav.querySelectorAll("a[data-kooch-icon-draw-trigger] mask")).toHaveLength(9));
    expect(nav.querySelectorAll("details")).toHaveLength(2);
    expect(nav.querySelectorAll('details a > [aria-hidden="true"] > .h-1.w-1')).toHaveLength(8);
  });

  it("leaves Owner navigation icons and activation unchanged", () => {
    renderPanel("owner");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.querySelector("[data-kooch-icon-draw-trigger], mask")).toBeNull();
    expect((within(nav).getByRole("link", { name: "داشبورد" }).firstElementChild as HTMLElement).style.mask)
      .toContain("/svgs/tachometer-alt.svg");
  });

  it("keeps nine primary links direct and assigns every authorized route exactly once", () => {
    renderPanel("admin");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.slice(0, 4).map(link => link.textContent)).toEqual([
      "داشبورد", "مدیریت رزروها", "مدیریت اقامتگاه‌ها", "کارهای من",
    ]);
    expect(links).toHaveLength(17);
    expect(new Set(links.map(link => link.getAttribute("href"))).size).toBe(17);
    const direct = links.filter(link => !link.closest("details"));
    expect(direct).toHaveLength(9);
    for (const details of nav.querySelectorAll("details")) {
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")!.getAttribute("aria-expanded")).toBe("false");
    }
    for (const link of direct) expect(within(nav).getByRole("link", { name: link.textContent! })).toBe(link);
    expect(direct.slice(4).map(link => link.textContent)).toEqual(["پروموشن‌ها", "تسویه‌ها", "درخواست‌های برداشت", "گزارش‌ها", "تاریخچه فعالیت‌ها"]);
    expect(Array.from(nav.querySelectorAll("summary"), summary => summary.textContent)).toEqual(["کاربران و تعاملات", "تنظیمات سامانه"]);
    for (const [title, subtitle] of [
      ["عملیات روزانه", "مدیریت رزروها و فعالیت‌های جاری"],
      ["فروش و مالی", "پروموشن‌ها و امور مالی"],
      ["مدیریت سامانه", "نظارت، دسترسی‌ها و پیکربندی"],
    ]) {
      const heading = within(nav).getByRole("heading", { name: title, level: 2 });
      expect(heading.closest("summary,button,a")).toBeNull();
      expect(heading.classList.contains("text-primary")).toBe(true);
      expect(within(nav).getByText(subtitle).classList.contains("text-muted-foreground")).toBe(true);
    }
    const users = within(nav).getByText("کاربران و تعاملات").closest("details")!;
    const settings = within(nav).getByText("تنظیمات سامانه").closest("details")!;
    expect(Array.from(users.querySelectorAll("a"), link => link.textContent)).toEqual(["مدیریت مهمان‌ها", "مدیریت نظرات", "کاربران مدیریتی سامانه", "اعضای اقامتگاه‌ها"]);
    expect(Array.from(settings.querySelectorAll("a"), link => link.textContent)).toEqual(["مدیریت امکانات", "تنظیمات سایت", "تنظیمات رزرو", "تنظیمات"]);
    for (const details of [users, settings]) {
      const summary = details.querySelector("summary")!;
      expect((summary.firstElementChild as HTMLElement).style.getPropertyValue("--kooch-icon-size")).toBe("20px");
      expect(summary.querySelector("svg")).toBeTruthy();
      expect(summary.className).toContain("py-1.5 text-[13px] font-medium leading-5");
      expect(details.querySelector("div[id]")!.className).toContain("ps-3");
    }
  });

  it.each(["light", "dark"])("distinguishes active parent and child with neutral surfaces and 4px dots in %s", theme => {
    localStorage.setItem(dashboardThemeStorageKey, theme);
    renderPanel("admin", "/admin/site-settings");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const parent = within(nav).getByText("تنظیمات سامانه").closest("summary")!;
    const child = within(nav).getByRole("link", { name: "تنظیمات سایت" });
    const sibling = within(nav).getByRole("link", { name: "تنظیمات رزرو" });
    expect(parent.classList.contains(adminSidebarStyles.activeParent)).toBe(true);
    expect(child.classList.contains(adminSidebarStyles.active)).toBe(true);
    expect(child.getAttribute("aria-current")).toBe("page");
    expect(parent.getAttribute("aria-current")).toBeNull();
    expect(sibling.className).toContain("font-medium");
    for (const control of [parent, child, sibling]) {
      expect(control.className).toContain("text-[13px]");
      expect(control.className).toContain("font-medium");
      expect(control.className).toContain("focus-visible:ring-2");
      expect(control.className).not.toMatch(/text-white|shadow-blue|bg-\[var\(--theme-primary\)\]/);
    }
    const marker = child.firstElementChild as HTMLElement;
    expect(marker.getAttribute("aria-hidden")).toBe("true");
    expect(marker.className).toContain("text-primary");
    expect(marker.firstElementChild?.className).toBe("h-1 w-1 rounded-full bg-current");
    expect(child.querySelector("mask")).toBeNull();
    expect(sibling.firstElementChild?.className).toContain("text-muted-foreground");
    expect(within(nav).getByRole("link", { name: "داشبورد" }).firstElementChild?.getAttribute("style"))
      .toContain("--kooch-icon-size: 20px");
    fireEvent.click(parent);
    expect(parent.getAttribute("aria-expanded")).toBe("false");
    expect(parent.classList.contains(adminSidebarStyles.activeParent)).toBe(true);
    expect(child.getAttribute("aria-current")).toBe("page");
    fireEvent.click(within(nav).getByText("کاربران و تعاملات"));
    expect(parent.getAttribute("aria-expanded")).toBe("false");
    expect(parent.classList.contains(adminSidebarStyles.activeParent)).toBe(true);
    expect(within(nav).getByRole("heading", { name: "مدیریت سامانه" }).className).toContain("text-primary");
  });

  it("hides empty unauthorized groups without changing menu permission gates", () => {
    mocks.role = "AdminAssistant";
    renderPanel("admin");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const users = within(nav).getByText("کاربران و تعاملات").closest("details")!;
    expect(Array.from(users.querySelectorAll("a"), link => link.textContent)).toEqual(["مدیریت مهمان‌ها"]);
    for (const label of ["تسویه‌ها", "درخواست‌های برداشت", "گزارش‌ها", "تاریخچه فعالیت‌ها", "اعضای اقامتگاه‌ها", "مدیریت امکانات"]) {
      expect(within(nav).queryByText(label)).toBeNull();
    }
    expect(within(nav).queryByText("مدیریت نظرات")).toBeNull();
    expect(within(nav).queryByText("کاربران مدیریتی سامانه")).toBeNull();
    expect(within(nav).getByText("مدیریت مهمان‌ها")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "پروموشن‌ها" })).toBeTruthy();
    expect(within(nav).getByRole("heading", { name: "فروش و مالی" })).toBeTruthy();
  });

  it("expands active nested routes, persists other choices through navigation and remount", () => {
    sessionStorage.setItem("kooch:admin-navigation:7", JSON.stringify({ users: false, properties: true }));
    const view = renderPanel("admin", "/admin/users/42");
    const users = screen.getByText("کاربران و تعاملات").closest("details")!;
    expect(users.open).toBe(true);
    const settingsSummary = screen.getByText("تنظیمات سامانه");
    fireEvent.click(settingsSummary);
    expect(settingsSummary.closest("details")!.open).toBe(true);
    mocks.pathname = "/admin/tasks";
    view.rerender(<AdminLayout>محتوای صفحه</AdminLayout>);
    expect(settingsSummary.closest("details")!.open).toBe(true);
    view.unmount();
    renderPanel("admin", "/admin/amenities");
    expect(screen.getByText("تنظیمات سامانه").closest("details")!.open).toBe(true);
    expect(screen.getByRole("link", { name: "مدیریت امکانات" }).getAttribute("aria-current")).toBe("page");
    const summary = screen.getByText("تنظیمات سامانه").closest("summary")!;
    expect(document.getElementById(summary.getAttribute("aria-controls")!)).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("kooch:admin-navigation:7")!)).not.toHaveProperty("properties");
  });

  it.each(["/admin/guests", "/admin/reviews"])("opens the interactions group for %s and preserves its existing preference key", pathname => {
    sessionStorage.setItem("kooch:admin-navigation:7", JSON.stringify({ users: false }));
    const view = renderPanel("admin", pathname);
    const summary = screen.getByText("کاربران و تعاملات").closest("summary")!;
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(summary.classList.contains(adminSidebarStyles.activeParent)).toBe(true);
    const active = summary.closest("details")!.querySelector('a[aria-current="page"]')!;
    expect(active.getAttribute("href")).toBe(pathname);
    expect(active.classList.contains(adminSidebarStyles.active)).toBe(true);
    expect(active.querySelector(".h-1.w-1")).toBeTruthy();
    fireEvent.click(summary);
    expect(JSON.parse(sessionStorage.getItem("kooch:admin-navigation:7")!)).toEqual({ users: false });
    mocks.pathname = "/admin/tasks";
    view.rerender(<AdminLayout>محتوای صفحه</AdminLayout>);
    expect(summary.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps authorized access submenus independent while daily links stay directly accessible", () => {
    mocks.role = "AdminAssistant";
    mocks.permissions = ["ManageUsers", "ManageReservations"];
    renderPanel("admin", "/admin/reservations/42");
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    const users = within(nav).getByText("کاربران و تعاملات").closest("details")!;
    const settings = within(nav).getByText("تنظیمات سامانه").closest("details")!;
    expect(users.open).toBe(false); expect(settings.open).toBe(false);
    expect(users.querySelectorAll("a")).toHaveLength(3);
    const active = within(nav).getByRole("link", { name: "مدیریت رزروها" });
    expect(active.closest("details")).toBeNull();
    expect(active.getAttribute("aria-current")).toBe("page");
    fireEvent.click(users.querySelector("summary")!);
    expect(users.open).toBe(true); expect(settings.open).toBe(false);
    fireEvent.click(settings.querySelector("summary")!);
    expect(users.open).toBe(true); expect(settings.open).toBe(true);
    fireEvent.click(users.querySelector("summary")!);
    expect(users.open).toBe(false); expect(settings.open).toBe(true);
  });

  it("keeps all icons directly accessible when collapsed and restores groups for mobile", () => {
    renderPanel("admin");
    fireEvent.click(screen.getByRole("button", { name: "جمع کردن منو" }));
    const nav = within(screen.getByRole("complementary")).getByRole("navigation");
    expect(nav.querySelector("details")).toBeNull();
    expect(within(nav).queryAllByRole("heading")).toHaveLength(0);
    expect(within(nav).getAllByRole("link")).toHaveLength(17);
    const link = within(nav).getByRole("link", { name: "تسویه‌ها" });
    expect(link.getAttribute("title")).toBe("تسویه‌ها");
    expect(link.querySelector('[aria-hidden="true"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "نمایش منو" }));
    expect(nav.querySelectorAll("details")).toHaveLength(2);
  });

  it("isolates preferences by account and tolerates corrupted or unavailable storage", () => {
    sessionStorage.setItem("kooch:admin-navigation:7", "broken");
    const view = renderPanel("admin");
    fireEvent.click(screen.getByText("تنظیمات سامانه"));
    expect(screen.getByText("تنظیمات سامانه").closest("details")!.open).toBe(true);
    view.unmount();
    mocks.userId = 8;
    const second = renderPanel("admin");
    expect(screen.getByText("تنظیمات سامانه").closest("details")!.open).toBe(false);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Unavailable"); });
    fireEvent.click(screen.getByText("تنظیمات سامانه"));
    expect(screen.getByText("تنظیمات سامانه").closest("details")!.open).toBe(true);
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
    expect(screen.getByPlaceholderText("جست‌وجوی صفحات و تنظیمات...")).toBeTruthy();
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
    const search = screen.getByPlaceholderText("جست‌وجوی صفحات و تنظیمات...");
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
    fireEvent.pointerDown(within(header).getByRole("button", { name: "پیام‌ها" }));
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
