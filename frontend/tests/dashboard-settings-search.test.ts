import { describe, expect, it } from "vitest";
import type { AuthPropertyMembership, PropertyPermissionMatrix } from "@/components/auth/AuthSessionProvider";
import {
  adminNavigationTargets, dashboardNavigationRegistry, ownerNavigationTargets,
} from "@/lib/dashboard-navigation";
import {
  normalizeSettingsSearchText, resolveDashboardSettingDestination, searchDashboardSettings,
  type SettingsSearchContext,
} from "@/lib/dashboard-settings-search";

function context(edit = true): SettingsSearchContext {
  const permissions: PropertyPermissionMatrix = Object.fromEntries(["Properties", "Pricing", "Rooms", "Inventory"].map(group =>
    [group, { view: true, edit, create: false, delete: false, export: false }]));
  const member: AuthPropertyMembership = {
    propertyId: 11, propertyName: "خانه سرو", propertyRole: "Manager", membershipStatus: "Active",
    isActive: true, effectivePermissions: permissions,
  };
  return {
    session: {
      authenticated: true, loading: false, workspaces: ["admin", "owner"], platformRole: "AdminAssistant",
      platformPermissions: ["ManageSettings", "ManageProperties", "ManagePricing", "ManageRooms", "ManageAvailability"],
      propertyMemberships: [member],
    },
    ownerProperty: { propertyId: 11, routePropertyIsValid: true, activeMemberships: [member], effectivePermissions: permissions },
    adminProperty: { propertyId: 11, properties: [{ id: 11 }] },
    room: { roomTypeId: 101, roomTypes: [{ id: 101, propertyId: 11 }] },
  };
}
const resolve = (key: string, value = context(), workspace: "admin" | "owner" = "admin") =>
  resolveDashboardSettingDestination(workspace, `${workspace}.${key}`, value);

describe("Dashboard searchable settings catalog", () => {
  it("registers 39 unique settings/information targets under existing Admin/Owner navigation parents only", () => {
    const catalog = dashboardNavigationRegistry.settings;
    expect(catalog).toHaveLength(39);
    expect(new Set(catalog.map(target => target.id)).size).toBe(catalog.length);
    for (const target of catalog) {
      const parents = target.workspace === "admin" ? adminNavigationTargets : ownerNavigationTargets;
      expect(parents.some(parent => parent.id === target.parentDestination)).toBe(true);
      expect(target.aliases.length).toBeGreaterThan(0);
      expect(target.keywords.length).toBeGreaterThan(0);
      expect(target.location.fields.length).toBeGreaterThan(0);
      expect(resolveDashboardSettingDestination(target.workspace, target.id, context())).not.toBeNull();
    }
    expect(catalog.filter(target => target.scope === "workspace").every(target => target.workspace === "admin")).toBe(true);
  });

  it("records real field/control identifiers, not invented DOM IDs", () => {
    expect(resolve("child-rate")?.target.location).toEqual({ component: "PropertyWizard", step: 8, fields: ["childPrice"] });
    expect(resolve("extra-guest-rate")?.target.location.fields).toEqual(["extraGuestPrice"]);
    expect(resolve("physical-capacity")?.target.location).toEqual({ component: "RoomManagement", step: 0, fields: ["totalInventory"] });
    expect(resolve("property-configuration")?.target.location.fields).toEqual(["name", "englishName", "type"]);
    expect(resolve("guest-pricing-rules")?.target.location).toMatchObject({ component: "OwnerPricingGrid", dialogState: "guestPricingRulesOpen" });
    expect(resolve("payment-deadline")?.target.location).toEqual({ component: "AdminReservationSettingsPage", fields: ["paymentWindowMinutes"], controlIds: ["reservation-payment-window"] });
  });

  it.each(["admin", "owner"] as const)("resolves verified wizard fields and marks other deep links as deferred in %s", workspace => {
    expect(resolve("child-rate", context(), workspace)?.href).toBe(`/${workspace}/properties/11?step=8&setting=${workspace}.child-rate&field=childPrice`);
    expect(resolve("booking-rules", context(), workspace)?.href).toBe(`/${workspace}/properties/11?step=7&setting=${workspace}.booking-rules&field=regularReceptionFrom`);
    expect(resolve("property-configuration", context(), workspace)?.href).toBe(`/${workspace}/properties/11?step=0&setting=${workspace}.property-configuration&field=name`);
    expect(resolve("property-location", context(), workspace)?.href).toBe(`/${workspace}/properties/11?step=1&setting=${workspace}.property-location&field=address`);
    expect(resolve("guest-pricing-rules", context(), workspace)?.href).toBe(`/${workspace}/properties/11/pricing?setting=${workspace}.guest-pricing-rules`);
    expect(resolve("guest-pricing-rules", context(), workspace)?.navigationLevel).toBe("dialog");
    expect(resolve("guest-pricing-rules", context(), workspace)?.requiresDeepLink).toBe(false);
    expect(resolve("physical-capacity", context(), workspace)?.href).toBe(`/${workspace}/properties/11/rooms?setting=${workspace}.physical-capacity&roomTypeId=101&field=totalInventory`);
    expect(resolve("physical-capacity", context(), workspace)?.navigationLevel).toBe("field");
    expect(resolve("physical-capacity", context(), workspace)?.requiresDeepLink).toBe(false);
    for (const [key, page] of [["sellable-capacity", "inventory"]]) {
      const destination = resolve(key, context(), workspace);
      expect(destination?.href).toBe(`/${workspace}/properties/11/${page}`);
      expect(destination?.navigationLevel).toBe("parent");
      expect(destination?.requiresDeepLink).toBe(true);
      expect(destination?.href).not.toMatch(/#|dialog=|field=|tab=|roomTypeId=/);
    }
    expect(resolve("child-rate", context(), workspace)?.navigationLevel).toBe("field");
    expect(resolve("child-rate", context(), workspace)?.requiresDeepLink).toBe(false);
    expect(resolve("physical-capacity", context(), workspace)?.roomTypeId).toBe(101);
  });

  it("resolves global deadline navigation to its verified field", () => {
    expect(resolve("payment-deadline")?.href).toBe("/admin/reservation-settings?setting=admin.payment-deadline&field=paymentWindowMinutes");
    expect(resolve("payment-deadline")?.parentDestination.requiredPermissions.platform).toBe("ManageSettings");
  });

  it.each([
    ["currency", "pricing.currencyLabel"], ["commission", "ReservationCommissionPercent"],
    ["settlement", "settlement.baseDate"], ["site-identity", "site.name"],
    ["site-homepage", "home.heroTitle"], ["site-images", "image.maxFileSizeMb"], ["site-seo", "site.defaultSeoTitle"],
  ])("resolves allowlisted Admin site destination %s and enforces ManageSettings", (key, field) => {
    const destination = resolve(key);
    expect(destination?.href).toBe(`/admin/site-settings?setting=admin.${key}&field=${field}`);
    expect(destination?.navigationLevel).toBe("field");
    expect(destination?.requiresDeepLink).toBe(false);
    expect(destination?.parentDestination.requiredPermissions.platform).toBe("ManageSettings");
    const denied = context();
    denied.session.platformPermissions = [];
    expect(resolve(key, denied)).toBeNull();
    expect(resolve(key, context(), "owner")).toBeNull();
  });

  it("distinguishes immutable information, editable settings and view-only access", () => {
    expect(resolve("guest-pricing-rules")?.target.kind).toBe("information");
    expect(resolve("guest-pricing-rules")?.editable).toBe(false);
    expect(resolve("guest-pricing-rules")?.parentDestination.requiredPermissions.property).toEqual({ group: "Pricing", action: "edit" });
    expect(resolve("guest-pricing-rules", context(false))).toBeNull();
    expect(resolve("guest-pricing-rules", context(false), "owner")).toBeNull();
    expect(resolve("child-rate")?.editable).toBe(true);
    expect(resolve("child-rate", context(false))?.editable).toBe(false);
    expect(resolve("payment-deadline")?.editable).toBe(true);
  });
});

describe("Persian settings matching and deterministic ranking", () => {
  it.each(["نرخ کودک", "نرخ كودك", "  نرخ\tکودک\n", "نَرخ کُودَک", "نرخ کودک\u200f"])("normalizes %s to the same exact result", query => {
    const result = searchDashboardSettings(query, "admin", context());
    expect(result[0].target.id).toBe("admin.child-rate");
    expect(result[0].match).toEqual({ score: 400, kind: "exact" });
  });

  it.each(["قوانین قیمت‌گذاری کودک", "قوانين قيمت گذاري كودك", "قوانین قیمتگذاری کودک"])("handles Arabic letters and ZWNJ/spacing equivalently: %s", query => {
    expect(searchDashboardSettings(query, "admin", context())[0].target.id).toBe("admin.default-child-pricing");
  });

  it.each([
    ["تعرفه کودک", "child-rate"], ["قیمت کودک", "child-rate"],
    ["هزینه نفر اضافی", "extra-guest-rate"], ["فرصت پرداخت", "payment-deadline"],
    ["زمان تایید مالک", "owner-approval-deadline"], ["موجودی باقی مانده", "sellable-capacity"],
  ])("matches Persian aliases/synonyms: %s", (query, key) => {
    const result = searchDashboardSettings(query, "admin", context());
    expect(result[0].target.id).toBe(`admin.${key}`);
    expect(result[0].match.kind).toBe("exact");
  });

  it("ranks exact title/alias above partial titles and keywords", () => {
    const exact = searchDashboardSettings("نرخ کودک", "admin", context());
    expect(exact.map(result => result.target.id)).toEqual(["admin.child-rate", "admin.guest-pricing-rules"]);
    expect(exact.map(result => result.match.kind)).toEqual(["exact", "keyword"]);
    const partial = searchDashboardSettings("کودک", "admin", context());
    expect(partial[0].match.kind).toBe("partial");
    expect(partial.map(result => result.match.score)).toEqual(partial.map(result => result.match.score).sort((a, b) => b - a));
    expect(searchDashboardSettings("تخت اضافه", "admin", context())[0].match.kind).toBe("keyword");
  });

  it("matches reordered terms without creating entity results or duplicate alias matches", () => {
    const result = searchDashboardSettings("کودک نرخ", "admin", context());
    expect(result.some(item => item.target.id === "admin.child-rate")).toBe(true);
    expect(new Set(result.map(item => item.target.id)).size).toBe(result.length);
    expect(searchDashboardSettings("کودک", "admin", context()).map(item => item.target.id))
      .toEqual(searchDashboardSettings("کودک", "admin", context()).map(item => item.target.id));
    expect(searchDashboardSettings("R-123456", "admin", context())).toEqual([]);
  });

  it("preserves distinct field results within the same wizard step", () => {
    const results = searchDashboardSettings("نفر اضافه", "admin", context());
    expect(results.some(item => item.target.key === "extra-guest-rate")).toBe(true);
    expect(results.some(item => item.target.key === "guest-pricing-rules")).toBe(true);
    const childResults = searchDashboardSettings("کودک", "admin", context());
    const rate = childResults.find(item => item.target.key === "child-rate");
    const freeRules = childResults.find(item => item.target.key === "free-child-rules");
    expect(rate).toBeDefined();
    expect(freeRules).toBeDefined();
    expect(rate?.href).toBe("/admin/properties/11?step=8&setting=admin.child-rate&field=childPrice");
    expect(freeRules?.href).toBe("/admin/properties/11?step=8&setting=admin.free-child-rules&field=freeChildAgeLimit");
    expect(rate?.target.id).not.toBe(freeRules?.target.id);
    expect(normalizeSettingsSearchText("۱۲٣\u200c  كودك" )).toBe("123 کودک");
  });

  it.each(["", " \t\n", "\u200c\u200f"])("returns no results for empty normalized input", query => {
    expect(searchDashboardSettings(query, "admin", context())).toEqual([]);
  });
});

describe("Settings destination permissions and scoped resolution", () => {
  it("never exposes global settings without ManageSettings, while preserving SuperAdmin bypass", () => {
    const value = context();
    value.session.platformPermissions = [];
    expect(resolve("payment-deadline", value)).toBeNull();
    expect(searchDashboardSettings("مهلت پرداخت", "admin", value)).toEqual([]);
    value.session.platformRole = "SuperAdmin";
    expect(resolve("payment-deadline", value)?.href).toBe("/admin/reservation-settings?setting=admin.payment-deadline&field=paymentWindowMinutes");
  });

  it("requires both platform permission and matching active membership for AdminAssistant scoped settings", () => {
    const value = context();
    value.session.platformPermissions = ["ManageSettings"];
    expect(resolve("child-rate", value)).toBeNull();
    value.session.platformPermissions = ["ManageProperties"];
    value.session.propertyMemberships = [];
    expect(resolve("child-rate", value)).toBeNull();
    value.session.propertyMemberships = [{ ...context().session.propertyMemberships![0], propertyId: 22 }];
    expect(resolve("child-rate", value)).toBeNull();
  });

  it.each([false, "Suspended", "Pending"])("rejects inactive/pending/suspended Admin property access: %s", state => {
    const value = context();
    const member = value.session.propertyMemberships![0];
    if (state === false) member.isActive = false;
    else member.membershipStatus = state as "Suspended" | "Pending";
    expect(resolve("child-rate", value)).toBeNull();
  });

  it.each(["admin", "owner"] as const)("uses matching property view/edit permissions, never unrelated group or property permissions in %s", workspace => {
    const value = context();
    const member = value.ownerProperty!.activeMemberships[0];
    member.effectivePermissions.Properties.view = false;
    expect(resolve("child-rate", value, workspace)).toBeNull();
    member.effectivePermissions.Properties.view = true;
    member.effectivePermissions.Inventory.view = false;
    expect(resolve("sellable-capacity", value, workspace)).toBeNull();
    expect(resolve("child-rate", value, workspace)).not.toBeNull();
  });

  it("requires an authorized loaded property even for SuperAdmin, without guessing an ID", () => {
    const value = context();
    value.session.platformRole = "SuperAdmin";
    delete value.adminProperty;
    expect(resolve("child-rate", value)).toBeNull();
    value.adminProperty = { propertyId: 99, properties: [{ id: 11 }] };
    expect(resolve("child-rate", value)).toBeNull();
    value.adminProperty.properties = [{ id: 99 }];
    value.session.propertyMemberships = [];
    expect(resolve("child-rate", value)?.href).toBe("/admin/properties/99?step=8&setting=admin.child-rate&field=childPrice");
  });

  it.each([0, -1, NaN, Number.MAX_SAFE_INTEGER + 1])("rejects malformed property and room IDs: %s", id => {
    const value = context();
    value.adminProperty = { propertyId: id, properties: [{ id }] };
    expect(resolve("child-rate", value)).toBeNull();
    value.adminProperty = context().adminProperty;
    value.room = { roomTypeId: id, roomTypes: [{ id, propertyId: 11 }] };
    expect(resolve("physical-capacity", value)).toMatchObject({ href: "/admin/properties/11/rooms", roomTypeId: null, navigationLevel: "selection" });
  });

  it("uses the room page until context and ownership are validated, never emitting an unverified room ID", () => {
    const value = context();
    delete value.room;
    expect(resolve("adult-capacity", value)).toMatchObject({ href: "/admin/properties/11/rooms", roomTypeId: null, navigationLevel: "selection" });
    value.room = { roomTypeId: 101, roomTypes: [{ id: 101, propertyId: 22 }] };
    expect(resolve("adult-capacity", value)).toMatchObject({ href: "/admin/properties/11/rooms", roomTypeId: null, navigationLevel: "selection" });
    value.room = { roomTypeId: 999, roomTypes: [{ id: 101, propertyId: 11 }] };
    expect(resolve("adult-capacity", value)).toMatchObject({ href: "/admin/properties/11/rooms", roomTypeId: null, navigationLevel: "selection" });
    expect(searchDashboardSettings("ظرفیت بزرگسال اتاق", "admin", value)[0].href).toBe("/admin/properties/11/rooms");
  });

  it("never generates an editor link for view-only room access, and keeps tariffs at property level", () => {
    expect(resolve("child-capacity", context(false))?.href).toBe("/admin/properties/11/rooms");
    expect(resolve("child-capacity", context(false))?.editable).toBe(false);
    expect(resolve("extra-guest-rate")?.href).toBe("/admin/properties/11?step=8&setting=admin.extra-guest-rate&field=extraGuestPrice");
  });

  it("rejects absent/invalid Owner contexts rather than falling back to another property", () => {
    const value = context();
    value.ownerProperty!.routePropertyIsValid = false;
    expect(resolve("child-rate", value, "owner")).toBeNull();
    value.ownerProperty = { ...context().ownerProperty!, propertyId: 99 };
    expect(resolve("child-rate", value, "owner")).toBeNull();
    delete value.ownerProperty;
    expect(searchDashboardSettings("نرخ", "owner", value)).toEqual([]);
  });

  it("rejects loading/unauthenticated/wrong workspace sessions and cross-workspace/forged target IDs", () => {
    for (const denied of [
      { ...context().session, loading: true }, { ...context().session, authenticated: false },
      { ...context().session, workspaces: [] },
    ]) expect(searchDashboardSettings("کودک", "admin", { ...context(), session: denied })).toEqual([]);
    for (const id of ["owner.child-rate", "admin.unknown", "admin.child-rate?step=99", "/account", "../../rooms"]) {
      expect(resolveDashboardSettingDestination("admin", id, context())).toBeNull();
    }
    expect(searchDashboardSettings("مهلت پرداخت", "owner", context())).toEqual([]);
  });
});
