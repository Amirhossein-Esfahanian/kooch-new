import { StrictMode, type ReactNode, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthPropertyMembership } from "@/components/auth/AuthSessionProvider";
import type { ReservationTableItem } from "@/components/reservations/ReservationTable";
import OwnerPage from "@/app/owner/properties/[id]/reservations/page";

const mocks = vi.hoisted(() => ({ api: vi.fn(), query: "", propertyId: 7, sessionLoading: false, allowed: true,
  scopeValid: true, userId: 1, workspaces: ["owner"], router: { push: vi.fn(), replace: vi.fn() } }));
function membership(): AuthPropertyMembership {
  return { propertyId: mocks.propertyId, propertyName: "خانه سرو", propertyRole: "Manager", membershipStatus: "Active", isActive: true,
    effectivePermissions: { Bookings: { view: mocks.allowed, edit: false, create: false, delete: false, export: false } } };
}
vi.mock("next/navigation", () => ({ useParams: () => ({ id: String(mocks.propertyId) }), useRouter: () => mocks.router,
  useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  authenticated: true, loading: mocks.sessionLoading, workspaces: mocks.workspaces, platformRole: "Client", platformPermissions: [],
  user: { userId: mocks.userId }, propertyMemberships: [membership()] }) }));
vi.mock("@/components/owner/OwnerPropertyProvider", () => ({ useOwnerProperty: () => ({ propertyId: mocks.propertyId,
  propertyName: "خانه سرو", activeMemberships: [membership()], effectivePermissions: membership().effectivePermissions,
  routePropertyIsValid: mocks.scopeValid }) }));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({ OwnerLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("@/components/KoochDatePicker", () => ({ KoochDatePicker: () => null }));
vi.mock("@/components/reservations/ReservationTable", () => ({ ReservationTable: (props: {
  currentPage: number; onPageChange: (page: number) => void; onView: (row: ReservationTableItem) => void;
}) => <><p>صفحه {props.currentPage}</p><button onClick={() => props.onPageChange(3)}>صفحه سوم</button>
  <button onClick={() => props.onView(detail(1))}>جزئیات ردیف</button></> }));
vi.mock("@/components/reservations/ReservationDetailsDialog", () => ({ ReservationDetailsDialog: function Dialog(props: {
  open: boolean; reservation: ReservationTableItem | null; onOpenChange: (open: boolean) => void;
  onRefresh: (row: ReservationTableItem) => void;
}) {
  const [draft, setDraft] = useState("");
  return props.open && props.reservation ? <div role="dialog"><p>{props.reservation.reservationNumber}</p>
    <input aria-label="پیش‌نویس پنجره" value={draft} onChange={event => setDraft(event.target.value)} />
    <button onClick={() => props.onRefresh(props.reservation!)}>تازه‌سازی جزئیات</button>
    <button onClick={() => props.onOpenChange(false)}>بستن جزئیات</button></div> : null;
} }));
function detail(id: number, propertyId = mocks.propertyId): ReservationTableItem {
  return { id, reservationId: id, propertyId, propertyName: "خانه سرو", reservationNumber: `R-${id}`,
    status: "Confirmed", checkInDate: "2026-12-25", checkOutDate: "2026-12-27" } as ReservationTableItem;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}
const details = () => mocks.api.mock.calls.filter(([path]) => /\/reservations\/\d+$/.test(String(path)));
const lists = () => mocks.api.mock.calls.filter(([path]) => String(path).includes("/reservations?"));
beforeEach(() => {
  mocks.query = ""; mocks.propertyId = 7; mocks.sessionLoading = false; mocks.allowed = true;
  mocks.scopeValid = true; mocks.userId = 1; mocks.router.push.mockReset(); mocks.router.replace.mockReset();
  mocks.api.mockReset(); mocks.api.mockImplementation((path: string) => {
    const match = /\/reservations\/(\d+)$/.exec(path);
    return Promise.resolve(match ? detail(Number(match[1])) : { items: [detail(1)], totalPages: 9 });
  });
});

describe("Owner reservation navigation intent", () => {
  it("waits for authorized data outside the current list and opens once, including StrictMode replay", async () => {
    mocks.query = "reservationId=99&keep=yes";
    const pending = deferred<ReservationTableItem>();
    mocks.api.mockImplementation(path => String(path).endsWith("/99") ? pending.promise : Promise.resolve({ items: [detail(1)], totalPages: 9 }));
    const view = render(<StrictMode><OwnerPage /></StrictMode>);
    await waitFor(() => expect(details()).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => pending.resolve(detail(99)));
    expect(screen.getByRole("dialog").textContent).toContain("R-99");
    mocks.query += "&other=1"; view.rerender(<StrictMode><OwnerPage /></StrictMode>);
    expect(details()).toHaveLength(1);
    expect(details()[0][0]).toBe("/owner/properties/7/reservations/99");
    expect(mocks.api.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });
  it("waits for session readiness", async () => {
    mocks.query = "reservationId=99"; mocks.sessionLoading = true;
    const view = render(<OwnerPage />); expect(details()).toHaveLength(0);
    mocks.sessionLoading = false; view.rerender(<OwnerPage />);
    expect(await screen.findByText("R-99")).toBeTruthy(); expect(details()).toHaveLength(1);
  });
  it.each(["permission", "scope"])("does not request unauthorized details: %s", async denied => {
    mocks.query = "reservationId=99&keep=yes";
    mocks.allowed = denied !== "permission"; mocks.scopeValid = denied !== "scope";
    render(<OwnerPage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(details()).toHaveLength(0); expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.router.replace).toHaveBeenCalledWith("/owner/properties/7/reservations?keep=yes", { scroll: false });
  });
  it.each(["0", "-1", "abc", "1.2", "2147483648", "", "99&reservationId=100"])("rejects malformed or ambiguous IDs: %s", async raw => {
    mocks.query = `reservationId=${raw}&keep=yes`;
    render(<OwnerPage />); expect(await screen.findByRole("alert")).toBeTruthy();
    expect(details()).toHaveLength(0); expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.router.replace).toHaveBeenCalledWith("/owner/properties/7/reservations?keep=yes", { scroll: false });
  });
  it.each(["missing", "forbidden", "wrong-property", "wrong-id"])("falls back safely without retrying: %s", async failure => {
    mocks.query = "reservationId=99";
    mocks.api.mockImplementation(path => String(path).endsWith("/99")
      ? failure === "missing" || failure === "forbidden" ? Promise.reject(new Error(failure))
        : Promise.resolve(failure === "wrong-property" ? detail(99, 8) : detail(100))
      : Promise.resolve({ items: [], totalPages: 0 }));
    const view = render(<OwnerPage />);
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<OwnerPage />); expect(details()).toHaveLength(1);
  });
  it("cancels superseded navigation and ignores late responses", async () => {
    mocks.query = "reservationId=99";
    const first = deferred<ReservationTableItem>();
    mocks.api.mockImplementation(path => String(path).endsWith("/99") ? first.promise : Promise.resolve(/\/100$/.test(String(path)) ? detail(100) : { items: [], totalPages: 0 }));
    const view = render(<OwnerPage />); await waitFor(() => expect(details()).toHaveLength(1));
    const signal = details()[0][1].signal as AbortSignal;
    mocks.query = "reservationId=100"; view.rerender(<OwnerPage />);
    expect(await screen.findByText("R-100")).toBeTruthy(); expect(signal.aborted).toBe(true);
    await act(async () => first.resolve(detail(99)));
    expect(screen.queryByText("R-99")).toBeNull(); expect(details()).toHaveLength(2);
  });
  it("preserves filters, pagination, and drafts while opening/closing and removes only the intent", async () => {
    mocks.query = "keep=yes"; const view = render(<OwnerPage />);
    await waitFor(() => expect(lists()).toHaveLength(1));
    const guest = screen.getByLabelText("جستجوی مهمان");
    fireEvent.change(guest, { target: { value: "اعمال‌شده" } }); fireEvent.submit(guest.closest("form")!);
    await waitFor(() => expect(lists()).toHaveLength(2));
    fireEvent.click(screen.getByText("صفحه سوم")); await waitFor(() => expect(lists()).toHaveLength(3));
    fireEvent.change(guest, { target: { value: "پیش‌نویس" } });
    mocks.query = "keep=yes&reservationId=99"; view.rerender(<OwnerPage />);
    expect(await screen.findByText("R-99")).toBeTruthy();
    fireEvent.click(screen.getByText("بستن جزئیات"));
    expect(mocks.router.replace).toHaveBeenCalledWith("/owner/properties/7/reservations?keep=yes", { scroll: false });
    view.rerender(<OwnerPage />); expect(screen.queryByRole("dialog")).toBeNull(); expect(details()).toHaveLength(1);
    expect((guest as HTMLInputElement).value).toBe("پیش‌نویس"); expect(screen.getByText("صفحه 3")).toBeTruthy();
    expect(lists()).toHaveLength(3); expect(lists()[2][0]).toContain("page=3");
  });
  it("handles Back/Forward without reopening a dismissed intent prematurely", async () => {
    mocks.query = "reservationId=99"; const view = render(<OwnerPage />);
    expect(await screen.findByText("R-99")).toBeTruthy();
    mocks.query = ""; view.rerender(<OwnerPage />); expect(screen.queryByRole("dialog")).toBeNull();
    mocks.query = "reservationId=99"; view.rerender(<OwnerPage />);
    expect(await screen.findByText("R-99")).toBeTruthy(); expect(details()).toHaveLength(2);
  });
  it("does not replace another open dialog or lose its editor draft", async () => {
    mocks.query = "reservationId=99"; const view = render(<OwnerPage />);
    expect(await screen.findByText("R-99")).toBeTruthy();
    const draft = screen.getByLabelText("پیش‌نویس پنجره"); fireEvent.change(draft, { target: { value: "حفظ شود" } });
    mocks.query = "reservationId=100"; view.rerender(<OwnerPage />);
    expect(screen.getByText("R-99")).toBeTruthy(); expect((draft as HTMLInputElement).value).toBe("حفظ شود");
    expect(details()).toHaveLength(1); expect(screen.getByRole("alert").textContent).toContain("پنجره فعلی حفظ شد");
  });
  it("routes table clicks through the same single detail loader and permits explicit refresh", async () => {
    const view = render(<OwnerPage />); await waitFor(() => expect(lists()).toHaveLength(1));
    fireEvent.click(screen.getByText("جزئیات ردیف"));
    expect(mocks.router.push).toHaveBeenCalledWith("/owner/properties/7/reservations?reservationId=1", { scroll: false });
    expect(details()).toHaveLength(0);
    mocks.query = "reservationId=1"; view.rerender(<OwnerPage />); expect(await screen.findByText("R-1")).toBeTruthy();
    fireEvent.click(screen.getByText("تازه‌سازی جزئیات")); await waitFor(() => expect(details()).toHaveLength(2));
  });
  it("cancels reads and hides previous data on property change or unmount", async () => {
    mocks.query = "reservationId=99"; const pending = deferred<ReservationTableItem>();
    mocks.api.mockImplementation(path => String(path).includes("/reservations/99") ? pending.promise : Promise.resolve({ items: [], totalPages: 0 }));
    const view = render(<OwnerPage />); await waitFor(() => expect(details()).toHaveLength(1));
    const oldSignal = details()[0][1].signal as AbortSignal;
    mocks.propertyId = 8; view.rerender(<OwnerPage />); await waitFor(() => expect(details()).toHaveLength(2));
    expect(oldSignal.aborted).toBe(true); expect(details()[1][0]).toBe("/owner/properties/8/reservations/99");
    const newSignal = details()[1][1].signal as AbortSignal; view.unmount(); expect(newSignal.aborted).toBe(true);
    await act(async () => pending.resolve(detail(99, 7)));
  });
});
