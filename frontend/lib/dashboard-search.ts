import {
  adminNavigationGroups, adminNavigationSections, canViewAdminMenuItem,
  dashboardNavigationRegistry, resolveDashboardNavigationDestination,
} from "@/lib/dashboard-navigation";
import {
  matchDashboardSearchText, normalizeSettingsSearchText, searchDashboardSettings,
  type SettingsSearchContext,
} from "@/lib/dashboard-settings-search";
import { canAccessPropertyAction, getActivePropertyMemberships } from "@/lib/property-menu-permissions";

export type DashboardSearchResult = {
  id: string;
  title: string;
  icon: string;
  href: string;
  hierarchy: string;
  hint?: string;
};
export type DashboardSearchGroup = { id: "pages" | "settings"; title: string; items: DashboardSearchResult[] };
export type DashboardSearchGuidance = { id: "property" | "room"; message: string; href?: string; action?: string };

export function getDashboardSearchResults(query: string, workspace: "admin" | "owner", context: SettingsSearchContext, propertyName?: string) {
  const normalized = normalizeSettingsSearchText(query);
  const groups: DashboardSearchGroup[] = [];
  const guidance: DashboardSearchGuidance[] = [];
  const session = context.session;
  if (!normalized || session.loading || !session.authenticated || !session.workspaces.includes(workspace)) return { groups, guidance };
  const workspaceLabel = workspace === "admin" ? "پنل مدیریت" : "پنل مالک";
  const pages = dashboardNavigationRegistry[workspace].flatMap(target => {
    const match = matchDashboardSearchText(normalized, { title: target.label, aliases: [], keywords: [] });
    const destination = match && resolveDashboardNavigationDestination(workspace, target.id, context);
    if (!match || !destination) return [];
    const group = workspace === "admin" ? adminNavigationGroups.find(group => group.paths.includes(target.id)) : undefined;
    const section = workspace === "admin" ? adminNavigationSections.find(section => section.paths.includes(target.id) || (group && section.groups.includes(group.id))) : undefined;
    return [{ score: match.score, id: `page:${target.id}`, title: destination.label, icon: destination.icon, href: destination.href,
      hierarchy: [workspaceLabel, destination.propertyId !== null ? propertyName || "اقامتگاه فعال" : undefined, section?.label, group?.label].filter(Boolean).join(" / ") }];
  }).sort((left, right) => right.score - left.score);
  if (pages.length) groups.push({ id: "pages", title: "صفحات", items: pages });
  const settings = searchDashboardSettings(normalized, workspace, context).map(result => ({
    score: result.match.score,
    id: `setting:${result.target.id}`, title: result.target.title, icon: result.parentDestination.icon, href: result.href,
    hierarchy: [workspaceLabel, result.propertyId !== null && workspace === "admin" ? result.parentDestination.label : undefined,
      result.propertyId !== null ? propertyName || "اقامتگاه فعال" : undefined,
      result.propertyId === null ? result.parentDestination.label : result.target.parent === "property" ? undefined
        : dashboardNavigationRegistry.owner.find(item => item.routeTemplate === `/owner/properties/{propertyId}/${result.target.parent}`)?.label,
      result.navigationLevel === "selection" ? "انتخاب اتاق" : undefined,
      workspace === "admin" || result.navigationLevel === "selection" ? result.target.title : undefined].filter(Boolean).join(" / "),
    hint: `${result.navigationLevel === "selection" ? "مسیر غیرمستقیم؛ ابتدا اتاق موردنظر را انتخاب کنید." : result.navigationLevel === "field" ? "رفتن به فیلد تنظیمات" : result.navigationLevel === "dialog" ? "بازکردن قوانین قیمت مهمانان؛ در صورت فراهم‌بودن شرایط نمایش" : "صفحهٔ والد؛ بدون بازکردن خودکار فیلد یا پنجره"}${result.editable ? "" : " · فقط مشاهده"}`,
  }));
  for (const target of dashboardNavigationRegistry.settings) {
    if (target.workspace !== workspace || !target.permission) continue;
    const match = matchDashboardSearchText(normalized, target);
    if (!match) continue;
    const scopedParent = resolveDashboardNavigationDestination(workspace, target.parentDestination, context, target.permission);
    if (scopedParent && scopedParent.propertyId !== null) {
      if (target.scope === "room" && !settings.some(item => item.id === `setting:${target.id}`) && !guidance.some(item => item.id === "room")) {
        guidance.push({ id: "room", message: "برای تنظیمات اتاق، ابتدا اتاق موردنظر را در اقامتگاه انتخاب کنید.",
          href: `/${workspace}/properties/${scopedParent.propertyId}/rooms`, action: "مدیریت اتاق‌ها" });
      }
      continue;
    }
    const parent = dashboardNavigationRegistry[workspace].find(item => item.id === target.parentDestination);
    if (!parent || (workspace === "admin" && !canViewAdminMenuItem({ ...parent, href: "/admin/properties", platformPermission: target.permission.platformPermission }, session.platformPermissions, session.platformRole))) continue;
    const memberships = workspace === "owner" ? context.ownerProperty?.activeMemberships ?? [] : getActivePropertyMemberships(session.propertyMemberships ?? []);
    const permission = target.permission;
    const allowed = (workspace === "admin" && session.platformRole === "SuperAdmin") || memberships.some(member => canAccessPropertyAction(member.effectivePermissions, permission.group, permission.action ?? "view"));
    if (!allowed || guidance.some(item => item.id === "property")) continue;
    const selection = workspace === "owner" ? dashboardNavigationRegistry.owner[0].emptyPropertyHref
      : canViewAdminMenuItem({ href: "/admin/properties", label: "", icon: "", platformPermission: "ManageProperties" }, session.platformPermissions, session.platformRole)
        ? resolveDashboardNavigationDestination("admin", "/admin/properties", context)?.href : undefined;
    if (workspace === "admin" && selection) {
      // No property ID or unsupported deep link is inferred. This is intentionally a parent-page journey.
      const section = target.parent === "property" ? "ویرایش اقامتگاه"
        : dashboardNavigationRegistry.owner.find(item => item.routeTemplate === `/owner/properties/{propertyId}/${target.parent}`)?.label;
      settings.push({ score: match.score, id: `setting:${target.id}`, title: target.title, icon: parent.icon, href: selection,
        hierarchy: [workspaceLabel, parent.label, "انتخاب اقامتگاه", section, target.scope === "room" ? "انتخاب اتاق" : undefined, target.title].filter(Boolean).join(" / "),
        hint: "مسیر غیرمستقیم؛ ابتدا اقامتگاه را در مدیریت اقامتگاه‌ها انتخاب کنید.",
      });
      continue;
    }
    guidance.push({ id: "property", message: "برای جست‌وجوی تنظیمات اقامتگاه، ابتدا اقامتگاه دارای دسترسی را انتخاب کنید.", href: selection, action: selection ? "انتخاب اقامتگاه" : undefined });
  }
  if (settings.length) groups.push({ id: "settings", title: "تنظیمات", items: settings.sort((left, right) => right.score - left.score) });
  return { groups, guidance };
}
