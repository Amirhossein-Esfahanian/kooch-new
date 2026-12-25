import { describe, expect, it } from "vitest";
import {
  adminNavigationGroups, adminNavigationSections, adminNavigationTargets,
  dashboardNavigationRegistry, getAdminMenuItems, getOwnerMenuItems, ownerNavigationTargets,
  resolveDashboardNavigationDestination, type NavigationSession, type OwnerNavigationContext,
} from "@/lib/dashboard-navigation";
import type { AuthPropertyMembership, PropertyPermissionMatrix } from "@/components/auth/AuthSessionProvider";
import { canViewOwnerMenuItem } from "@/lib/property-menu-permissions";

const session: NavigationSession = {
  authenticated: true, loading: false, workspaces: ["admin", "owner"],
  platformRole: "AdminAssistant", platformPermissions: [],
};
const actions = { view: true, edit: false, create: false, delete: false, export: false };
function ownerContext(groups: string[] = ["Rooms"]): OwnerNavigationContext {
  const permissions: PropertyPermissionMatrix = Object.fromEntries(groups.map(group => [group, { ...actions }]));
  const member: AuthPropertyMembership = {
    propertyId: 11, propertyName: "خانه سرو", propertyRole: "Manager", isActive: true,
    membershipStatus: "Active", effectivePermissions: permissions,
  };
  return { propertyId: 11, effectivePermissions: permissions, activeMemberships: [member], routePropertyIsValid: true };
}
const ownerId = (suffix = "") => `/owner/properties/{propertyId}${suffix}`;

describe("Shared dashboard navigation registry", () => {
  it("preserves all 17 Admin labels, paths, icons, source ordering and exact matching", () => {
    expect(adminNavigationTargets.map(item => [item.href, item.label, item.icon, item.exact ?? false])).toEqual([
      ["/admin", "داشبورد", "navLightDashboard", true],
      ["/admin/properties", "مدیریت اقامتگاه‌ها", "navLightProperties", false],
      ["/admin/users", "کاربران مدیریتی سامانه", "navLightAdministrators", false],
      ["/admin/property-members", "اعضای اقامتگاه‌ها", "navLightPropertyMembers", false],
      ["/admin/guests", "مدیریت مهمان‌ها", "navLightGuests", false],
      ["/admin/reviews", "مدیریت نظرات", "navLightReviews", false],
      ["/admin/amenities", "مدیریت امکانات", "navLightAmenities", false],
      ["/admin/site-settings", "تنظیمات سایت", "navLightSiteSettings", false],
      ["/admin/reservation-settings", "تنظیمات رزرو", "navLightBookingSettings", false],
      ["/admin/reservations", "مدیریت رزروها", "navLightReservations", false],
      ["/admin/tasks", "کارهای من", "navLightTasks", false],
      ["/admin/promotions", "پروموشن‌ها", "navLightPromotions", false],
      ["/admin/reports", "گزارش‌ها", "navLightReports", false],
      ["/admin/activity-history", "تاریخچه فعالیت‌ها", "navLightActivity", false],
      ["/admin/settlements", "تسویه‌ها", "navLightSettlements", false],
      ["/admin/wallet/withdrawals", "درخواست‌های برداشت", "navLightWithdrawals", false],
      ["/admin/settings", "تنظیمات", "navLightSettings", false],
    ]);
    expect(adminNavigationTargets.every(item => item.id === item.href && item.workspace === "admin" && item.scope === "workspace")).toBe(true);
    expect(new Set(adminNavigationTargets.map(item => item.id)).size).toBe(17);
    expect(getAdminMenuItems([], "SuperAdmin")).toEqual(adminNavigationTargets);
    expect(dashboardNavigationRegistry.admin).toBe(adminNavigationTargets);
  });

  it("preserves all 12 Owner routes, labels, icons, permissions and ordering", () => {
    expect(ownerNavigationTargets.map(item => [item.routeTemplate.slice(ownerId().length), item.label, item.icon, item.permission])).toEqual([
      ["/dashboard", "داشبورد", "/svgs/tachometer-alt.svg", "Dashboard"],
      ["", "اقامتگاه من", "/svgs/hotel.svg", "Properties"],
      ["/rooms", "اتاق‌ها", "/svgs/bed-alt.svg", "Rooms"],
      ["/inventory", "ظرفیت اتاق‌ها", "/svgs/table.svg", "Inventory"],
      ["/pricing", "قیمت‌گذاری اتاق‌ها", "/svgs/money-bill.svg", "Pricing"],
      ["/promotions", "پروموشن‌ها", "/svgs/tags.svg", "Pricing"],
      ["/reservations", "رزروها", "/svgs/address-card.svg", "Bookings"],
      ["/settlements", "تسویه‌ها", "/svgs/receipt.svg", "Financial"],
      ["/reviews", "نظرات", "/svgs/comment.svg", "Reviews"],
      ["/users", "کاربران", "/svgs/users.svg", "Users"],
      ["/change-logs", "سوابق عملیات", "/svgs/history.svg", "Reports"],
      ["/settings", "تنظیمات", "/svgs/cog.svg", "Settings"],
    ]);
    expect(ownerNavigationTargets.every(item => item.id === item.routeTemplate && item.workspace === "owner" && item.scope === "property")).toBe(true);
    expect(ownerNavigationTargets.filter(item => item.exact).map(item => item.id)).toEqual([ownerId()]);
    const owner = ownerContext(ownerNavigationTargets.map(item => item.permission));
    expect(getOwnerMenuItems(owner).map(item => item.href)).toEqual(ownerNavigationTargets.map(item => item.routeTemplate.replace("{propertyId}", "11")));
    expect(dashboardNavigationRegistry.owner).toBe(ownerNavigationTargets);
  });

  it("preserves group/session IDs, group membership and visual section ordering", () => {
    expect(adminNavigationGroups.map(group => [group.id, group.paths])).toEqual([
      ["users", ["/admin/guests", "/admin/reviews", "/admin/users", "/admin/property-members"]],
      ["settings", ["/admin/amenities", "/admin/site-settings", "/admin/reservation-settings", "/admin/settings"]],
    ]);
    expect(adminNavigationSections.map(section => [section.id, section.paths, section.groups])).toEqual([
      ["daily", ["/admin", "/admin/reservations", "/admin/properties", "/admin/tasks"], []],
      ["finance", ["/admin/promotions", "/admin/settlements", "/admin/wallet/withdrawals"], []],
      ["system", ["/admin/reports", "/admin/activity-history"], ["users", "settings"]],
    ]);
  });

  it.each([
    ["/admin/users", "ManageUsers"], ["/admin/property-members", "ManageUsers"],
    ["/admin/amenities", "ManageAmenities"], ["/admin/site-settings", "ManageSettings"],
    ["/admin/tasks", "ManageReservations"], ["/admin/reports", "ViewReports"],
    ["/admin/activity-history", "ViewReports"], ["/admin/settlements", "ManagePayments"],
    ["/admin/wallet/withdrawals", "ManagePayments"],
  ])("retains menu and destination permission for %s", (id, permission) => {
    expect(getAdminMenuItems([], "AdminAssistant").some(item => item.href === id)).toBe(false);
    expect(resolveDashboardNavigationDestination("admin", id, { session })).toBeNull();
    expect(getAdminMenuItems([permission], "AdminAssistant").some(item => item.href === id)).toBe(true);
    expect(resolveDashboardNavigationDestination("admin", id, { session: { ...session, platformPermissions: [permission] } })?.requiredPermissions.platform).toBe(permission);
  });

  it("separates reservation settings search permission from unchanged menu visibility", () => {
    const id = "/admin/reservation-settings";
    expect(getAdminMenuItems([], "AdminAssistant").some(item => item.href === id)).toBe(true);
    expect(resolveDashboardNavigationDestination("admin", id, { session })).toBeNull();
    for (const authorized of [{ ...session, platformPermissions: ["ManageSettings"] }, { ...session, platformRole: "SuperAdmin" as const }]) {
      const destination = resolveDashboardNavigationDestination("admin", id, { session: authorized });
      expect(destination?.href).toBe(id);
      expect(destination?.requiredPermissions.platform).toBe("ManageSettings");
      expect(destination?.propertyId).toBeNull();
    }
  });

  it("keeps reviews SuperAdmin-only for both surfaces even with delegated ManageReviews", () => {
    expect(getAdminMenuItems(["ManageReviews"], "AdminAssistant").some(item => item.href === "/admin/reviews")).toBe(false);
    expect(resolveDashboardNavigationDestination("admin", "/admin/reviews", { session: { ...session, platformPermissions: ["ManageReviews"] } })).toBeNull();
    expect(resolveDashboardNavigationDestination("admin", "/admin/reviews", { session: { ...session, platformRole: "SuperAdmin" } })?.requiredPermissions.superAdminOnly).toBe(true);
  });

  it.each(ownerNavigationTargets)("reuses the existing Owner view selector for $label", target => {
    const owner = ownerContext();
    const allowed = canViewOwnerMenuItem(owner.effectivePermissions, target.permission);
    expect(getOwnerMenuItems(owner).some(item => item.id === target.id)).toBe(allowed);
    const destination = resolveDashboardNavigationDestination("owner", target.id, { session, ownerProperty: owner });
    expect(Boolean(destination)).toBe(allowed);
    if (destination) {
      expect(destination.href).toBe(target.routeTemplate.replace("{propertyId}", "11"));
      expect(destination.propertyId).toBe(11);
      expect(destination.scope).toBe("property");
      expect(destination.requiredPermissions.property).toEqual(target.permission === "Dashboard" ? undefined : { group: target.permission, action: "view" });
    }
  });

  it.each([null, 0, -1, 999, NaN, Number.MAX_SAFE_INTEGER + 1])("never substitutes an unauthorized or invalid property ID: %s", propertyId => {
    const owner = { ...ownerContext(), propertyId };
    expect(resolveDashboardNavigationDestination("owner", ownerId("/rooms"), { session, ownerProperty: owner })).toBeNull();
    expect(getOwnerMenuItems(owner).some(item => item.href.includes("/properties/"))).toBe(false);
  });

  it("rejects invalid route scope, removed memberships and missing property context", () => {
    for (const owner of [{ ...ownerContext(), routePropertyIsValid: false }, { ...ownerContext(), activeMemberships: [] }]) {
      expect(resolveDashboardNavigationDestination("owner", ownerId("/rooms"), { session, ownerProperty: owner })).toBeNull();
      expect(getOwnerMenuItems(owner)).toEqual([]);
    }
    expect(resolveDashboardNavigationDestination("owner", ownerId("/dashboard"), { session })).toBeNull();
  });

  it("does not borrow another property's permissions or bypass Owner membership for SuperAdmin", () => {
    const owner = ownerContext([]);
    owner.activeMemberships.push({ ...ownerContext().activeMemberships[0], propertyId: 22 });
    expect(resolveDashboardNavigationDestination("owner", ownerId("/rooms"), { session, ownerProperty: owner })).toBeNull();
    expect(resolveDashboardNavigationDestination("owner", ownerId("/rooms"), { session: { ...session, platformRole: "SuperAdmin" }, ownerProperty: { ...owner, propertyId: 99 } })).toBeNull();
    owner.propertyId = 22;
    expect(resolveDashboardNavigationDestination("owner", ownerId("/rooms"), { session, ownerProperty: owner })?.href).toBe("/owner/properties/22/rooms");
  });

  it("preserves menu fallbacks without resolving them as property-scoped search destinations", () => {
    const owner: OwnerNavigationContext = { propertyId: null, routePropertyIsValid: true, activeMemberships: [], effectivePermissions: null };
    expect(getOwnerMenuItems(owner).map(item => item.href)).toEqual(["/owner/select-property"]);
    expect(resolveDashboardNavigationDestination("owner", ownerId("/dashboard"), { session, ownerProperty: owner })).toBeNull();
  });

  it.each([
    { ...session, loading: true }, { ...session, authenticated: false }, { ...session, workspaces: [] },
    { ...session, workspaces: ["account"] as NavigationSession["workspaces"] },
  ])("rejects missing or unready workspace access", deniedSession => {
    expect(resolveDashboardNavigationDestination("admin", "/admin", { session: deniedSession })).toBeNull();
    expect(resolveDashboardNavigationDestination("owner", ownerId("/dashboard"), { session: deniedSession, ownerProperty: ownerContext() })).toBeNull();
  });

  it("rejects unknown, interpolated and cross-workspace IDs", () => {
    for (const id of ["/admin/unknown", ownerId("/rooms"), "/admin/reservation-settings?anything=1"]) {
      expect(resolveDashboardNavigationDestination("admin", id, { session })).toBeNull();
    }
    for (const id of ["/admin", "/owner/properties/999/rooms", "../../rooms"]) {
      expect(resolveDashboardNavigationDestination("owner", id, { session, ownerProperty: ownerContext() })).toBeNull();
    }
  });
});
