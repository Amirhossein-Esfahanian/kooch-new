import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminLayout } from "@/components/dashboard/DashboardLayouts";
import { KoochPageHeader } from "@/components/KoochPageHeader";
import { KoochButton } from "@/components/KoochButton";
import headerStyles from "@/components/KoochPageHeader.module.css";

const auth = vi.hoisted(() => ({
  current: {
    authenticated: true,
    loading: false,
    platformPermissions: [] as string[],
    platformRole: "SuperAdmin" as "SuperAdmin" | "AdminAssistant",
    refreshSession: vi.fn(),
    workspaces: ["admin"],
  },
}));

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
const siteSettings = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("@/lib/site-settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/site-settings")>();
  return { ...actual, fetchPublicSiteSettings: siteSettings.fetch };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/users",
  useRouter: () => navigation,
}));

vi.mock("@/components/auth/AuthSessionProvider", () => ({
  resolveSessionDestination: () => "/",
  useAuthSession: () => auth.current,
}));

vi.mock("@/components/KoochUserMenu", () => ({
  KoochUserMenu: () => <button type="button">حساب کاربری</button>,
}));

beforeEach(() => {
  navigation.replace.mockReset();
  navigation.push.mockReset();
  siteSettings.fetch.mockReset();
  siteSettings.fetch.mockResolvedValue({});
  auth.current = {
    authenticated: true,
    loading: false,
    platformPermissions: [],
    platformRole: "SuperAdmin",
    refreshSession: vi.fn(),
    workspaces: ["admin"],
  };
});

describe("Admin header layout", () => {
  it("connects global search to an already-loaded authorized property without extra settings requests", async () => {
    render(<AdminLayout searchProperty={{ id: 17, name: "خانه قاجاری" }}><div>محتوا</div></AdminLayout>);
    await waitFor(() => expect(siteSettings.fetch).toHaveBeenCalledTimes(1));
    const search = screen.getByRole("combobox", { name: "جست‌وجوی صفحات، تنظیمات و اقامتگاه‌ها" });
    fireEvent.change(search, { target: { value: "نرخ کودک" } });
    const result = screen.getByRole("option", { name: /^نرخ کودک/ });
    expect(result.textContent).toContain("خانه قاجاری");
    fireEvent.click(result);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/17?step=8&setting=admin.child-rate&field=childPrice");
    expect(siteSettings.fetch).toHaveBeenCalledTimes(1);
  });
  it("exposes review moderation only to SuperAdmin, not a delegated ManageReviews permission", () => {
    auth.current.platformRole = "AdminAssistant";
    auth.current.platformPermissions = ["ManageReviews"];
    const view = render(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.queryByRole("link", { name: "مدیریت نظرات" })).toBeNull();
    auth.current.platformRole = "SuperAdmin";
    view.rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.getByRole("link", { name: "مدیریت نظرات" }).getAttribute("href")).toBe("/admin/reviews");
  });
  it("enables Admin button styling and updates it with the existing theme toggle", () => {
    render(<AdminLayout><KoochButton>ایجاد</KoochButton></AdminLayout>);
    const action = screen.getByRole("button", { name: "ایجاد" });
    expect(action.getAttribute("data-kooch-button-theme")).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "تغییر حالت روشن و تیره" }));
    expect(action.getAttribute("data-kooch-button-theme")).toBe("dark");
  });
  it("shows activity history only with the Admin reports permission", () => {
    auth.current.platformRole = "AdminAssistant";
    const view = render(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.queryByRole("link", { name: "تاریخچه فعالیت‌ها" })).toBeNull();
    auth.current.platformPermissions = ["ViewReports"];
    view.rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.getByRole("link", { name: "تاریخچه فعالیت‌ها" }).getAttribute("href"))
      .toBe("/admin/activity-history");
  });
  it("uses the configured site name when no logo is set", async () => {
    siteSettings.fetch.mockResolvedValue({ "site.name": "اقامت آزمون", "site.logoUrl": "" });
    render(<AdminLayout>محتوا</AdminLayout>);
    expect(await screen.findByText("اقامت آزمون")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "اقامت آزمون" })).toBeNull();
  });

  it("shows a configured logo and keeps the site-name fallback on settings failure", async () => {
    siteSettings.fetch.mockResolvedValueOnce({ "site.name": "اقامت آزمون", "site.logoUrl": "/logo-test.png" });
    const view = render(<AdminLayout>محتوا</AdminLayout>);
    expect(await screen.findByRole("img", { name: "اقامت آزمون" })).toBeTruthy();
    view.unmount();

    siteSettings.fetch.mockRejectedValueOnce(new Error("offline"));
    render(<AdminLayout>محتوا</AdminLayout>);
    expect(await screen.findByText("کوچ")).toBeTruthy();
  });
  it("keeps global search in the integrated navbar", () => {
    render(
      <AdminLayout>
        <KoochPageHeader
          appearance="plain"
          description="فهرست کاربران سامانه"
          eyebrow="پنل مدیریت"
          title="مدیریت کاربران"
        />
      </AdminLayout>,
    );

    const globalSearch = screen.getByPlaceholderText(
      "جست‌وجوی صفحات و تنظیمات...",
    );
    expect(globalSearch.getAttribute("type")).toBe("search");
    expect(document.querySelector('[data-slot="page-breadcrumb"]')?.classList.contains(headerStyles.breadcrumb)).toBe(true);
    const navbar = globalSearch.closest("header");
    expect(navbar?.className).toContain("bg-transparent");
    expect(navbar?.className).not.toContain("bg-white");
    const shell = navbar?.parentElement?.parentElement?.parentElement;
    expect(shell?.className).toContain("bg-background");

    fireEvent.click(
      screen.getByRole("button", { name: "تغییر حالت روشن و تیره" }),
    );
    expect(shell?.className).toContain("dark");
    expect(globalSearch.closest("header")?.className).toContain("bg-transparent");
  });

  it("renders the compact breadcrumb and lighter title hierarchy", () => {
    render(
      <KoochPageHeader
        appearance="plain"
        description="فهرست کاربران سامانه"
        eyebrow="پنل مدیریت"
        title="مدیریت کاربران"
      />,
    );

    const breadcrumb = document.querySelector('[data-slot="page-breadcrumb"]');
    expect(breadcrumb?.textContent).toBe("پنل مدیریت");
    expect(breadcrumb?.className).toContain("font-normal");
    expect(screen.queryByRole("navigation")).toBeNull();
    const title = screen.getByRole("heading", { name: "مدیریت کاربران" });
    expect(title.className).toContain("font-semibold");
    expect(title.className).not.toContain("font-bold");
    expect(title.closest("header")?.className).toContain("py-1");
    expect(title.closest("header")?.className).not.toContain("bg-card");
    expect(screen.getByText("فهرست کاربران سامانه").className).toContain(
      "font-normal",
    );
  });

  it("preserves the existing card appearance for non-Admin consumers", () => {
    render(
      <KoochPageHeader
        description="فهرست رزروهای حساب کاربری"
        eyebrow="حساب کاربری"
        title="رزروهای من"
      />,
    );

    const title = screen.getByRole("heading", { name: "رزروهای من" });
    expect(title.className).toContain("font-bold");
    expect(title.closest("header")?.className).toContain("bg-card");
    expect(screen.getByText("حساب کاربری").className).toContain("font-bold");
    expect(
      screen.getByText("فهرست رزروهای حساب کاربری").className,
    ).not.toContain("max-w-3xl");
  });

  it("shows Admin Users to SuperAdmin regardless of assigned platform permissions", () => {
    render(<AdminLayout>محتوا</AdminLayout>);

    expect(
      screen.getByRole("link", { name: "کاربران مدیریتی سامانه" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "اعضای اقامتگاه‌ها" })
        .getAttribute("href"),
    ).toBe("/admin/property-members");
  });

  it("shows Admin Users to AdminAssistant only with ManageUsers", () => {
    auth.current.platformRole = "AdminAssistant";
    const { rerender } = render(<AdminLayout>محتوا</AdminLayout>);

    expect(
      screen.queryByRole("link", { name: "کاربران مدیریتی سامانه" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "اعضای اقامتگاه‌ها" }),
    ).toBeNull();

    auth.current.platformPermissions = ["ManageUsers"];
    rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(
      screen.getByRole("link", { name: "کاربران مدیریتی سامانه" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "اعضای اقامتگاه‌ها" }),
    ).toBeTruthy();
  });

  it("shows Site Settings only to SuperAdmin or an AdminAssistant with ManageSettings", () => {
    const { rerender } = render(<AdminLayout>محتوا</AdminLayout>);

    expect(
      screen.getByRole("link", { name: "تنظیمات سایت" }),
    ).toBeTruthy();

    auth.current.platformRole = "AdminAssistant";
    rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(
      screen.queryByRole("link", { name: "تنظیمات سایت" }),
    ).toBeNull();

    auth.current.platformPermissions = ["ManageSettings"];
    rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(
      screen.getByRole("link", { name: "تنظیمات سایت" }),
    ).toBeTruthy();
  });

  it("redirects an AdminAssistant without ManageSettings away from guarded content", async () => {
    auth.current.platformRole = "AdminAssistant";

    render(
      <AdminLayout requiredPlatformPermission="ManageSettings">
        <div data-testid="site-settings-content">تنظیمات</div>
      </AdminLayout>,
    );

    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith("/admin"),
    );
    expect(screen.queryByTestId("site-settings-content")).toBeNull();
  });

  it("allows an AdminAssistant with ManageSettings into guarded content", () => {
    auth.current.platformRole = "AdminAssistant";
    auth.current.platformPermissions = ["ManageSettings"];

    render(
      <AdminLayout requiredPlatformPermission="ManageSettings">
        <div data-testid="site-settings-content">تنظیمات</div>
      </AdminLayout>,
    );

    expect(screen.getByTestId("site-settings-content")).toBeTruthy();
  });

  it("keeps Site Settings permission-gated without a standalone Cashback destination", () => {
    const { rerender } = render(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.getByRole("link", { name: "تنظیمات سایت" }).getAttribute("href"))
      .toBe("/admin/site-settings");
    expect(screen.queryByRole("link", { name: "تنظیمات کش‌بک" })).toBeNull();

    auth.current.platformRole = "AdminAssistant";
    rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.queryByRole("link", { name: "تنظیمات کش‌بک" })).toBeNull();

    auth.current.platformPermissions = ["ManageSettings"];
    rerender(<AdminLayout>محتوا</AdminLayout>);
    expect(screen.getByRole("link", { name: "تنظیمات سایت" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "تنظیمات کش‌بک" })).toBeNull();
  });
});
