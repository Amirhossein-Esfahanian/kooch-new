import type { RoomTypeResponse } from "@/lib/owner-api";
import { toLatinDigits } from "@/lib/persian-digits";
import {
  dashboardNavigationRegistry, resolveDashboardNavigationDestination,
  type DashboardNavigationContext, type DashboardNavigationDestination,
} from "@/lib/dashboard-navigation";
import { getPropertyWizardSettingTarget, getSystemSettingsTarget, getGuestPricingRulesTarget, getRoomSettingTarget, type DashboardSettingTarget } from "@/lib/dashboard-settings-catalog";

export type SettingsSearchContext = DashboardNavigationContext & {
  /** Rooms from the existing authorized property room-type response, not arbitrary IDs. */
  room?: { roomTypeId: number; roomTypes: readonly Pick<RoomTypeResponse, "id" | "propertyId">[] };
};

export type ResolvedDashboardSetting = {
  target: DashboardSettingTarget;
  href: string;
  propertyId: number | null;
  roomTypeId: number | null;
  parentDestination: DashboardNavigationDestination;
  navigationLevel: "field" | "dialog" | "selection" | "parent";
  requiresDeepLink: boolean;
  editable: boolean;
};

export function normalizeSettingsSearchText(value: string) {
  return toLatinDigits(value.normalize("NFKC"))
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[أإٱ]/g, "ا").replace(/[ةۀ]/g, "ه")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ").trim().toLocaleLowerCase("fa-IR");
}

/** Resolves catalog IDs only; callers cannot supply arbitrary locations or URL fragments. */
export function resolveDashboardSettingDestination(
  workspace: "admin" | "owner",
  id: string,
  context: SettingsSearchContext,
): ResolvedDashboardSetting | null {
  const target = dashboardNavigationRegistry.settings.find(item => item.id === id && item.workspace === workspace);
  if (!target || (target.scope !== "workspace" && !target.permission)) return null;
  const parent = resolveDashboardNavigationDestination(workspace, target.parentDestination, context, target.permission);
  if (!parent || (target.scope !== "workspace" && parent.propertyId === null)) return null;
  let roomTypeId: number | null = null;
  if (target.scope === "room") {
    const room = context.room;
    if (room && Number.isSafeInteger(room.roomTypeId) && room.roomTypeId > 0 &&
        room.roomTypes.some(item => item.id === room.roomTypeId && item.propertyId === parent.propertyId)) roomTypeId = room.roomTypeId;
  }
  let href = parent.href;
  const location = target.location;
  const wizardTarget = getPropertyWizardSettingTarget(workspace, target.id);
  const guestRulesTarget = getGuestPricingRulesTarget(workspace, target.id);
  const roomTarget = getRoomSettingTarget(workspace, target.id);
  const exactRoom = roomTarget && roomTypeId !== null && parent.canEdit === true;
  const systemTarget = workspace === "admin" && (location.component === "AdminReservationSettingsPage" || location.component === "AdminSiteSettingsPage")
    ? getSystemSettingsTarget(location.component, target.id) : null;
  if (systemTarget) href = `${parent.href}?setting=${target.id}&field=${systemTarget.field}`;
  if (parent.propertyId !== null) {
    const base = `/${workspace}/properties/${parent.propertyId}`;
    // Other tab and room deep links remain deferred.
    href = wizardTarget ? `${base}?step=${wizardTarget.step}&setting=${target.id}&field=${wizardTarget.field}`
      : guestRulesTarget ? `${base}/pricing?setting=${guestRulesTarget.id}`
      : exactRoom ? `${base}/rooms?setting=${roomTarget.target.id}&roomTypeId=${roomTypeId}&field=${roomTarget.field}`
      : location.component === "RoomManagement" ? `${base}/rooms`
      : location.component === "CalendarSelectionEditor" ? `${base}/inventory` : `${base}/pricing`;
  }
  return {
    target, href, propertyId: parent.propertyId, roomTypeId, parentDestination: parent,
    navigationLevel: roomTarget && !exactRoom ? parent.canEdit === true ? "selection" : "parent"
      : guestRulesTarget ? "dialog" : wizardTarget || systemTarget || exactRoom ? "field" : "parent",
    requiresDeepLink: !wizardTarget && !systemTarget && !guestRulesTarget && !exactRoom,
    editable: target.kind === "setting" && (target.scope === "workspace" || parent.canEdit === true),
  };
}

type Match = { score: number; kind: "exact" | "partial" | "keyword" };
const compact = (value: string) => value.replace(/\s/g, "");
export function matchDashboardSearchText(query: string, target: Pick<DashboardSettingTarget, "title" | "aliases" | "keywords">): Match | null {
  const text = compact(query);
  const title = compact(normalizeSettingsSearchText(target.title));
  const aliases = target.aliases.map(alias => compact(normalizeSettingsSearchText(alias)));
  const keywords = target.keywords.map(keyword => compact(normalizeSettingsSearchText(keyword)));
  if (title === text) return { score: 400, kind: "exact" };
  if (aliases.includes(text)) return { score: 390, kind: "exact" };
  if (title.includes(text)) return { score: 300, kind: "partial" };
  if (aliases.some(alias => alias.includes(text))) return { score: 290, kind: "partial" };
  if (keywords.some(keyword => keyword.includes(text))) return { score: 200, kind: "keyword" };
  const fields = [title, ...aliases, ...keywords];
  return query.split(" ").every(token => fields.some(field => field.includes(token)))
    ? { score: 100, kind: "keyword" } : null;
}

export type DashboardSettingsSearchResult = ResolvedDashboardSetting & { match: Match };

export function searchDashboardSettings(
  query: string,
  workspace: "admin" | "owner",
  context: SettingsSearchContext,
): DashboardSettingsSearchResult[] {
  const normalized = normalizeSettingsSearchText(query);
  if (!normalized) return [];
  const seen = new Set<string>();
  const results: DashboardSettingsSearchResult[] = [];
  for (const target of dashboardNavigationRegistry.settings) {
    if (target.workspace !== workspace || seen.has(target.id)) continue;
    const match = matchDashboardSearchText(normalized, target);
    if (!match) continue;
    const resolved = resolveDashboardSettingDestination(workspace, target.id, context);
    if (!resolved) continue;
    seen.add(target.id);
    results.push({ ...resolved, match });
  }
  // Stable sort preserves catalog order for ties, independent of browser locale collation.
  return results.sort((left, right) => right.match.score - left.match.score);
}
