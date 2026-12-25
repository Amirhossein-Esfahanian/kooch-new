import { apiRequest } from "@/lib/owner-api";
import { canViewAdminMenuItem, resolveDashboardNavigationDestination, type DashboardNavigationContext } from "@/lib/dashboard-navigation";
import { getActivePropertyMemberships } from "@/lib/property-menu-permissions";
import { normalizeSettingsSearchText } from "@/lib/dashboard-settings-search";
import type { DashboardSearchResult } from "@/lib/dashboard-search";

export type PropertyLookupItem = { id: number; name: string; city?: string };

export function canLookupAdminProperties(context: DashboardNavigationContext) {
  const destination = resolveDashboardNavigationDestination("admin", "/admin/properties", context);
  return Boolean(destination && canViewAdminMenuItem({ ...destination, platformPermission: "ManageProperties" },
    context.session.platformPermissions, context.session.platformRole));
}

export async function lookupAdminProperties(query: string, signal: AbortSignal): Promise<PropertyLookupItem[]> {
  const search = query.trim();
  if (search.length < 3 || search.length > 200) return [];
  const response = await apiRequest<unknown>(`/admin/properties/lookup?${new URLSearchParams({ search })}`, { signal });
  if (!Array.isArray(response) || response.some(item => !item || !Number.isSafeInteger(item.id) || item.id <= 0 ||
      typeof item.name !== "string" || typeof item.city !== "string"))
    throw new Error("پاسخ جست‌وجوی اقامتگاه‌ها معتبر نیست.");
  const seen = new Set<number>();
  return response.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  })
    .slice(0, 5).map(item => ({ id: item.id, name: item.name, city: item.city }));
}

export function propertySearchResults(
  workspace: "admin" | "owner", context: DashboardNavigationContext, query: string,
  adminItems: readonly PropertyLookupItem[] = [],
): DashboardSearchResult[] {
  const term = normalizeSettingsSearchText(query);
  if (!term || (workspace === "admin" && (query.trim().length < 3 || query.trim().length > 200))) return [];
  const memberships = getActivePropertyMemberships(context.session.propertyMemberships ?? []);
  const candidates = workspace === "admin" ? adminItems : memberships
    .filter(member => normalizeSettingsSearchText(member.propertyName).includes(term))
    .map(member => ({ id: member.propertyId, name: member.propertyName }));
  const seen = new Set<number>();
  return candidates.flatMap(item => {
    if (!Number.isSafeInteger(item.id) || item.id <= 0 || seen.has(item.id)) return [];
    seen.add(item.id);
    const member = memberships.find(member => member.propertyId === item.id);
    const destination = workspace === "admin"
      ? resolveDashboardNavigationDestination("admin", "/admin/properties", {
          ...context, adminProperty: { propertyId: item.id, properties: [{ id: item.id }] },
        }, { group: "Properties", platformPermission: "ManageProperties" })
      : member && resolveDashboardNavigationDestination("owner", "/owner/properties/{propertyId}", {
          ...context, ownerProperty: { propertyId: member.propertyId, activeMemberships: memberships,
            effectivePermissions: member.effectivePermissions, routePropertyIsValid: true },
        });
    if (!destination) return [];
    return [{ id: `property:${item.id}`, title: item.name, icon: destination.icon,
      href: `/${workspace}/properties/${item.id}`, hierarchy: [workspace === "admin" ? "پنل مدیریت" : "پنل مالک",
        "اقامتگاه‌ها", "city" in item ? item.city : undefined].filter(Boolean).join(" / ") }];
  }).slice(0, 5);
}
