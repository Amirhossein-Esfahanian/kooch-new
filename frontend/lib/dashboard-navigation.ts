import type { AuthSessionContextValue } from "@/components/auth/AuthSessionProvider";
import type { OwnerPropertyContextValue } from "@/components/owner/OwnerPropertyProvider";
import type { KoochIconName } from "@/components/KoochIcon";
import type { PermissionGroup, PropertyResponse } from "@/lib/owner-api";
import { canAccessPropertyAction, canViewOwnerMenuItem, getActivePropertyMemberships } from "@/lib/property-menu-permissions";
import { dashboardSettingsCatalog } from "@/lib/dashboard-settings-catalog";

export type DashboardMenuItem = {
  href: string;
  icon: string;
  label: string;
  exact?: boolean;
  platformPermission?: string;
  superAdminOnly?: boolean;
};

type AdminMenuDefinition = Omit<DashboardMenuItem, "icon"> & {
  icon: KoochIconName;
  searchPlatformPermission?: string;
};
type OwnerMenuDefinition = Omit<DashboardMenuItem, "href"> & {
  routeTemplate: string;
  emptyPropertyHref: string;
  permission: PermissionGroup;
};

export type OwnerNavigationContext = Pick<OwnerPropertyContextValue,
  "propertyId" | "effectivePermissions" | "activeMemberships" | "routePropertyIsValid">;
export type NavigationSession = Pick<AuthSessionContextValue,
  "authenticated" | "loading" | "workspaces" | "platformRole" | "platformPermissions"> &
  Partial<Pick<AuthSessionContextValue, "propertyMemberships">>;

export type DashboardNavigationContext = {
  session: NavigationSession;
  ownerProperty?: OwnerNavigationContext;
  /** Selected ID must occur in the results of an existing authorized Admin property read. */
  adminProperty?: { propertyId: number; properties: readonly Pick<PropertyResponse, "id">[] };
};

const adminMenuDefinitions: AdminMenuDefinition[] = [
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
    searchPlatformPermission: "ManageSettings",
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

export const adminNavigationGroups = [
  { id: "users", label: "کاربران و دسترسی‌ها", icon: "navLightAdministrators", paths: ["/admin/users", "/admin/property-members"] },
  { id: "settings", label: "تنظیمات سامانه", icon: "navLightSettings", paths: ["/admin/amenities", "/admin/site-settings", "/admin/reservation-settings", "/admin/settings"] },
] satisfies { id: string; label: string; icon: KoochIconName; paths: string[] }[];

export const adminNavigationSections = [
  { id: "daily", label: "عملیات روزانه", subtitle: "مدیریت رزروها و فعالیت‌های جاری",
    paths: ["/admin", "/admin/reservations", "/admin/properties", "/admin/tasks", "/admin/guests", "/admin/reviews"], groups: [] },
  { id: "finance", label: "فروش و مالی", subtitle: "پروموشن‌ها و امور مالی",
    paths: ["/admin/promotions", "/admin/settlements", "/admin/wallet/withdrawals"], groups: [] },
  { id: "system", label: "مدیریت سامانه", subtitle: "نظارت، دسترسی‌ها و پیکربندی",
    paths: ["/admin/reports", "/admin/activity-history"], groups: ["users", "settings"] },
];

const base = "/owner/properties/{propertyId}";
const fallbackHref = "/owner/select-property";

const ownerMenuDefinitions: OwnerMenuDefinition[] = [
    {
      label: "داشبورد",
      icon: "/svgs/tachometer-alt.svg",
      routeTemplate: `${base}/dashboard`,
      emptyPropertyHref: fallbackHref,
      permission: "Dashboard",
    },
    {
      label: "اقامتگاه من",
      icon: "/svgs/hotel.svg",
      routeTemplate: base,
      emptyPropertyHref: "/owner/properties",
      exact: true,
      permission: "Properties",
    },
    {
      label: "اتاق‌ها",
      icon: "/svgs/bed-alt.svg",
      routeTemplate: `${base}/rooms`,
      emptyPropertyHref: fallbackHref,
      permission: "Rooms",
    },
    {
      label: "ظرفیت اتاق‌ها",
      icon: "/svgs/table.svg",
      routeTemplate: `${base}/inventory`,
      emptyPropertyHref: fallbackHref,
      permission: "Inventory",
    },
    {
      label: "قیمت‌گذاری اتاق‌ها",
      icon: "/svgs/money-bill.svg",
      routeTemplate: `${base}/pricing`,
      emptyPropertyHref: fallbackHref,
      permission: "Pricing",
    },
    {
      label: "پروموشن‌ها",
      icon: "/svgs/tags.svg",
      routeTemplate: `${base}/promotions`,
      emptyPropertyHref: fallbackHref,
      permission: "Pricing",
    },
    {
      label: "رزروها",
      icon: "/svgs/address-card.svg",
      routeTemplate: `${base}/reservations`,
      emptyPropertyHref: fallbackHref,
      permission: "Bookings",
    },
    {
      label: "تسویه‌ها",
      icon: "/svgs/receipt.svg",
      routeTemplate: `${base}/settlements`,
      emptyPropertyHref: fallbackHref,
      permission: "Financial",
    },
    {
      label: "نظرات",
      icon: "/svgs/comment.svg",
      routeTemplate: `${base}/reviews`,
      emptyPropertyHref: fallbackHref,
      permission: "Reviews",
    },
    {
      label: "کاربران",
      icon: "/svgs/users.svg",
      routeTemplate: `${base}/users`,
      emptyPropertyHref: fallbackHref,
      permission: "Users",
    },
    {
      label: "سوابق عملیات",
      icon: "/svgs/history.svg",
      routeTemplate: `${base}/change-logs`,
      emptyPropertyHref: fallbackHref,
      permission: "Reports",
    },
    {
      label: "تنظیمات",
      icon: "/svgs/cog.svg",
      routeTemplate: `${base}/settings`,
      emptyPropertyHref: fallbackHref,
      permission: "Settings",
    },
  ];

export const adminNavigationTargets = adminMenuDefinitions.map(item => ({
  ...item, id: item.href, workspace: "admin" as const, scope: "workspace" as const,
}));
export const ownerNavigationTargets = ownerMenuDefinitions.map(item => ({
  ...item, id: item.routeTemplate, workspace: "owner" as const, scope: "property" as const,
}));
export const dashboardNavigationRegistry = {
  admin: adminNavigationTargets,
  owner: ownerNavigationTargets,
  settings: dashboardSettingsCatalog,
};

export function canViewAdminMenuItem(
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

export function getAdminMenuItems(platformPermissions: string[], platformRole?: string | null) {
  return adminNavigationTargets.filter(item => canViewAdminMenuItem(item, platformPermissions, platformRole));
}

function authorizedOwnerProperty(context: OwnerNavigationContext) {
  if (!context.routePropertyIsValid || !Number.isSafeInteger(context.propertyId) || (context.propertyId ?? 0) <= 0) return null;
  // The provider already filters active, authorized memberships. Never use a raw route/storage ID.
  return context.activeMemberships.find(member => member.propertyId === context.propertyId) ?? null;
}

export function getOwnerMenuItems(context: OwnerNavigationContext) {
  const property = authorizedOwnerProperty(context);
  if (!context.routePropertyIsValid || (context.propertyId !== null && !property)) return [];
  return ownerNavigationTargets
    .filter(item => canViewOwnerMenuItem(context.effectivePermissions, item.permission))
    .map(item => ({
      ...item,
      href: property
        ? item.routeTemplate.replace("{propertyId}", String(property.propertyId))
        : item.emptyPropertyHref,
    }));
}

export type DashboardNavigationDestination = DashboardMenuItem & {
  id: string;
  workspace: "admin" | "owner";
  scope: "workspace" | "property";
  propertyId: number | null;
  requiredPermissions: {
    platform?: string;
    superAdminOnly?: boolean;
    property?: { group: PermissionGroup; action: "view" | "edit" };
  };
  canEdit?: boolean;
};

/** Navigation eligibility only; destination APIs remain authoritative for authorization. */
function resolveNavigationParentDestination(
  workspace: "admin" | "owner",
  id: string,
  context: DashboardNavigationContext,
): DashboardNavigationDestination | null {
  const { session } = context;
  if (session.loading || !session.authenticated || !session.workspaces.includes(workspace)) return null;
  if (workspace === "admin") {
    const target = adminNavigationTargets.find(item => item.id === id);
    if (!target) return null;
    const platformPermission = target.searchPlatformPermission ?? target.platformPermission;
    if (!canViewAdminMenuItem({ ...target, platformPermission }, session.platformPermissions, session.platformRole)) return null;
    return {
      ...target, propertyId: null,
      requiredPermissions: { platform: platformPermission, superAdminOnly: target.superAdminOnly },
    };
  }
  const target = ownerNavigationTargets.find(item => item.id === id);
  const property = context.ownerProperty && authorizedOwnerProperty(context.ownerProperty);
  if (!target || !property || !canViewOwnerMenuItem(property.effectivePermissions, target.permission)) return null;
  return {
    ...target,
    href: target.routeTemplate.replace("{propertyId}", String(property.propertyId)),
    propertyId: property.propertyId,
    requiredPermissions: {
      property: target.permission === "Dashboard" ? undefined : { group: target.permission, action: "view" },
    },
  };
}

export function resolveDashboardNavigationDestination(
  workspace: "admin" | "owner",
  id: string,
  context: DashboardNavigationContext,
  propertyRequirement?: { group: PermissionGroup; platformPermission: string; action?: "view" | "edit" },
): DashboardNavigationDestination | null {
  const parent = resolveNavigationParentDestination(workspace, id, context);
  if (!parent || !propertyRequirement) return parent;
  const { session } = context;
  const owner = workspace === "owner" && context.ownerProperty
    ? authorizedOwnerProperty(context.ownerProperty) : null;
  const admin = workspace === "admin" ? context.adminProperty : undefined;
  const propertyId = owner?.propertyId ?? admin?.propertyId;
  if (typeof propertyId !== "number" || !Number.isSafeInteger(propertyId) || propertyId <= 0) return null;
  const isSuperAdmin = workspace === "admin" && session.platformRole === "SuperAdmin";
  const member = owner || getActivePropertyMemberships(session.propertyMemberships ?? [])
    .find(item => item.propertyId === propertyId);
  if (workspace === "admin" && (!admin || !admin.properties.some(item => item.id === propertyId) ||
      !canViewAdminMenuItem({ ...parent, platformPermission: propertyRequirement.platformPermission }, session.platformPermissions, session.platformRole))) return null;
  const action = propertyRequirement.action ?? "view";
  if (!isSuperAdmin && !canAccessPropertyAction(member?.effectivePermissions, propertyRequirement.group, action)) return null;
  return {
    ...parent, scope: "property", propertyId,
    requiredPermissions: {
      ...parent.requiredPermissions,
      platform: workspace === "admin" ? propertyRequirement.platformPermission : undefined,
      property: { group: propertyRequirement.group, action },
    },
    canEdit: isSuperAdmin || canAccessPropertyAction(member?.effectivePermissions, propertyRequirement.group, "edit"),
  };
}
