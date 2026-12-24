import type { AuthPropertyMembership, PropertyPermissionMatrix } from "@/components/auth/AuthSessionProvider";
import type { PermissionGroup } from "@/lib/owner-api";

export function canViewOwnerMenuItem(
  permissions: PropertyPermissionMatrix | null | undefined,
  permission: PermissionGroup,
) {
  return canAccessPropertyAction(permissions, permission, "view");
}

export function canAccessPropertyAction(
  permissions: PropertyPermissionMatrix | null | undefined,
  permission: PermissionGroup,
  action: "view" | "edit",
) {
  if (permission === "Dashboard" && action === "view") return true;
  return Boolean(permissions?.[permission]?.[action]);
}

export function getActivePropertyMemberships(memberships: readonly AuthPropertyMembership[]) {
  return memberships.filter(membership => membership.isActive && membership.membershipStatus === "Active");
}
