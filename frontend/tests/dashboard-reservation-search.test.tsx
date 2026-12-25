import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardGlobalSearch, type DashboardGlobalSearchProps } from "@/components/dashboard/DashboardGlobalSearch";
import { lookupReservations, reservationSearchResults } from "@/lib/dashboard-reservation-search";
import { apiRequest } from "@/lib/owner-api";
import { formatCalendarDate } from "@/lib/date-utils";
import type { AuthPropertyMembership } from "@/components/auth/AuthSessionProvider";

const navigation = vi.hoisted(() => ({ push: vi.fn(), pathname: "/admin" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useRouter: () => navigation }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: vi.fn() }));
const api = vi.mocked(apiRequest);
const row = { reservationId: 31, reservationNumber: "R-123456", propertyId: 11, propertyName: "خانه سرو",
  checkInDate: "2026-01-01", checkOutDate: "2026-01-03", status: "ApprovedAwaitingPayment" };
function member(id: number): AuthPropertyMembership {
  return { propertyId: id, propertyName: "خانه سرو", propertyRole: "Manager", membershipStatus: "Active", isActive: true,
    effectivePermissions: { Bookings: { view: true, edit: false, create: false, delete: false, export: false },
      Properties: { view: true, edit: false, create: false, delete: false, export: false } } };
}
function props(workspace: "admin" | "owner" = "admin"): DashboardGlobalSearchProps {
  const membership = member(11);
  return { workspace, accountId: 7, darkMode: false, context: {
    session: { authenticated: true, loading: false, workspaces: [workspace], platformRole: "AdminAssistant",
      platformPermissions: ["ManageReservations"], propertyMemberships: [membership] },
    ownerProperty: { propertyId: 11, routePropertyIsValid: true, activeMemberships: [membership], effectivePermissions: membership.effectivePermissions },
  } };
}
const input = () => screen.getByRole("combobox");
const search = (value: string) => fireEvent.change(input(), { target: { value } });
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}
beforeEach(() => { vi.useFakeTimers(); api.mockReset(); api.mockResolvedValue([]); navigation.push.mockReset(); navigation.pathname = "/admin"; });
afterEach(() => { vi.useRealTimers(); window.history.replaceState(null, "", "/"); });

describe("reservation lookup client", () => {
  it.each([" R-۱۲۳ ", "R-١٢٣", "R-123"])("normalizes digits and calls only the Admin lookup: %s", async query => {
    api.mockResolvedValue(Array.from({ length: 8 }, (_, i) => ({ ...row, reservationId: i + 1, finalAmount: 999, mobile: "private" })));
    const signal = new AbortController().signal;
    const result = await lookupReservations(query, null, signal);
    expect(api).toHaveBeenCalledExactlyOnceWith("/admin/reservations/lookup?search=R-123", { signal });
    expect(result).toHaveLength(5);
    expect(Object.keys(result[0]).sort()).toEqual(["checkInDate", "checkOutDate", "propertyId", "propertyName", "reservationId", "reservationNumber", "status"]);
  });
  it("uses exactly one scoped Owner request, excludes cross-property data and preserves stored numeric status", async () => {
    api.mockResolvedValue([{ ...row, status: 6 }, { ...row, reservationId: 32, propertyId: 22 }]);
    const signal = new AbortController().signal;
    const result = await lookupReservations("R-123", 11, signal);
    expect(api).toHaveBeenCalledExactlyOnceWith("/owner/properties/11/reservations/lookup?search=R-123", { signal });
    expect(result).toEqual([{ ...row, status: 6 }]);
  });
  it("rejects invalid scope and malformed responses; never sends out-of-bounds queries", async () => {
    for (const text of ["", "R-", " ab ", "x".repeat(201)]) expect(await lookupReservations(text, null, new AbortController().signal)).toEqual([]);
    expect(api).not.toHaveBeenCalled();
    await expect(lookupReservations("R-123", -1, new AbortController().signal)).rejects.toThrow("معتبر نیست");
    expect(api).not.toHaveBeenCalled();
    api.mockResolvedValue([{ ...row, reservationId: "../31" }]);
    await expect(lookupReservations("R-123", null, new AbortController().signal)).rejects.toThrow("معتبر نیست");
  });
});

describe("global reservation results", () => {
  it.each(["admin", "owner"] as const)("debounces and navigates to the verified %s destination with stored status and stay dates", async workspace => {
    api.mockResolvedValue([row]);
    render(<DashboardGlobalSearch {...props(workspace)} />);
    search("R-"); await tick(); expect(api).not.toHaveBeenCalled();
    search("R-۱۲۳");
    await act(async () => { await vi.advanceTimersByTimeAsync(299); }); expect(api).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const option = within(screen.getByRole("group", { name: "رزروها" })).getByRole("option");
    expect(option.textContent).toContain(row.reservationNumber);
    expect(option.textContent).toContain(row.propertyName);
    expect(option.textContent).toContain(formatCalendarDate(row.checkInDate, "jalali", "—"));
    expect(option.textContent).toContain(formatCalendarDate(row.checkOutDate, "jalali", "—"));
    expect(option.textContent).toContain("در انتظار پرداخت");
    expect(option.textContent).not.toContain("مهلت پرداخت گذشته");
    expect(option.querySelector("bdi")?.dir).toBe("ltr");
    fireEvent.keyDown(input(), { key: "Enter" }); fireEvent.keyDown(input(), { key: "Enter" });
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(workspace === "admin" ? "/admin/reservations/31" : "/owner/properties/11/reservations?reservationId=31");
    expect(api).toHaveBeenCalledTimes(1);
  });
  it("aborts superseded requests, ignores late responses and does not refetch equivalent normalized input", async () => {
    const first = deferred<unknown>(); const second = deferred<unknown>();
    api.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const value = props(); const view = render(<DashboardGlobalSearch {...value} />);
    search("R-۱۲۳"); await tick();
    const signal = api.mock.calls[0][1]?.signal;
    search("R-123"); view.rerender(<DashboardGlobalSearch {...props()} />); await tick();
    expect(api).toHaveBeenCalledTimes(1);
    search("R-999"); expect(signal?.aborted).toBe(true); await tick();
    await act(async () => { second.resolve([{ ...row, reservationNumber: "R-999999" }]); });
    await act(async () => { first.resolve([row]); });
    expect(screen.queryByText(row.reservationNumber)).toBeNull();
    expect(screen.getByText("R-999999")).toBeTruthy();
    search("R-"); expect(screen.queryByText("R-999999")).toBeNull(); await tick();
    expect(api).toHaveBeenCalledTimes(2);
  });
  it.each(["escape", "outside", "blur", "account", "property", "permission", "unmount"])("cancels work on %s and prevents stale navigation", async reason => {
    const pending = deferred<unknown>(); api.mockReturnValue(pending.promise);
    let value = props("owner"); const view = render(<><DashboardGlobalSearch {...value} /><button>دیگر</button></>);
    search("R-123"); await tick(); const signal = api.mock.calls[0][1]?.signal;
    if (reason === "escape") fireEvent.keyDown(input(), { key: "Escape" });
    else if (reason === "outside") fireEvent.pointerDown(screen.getByRole("button", { name: "دیگر" }));
    else if (reason === "blur") fireEvent.blur(input(), { relatedTarget: screen.getByRole("button", { name: "دیگر" }) });
    else if (reason === "unmount") view.unmount();
    else {
      value = { ...value, accountId: reason === "account" ? 8 : 7, context: { ...value.context,
        ownerProperty: { ...value.context.ownerProperty!, propertyId: reason === "property" ? 22 : 11,
          activeMemberships: reason === "permission" ? [] : value.context.ownerProperty!.activeMemberships } } };
      view.rerender(<DashboardGlobalSearch {...value} />);
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve([row]));
    expect(screen.queryByText(row.reservationNumber)).toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
  });
  it.each(["none", "invalid", "inactive", "permission"])("does not fan out or guess Owner scope: %s", async denied => {
    const value = props("owner");
    value.context.session.propertyMemberships!.push(member(22));
    if (denied === "none") delete value.context.ownerProperty;
    if (denied === "invalid") value.context.ownerProperty!.routePropertyIsValid = false;
    if (denied === "inactive") value.context.ownerProperty!.activeMemberships[0].isActive = false;
    if (denied === "permission") value.context.ownerProperty!.activeMemberships[0].effectivePermissions.Bookings.view = false;
    render(<DashboardGlobalSearch {...value} />);
    search("R-123"); await tick(); expect(api).not.toHaveBeenCalled();
    expect(reservationSearchResults("owner", value.context, [row])).toEqual([]);
  });
  it.each(["platform", "membership", "guest"])("respects AdminAssistant restrictions: %s", async denied => {
    const value = props();
    if (denied === "platform") value.context.session.platformPermissions = [];
    if (denied === "membership") value.context.session.propertyMemberships = [];
    if (denied === "guest") value.context.session.workspaces = ["account"];
    render(<DashboardGlobalSearch {...value} />);
    search("R-123"); await tick(); expect(api).not.toHaveBeenCalled();
    expect(reservationSearchResults("admin", value.context, [row])).toEqual([]);
  });
  it("keeps property search and immediate local results independent of reservation failure", async () => {
    const value = props(); value.context.session.platformPermissions.push("ManageProperties");
    const pending = deferred<unknown>();
    api.mockImplementation(path => String(path).startsWith("/admin/properties/")
      ? Promise.resolve([{ id: 11, name: "خانه سرو", city: "کاشان" }]) : pending.promise);
    render(<DashboardGlobalSearch {...value} />);
    search("رزرو"); expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
    await tick(); expect(screen.getByRole("group", { name: "اقامتگاه‌ها" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "وضعیت جست‌وجوی رزروها" }).textContent).toContain("در حال جست‌وجو");
    await act(async () => pending.resolve([]));
    expect(screen.getByRole("status", { name: "وضعیت جست‌وجوی رزروها" }).textContent).toContain("رزروی با دسترسی فعلی پیدا نشد");
    api.mockImplementation(path => String(path).startsWith("/admin/properties/")
      ? Promise.resolve([{ id: 11, name: "خانه سرو", city: "کاشان" }]) : Promise.reject(new Error("offline")));
    search("رزروها"); await tick();
    expect(screen.getByRole("status", { name: "وضعیت جست‌وجوی رزروها" }).textContent).toContain("انجام نشد");
    expect(screen.getByRole("group", { name: "اقامتگاه‌ها" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
  });
  it("allows SuperAdmin without memberships and filters returned AdminAssistant scope before navigation", async () => {
    let value = props();
    value.context.session.platformRole = "SuperAdmin"; value.context.session.platformPermissions = []; value.context.session.propertyMemberships = [];
    api.mockImplementation(path => String(path).startsWith("/admin/properties/") ? Promise.resolve([]) : Promise.resolve([row]));
    const view = render(<DashboardGlobalSearch {...value} />);
    search("R-123"); await tick(); expect(screen.getByText(row.reservationNumber)).toBeTruthy();
    value = props(); view.rerender(<DashboardGlobalSearch {...value} />);
    api.mockResolvedValue([{ ...row, propertyId: 22 }]); await tick();
    expect(screen.queryByText(row.reservationNumber)).toBeNull();
  });
  it("preserves existing Owner list URL parameters when selecting on the same page", async () => {
    navigation.pathname = "/owner/properties/11/reservations";
    window.history.replaceState(null, "", `${navigation.pathname}?status=Paid&page=3&reservationId=9`);
    api.mockResolvedValue([row]);
    render(<DashboardGlobalSearch {...props("owner")} />);
    search("R-123"); await tick();
    fireEvent.click(screen.getByRole("option"));
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(`${navigation.pathname}?status=Paid&page=3&reservationId=31`);
  });
});
