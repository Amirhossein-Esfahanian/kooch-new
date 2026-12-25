import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardGlobalSearch, type DashboardGlobalSearchProps } from "@/components/dashboard/DashboardGlobalSearch";
import { lookupAdminProperties, propertySearchResults } from "@/lib/dashboard-property-search";
import { apiRequest } from "@/lib/owner-api";
import type { AuthPropertyMembership } from "@/components/auth/AuthSessionProvider";

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useRouter: () => navigation }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: vi.fn() }));
const api = vi.mocked(apiRequest);
function member(id: number, name: string): AuthPropertyMembership {
  return { propertyId: id, propertyName: name, propertyRole: "Manager", membershipStatus: "Active", isActive: true,
    effectivePermissions: { Properties: { view: true, edit: false, create: false, delete: false, export: false } } };
}
function props(workspace: "admin" | "owner" = "admin"): DashboardGlobalSearchProps {
  return { workspace, accountId: 7, darkMode: false, context: { session: {
    authenticated: true, loading: false, workspaces: [workspace], platformRole: "AdminAssistant",
    platformPermissions: ["ManageProperties"], propertyMemberships: [member(11, "خانه یکپارچه")],
  } } };
}
const result = { id: 11, name: "خانه یکپارچه", city: "کاشان" };
const input = () => screen.getByRole("combobox");
const search = (value: string) => fireEvent.change(input(), { target: { value } });
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}
beforeEach(() => { vi.useFakeTimers(); api.mockReset(); api.mockResolvedValue([]); navigation.push.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe("property lookup client", () => {
  it("uses the existing client, encodes the query, forwards cancellation and minimizes results", async () => {
    api.mockResolvedValue(Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `خانه ${i}`, city: "یزد", ownerEmail: "not-returned" })));
    const controller = new AbortController();
    const items = await lookupAdminProperties(" خانه ", controller.signal);
    expect(api).toHaveBeenCalledExactlyOnceWith(`/admin/properties/lookup?${new URLSearchParams({ search: "خانه" })}`, { signal: controller.signal });
    expect(items).toHaveLength(5);
    expect(Object.keys(items[0]).sort()).toEqual(["city", "id", "name"]);
  });
  it("does not request short or overlong queries and rejects malformed data", async () => {
    for (const query of ["", "ab", " ab ", "x".repeat(201)]) expect(await lookupAdminProperties(query, new AbortController().signal)).toEqual([]);
    expect(api).not.toHaveBeenCalled();
    api.mockResolvedValue([{ id: "../1", name: "unsafe", city: "" }]);
    await expect(lookupAdminProperties("خانه", new AbortController().signal)).rejects.toThrow("معتبر نیست");
  });
});

describe("dashboard property results", () => {
  it("debounces for 300ms after three characters without delaying local pages", async () => {
    api.mockResolvedValue([result]);
    render(<DashboardGlobalSearch {...props()} />);
    search("خا"); await tick(); expect(api).not.toHaveBeenCalled();
    search("اقامتگاه");
    expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(299); });
    expect(api).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const group = screen.getByRole("group", { name: "اقامتگاه‌ها" });
    expect(within(group).getByRole("option").textContent).toContain("کاشان");
    fireEvent.click(within(group).getByRole("option"));
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/11");
  });
  it("aborts superseded requests, hides old results immediately and ignores late responses", async () => {
    const first = deferred<unknown>(); const second = deferred<unknown>();
    api.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<DashboardGlobalSearch {...props()} />);
    search("خانه"); await tick();
    const signal = api.mock.calls[0][1]?.signal;
    search("کاشان"); expect(signal?.aborted).toBe(true); await tick();
    await act(async () => { second.resolve([{ ...result, name: "جدید" }]); });
    await act(async () => { first.resolve([{ ...result, name: "قدیمی" }]); });
    expect(screen.queryByText("قدیمی")).toBeNull();
    expect(screen.getByText("جدید")).toBeTruthy();
    search("کا"); expect(screen.queryByText("جدید")).toBeNull();
    await tick(); expect(api).toHaveBeenCalledTimes(2);
  });
  it.each(["escape", "outside", "blur", "scope", "account", "unmount"])("cancels work on %s and ignores its response", async reason => {
    const pending = deferred<unknown>(); api.mockReturnValue(pending.promise);
    let value = props(); const view = render(<><DashboardGlobalSearch {...value} /><button>دیگر</button></>);
    search("خانه"); await tick();
    const signal = api.mock.calls[0][1]?.signal;
    if (reason === "escape") fireEvent.keyDown(input(), { key: "Escape" });
    else if (reason === "outside") fireEvent.pointerDown(screen.getByRole("button", { name: "دیگر" }));
    else if (reason === "blur") fireEvent.blur(input(), { relatedTarget: screen.getByRole("button", { name: "دیگر" }) });
    else if (reason === "unmount") view.unmount();
    else {
      value = { ...value, accountId: reason === "account" ? 8 : 7, context: { ...value.context,
        adminProperty: { propertyId: 22, properties: [{ id: 22 }] } } };
      view.rerender(<DashboardGlobalSearch {...value} />);
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve([result]); });
    expect(screen.queryByText(result.name)).toBeNull();
  });
  it("does not refetch for equivalent context recreation", async () => {
    const value = props(); const view = render(<DashboardGlobalSearch {...value} />);
    search("خانه"); await tick();
    view.rerender(<DashboardGlobalSearch {...props()} />);
    await tick(); expect(api).toHaveBeenCalledTimes(1);
  });
  it("cancels the debounce before sending when closed or shortened", async () => {
    render(<DashboardGlobalSearch {...props()} />);
    search("خانه"); fireEvent.keyDown(input(), { key: "Escape" });
    await tick(); expect(api).not.toHaveBeenCalled();
    search("خانه"); search("خا");
    await tick(); expect(api).not.toHaveBeenCalled();
  });
  it("keeps local results usable while empty/error states remain unobtrusive", async () => {
    render(<DashboardGlobalSearch {...props()} />);
    search("اقامتگاه"); await tick();
    expect(screen.getByRole("status").textContent).toContain("اقامتگاهی با دسترسی فعلی پیدا نشد");
    expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
    api.mockRejectedValue(new Error("internal failure"));
    search("اقامتگاه‌ها"); await tick();
    expect(screen.getByRole("status").textContent).toContain("جست‌وجوی اقامتگاه‌ها انجام نشد");
    expect(screen.getByRole("group", { name: "صفحات" })).toBeTruthy();
  });
  it("supports keyboard property navigation and rechecks permissions", async () => {
    api.mockResolvedValue([result]);
    let value = props(); const view = render(<DashboardGlobalSearch {...value} />);
    search("خانه"); await tick();
    const option = screen.getByRole("option");
    expect(input().getAttribute("aria-activedescendant")).toBe(option.id);
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/11");
    search("خانه");
    value = { ...value, context: { session: { ...value.context.session, platformPermissions: [] } } };
    view.rerender(<DashboardGlobalSearch {...value} />);
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(navigation.push).toHaveBeenCalledTimes(1);
  });
  it("searches only active authorized Owner memberships locally with normalization", async () => {
    const value = props("owner");
    value.context.session.propertyMemberships!.push({ ...member(22, "خانه دیگر"), isActive: false },
      { ...member(33, "خانه ممنوع"), effectivePermissions: {} });
    render(<DashboardGlobalSearch {...value} />);
    search("يكپارچه");
    fireEvent.click(within(screen.getByRole("group", { name: "اقامتگاه‌ها" })).getByRole("option"));
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/owner/properties/11");
    search("خانه");
    expect(screen.queryByText("خانه دیگر")).toBeNull(); expect(screen.queryByText("خانه ممنوع")).toBeNull();
    expect(api).not.toHaveBeenCalled();
    search("ی");
    expect(screen.getByText("خانه یکپارچه")).toBeTruthy();
    await tick(); expect(api).not.toHaveBeenCalled();
  });
  it("preserves SuperAdmin lookup and resolves only server-returned property identities", async () => {
    const value = props();
    value.context.session.platformRole = "SuperAdmin";
    value.context.session.platformPermissions = [];
    value.context.session.propertyMemberships = [];
    api.mockResolvedValue([{ id: 45, name: "خانه مجاز", city: "یزد" }]);
    render(<DashboardGlobalSearch {...value} />);
    search("خانه"); await tick();
    fireEvent.click(screen.getByRole("option"));
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith("/admin/properties/45");
  });
  it.each(["permission", "guest", "loading", "scope"])("never exposes unauthorized Admin properties: %s", async reason => {
    const value = props();
    if (reason === "permission") value.context.session.platformPermissions = [];
    if (reason === "guest") value.context.session.workspaces = ["account"];
    if (reason === "loading") value.context.session.loading = true;
    if (reason === "scope") value.context.session.propertyMemberships = [];
    render(<DashboardGlobalSearch {...value} />);
    search("خانه"); await tick();
    expect(propertySearchResults("admin", value.context, "خانه", [result])).toEqual([]);
    if (reason !== "scope") expect(api).not.toHaveBeenCalled();
  });
});
