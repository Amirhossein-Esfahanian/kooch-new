import { apiRequest } from "@/lib/owner-api";
import { canViewAdminMenuItem, resolveDashboardNavigationDestination, type DashboardNavigationContext } from "@/lib/dashboard-navigation";
import { canAccessPropertyAction, getActivePropertyMemberships } from "@/lib/property-menu-permissions";
import { toLatinDigits } from "@/lib/persian-digits";
import { formatCalendarDate } from "@/lib/date-utils";
import { reservationDetailsHref } from "@/components/reservations/admin-reservation-navigation";
import { ownerReservationDetailsHref } from "@/lib/owner-reservation-navigation";
import type { DashboardSearchResult } from "@/lib/dashboard-search";

export type ReservationLookupItem = {
  reservationId: number; reservationNumber: string; propertyId: number; propertyName: string;
  checkInDate: string; checkOutDate: string; status: string | number;
};

export function reservationLookupDestination(workspace: "admin" | "owner", context: DashboardNavigationContext) {
  if (workspace === "owner") {
    const owner = context.ownerProperty;
    return owner ? resolveDashboardNavigationDestination("owner", "/owner/properties/{propertyId}/reservations", {
      ...context, ownerProperty: { ...owner, activeMemberships: getActivePropertyMemberships(owner.activeMemberships) },
    }) : null;
  }
  const destination = resolveDashboardNavigationDestination("admin", "/admin/reservations", context);
  if (!destination || !canViewAdminMenuItem({ ...destination, platformPermission: "ManageReservations" },
      context.session.platformPermissions, context.session.platformRole)) return null;
  return context.session.platformRole === "SuperAdmin" || getActivePropertyMemberships(context.session.propertyMemberships ?? [])
    .some(member => canAccessPropertyAction(member.effectivePermissions, "Bookings", "view")) ? destination : null;
}

export const normalizeReservationLookupQuery = (query: string) => toLatinDigits(query).trim();

export async function lookupReservations(query: string, propertyId: number | null, signal: AbortSignal): Promise<ReservationLookupItem[]> {
  const search = normalizeReservationLookupQuery(query);
  if (search.length < 3 || search.length > 200) return [];
  if (propertyId !== null && (!Number.isSafeInteger(propertyId) || propertyId <= 0))
    throw new Error("اقامتگاه فعال معتبر نیست.");
  const base = propertyId === null ? "/admin/reservations" : `/owner/properties/${propertyId}/reservations`;
  const response = await apiRequest<unknown>(`${base}/lookup?${new URLSearchParams({ search })}`, { signal });
  if (!Array.isArray(response) || response.some(item => !item || !Number.isSafeInteger(item.reservationId) || item.reservationId <= 0 ||
      !Number.isSafeInteger(item.propertyId) || item.propertyId <= 0 || typeof item.reservationNumber !== "string" ||
      typeof item.propertyName !== "string" || typeof item.checkInDate !== "string" || typeof item.checkOutDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.checkInDate) || !/^\d{4}-\d{2}-\d{2}$/.test(item.checkOutDate) ||
      !(typeof item.status === "string" || typeof item.status === "number" && Number.isSafeInteger(item.status))))
    throw new Error("پاسخ جست‌وجوی رزروها معتبر نیست.");
  const seen = new Set<number>();
  return response.filter(item => {
    if (seen.has(item.reservationId) || propertyId !== null && item.propertyId !== propertyId) return false;
    seen.add(item.reservationId);
    return true;
  }).slice(0, 5).map(item => ({ reservationId: item.reservationId, reservationNumber: item.reservationNumber,
    propertyId: item.propertyId, propertyName: item.propertyName, checkInDate: item.checkInDate,
    checkOutDate: item.checkOutDate, status: item.status }));
}

export function reservationSearchResults(workspace: "admin" | "owner", context: DashboardNavigationContext,
  rows: readonly ReservationLookupItem[] = []): (DashboardSearchResult & { reservation: ReservationLookupItem })[] {
  const parent = reservationLookupDestination(workspace, context);
  if (!parent) return [];
  return rows.flatMap(row => {
    if (workspace === "owner" && row.propertyId !== parent.propertyId) return [];
    if (workspace === "admin" && !resolveDashboardNavigationDestination("admin", "/admin/reservations", {
      ...context, adminProperty: { propertyId: row.propertyId, properties: [{ id: row.propertyId }] },
    }, { group: "Bookings", platformPermission: "ManageReservations" })) return [];
    return [{ id: `reservation:${row.reservationId}`, title: row.reservationNumber, icon: parent.icon,
      href: workspace === "admin" ? reservationDetailsHref(row.reservationId) : ownerReservationDetailsHref(row.propertyId, row.reservationId),
      hierarchy: row.propertyName,
      hint: `ورود: ${formatCalendarDate(row.checkInDate, "jalali", "—")} / خروج: ${formatCalendarDate(row.checkOutDate, "jalali", "—")}`,
      reservation: row }];
  }).slice(0, 5);
}
