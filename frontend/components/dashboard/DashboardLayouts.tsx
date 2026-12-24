"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  resolveSessionDestination,
  useAuthSession,
} from "@/components/auth/AuthSessionProvider";
import { KoochCard } from "@/components/KoochCard";
import { KoochButton, KoochButtonAppearanceProvider } from "@/components/KoochButton";
import { KoochPageHeader, KoochBreadcrumbAppearanceProvider } from "@/components/KoochPageHeader";
import { KoochUserMenu } from "@/components/KoochUserMenu";
import type { PropertyPermissionMatrix } from "@/components/auth/AuthSessionProvider";
import { useOwnerProperty } from "@/components/owner/OwnerPropertyProvider";
import type { PermissionGroup } from "@/lib/owner-api";
import { canViewOwnerMenuItem } from "@/lib/property-menu-permissions";
import { formatDateTime } from "@/lib/account-reservations";
import { shouldBypassImageOptimization } from "@/lib/image-delivery";
import { useDashboardTheme } from "@/lib/dashboard-theme";
import { defaultSiteSettings, fetchPublicSiteSettings, mergeSiteSettings, settingValue, type SiteSettingsMap } from "@/lib/site-settings";
import {
  getNotifications,
  getNotificationUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  type AccountNotification,
} from "@/lib/account-notifications";
import { KoochIcon, type KoochIconName } from "../KoochIcon";
import disclosureStyles from "@/components/KoochDisclosure.module.css";
import { KoochDropdownChevron } from "@/components/KoochFormControls";

type DashboardMenuItem = {
  href: string;
  icon: string;
  label: string;
  exact?: boolean;
  platformPermission?: string;
  superAdminOnly?: boolean;
};

type OwnerDashboardMenuItem = DashboardMenuItem & {
  permission: PermissionGroup;
};
const menuIcons = {
  settings: "/svgs/cog-l.svg",
  notification: "/svgs/bell-l.svg",
  logout: "/svgs/left-from-bracket-l.svg",
  account: "/svgs/user-circle-l.svg",
  menu: "/svgs/sidebar-flip-l.svg",
  close: "/svgs/x-l.svg",
  home: "/svgs/house-l.svg",
  messages: "/svgs/message-l.svg",
  dark: "/svgs/moon-cloud-l.svg",
  light: "/svgs/sun-alt-l.svg",
  search: "/svgs/search-l.svg",
} as const;

type MenuIconName = keyof typeof menuIcons;
const adminMenuItems: (Omit<DashboardMenuItem, "icon"> & { icon: KoochIconName })[] = [
  {
    label: "داشبورد",
    icon: "navLightDashboard",
    href: "/admin",
    exact: true,
  },
  {
    label: "مدیریت اقامتگاه‌ها",
    icon: "navLightProperties",
    href: "/admin/properties",
  },
  {
    label: "کاربران مدیریتی سامانه",
    icon: "navLightAdministrators",
    href: "/admin/users",
    platformPermission: "ManageUsers",
  },
  {
    label: "اعضای اقامتگاه‌ها",
    icon: "navLightPropertyMembers",
    href: "/admin/property-members",
    platformPermission: "ManageUsers",
  },
  { label: "مدیریت مهمان‌ها", icon: "navLightGuests", href: "/admin/guests" },
  { label: "مدیریت نظرات", icon: "navLightReviews", href: "/admin/reviews", platformPermission: "ManageReviews", superAdminOnly: true },
  {
    label: "مدیریت امکانات",
    icon: "navLightAmenities",
    href: "/admin/amenities",
    platformPermission: "ManageAmenities",
  },
  {
    label: "تنظیمات سایت",
    icon: "navLightSiteSettings",
    href: "/admin/site-settings",
    platformPermission: "ManageSettings",
  },
  {
    label: "تنظیمات رزرو",
    icon: "navLightBookingSettings",
    href: "/admin/reservation-settings",
  },
  {
    label: "مدیریت رزروها",
    icon: "navLightReservations",
    href: "/admin/reservations",
  },
  {
    label: "کارهای من",
    icon: "navLightTasks",
    href: "/admin/tasks",
    platformPermission: "ManageReservations",
  },
  { label: "پروموشن‌ها", icon: "navLightPromotions", href: "/admin/promotions" },
  {
    label: "گزارش‌ها",
    icon: "navLightReports",
    href: "/admin/reports",
    platformPermission: "ViewReports",
  },
  {
    label: "تاریخچه فعالیت‌ها",
    icon: "navLightActivity",
    href: "/admin/activity-history",
    platformPermission: "ViewReports",
  },
  {
    label: "تسویه‌ها",
    icon: "navLightSettlements",
    href: "/admin/settlements",
    platformPermission: "ManagePayments",
  },
  {
    label: "درخواست‌های برداشت",
    icon: "navLightWithdrawals",
    href: "/admin/wallet/withdrawals",
    platformPermission: "ManagePayments",
  },
  { label: "تنظیمات", icon: "navLightSettings", href: "/admin/settings" },
];

const adminNavigationGroups = [
  { id: "users", label: "کاربران و دسترسی‌ها", icon: "navLightAdministrators", paths: ["/admin/users", "/admin/property-members"] },
  { id: "settings", label: "تنظیمات سامانه", icon: "navLightSettings", paths: ["/admin/amenities", "/admin/site-settings", "/admin/reservation-settings", "/admin/settings"] },
] satisfies { id: string; label: string; icon: KoochIconName; paths: string[] }[];

const adminNavigationSections = [
  { id: "daily", label: "عملیات روزانه", subtitle: "مدیریت رزروها و فعالیت‌های جاری",
    paths: ["/admin", "/admin/reservations", "/admin/properties", "/admin/tasks", "/admin/guests", "/admin/reviews"], groups: [] },
  { id: "finance", label: "فروش و مالی", subtitle: "پروموشن‌ها و امور مالی",
    paths: ["/admin/promotions", "/admin/settlements", "/admin/wallet/withdrawals"], groups: [] },
  { id: "system", label: "مدیریت سامانه", subtitle: "نظارت، دسترسی‌ها و پیکربندی",
    paths: ["/admin/reports", "/admin/activity-history"], groups: ["users", "settings"] },
];

function isMenuItemActive(item: DashboardMenuItem, pathname: string) {
  const path = item.href.split("#")[0];
  return !item.href.includes("#") && (item.exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`));
}

function AdminNavigationGroups({ items, pathname, collapsed, darkMode, renderItem }: {
  items: DashboardMenuItem[]; pathname: string; collapsed: boolean; darkMode: boolean;
  renderItem: (item: DashboardMenuItem) => ReactNode;
}) {
  const { user } = useAuthSession();
  const key = user?.userId ? `kooch:admin-navigation:${user.userId}` : null;
  const prefix = useId();
  const activeGroup = adminNavigationGroups.find(group => items.some(item =>
    group.paths.includes(item.href) && isMenuItemActive(item, pathname)))?.id;
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let saved: Record<string, boolean> = {};
    try {
      const value: unknown = key ? JSON.parse(sessionStorage.getItem(key) ?? "{}") : {};
      if (value && typeof value === "object" && !Array.isArray(value)) {
        saved = Object.fromEntries(Object.entries(value).filter(([id, open]) =>
          adminNavigationGroups.some(group => group.id === id) && typeof open === "boolean"));
      }
    } catch { /* Storage is optional; navigation remains usable. */ }
    if (activeGroup) saved[activeGroup] = true;
    setPreferences(saved);
  }, [key, pathname, activeGroup]);

  const toggle = (id: string, open: boolean) => {
    const next = { ...preferences, [id]: open };
    setPreferences(next);
    try { if (key) sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Nonessential preference. */ }
  };
  const itemsAt = (paths: string[]) => paths.flatMap(path => items.filter(item => item.href === path));
  return <>{adminNavigationSections.map(section => {
    const primaryItems = itemsAt(section.paths);
    const groups = adminNavigationGroups.filter(group => section.groups.includes(group.id) && itemsAt(group.paths).length);
    if (!primaryItems.length && !groups.length) return null;
    return <section key={section.id} aria-labelledby={collapsed ? undefined : `${prefix}-${section.id}-heading`}
      className={collapsed ? "grid gap-1" : "mt-3 grid gap-1 first:mt-0"}>
      {!collapsed && <div className="mb-1 px-2.5">
        <h2 id={`${prefix}-${section.id}-heading`} className="text-xs font-bold text-primary">{section.label}</h2>
        <p className="text-[10px] leading-4 text-muted-foreground">{section.subtitle}</p>
      </div>}
      {primaryItems.map(renderItem)}
      {groups.map(group => {
        const children = itemsAt(group.paths);
        if (collapsed) return <div key={group.id} className="grid gap-1">{children.map(renderItem)}</div>;
        const open = preferences[group.id] ?? children.some(item => isMenuItemActive(item, pathname));
        return <details key={group.id} open={open} className={disclosureStyles.animated}>
          <summary aria-expanded={open} aria-controls={`${prefix}-${group.id}`}
            onClick={event => { event.preventDefault(); toggle(group.id, !open); }}
            className={`flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-bold transition outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden ${darkMode
              ? "text-slate-300 hover:bg-white/10 hover:text-white"
              : "text-slate-700 hover:bg-white hover:text-[var(--theme-primary-text)]"}`}>
            <KoochIcon name={group.icon} size="lg" />
            <span className="flex-1">{group.label}</span><KoochDropdownChevron open={open} />
          </summary>
          <div id={`${prefix}-${group.id}`} className="grid gap-1 ps-3">{children.map(renderItem)}</div>
        </details>;
      })}
    </section>;
  })}</>;
}

function canViewAdminMenuItem(
  item: DashboardMenuItem,
  platformPermissions: string[],
  platformRole?: string | null,
) {
  return (
    (!item.superAdminOnly || platformRole === "SuperAdmin") && (
    !item.platformPermission ||
    platformRole === "SuperAdmin" ||
    platformPermissions.includes(item.platformPermission))
  );
}
function MenuIcon({ icon }: { icon: string }) {
  const isSvgPath = icon.startsWith("/");

  if (!isSvgPath) {
    return <span>{icon}</span>;
  }

  return (
    <span
      aria-hidden="true"
      className="inline-block h-6 w-6 bg-current"
      style={{
        WebkitMask: `url(${icon}) center / contain no-repeat`,
        mask: `url(${icon}) center / contain no-repeat`,
      }}
    />
  );
}

function getOwnerMenuItems(
  propertyId: string | undefined,
  permissions: PropertyPermissionMatrix | null | undefined,
): DashboardMenuItem[] {
  const fallbackHref = "/owner/select-property";
  const base = propertyId ? `/owner/properties/${propertyId}` : fallbackHref;

  const items: OwnerDashboardMenuItem[] = [
    {
      label: "داشبورد",
      icon: "/svgs/tachometer-alt.svg",
      href: propertyId ? `${base}/dashboard` : fallbackHref,
      permission: "Dashboard",
    },
    {
      label: "اقامتگاه من",
      icon: "/svgs/hotel.svg",
      href: propertyId ? base : "/owner/properties",
      exact: true,
      permission: "Properties",
    },
    {
      label: "اتاق‌ها",
      icon: "/svgs/bed-alt.svg",
      href: propertyId ? `${base}/rooms` : fallbackHref,
      permission: "Rooms",
    },
    {
      label: "ظرفیت اتاق‌ها",
      icon: "/svgs/table.svg",
      href: propertyId ? `${base}/inventory` : fallbackHref,
      permission: "Inventory",
    },
    {
      label: "قیمت‌گذاری اتاق‌ها",
      icon: "/svgs/money-bill.svg",
      href: propertyId ? `${base}/pricing` : fallbackHref,
      permission: "Pricing",
    },
    {
      label: "پروموشن‌ها",
      icon: "/svgs/tags.svg",
      href: propertyId ? `${base}/promotions` : fallbackHref,
      permission: "Pricing",
    },
    {
      label: "رزروها",
      icon: "/svgs/address-card.svg",
      href: propertyId ? `${base}/reservations` : fallbackHref,
      permission: "Bookings",
    },
    {
      label: "تسویه‌ها",
      icon: "/svgs/receipt.svg",
      href: propertyId ? `${base}/settlements` : fallbackHref,
      permission: "Financial",
    },
    {
      label: "نظرات",
      icon: "/svgs/comment.svg",
      href: propertyId ? `${base}/reviews` : fallbackHref,
      permission: "Reviews",
    },
    {
      label: "کاربران",
      icon: "/svgs/users.svg",
      href: propertyId ? `${base}/users` : fallbackHref,
      permission: "Users",
    },
    {
      label: "سوابق عملیات",
      icon: "/svgs/history.svg",
      href: propertyId ? `${base}/change-logs` : fallbackHref,
      permission: "Reports",
    },
    {
      label: "تنظیمات",
      icon: "/svgs/cog.svg",
      href: propertyId ? `${base}/settings` : fallbackHref,
      permission: "Settings",
    },
  ];

  return items.filter((item) =>
    canViewOwnerMenuItem(permissions, item.permission),
  );
}

function DashboardAuthorizationLoading() {
  const { darkMode } = useDashboardTheme();

  return (
    <div
      className={`fixed inset-0 z-50 grid place-items-center bg-background px-5 text-sm font-semibold text-muted-foreground ${darkMode ? "dark" : ""}`}
      data-dashboard-loading=""
      role="status"
    >
      در حال بررسی دسترسی...
    </div>
  );
}

const stats = [
  {
    title: "رزروهای امروز",
    value: "۲۴",
    detail: "۶ رزرو نیازمند تایید",
    icon: "◷",
    tone: "primary",
  },
  {
    title: "اقامتگاه‌های فعال",
    value: "۱۳۸",
    detail: "۱۲ اقامتگاه در انتظار بازبینی",
    icon: "⌂",
    tone: "success",
  },
  {
    title: "درآمد امروز",
    value: "۱۸٫۶ میلیون",
    detail: "۱۴٪ رشد نسبت به دیروز",
    icon: "﷼",
    tone: "warning",
  },
  {
    title: "پروموشن‌های فعال",
    value: "۱۷",
    detail: "۵ پیشنهاد مدیریتی منتشر شده",
    icon: "%",
    tone: "primary",
  },
  {
    title: "نظرات در انتظار",
    value: "۹",
    detail: "۳ نظر با امتیاز پایین",
    icon: "☆",
    tone: "danger",
  },
  {
    title: "ظرفیت‌های نیازمند بررسی",
    value: "۳۱",
    detail: "۷ روز پرترافیک در هفته آینده",
    icon: "⇅",
    tone: "warning",
  },
];

const recentReservations = [
  {
    guest: "سارا نادری",
    property: "خانه حیاط‌دار کاشان",
    date: "امروز، ۱۴:۳۰",
    amount: "۳٫۲ میلیون",
    status: "در انتظار تایید",
  },
  {
    guest: "محمد رستمی",
    property: "بوتیک هتل باغ فین",
    date: "امروز، ۱۳:۱۰",
    amount: "۵٫۸ میلیون",
    status: "تایید شده",
  },
  {
    guest: "نیلوفر قاسمی",
    property: "اقامتگاه مسیر کویر",
    date: "دیروز، ۲۱:۴۵",
    amount: "۲٫۴ میلیون",
    status: "پرداخت شده",
  },
  {
    guest: "آرمان شفیعی",
    property: "خانه سنتی نقره",
    date: "دیروز، ۱۸:۲۰",
    amount: "۴٫۱ میلیون",
    status: "نیازمند تماس",
  },
];

const activities = [
  "قیمت اتاق دابل برای آخر هفته به‌روزرسانی شد.",
  "پروموشن «۳ شب اقامت، گشت رایگان» فعال شد.",
  "تصاویر اقامتگاه خانه باغ توسط مالک تغییر کرد.",
  "ظرفیت اتاق شاه‌نشین در تاریخ ۱۲ تیر تکمیل شد.",
  "کاربر جدید به پنل مالک اضافه شد.",
];

const messages = [
  { name: "مالک خانه کاج", text: "درخواست بررسی تصاویر جدید", unread: true },
  {
    name: "پشتیبانی کوچ",
    text: "۳ رزرو امروز نیازمند پیگیری است",
    unread: true,
  },
  {
    name: "سیستم قیمت‌گذاری",
    text: "هشدار اختلاف ظرفیت و قیمت",
    unread: false,
  },
];

const drawerEvents = [
  { time: "۱۰:۳۰", title: "بررسی رزروهای امروز" },
  { time: "۱۲:۰۰", title: "تماس با مالک اقامتگاه باغ فین" },
  { time: "۱۶:۴۵", title: "بازبینی پروموشن‌های منتشر شده" },
];

const drawerNotes = [
  "تصاویر ۴ اقامتگاه نیاز به تایید دارد.",
  "قیمت‌گذاری آخر هفته برای ۲ اتاق خالی است.",
];

const quickSettings = [
  "نمایش اعلان‌های فوری",
  "حالت فشرده پنل",
  "یادآوری رزروهای جدید",
];

const chartBars = [34, 58, 44, 72, 63, 86, 51, 79, 92, 66, 74, 88];

export function AdminLayout({
  children,
  requiredPlatformPermission,
}: {
  children: ReactNode | ((darkMode: boolean) => ReactNode);
  requiredPlatformPermission?: string;
}) {
  const router = useRouter();
  const refreshAttemptedRef = useRef(false);
  const session = useAuthSession();
  const [siteSettings, setSiteSettings] = useState<SiteSettingsMap>(defaultSiteSettings);
  const {
    authenticated,
    loading,
    platformRole,
    platformPermissions,
    refreshSession,
    workspaces,
  } = session;
  const hasAdminWorkspace = workspaces.includes("admin");
  const hasRequiredPlatformPermission =
    !requiredPlatformPermission ||
    platformRole === "SuperAdmin" ||
    platformPermissions.includes(requiredPlatformPermission);
  const visibleAdminMenuItems = adminMenuItems.filter((item) =>
    canViewAdminMenuItem(item, platformPermissions, platformRole),
  );

  useEffect(() => {
    let active = true;
    fetchPublicSiteSettings()
      .then((settings) => { if (active) setSiteSettings(mergeSiteSettings(settings)); })
      .catch(() => { if (active) setSiteSettings(defaultSiteSettings); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (loading) return;

    if (!authenticated) {
      if (!refreshAttemptedRef.current) {
        refreshAttemptedRef.current = true;
        void refreshSession({ redirectOnUnauthorized: true }).catch(() => {
          router.replace("/");
        });
      }
      return;
    }

    refreshAttemptedRef.current = false;
    if (hasAdminWorkspace && hasRequiredPlatformPermission) return;

    router.replace(
      hasAdminWorkspace ? "/admin" : resolveSessionDestination(session),
    );
  }, [
    authenticated,
    hasAdminWorkspace,
    hasRequiredPlatformPermission,
    loading,
    platformPermissions,
    refreshSession,
    router,
    session,
  ]);

  if (
    loading ||
    !authenticated ||
    !hasAdminWorkspace ||
    !hasRequiredPlatformPermission
  ) {
    return <DashboardAuthorizationLoading />;
  }

  const siteName = settingValue(siteSettings, "site.name").trim() || defaultSiteSettings["site.name"];
  const logoUrl = settingValue(siteSettings, "site.logoUrl").trim();

  return (
    <KoochBreadcrumbAppearanceProvider value="admin">
      <DashboardShell groupedAdminNavigation integratedHeader menuItems={visibleAdminMenuItems} enableAdminReservationLinks canManageAnnouncements={platformRole === "SuperAdmin" || platformPermissions.includes("ManageNotifications")} siteBranding={{ name: siteName, logoUrl }}>
        {children}
      </DashboardShell>
    </KoochBreadcrumbAppearanceProvider>
  );
}

export function OwnerLayout({
  children,
  allowEmptyMemberships = false,
}: {
  children: ReactNode | ((darkMode: boolean) => ReactNode);
  allowEmptyMemberships?: boolean;
}) {
  const router = useRouter();
  const refreshAttemptedRef = useRef(false);
  const session = useAuthSession();
  const { authenticated, loading, refreshSession, workspaces } = session;
  const {
    activeMemberships,
    effectivePermissions,
    propertyId,
    propertyName,
    routePropertyIsValid,
    switchProperty: switchOwnerProperty,
  } = useOwnerProperty();
  const hasOwnerWorkspace = workspaces.includes("owner");

  useEffect(() => {
    if (loading) return;

    if (!authenticated) {
      if (!refreshAttemptedRef.current) {
        refreshAttemptedRef.current = true;
        void refreshSession({ redirectOnUnauthorized: true }).catch(() => {
          router.replace("/");
        });
      }
      return;
    }

    refreshAttemptedRef.current = false;
    if (!hasOwnerWorkspace) {
      router.replace(resolveSessionDestination(session));
      return;
    }
  }, [
    authenticated,
    hasOwnerWorkspace,
    loading,
    refreshSession,
    router,
    session,
    workspaces,
  ]);

  function handlePropertySwitch(nextPropertyId: string) {
    if (!nextPropertyId) {
      router.push("/owner/select-property");
      return;
    }

    switchOwnerProperty(Number(nextPropertyId));
  }

  if (
    loading ||
    !authenticated ||
    !hasOwnerWorkspace ||
    (!allowEmptyMemberships && activeMemberships.length === 0) ||
    !routePropertyIsValid
  ) {
    return <DashboardAuthorizationLoading />;
  }

  return (
    <DashboardShell
      currentWorkspaceId={propertyId?.toString()}
      menuItems={getOwnerMenuItems(
        propertyId?.toString(),
        effectivePermissions,
      )}
      onWorkspaceChange={handlePropertySwitch}
      workspaceLabel={propertyName ?? "انتخاب اقامتگاه"}
      workspaceOptions={activeMemberships.map((membership) => ({
        id: membership.propertyId.toString(),
        name: membership.propertyName,
      }))}
    >
      {children}
    </DashboardShell>
  );
}

export function DashboardHomeContent({
  darkMode,
  headerAppearance = "card",
}: {
  darkMode: boolean;
  headerAppearance?: "card" | "plain";
}) {
  return (
    <main className="mx-auto grid max-w-[1480px] gap-5 p-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:p-6">
      <div className="grid min-w-0 gap-5">
        <HeroHeader appearance={headerAppearance} />
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {stats.map((stat) => (
            <DashboardStatCard key={stat.title} {...stat} />
          ))}
        </section>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
          <DashboardSectionCard
            title="نمودار رزروها"
            subtitle="placeholder ساده بدون کتابخانه نمودار"
          >
            <SimpleChart darkMode={darkMode} />
          </DashboardSectionCard>
          <DashboardSectionCard
            title="وضعیت اقامتگاه‌ها"
            subtitle="نمای خلاصه mock data"
          >
            <PropertyStatus darkMode={darkMode} />
          </DashboardSectionCard>
        </section>

        <DashboardSectionCard
          title="رزروهای اخیر"
          subtitle="آخرین درخواست‌های ثبت‌شده در کوچ"
        >
          <RecentReservations />
        </DashboardSectionCard>
      </div>

      <aside className="grid h-fit gap-5 lg:sticky lg:top-6">
        <DashboardSectionCard
          title="فعالیت‌های اخیر"
          subtitle="رویدادهای مهم پنل"
        >
          <ActivityList />
        </DashboardSectionCard>
        <DashboardSectionCard
          title="پیام‌ها / اعلان‌ها"
          subtitle="placeholder ریل کناری"
        >
          <MessageRail />
        </DashboardSectionCard>
      </aside>
    </main>
  );
}

function DashboardShell({
  children,
  groupedAdminNavigation = false,
  canManageAnnouncements = false,
  currentWorkspaceId,
  enableAdminReservationLinks = false,
  integratedHeader = false,
  menuItems,
  siteBranding,
  onWorkspaceChange,
  workspaceLabel = "پنل مدیریت",
  workspaceOptions = [],
}: {
  children: ReactNode | ((darkMode: boolean) => ReactNode);
  groupedAdminNavigation?: boolean;
  canManageAnnouncements?: boolean;
  currentWorkspaceId?: string;
  enableAdminReservationLinks?: boolean;
  integratedHeader?: boolean;
  menuItems: DashboardMenuItem[];
  siteBranding?: { name: string; logoUrl: string };
  onWorkspaceChange?: (workspaceId: string) => void;
  workspaceLabel?: string;
  workspaceOptions?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { darkMode, ready: themeReady, toggleTheme } = useDashboardTheme();
  const [drawerType, setDrawerType] = useState<
    "messages" | "notifications" | null
  >(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [countError, setCountError] = useState(false);
  const [notificationItems, setNotificationItems] = useState<AccountNotification[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxError, setInboxError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [inboxReload, setInboxReload] = useState(0);
  const countRequestRef = useRef(0);
  const mutationInFlightRef = useRef(false);

  const refreshUnreadCount = useCallback(async () => {
    const requestId = ++countRequestRef.current;
    try {
      const result = await getNotificationUnreadCount();
      if (requestId === countRequestRef.current) {
        setUnreadCount(result.unreadCount);
        setCountError(false);
      }
    } catch {
      if (requestId === countRequestRef.current) setCountError(true);
    }
  }, []);

  useEffect(() => {
    void refreshUnreadCount();
    return () => { countRequestRef.current += 1; };
  }, [refreshUnreadCount]);

  useEffect(() => {
    if (drawerType !== "notifications") return;
    const controller = new AbortController();
    let active = true;
    setInboxLoading(true);
    setInboxError(false);
    setActionError(null);
    getNotifications(controller.signal)
      .then((result) => {
        if (active) setNotificationItems(result.items);
      })
      .catch(() => {
        if (active) setInboxError(true);
      })
      .finally(() => {
        if (active) setInboxLoading(false);
      });
    return () => { active = false; controller.abort(); };
  }, [drawerType, inboxReload]);

  const handleMarkRead = async (id: number) => {
    if (mutationInFlightRef.current) return;
    mutationInFlightRef.current = true;
    setMarkingId(id);
    setActionError(null);
    try {
      await markNotificationRead(id);
      setInboxReload((value) => value + 1);
      void refreshUnreadCount();
    } catch {
      setActionError("ثبت وضعیت اعلان انجام نشد. دوباره تلاش کنید.");
    } finally {
      mutationInFlightRef.current = false;
      setMarkingId(null);
    }
  };

  const handleOpenReservation = async (item: AccountNotification) => {
    if (!item.reservationNumber) return;
    if (!item.isRead) await handleMarkRead(item.id);
    setDrawerType(null);
    router.push(`/admin/reservations?reservationNumber=${encodeURIComponent(item.reservationNumber)}`);
  };

  const handleOpenTask = async (item: AccountNotification) => {
    if (!item.isRead) await handleMarkRead(item.id);
    setDrawerType(null);
    router.push("/admin/tasks");
  };

  const handleMarkAllRead = async () => {
    if (mutationInFlightRef.current) return;
    mutationInFlightRef.current = true;
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllNotificationsRead();
      setInboxReload((value) => value + 1);
      await refreshUnreadCount();
    } catch {
      setActionError("ثبت وضعیت اعلان‌ها انجام نشد. دوباره تلاش کنید.");
    } finally {
      mutationInFlightRef.current = false;
      setMarkingAll(false);
    }
  };

  useEffect(() => {
    if (!drawerType && !profileMenuOpen) {
      return;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerType(null);
        setProfileMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [drawerType, profileMenuOpen]);

  // The bootstrap themes this existing loading surface before hydration.
  if (!themeReady) return <DashboardAuthorizationLoading />;

  return (
    <KoochButtonAppearanceProvider value={darkMode ? "dashboard-dark" : "dashboard-light"}>
    <div
      className={`fixed inset-0 z-50 overflow-hidden  ${darkMode ? "dark" : ""} ${
        integratedHeader
          ? "bg-background text-foreground"
          : darkMode
            ? "bg-[#0b0f17] text-slate-100"
            : "bg-slate-100 text-slate-950"
      }`}
      dir="rtl"
    >
      {mobileSidebarOpen && (
        <button
          className="fixed inset-0 z-40 bg-slate-950/45 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          type="button"
          aria-label="بستن منو"
        />
      )}
      <div className="flex h-full">
        <DashboardSidebar
          groupedAdminNavigation={groupedAdminNavigation}
          collapsed={collapsed}
          currentWorkspaceId={currentWorkspaceId}
          darkMode={darkMode}
          menuItems={menuItems}
          siteBranding={siteBranding}
          mobileOpen={mobileSidebarOpen}
          onCollapse={() => { setProfileMenuOpen(false); setCollapsed((value) => !value); }}
          onMobileClose={() => { setProfileMenuOpen(false); setMobileSidebarOpen(false); }}
          profileMenuOpen={profileMenuOpen}
          onProfileMenuOpenChange={(nextOpen) => {
            if (nextOpen) setDrawerType(null);
            setProfileMenuOpen(nextOpen);
          }}
          onWorkspaceChange={onWorkspaceChange}
          workspaceLabel={workspaceLabel}
          workspaceOptions={workspaceOptions}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <DashboardHeader
            activeDrawer={drawerType}
            notificationUnreadCount={unreadCount}
            darkMode={darkMode}
            onDrawerToggle={(type) => {
              setProfileMenuOpen(false);
              setDrawerType((current) => (current === type ? null : type));
            }}
            onThemeToggle={toggleTheme}
            onSidebarToggle={() => setMobileSidebarOpen(true)}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {typeof children === "function" ? children(darkMode) : children}
          </div>
        </div>
      </div>
      <DashboardSideDrawer
        canManageAnnouncements={canManageAnnouncements}
        darkMode={darkMode}
        type={drawerType}
        notificationItems={notificationItems}
        unreadCount={unreadCount}
        countError={countError}
        inboxLoading={inboxLoading}
        inboxError={inboxError}
        actionError={actionError}
        markingId={markingId}
        markingAll={markingAll}
        onMarkRead={handleMarkRead}
        onOpenReservation={enableAdminReservationLinks ? handleOpenReservation : undefined}
        onOpenTask={enableAdminReservationLinks ? handleOpenTask : undefined}
        onMarkAllRead={handleMarkAllRead}
        onRetry={() => { void refreshUnreadCount(); setInboxReload((value) => value + 1); }}
        onClose={() => setDrawerType(null)}
      />
    </div>
    </KoochButtonAppearanceProvider>
  );
}

function DashboardSidebar({
  collapsed,
  groupedAdminNavigation = false,
  currentWorkspaceId,
  darkMode,
  menuItems,
  siteBranding,
  mobileOpen,
  onCollapse,
  onMobileClose,
  profileMenuOpen,
  onProfileMenuOpenChange,
  onWorkspaceChange,
  workspaceLabel,
  workspaceOptions,
}: {
  collapsed: boolean;
  groupedAdminNavigation?: boolean;
  currentWorkspaceId?: string;
  darkMode: boolean;
  menuItems: DashboardMenuItem[];
  siteBranding?: { name: string; logoUrl: string };
  mobileOpen: boolean;
  onCollapse: () => void;
  onMobileClose: () => void;
  profileMenuOpen: boolean;
  onProfileMenuOpenChange: (open: boolean) => void;
  onWorkspaceChange?: (workspaceId: string) => void;
  workspaceLabel: string;
  workspaceOptions: { id: string; name: string }[];
}) {
  const pathname = usePathname();

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-50 h-full shrink-0 border-l transition-all duration-300 motion-reduce:transition-none md:static md:z-auto md:block ${
        mobileOpen ? "visible translate-x-0" : "invisible translate-x-full md:visible md:translate-x-0"
      } ${collapsed ? "md:w-24" : "md:w-72"} w-72 ${
        darkMode
          ? "border-white/10 bg-[#111720]"
          : "border-slate-200 bg-slate-200/95"
      }`}
    >
      <div className="flex h-full min-h-0 flex-col px-2 py-4">
        <div className="flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {siteBranding?.logoUrl ? (
              <Image alt={siteBranding.name} className="h-11 w-11 shrink-0 rounded-xl object-contain" height={44} width={44} src={siteBranding.logoUrl} unoptimized={shouldBypassImageOptimization(siteBranding.logoUrl)} />
            ) : siteBranding ? (
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--theme-primary)] text-lg font-bold text-white" aria-hidden="true">{siteBranding.name.trim().slice(0, 1)}</div>
            ) : (
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--theme-primary)] text-lg font-bold text-white shadow-lg shadow-blue-600/20">کوچ</div>
            )}
            {!collapsed && (
              <div className="min-w-0 [&>p:last-child]:hidden">
                <p className={siteBranding ? "truncate text-sm font-bold" : "text-sm font-bold"}>{siteBranding?.name ?? "Kooch"}</p>
                <p className={`truncate ${mutedText(darkMode)}`}>
                  {workspaceLabel}
                </p>
                <p className={mutedText(darkMode)}>داشبورد نمونه</p>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button
              className={`hidden h-9 w-9 place-items-center rounded-lg border text-sm transition hover:border-[var(--theme-primary)] md:grid ${
                darkMode
                  ? "border-white/10 bg-white/5"
                  : "border-slate-300 bg-white"
              }`}
              onClick={onCollapse}
              type="button"
              aria-label="جمع کردن منو"
            >
              <MenuIcon icon={menuIcons.menu} />
            </button>
            <button
              className={`grid h-9 w-9 place-items-center rounded-lg border text-sm md:hidden ${darkMode ? "border-white/10 bg-white/5" : "border-slate-300 bg-white"}`}
              onClick={onMobileClose}
              type="button"
              aria-label="بستن منو"
            >
              <MenuIcon icon={menuIcons.close} />
            </button>
          </div>
        </div>

        {!collapsed && workspaceOptions.length > 1 && onWorkspaceChange && (
          <select
            className={`mt-4 h-10 w-full shrink-0 rounded-lg border px-3 text-sm font-bold outline-none transition focus:border-[var(--theme-primary)] ${
              darkMode
                ? "border-white/10 bg-white/5 text-slate-100"
                : "border-slate-300 bg-white text-slate-900"
            }`}
            onChange={(event) => onWorkspaceChange(event.target.value)}
            value={currentWorkspaceId ?? ""}
          >
            <option value="">انتخاب اقامتگاه</option>
            {workspaceOptions.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        )}

        <nav className="mt-6 grid min-h-0 flex-1 content-start gap-1 overflow-y-auto">
          {(() => {
            const renderItem = (item: DashboardMenuItem) => {
            const hrefPath = item.href.split("#")[0];
            const isHashLink = item.href.includes("#");
            const active = isHashLink
              ? false
              : item.exact
                ? pathname === hrefPath
                : pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);

            return (
              <Link
                className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-bold transition ${
                  active
                    ? "bg-[var(--theme-primary)] text-white shadow-lg shadow-blue-600/20"
                    : darkMode
                      ? "text-slate-300 hover:bg-white/10 hover:text-white"
                      : "text-slate-700 hover:bg-white hover:text-[var(--theme-primary-text)]"
                } ${collapsed ? "md:justify-center" : "justify-start"}`}
                href={item.href}
                key={item.label}
                aria-label={groupedAdminNavigation ? item.label : undefined}
                aria-current={groupedAdminNavigation && active ? "page" : undefined}
                title={groupedAdminNavigation && collapsed ? item.label : undefined}
                data-kooch-icon-draw-trigger={groupedAdminNavigation ? "" : undefined}
              >
                {/* <span
                  className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs ${
                    active
                      ? "bg-white/20"
                      : darkMode
                        ? "bg-white/5"
                        : "bg-white/70"
                  }`}
                ></span> */}
                {groupedAdminNavigation
                  ? <KoochIcon name={item.icon as KoochIconName} size="lg" animation="draw" />
                  : <MenuIcon icon={item.icon} />}
                <span className={collapsed ? "md:hidden" : ""}>
                  {item.label}
                </span>
              </Link>
            );
            };
            return groupedAdminNavigation
              ? <AdminNavigationGroups items={menuItems} pathname={pathname} collapsed={collapsed && !mobileOpen} darkMode={darkMode} renderItem={renderItem} />
              : menuItems.map(renderItem);
          })()}
        </nav>

        <footer className="mt-3 shrink-0 border-t border-border pt-3" data-slot="sidebar-profile">
          <KoochUserMenu
            collapsed={collapsed}
            darkMode={darkMode}
            onOpenChange={onProfileMenuOpenChange}
            open={profileMenuOpen}
            variant="sidebar"
          />
        </footer>
      </div>
    </aside>
  );
}

function DashboardHeader({
  activeDrawer,
  notificationUnreadCount,
  darkMode,
  onDrawerToggle,
  onThemeToggle,
  onSidebarToggle,
}: {
  activeDrawer: "messages" | "notifications" | null;
  notificationUnreadCount: number | null;
  darkMode: boolean;
  onDrawerToggle: (type: "messages" | "notifications") => void;
  onThemeToggle: () => void;
  onSidebarToggle: () => void;
}) {
  return (
    <header
      className="bg-transparent px-4 py-3 lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Right side: mobile menu + global search */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border md:hidden ${
              darkMode
                ? "border-white/10 bg-white/5"
                : "border-slate-200 bg-slate-50"
            }`}
            onClick={onSidebarToggle}
            type="button"
            aria-label="نمایش منو"
          >
            ☰
          </button>

          <div
            className={`flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border px-3 py-2 md:max-w-md ${
              darkMode
                ? "border-white/10 bg-white/5"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <span className={mutedText(darkMode)}>⌕</span>

            <input
              className="w-full border-0 bg-transparent p-0 text-sm font-normal outline-none placeholder:text-muted-foreground"
              placeholder="جستجو در اقامتگاه، رزرو، کاربر..."
              type="search"
            />
          </div>
        </div>

        {/* Left side: navbar actions */}
        <div className="flex shrink-0 items-center gap-2">
          <HeaderIcon
            active={activeDrawer === "messages"}
            darkMode={darkMode}
            label="پیام‌ها"
            showDot
            onClick={() => onDrawerToggle("messages")}
          >
            <MenuIcon icon={menuIcons.messages} />
          </HeaderIcon>

          <HeaderIcon
            active={activeDrawer === "notifications"}
            darkMode={darkMode}
            label="اعلان‌ها"
            unreadCount={notificationUnreadCount}
            onClick={() => onDrawerToggle("notifications")}
          >
            <MenuIcon icon={menuIcons.notification} />
          </HeaderIcon>

          <button
            className={`grid h-10 w-10 place-items-center rounded-xl border transition hover:border-[var(--theme-primary)] ${
              darkMode
                ? "border-white/10 bg-white/5"
                : "border-slate-200 bg-slate-50"
            }`}
            onClick={onThemeToggle}
            type="button"
            aria-label="تغییر حالت روشن و تیره"
          >
            {darkMode ? (
              <MenuIcon icon={menuIcons.light} />
            ) : (
              <MenuIcon icon={menuIcons.dark} />
            )}
          </button>

        </div>
      </div>
    </header>
  );
}

function HeroHeader({
  appearance = "card",
}: {
  appearance?: "card" | "plain";
}) {
  return (
    <KoochPageHeader
      appearance={appearance}
      actions={
        <>
          <span className="rounded-full bg-[var(--theme-primary-soft)] px-4 py-2 text-sm font-bold text-[var(--theme-primary-text)]">
            امروز: ۶ تیر ۱۴۰۵
          </span>
          <span className="rounded-full bg-muted px-4 py-2 text-sm font-bold text-muted-foreground">
            Mock Data
          </span>
        </>
      }
      description="یک نمونه حرفه‌ای و Fuse-inspired برای ارزیابی ساختار پنل؛ بدون اتصال به بک‌اند و بدون تغییر در صفحات فعلی."
      eyebrow="پروتوتایپ بصری"
      title="داشبورد مدیریتی کوچ"
    />
  );
}

function DashboardStatCard({
  title,
  value,
  detail,
  icon,
  tone,
}: {
  title: string;
  value: string;
  detail: string;
  icon: string;
  tone: string;
}) {
  const toneClass =
    tone === "success"
      ? "bg-[var(--theme-success-soft)] text-[var(--theme-success)]"
      : tone === "warning"
        ? "bg-[var(--theme-warning-soft)] text-[var(--theme-warning)]"
        : tone === "danger"
          ? "bg-[var(--theme-danger-soft)] text-[var(--theme-danger)]"
          : "bg-[var(--theme-primary-soft)] text-[var(--theme-primary-text)]";

  return (
    <KoochCard
      className="transition hover:-translate-y-1 hover:shadow-xl motion-reduce:hover:translate-y-0"
      variant="elevated"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-muted-foreground">{title}</p>
          <p className="mt-3 text-3xl font-bold text-foreground">{value}</p>
        </div>
        <span
          className={`grid h-12 w-12 place-items-center rounded-xl text-lg ${toneClass}`}
        >
          {icon}
        </span>
      </div>
      <p className="mt-5 rounded-xl bg-muted px-3 py-2 text-xs font-bold text-muted-foreground">
        {detail}
      </p>
    </KoochCard>
  );
}

function DashboardSectionCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <KoochCard variant="elevated">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">{title}</h2>
          {subtitle && (
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </KoochCard>
  );
}

function SimpleChart({ darkMode }: { darkMode: boolean }) {
  return (
    <div className="h-72 rounded-lg bg-muted p-4">
      <div className="flex h-full items-end gap-2">
        {chartBars.map((height, index) => (
          <div className="flex flex-1 flex-col items-center gap-2" key={index}>
            <div
              className="w-full rounded-t-lg bg-gradient-to-t from-[var(--theme-primary)] to-[var(--theme-accent)] opacity-85 transition hover:opacity-100"
              style={{ height: `${height}%` }}
            />
            <span className={`text-[10px] font-bold ${mutedText(darkMode)}`}>
              {index + 1}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PropertyStatus({ darkMode }: { darkMode: boolean }) {
  const rows = [
    ["تایید شده", "۸۶٪"],
    ["در انتظار بازبینی", "۹٪"],
    ["نیازمند اصلاح", "۵٪"],
  ];

  return (
    <div className="grid gap-4">
      {rows.map(([label, value], index) => (
        <div key={label}>
          <div className="mb-2 flex items-center justify-between text-sm font-bold">
            <span>{label}</span>
            <span className={mutedText(darkMode)}>{value}</span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full ${index === 0 ? "bg-[var(--theme-success)]" : index === 1 ? "bg-[var(--theme-warning)]" : "bg-[var(--theme-danger)]"}`}
              style={{ width: value }}
            />
          </div>
        </div>
      ))}
      <div className="rounded-lg border border-dashed border-border bg-muted p-5 text-center">
        <p className="text-3xl font-bold text-[var(--theme-primary-text)]">
          ۱۴۲
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          کل اقامتگاه‌های ثبت‌شده
        </p>
      </div>
    </div>
  );
}

function RecentReservations() {
  return (
    <div className="overflow-hidden rounded-lg">
      <div className="grid gap-3">
        {recentReservations.map((reservation) => (
          <KoochCard
            className="grid gap-3 transition hover:border-primary md:grid-cols-[1fr_1fr_120px_120px]"
            key={`${reservation.guest}-${reservation.date}`}
            padding="sm"
            variant="muted"
          >
            <div>
              <p className="font-bold text-foreground">{reservation.guest}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {reservation.date}
              </p>
            </div>
            <p className="font-bold text-foreground">{reservation.property}</p>
            <p className="font-bold text-[var(--theme-primary-text)]">
              {reservation.amount}
            </p>
            <span className="w-fit rounded-full bg-card px-3 py-1 text-xs font-bold text-card-foreground">
              {reservation.status}
            </span>
          </KoochCard>
        ))}
      </div>
    </div>
  );
}

function ActivityList() {
  return (
    <div className="grid gap-3">
      {activities.map((activity, index) => (
        <div className="flex gap-3" key={activity}>
          <span className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--theme-primary-soft)] text-xs font-bold text-[var(--theme-primary-text)]">
            {index + 1}
          </span>
          <p className="rounded-xl border border-border bg-muted p-3 text-sm leading-6 text-foreground">
            {activity}
          </p>
        </div>
      ))}
    </div>
  );
}

function MessageRail() {
  return (
    <div className="grid gap-3">
      {messages.map((message) => (
        <KoochCard key={message.name} padding="sm" variant="muted">
          <div className="flex items-center justify-between gap-3">
            <p className="font-bold text-foreground">{message.name}</p>
            {message.unread && (
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--theme-primary)]" />
            )}
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {message.text}
          </p>
        </KoochCard>
      ))}
    </div>
  );
}

function DashboardSideDrawer({
  canManageAnnouncements,
  darkMode,
  onClose,
  type,
  notificationItems,
  unreadCount,
  countError,
  inboxLoading,
  inboxError,
  actionError,
  markingId,
  markingAll,
  onMarkRead,
  onOpenReservation,
  onOpenTask,
  onMarkAllRead,
  onRetry,
}: {
  canManageAnnouncements: boolean;
  darkMode: boolean;
  onClose: () => void;
  type: "messages" | "notifications" | null;
  notificationItems: AccountNotification[];
  unreadCount: number | null;
  countError: boolean;
  inboxLoading: boolean;
  inboxError: boolean;
  actionError: string | null;
  markingId: number | null;
  markingAll: boolean;
  onMarkRead: (id: number) => void;
  onOpenReservation?: (item: AccountNotification) => void;
  onOpenTask?: (item: AccountNotification) => void;
  onMarkAllRead: () => void;
  onRetry: () => void;
}) {
  const open = Boolean(type);
  const title = type === "messages" ? "پیام‌ها" : "اعلان‌ها";

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-[120] ${open ? "" : "invisible"}`}
      aria-hidden={!open}
    >
      <button
        className={`absolute inset-0 bg-slate-950/35 transition-opacity duration-300 motion-reduce:duration-100 ${open ? "pointer-events-auto opacity-100" : "opacity-0"}`}
        onClick={onClose}
        type="button"
        aria-label="بستن پنل"
      />
      <aside
        className={`pointer-events-auto absolute inset-x-3 bottom-3 max-h-[88vh] overflow-hidden rounded-lg border shadow-2xl transition duration-300 motion-reduce:transition-opacity motion-reduce:duration-100 sm:inset-x-auto sm:bottom-0 sm:left-0 sm:top-0 sm:h-full sm:max-h-none sm:w-[330px] sm:rounded-none sm:rounded-r-2xl ${
          open
            ? "translate-y-0 opacity-100 sm:translate-x-0"
            : "translate-y-8 opacity-0 sm:-translate-x-full sm:translate-y-0"
        } ${darkMode ? "border-white/10 bg-[#111720] text-slate-100" : "border-slate-200 bg-white text-slate-950"}`}
        dir="rtl"
      >
        <div className="flex h-full flex-col">
          <div
            className={`flex items-center justify-between border-b p-4 ${darkMode ? "border-white/10" : "border-slate-200"}`}
          >
            <div>
              <p className="text-xs font-bold text-[var(--theme-primary-text)]">
                پنل سریع
              </p>
              <h2 className="mt-1 text-xl font-bold">{title}</h2>
            </div>
            <button
              className={`grid h-9 w-9 place-items-center rounded-lg border text-sm transition hover:border-[var(--theme-primary)] ${
                darkMode
                  ? "border-white/10 bg-white/5"
                  : "border-slate-200 bg-slate-50"
              }`}
              onClick={onClose}
              type="button"
              aria-label="بستن"
            >
              ×
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {type === "notifications" && canManageAnnouncements && (
              <Link href="/admin/announcements" onClick={onClose} className="block rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                مدیریت اعلان‌های مدیریتی
              </Link>
            )}
            {type === "notifications" ? (
              <NotificationInbox
                items={notificationItems}
                unreadCount={unreadCount}
                countError={countError}
                loading={inboxLoading}
                error={inboxError}
                actionError={actionError}
                markingId={markingId}
                markingAll={markingAll}
                onMarkRead={onMarkRead}
                onOpenReservation={onOpenReservation}
                onOpenTask={onOpenTask}
                onMarkAllRead={onMarkAllRead}
                onRetry={onRetry}
              />
            ) : (
            <>
            <section
              className={`rounded-lg border p-4 ${darkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"}`}
            >
              <p className={`text-xs font-bold ${mutedText(darkMode)}`}>
                امروز
              </p>
              <p className="mt-1 text-2xl font-bold">۶ تیر ۱۴۰۵</p>
              <p className={`mt-2 text-sm ${mutedText(darkMode)}`}>
                ۳ رویداد و ۲ یادداشت برای بررسی
              </p>
            </section>

            <DrawerSection darkMode={darkMode} title="رویدادها">
              <div className="space-y-2">
                {drawerEvents.map((event) => (
                  <div
                    className={`rounded-xl border p-3 ${darkMode ? "border-white/10 bg-[#0b0f17]" : "border-slate-200 bg-white"}`}
                    key={event.time}
                  >
                    <p className="text-xs font-bold text-[var(--theme-primary-text)]">
                      {event.time}
                    </p>
                    <p className="mt-1 text-sm font-bold leading-6">
                      {event.title}
                    </p>
                  </div>
                ))}
              </div>
            </DrawerSection>

            <DrawerSection darkMode={darkMode} title="یادداشت‌ها">
              <div className="space-y-2">
                {drawerNotes.map((note) => (
                  <p
                    className={`rounded-xl border p-3 text-sm leading-6 ${darkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"}`}
                    key={note}
                  >
                    {note}
                  </p>
                ))}
              </div>
            </DrawerSection>

            <DrawerSection
              darkMode={darkMode}
              title="پیام‌های اخیر"
            >
              <div className="space-y-2">
                {messages.map((message) => (
                      <div
                        className={`rounded-xl border p-3 ${darkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"}`}
                        key={message.name}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold">{message.name}</p>
                          {message.unread && (
                            <span className="h-2.5 w-2.5 rounded-full bg-[var(--theme-primary)]" />
                          )}
                        </div>
                        <p
                          className={`mt-2 text-xs leading-5 ${mutedText(darkMode)}`}
                        >
                          {message.text}
                        </p>
                      </div>
                    ))}
              </div>
            </DrawerSection>

            <DrawerSection darkMode={darkMode} title="تنظیمات سریع">
              <div className="space-y-2">
                {quickSettings.map((setting, index) => (
                  <label
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 text-sm font-bold ${
                      darkMode
                        ? "border-white/10 bg-white/5"
                        : "border-slate-200 bg-slate-50"
                    }`}
                    key={setting}
                  >
                    <span>{setting}</span>
                    <span
                      className={`h-6 w-10 rounded-full p-1 transition motion-reduce:transition-none ${index === 0 ? "bg-[var(--theme-primary)]" : darkMode ? "bg-white/10" : "bg-slate-200"}`}
                    >
                      <span
                        className={`block h-4 w-4 rounded-full bg-white transition motion-reduce:transition-none ${index === 0 ? "translate-x-0" : "-translate-x-4"}`}
                      />
                    </span>
                  </label>
                ))}
              </div>
            </DrawerSection>
            </>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function DrawerSection({
  children,
  darkMode,
  title,
}: {
  children: ReactNode;
  darkMode: boolean;
  title: string;
}) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-bold">{title}</h3>
      <div className={darkMode ? "text-slate-100" : "text-slate-800"}>
        {children}
      </div>
    </section>
  );
}

function NotificationInbox({
  items,
  unreadCount,
  countError,
  loading,
  error,
  actionError,
  markingId,
  markingAll,
  onMarkRead,
  onOpenReservation,
  onOpenTask,
  onMarkAllRead,
  onRetry,
}: {
  items: AccountNotification[];
  unreadCount: number | null;
  countError: boolean;
  loading: boolean;
  error: boolean;
  actionError: string | null;
  markingId: number | null;
  markingAll: boolean;
  onMarkRead: (id: number) => void;
  onOpenReservation?: (item: AccountNotification) => void;
  onOpenTask?: (item: AccountNotification) => void;
  onMarkAllRead: () => void;
  onRetry: () => void;
}) {
  const actionPending = markingId !== null || markingAll;
  return (
    <section aria-label="صندوق اعلان‌ها" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted-foreground">آخرین اعلان‌ها</p>
        <KoochButton
          type="button"
          size="sm"
          variant="ghost"
          disabled={loading || error || actionPending || !unreadCount}
          loading={markingAll}
          onClick={onMarkAllRead}
        >
          همه را خوانده‌شده علامت بزن
        </KoochButton>
      </div>
      {countError && (
        <p className="text-xs text-muted-foreground" role="status">
          شمار اعلان‌های خوانده‌نشده در دسترس نیست.
        </p>
      )}
      {actionError && <p className="text-sm text-destructive" role="alert">{actionError}</p>}
      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground" role="status">در حال دریافت اعلان‌ها...</p>
      ) : error ? (
        <div className="space-y-3 py-8 text-center" role="alert">
          <p className="text-sm text-muted-foreground">دریافت اعلان‌ها انجام نشد.</p>
          <KoochButton type="button" size="sm" variant="outline" onClick={onRetry}>تلاش دوباره</KoochButton>
        </div>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">اعلانی برای نمایش وجود ندارد.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const navigable = Boolean(
              (onOpenReservation && item.eventType === "ReservationCancellationRequested" && item.reservationNumber) ||
              (onOpenTask && item.eventType === "AdminTaskAssigned"),
            );
            const content = (
              <>
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">{item.subject || "اعلان"}</span>
                  {!item.isRead && <span aria-label="خوانده‌نشده" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />}
                </span>
                <span className="mt-1 block text-sm leading-6 text-muted-foreground">{item.message}</span>
                <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <time dateTime={item.createdAtUtc}>{formatDateTime(item.createdAtUtc)}</time>
                  {item.reservationNumber && <span dir="ltr">{item.reservationNumber}</span>}
                </span>
              </>
            );
            return (
              <li key={item.id}>
                {item.isRead && !navigable ? (
                  <div className="rounded-lg border border-border bg-card p-3">{content}</div>
                ) : (
                  <button
                    type="button"
                    className={`w-full rounded-lg border border-border p-3 text-start transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${item.isRead ? "bg-card" : "bg-[var(--theme-primary-soft)]"}`}
                    disabled={actionPending}
                    aria-label={navigable
                      ? item.eventType === "AdminTaskAssigned" ? "مشاهده کارهای من" : `مشاهده رزرو ${item.reservationNumber}`
                      : `علامت‌گذاری اعلان ${item.subject || item.message} به‌عنوان خوانده‌شده`}
                    onClick={() => item.eventType === "AdminTaskAssigned" && onOpenTask
                      ? onOpenTask(item) : navigable ? onOpenReservation?.(item) : onMarkRead(item.id)}
                  >
                    {content}
                    {markingId === item.id && <span className="mt-2 block text-xs text-muted-foreground">در حال ثبت...</span>}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function HeaderIcon({
  active,
  children,
  label,
  darkMode,
  onClick,
  showDot = false,
  unreadCount,
}: {
  active?: boolean;
  children: ReactNode;
  label: string;
  darkMode: boolean;
  onClick?: () => void;
  showDot?: boolean;
  unreadCount?: number | null;
}) {
  const countLabel = unreadCount && unreadCount > 0
    ? new Intl.NumberFormat("fa-IR").format(unreadCount)
    : null;
  return (
    <button
      className={`relative grid h-10 w-10 place-items-center rounded-xl border transition hover:border-[var(--theme-primary)] ${
        active
          ? "border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] text-[var(--theme-primary-text)]"
          : darkMode
            ? "border-white/10 bg-white/5"
            : "border-slate-200 bg-slate-50"
      }`}
      onClick={onClick}
      type="button"
      aria-label={countLabel ? `${label}، ${countLabel} خوانده‌نشده` : label}
      aria-pressed={active}
    >
      {children}
      {showDot && <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--theme-primary)]" />}
      {countLabel && (
        <span className="absolute -left-2 -top-2 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 text-primary-foreground" aria-hidden="true">
          {countLabel}
        </span>
      )}
    </button>
  );
}

function surfaceClass(darkMode: boolean) {
  return darkMode
    ? "border-white/10 bg-[#171d27]"
    : "border-slate-200 bg-white";
}

function mutedText(darkMode: boolean) {
  return darkMode ? "text-slate-400" : "text-slate-500";
}
