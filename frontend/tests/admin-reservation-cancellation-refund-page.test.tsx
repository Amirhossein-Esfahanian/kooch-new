import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  detail: null as Record<string, unknown> | null,
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  permissions: ["ManagePayments", "ManageReservations"],
  role: "AdminAssistant" as "AdminAssistant" | "SuperAdmin",
  routeQuery: "",
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
  useSearchParams: () => new URLSearchParams(mocks.routeQuery),
}));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({ platformPermissions: mocks.permissions, platformRole: mocks.role }),
}));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({
  AdminLayout: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/reservations/ManualReservationDialog", () => ({ ManualReservationDialog: () => null }));
vi.mock("@/components/reservations/ReservationTable", () => ({
  ReservationTable: ({ emptyMessage, currentPage, onPageChange, onView }: {
    currentPage: number;
    emptyMessage: string; onPageChange: (page: number) => void; onView: (item: unknown) => void;
  }) => <div data-testid="reservation-list" data-page={currentPage}>
    <button onClick={() => onView({ id: 12, reservationNumber: "R-123456" })}>مشاهده رزرو آزمون</button>
    <button onClick={() => onPageChange(2)}>صفحه دوم آزمون</button>
    <p>{emptyMessage}</p>
  </div>,
}));
vi.mock("@/components/reservations/ReservationDetailsDialog", () => ({
  ReservationDetailsDialog: (props: Record<string, unknown>) => {
    mocks.detail = props;
    const item = props.reservation as { status?: string; canPrepareManualPayment?: boolean; paymentExpiresAtUtc?: string;
      cancellationFinancial?: { refundPending?: boolean };
      cancellationRequest?: { status?: string } | null } | null;
    const cancel = props.onCancel as ((item: unknown, payload: unknown) => Promise<void>) | undefined;
    const refund = props.onRefund as ((item: unknown, payload: unknown) => Promise<void>) | undefined;
    const rejectRequest = props.onRejectCancellationRequest as ((item: unknown, note: string | null) => Promise<void>) | undefined;
    const createRequest = props.onCreateCancellationRequest as ((item: unknown, request: unknown) => Promise<void>) | undefined;
    const assignTask = props.onAssignTask as ((item: unknown) => void) | undefined;
    const prepare = props.onPrepareManualPayment as ((item: unknown) => Promise<void>) | undefined;
    return <div>
      {item?.canPrepareManualPayment && prepare && <button onClick={() => void prepare(item).catch(() => undefined)}>آماده‌سازی برای پرداخت</button>}
      {item?.paymentExpiresAtUtc && <span>مهلت پرداخت: {item.paymentExpiresAtUtc}</span>}
      {Boolean(props.open) && item && assignTask && <button onClick={() => assignTask(item)}>ارجاع کار</button>}
      <span>Cancellation request: {item?.cancellationRequest?.status ?? "-"}</span>
      {item?.cancellationRequest?.status === "Pending" && rejectRequest &&
        <button onClick={() => void rejectRequest(item, "نیاز به بررسی").catch(() => undefined)}>Reject guest request</button>}
      {item && createRequest && <button onClick={() => void createRequest(item,
        { reason: "GuestRequest", message: "تماس تلفنی" }).catch(() => undefined)}>Create support request</button>}
      <span>وضعیت جزئیات: {item?.status ?? "-"}</span>
      <span>بازپرداخت در انتظار: {String(item?.cancellationFinancial?.refundPending ?? false)}</span>
      {item && cancel && <button onClick={() => void cancel(item, {
        reason: "GuestRequest", explanation: "درخواست مهمان", idempotencyKey: "cancel-key",
        financialResolution: { mode: "AutomaticFullRefundV1" },
      }).catch(() => undefined)}>ارسال لغو</button>}
      {item && refund && <button onClick={() => void refund(item, {
        referenceNumber: "001234", refundedAt: "2026-09-29T10:00:00Z",
        reason: "اصلاح رزرو", note: null, idempotencyKey: "refund-key",
      }).catch(() => undefined)}>ارسال بازپرداخت</button>}
    </div>;
  },
}));
vi.mock("@/lib/owner-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner-api")>();
  return { ...actual, apiRequest: mocks.apiRequest };
});
vi.mock("@/lib/currency", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/currency")>();
  return { ...actual, useSiteCurrencyLabel: () => "واحد" };
});
vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess, warning: vi.fn() },
}));

import AdminReservationsPage from "@/app/admin/reservations/page";
import { AdminReservationsWorkspace } from "@/components/reservations/AdminReservationsWorkspace";
import { reservationDetailsHref } from "@/components/reservations/admin-reservation-navigation";
import { ApiRequestError } from "@/lib/owner-api";

const financial = {
  paidCancellation: true, grossPaidAmount: 1000, currency: "IRR", mode: "AutomaticFullRefundV1",
  guestRefundAmount: 1000, finalPropertyShare: 0, finalKoochShare: 0,
  refundPending: true, alreadyHandledByLegacyRefundV1: false,
};
const initial = { id: 12, reservationNumber: "R-123456", status: "Confirmed",
  cancellationFinancial: { ...financial, mode: null, guestRefundAmount: null,
    finalPropertyShare: null, finalKoochShare: null, refundPending: false } };

let current: typeof initial | Record<string, unknown>;
let mutationFailure: ApiRequestError | null;
let detailReads: number;
let rejectRequestPromise: Promise<unknown> | null;
let createRequestFailure: ApiRequestError | null;

function installApi() {
  mocks.apiRequest.mockImplementation((path: string, init?: RequestInit) => {
    if (path === "/admin/properties") return Promise.resolve([]);
    if (path.startsWith("/admin/reservations?"))
      return Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 10, totalPages: 0 });
    if (path === "/admin/manual-payments/reservation/12") return Promise.resolve([]);
    if (path === "/admin/reservations/12") { detailReads += 1; return Promise.resolve(current); }
    if (path === "/admin/reservations/12/prepare-payment" && init?.method === "PUT") {
      if (mutationFailure) return Promise.reject(mutationFailure);
      current = { ...current, status: "ApprovedAwaitingPayment", canPrepareManualPayment: false,
        paymentExpiresAtUtc: "2026-11-20T12:45:00Z" };
      return Promise.resolve(current);
    }
    if (path === "/admin/reservations/12/cancellation-request/reject" && init?.method === "PUT") {
      if (mutationFailure) return Promise.reject(mutationFailure);
      if (rejectRequestPromise) return rejectRequestPromise;
      current = { ...current, cancellationRequest: {
        ...(current as { cancellationRequest?: Record<string, unknown> }).cancellationRequest,
        status: "Rejected", resolutionNote: "نیاز به بررسی",
      } };
      return Promise.resolve(current);
    }
    if (path === "/admin/reservations/12/cancellation-request" && init?.method === "POST") {
      if (createRequestFailure) return Promise.reject(createRequestFailure);
      current = { ...current, cancellationRequest: { status: "Pending", reason: "GuestRequest", requestSource: "Support" } };
      return Promise.resolve({ status: "Pending", requestSource: "Support" });
    }
    if (path === "/admin/reservations/12/cancel" && init?.method === "PUT") {
      if (mutationFailure) return Promise.reject(mutationFailure);
      current = { ...current, status: "Cancelled", cancellationFinancial: { ...financial } };
      return Promise.resolve({ ...current, cancellationOutcome: { paidCancellation: true } });
    }
    if (path === "/admin/reservations/12/refund" && init?.method === "POST") {
      if (mutationFailure) return Promise.reject(mutationFailure);
      current = { ...current, cancellationFinancial: { ...financial, refundPending: false } };
      return Promise.resolve({ reservationId: 12 });
    }
    return Promise.reject(new Error(`Unexpected API request: ${path}`));
  });
}

async function openPage() {
  render(<AdminReservationsWorkspace reservationId={12} />);
  await waitFor(() => expect(detailReads).toBe(1));
}

describe("Admin cancellation and refund API integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.detail = null;
    mocks.permissions = ["ManagePayments", "ManageReservations"];
    mocks.routeQuery = "";
    current = { ...initial };
    mutationFailure = null;
    detailReads = 0;
    rejectRequestPromise = null;
    createRequestFailure = null;
    installApi();
  });

  it("prepares only the selected manual reservation then refreshes its status and deadline", async () => {
    current = { ...initial, status: "Pending", source: "AdminCreated", canPrepareManualPayment: true };
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
    await screen.findByText("وضعیت جزئیات: ApprovedAwaitingPayment");
    expect(screen.getByText("مهلت پرداخت: 2026-11-20T12:45:00Z")).toBeTruthy();
    await waitFor(() => expect(detailReads).toBe(2));
    expect(mocks.apiRequest.mock.calls.filter(([, init]) => init?.method === "PUT"))
      .toEqual([["/admin/reservations/12/prepare-payment", { method: "PUT" }]]);
    expect(screen.queryByRole("button", { name: "آماده‌سازی برای پرداخت" })).toBeNull();
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
  });

  it("keeps Pending unchanged and surfaces the server reason when preparation fails", async () => {
    current = { ...initial, status: "Pending", canPrepareManualPayment: true };
    mutationFailure = new ApiRequestError("ظرفیت اقامت تغییر کرده است", 409);
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("ظرفیت اقامت تغییر کرده است"));
    expect(screen.getByText("وضعیت جزئیات: Pending")).toBeTruthy();
    expect(screen.getByRole("button", { name: "آماده‌سازی برای پرداخت" })).toBeTruthy();
    expect(detailReads).toBe(1);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("returns from task Cancel to the same reloadable details and preserves the originating list", async () => {
    const baseRequest = mocks.apiRequest.getMockImplementation();
    mocks.apiRequest.mockImplementation((path: string, init?: RequestInit) => path === "/admin/tasks/assignees"
      ? Promise.resolve([{ id: 4, displayName: "مدیر آزمون" }]) : baseRequest?.(path, init));
    const list = render(<AdminReservationsPage />);
    fireEvent.change(screen.getByLabelText("شماره رزرو"), { target: { value: "R-123456" } });
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) =>
      new URL(String(path), "http://test.local").searchParams.get("reservationNumber") === "R-123456")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "صفحه دوم آزمون" }));
    fireEvent.click(screen.getByRole("button", { name: "مشاهده رزرو آزمون" }));
    const href = mocks.router.push.mock.calls.at(-1)![0] as string;
    expect(href).toBe(reservationDetailsHref(12, "/admin/reservations?filterReservationNumber=R-123456&page=2"));
    list.unmount();
    mocks.routeQuery = new URL(href, "http://test.local").search.slice(1);
    const details = render(<AdminReservationsWorkspace reservationId={12} />);
    fireEvent.click(await screen.findByRole("button", { name: "ارجاع کار" }));
    const dialog = await screen.findByRole("dialog", { name: "ایجاد کار" });
    await waitFor(() => expect((within(dialog).getByLabelText("رزرو مرتبط") as HTMLSelectElement).value).toBe("12"));
    expect(mocks.detail?.open).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/عنوان/), { target: { value: "کار ثبت‌نشده" } });
    fireEvent.change(within(dialog).getByLabelText(/مسئول کار/), { target: { value: "4" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "انصراف" }));
    await waitFor(() => expect(mocks.detail?.open).toBe(true));
    expect((mocks.detail?.reservation as { id: number }).id).toBe(12);
    expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    const back = screen.getByRole("link", { name: "بازگشت به رزروها" }).getAttribute("href")!;
    details.unmount();
    mocks.routeQuery = new URL(back, "http://test.local").search.slice(1);
    render(<AdminReservationsPage />);
    expect(screen.getByTestId("reservation-list").getAttribute("data-page")).toBe("2");
    expect((screen.getByLabelText("شماره رزرو") as HTMLInputElement).value).toBe("R-123456");
  });

  it("creates the linked task through the same API and retains the created-tasks post-save destination", async () => {
    const baseRequest = mocks.apiRequest.getMockImplementation();
    mocks.apiRequest.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/admin/tasks/assignees") return Promise.resolve([{ id: 4, displayName: "مدیر آزمون" }]);
      if (path === "/admin/tasks" && init?.method === "POST") return Promise.resolve({ id: 9 });
      return baseRequest?.(path, init);
    });
    await openPage();
    fireEvent.click(await screen.findByRole("button", { name: "ارجاع کار" }));
    const dialog = await screen.findByRole("dialog", { name: "ایجاد کار" });
    await waitFor(() => expect((within(dialog).getByLabelText("رزرو مرتبط") as HTMLSelectElement).value).toBe("12"));
    fireEvent.change(within(dialog).getByLabelText(/عنوان/), { target: { value: "پیگیری" } });
    fireEvent.change(within(dialog).getByLabelText(/مسئول کار/), { target: { value: "4" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ایجاد کار" }));
    await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith("/admin/tasks?scope=created"));
    const creates = mocks.apiRequest.mock.calls.filter(([path, init]) => path === "/admin/tasks" && init?.method === "POST");
    expect(creates).toHaveLength(1);
    expect(JSON.parse(creates[0][1].body).reservationId).toBe(12);
  });

  it("does not offer task assignment without ManageReservations", async () => {
    mocks.permissions = ["ManagePayments"];
    await openPage();
    expect(mocks.detail?.onAssignTask).toBeUndefined();
    expect(screen.queryByRole("button", { name: "ارجاع کار" })).toBeNull();
    expect(mocks.apiRequest.mock.calls.some(([path]) => String(path).startsWith("/admin/tasks"))).toBe(false);
  });

  it("preserves legacy number links, gives the number precedence and routes to stable details", async () => {
    mocks.routeQuery = "reservationNumber=R-123456&reservationId=99&pendingCancellationRequest=true&status=Confirmed";
    const baseRequest = mocks.apiRequest.getMockImplementation();
    mocks.apiRequest.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith("/admin/reservations?") && new URL(path, "http://test.local").searchParams.has("reservationNumber")) {
        return Promise.resolve({ items: [initial], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 });
      }
      return baseRequest?.(path, init);
    });
    render(<AdminReservationsPage />);
    await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith(
      reservationDetailsHref(12, "/admin/reservations?pendingCancellationRequest=true&status=Confirmed"), { scroll: false }));
    expect(detailReads).toBe(0);
    expect(mocks.apiRequest.mock.calls.filter(([path]) => new URL(String(path), "http://test.local").searchParams.has("reservationNumber"))).toHaveLength(1);
  });

  it("reports a missing or inaccessible deep link without exposing its existence or retrying indefinitely", async () => {
    mocks.routeQuery = "reservationNumber=R-000000&status=Confirmed";
    render(<AdminReservationsPage />);
    await screen.findByText("رزرو موردنظر یافت نشد.");
    expect(mocks.detail?.open).toBe(false);
    expect(mocks.router.replace).toHaveBeenCalledWith("/admin/reservations?status=Confirmed", { scroll: false });
    expect(mocks.apiRequest.mock.calls.filter(([path]) => new URL(String(path), "http://test.local").searchParams.has("reservationNumber"))).toHaveLength(1);
  });

  it("keeps legacy numeric-ID links working without a reservation-number lookup", async () => {
    mocks.routeQuery = "reservationId=12&status=Confirmed&page=3";
    render(<AdminReservationsPage />);
    await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith(
      reservationDetailsHref(12, "/admin/reservations?status=Confirmed&page=3"), { scroll: false }));
    expect(detailReads).toBe(0);
    expect(mocks.apiRequest.mock.calls.some(([path]) => new URL(String(path), "http://test.local").searchParams.has("reservationNumber"))).toBe(false);
  });

  it("does not reveal details when a direct entry is denied by the server", async () => {
    const baseRequest = mocks.apiRequest.getMockImplementation();
    mocks.apiRequest.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/admin/reservations/12") return Promise.reject(new ApiRequestError("private detail", 403));
      return baseRequest?.(path, init);
    });
    render(<AdminReservationsWorkspace reservationId={12} />);
    await screen.findByText("دریافت رزرو موردنظر انجام نشد.");
    expect(screen.queryByText("private detail")).toBeNull();
    expect(mocks.detail?.reservation).toBeNull();
    expect(mocks.detail?.open).toBe(false);
    expect(screen.getByRole("link", { name: "بازگشت به رزروها" }).getAttribute("href")).toBe("/admin/reservations");
  });

  it("applies the Pending request filter with existing status, preserves it on paging, and clears only its query parameter", async () => {
    render(<AdminReservationsPage />);
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) =>
      String(path).startsWith("/admin/reservations?"))).toBe(true));
    expect(screen.getByRole("option", { name: "همه رزروها" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "درخواست لغو در انتظار" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("وضعیت"), { target: { value: "Confirmed" } });
    fireEvent.change(screen.getByLabelText("درخواست لغو"), { target: { value: "true" } });
    fireEvent.click(screen.getByRole("button", { name: "اعمال" }));
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => {
      const url = new URL(String(path), "http://test.local");
      return url.pathname === "/admin/reservations" && url.searchParams.get("pendingCancellationRequest") === "true" &&
        url.searchParams.get("status") === "Confirmed" && url.searchParams.get("page") === "1";
    })).toBe(true));
    expect(screen.getByText("درخواست لغو در انتظار بررسی وجود ندارد.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "صفحه دوم آزمون" }));
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => {
      const url = new URL(String(path), "http://test.local");
      return url.pathname === "/admin/reservations" && url.searchParams.get("page") === "2" &&
        url.searchParams.get("pendingCancellationRequest") === "true" && url.searchParams.get("status") === "Confirmed";
    })).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "اعمال" }).hasAttribute("disabled")).toBe(false));
    fireEvent.change(screen.getByLabelText("درخواست لغو"), { target: { value: "" } });
    await waitFor(() => expect((screen.getByLabelText("درخواست لغو") as HTMLSelectElement).value).toBe(""));
    fireEvent.click(screen.getByRole("button", { name: "اعمال" }));
    await waitFor(() => expect(mocks.apiRequest.mock.calls.some(([path]) => {
      const url = new URL(String(path), "http://test.local");
      return url.pathname === "/admin/reservations" && url.searchParams.get("page") === "1" &&
        !url.searchParams.has("pendingCancellationRequest") && url.searchParams.get("status") === "Confirmed";
    })).toBe(true));
  });

  it("rejects a pending guest request, then reads its authoritative status without cancelling the reservation", async () => {
    current = { ...initial, cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Reject guest request" }));
    await waitFor(() => expect(detailReads).toBe(2));
    const calls = mocks.apiRequest.mock.calls.filter(([path]) => path === "/admin/reservations/12/cancellation-request/reject");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]?.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({ note: "نیاز به بررسی" });
    expect(screen.getByText("Cancellation request: Rejected")).toBeTruthy();
    expect((current as { status: string }).status).toBe("Confirmed");
  });

  it("does not supply cancellation or request mutation handlers without ManageReservations", async () => {
    mocks.permissions = ["ManagePayments"];
    current = { ...initial, cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    await openPage();
    expect(screen.getByText("Cancellation request: Pending")).toBeTruthy();
    expect(mocks.detail?.onCancel).toBeUndefined();
    expect(mocks.detail?.onRejectCancellationRequest).toBeUndefined();
    expect(mocks.detail?.onCreateCancellationRequest).toBeUndefined();
    expect(mocks.apiRequest.mock.calls.some(([, init]) => init?.method === "PUT" || init?.method === "POST")).toBe(false);
  });

  it("requires ManagePayments for a paid request's approval but still allows request rejection", async () => {
    mocks.permissions = ["ManageReservations"];
    current = { ...initial, paidAmount: 1000, cancellationFinancial: undefined,
      cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    await openPage();
    expect(mocks.detail?.onCancel).toBeUndefined();
    expect(mocks.detail?.onRejectCancellationRequest).toBeTypeOf("function");
    fireEvent.click(screen.getByRole("button", { name: "Reject guest request" }));
    await screen.findByText("Cancellation request: Rejected");
    expect((current as { status: string }).status).toBe("Confirmed");
    expect(mocks.apiRequest.mock.calls.some(([path]) => path === "/admin/reservations/12/cancel")).toBe(false);
  });

  it("preserves unpaid cancellation without ManagePayments", async () => {
    mocks.permissions = ["ManageReservations"];
    current = { ...initial, paidAmount: 0, cancellationFinancial: undefined,
      cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    await openPage();
    expect(mocks.detail?.onCancel).toBeTypeOf("function");
    expect(mocks.detail?.onRejectCancellationRequest).toBeTypeOf("function");
  });

  it("posts only reason/message, then refetches authoritative Pending detail without cancelling", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Create support request" }));
    await waitFor(() => expect(detailReads).toBe(2));
    const calls = mocks.apiRequest.mock.calls.filter(([path]) => path === "/admin/reservations/12/cancellation-request");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({ reason: "GuestRequest", message: "تماس تلفنی" });
    expect(screen.getByText("Cancellation request: Pending")).toBeTruthy();
    expect(screen.getByText("وضعیت جزئیات: Confirmed")).toBeTruthy();
  });

  it("refetches the existing Pending request after a 409 conflict", async () => {
    createRequestFailure = new ApiRequestError("Pending already exists", 409);
    await openPage();
    current = { ...current, cancellationRequest: { status: "Pending", reason: "GuestRequest", requestSource: "GuestOnline" } };
    fireEvent.click(screen.getByRole("button", { name: "Create support request" }));
    await waitFor(() => expect(detailReads).toBe(2));
    expect(screen.getByText("Cancellation request: Pending")).toBeTruthy();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("keeps a pending request visible when rejection fails", async () => {
    current = { ...initial, cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    mutationFailure = new ApiRequestError("Request conflict", 409);
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Reject guest request" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Request conflict"));
    expect(detailReads).toBe(1);
    expect(screen.getByText("Cancellation request: Pending")).toBeTruthy();
  });

  it("does not issue a second rejection while the first is pending", async () => {
    current = { ...initial, cancellationRequest: { status: "Pending", reason: "GuestRequest" } };
    let finish!: (value: unknown) => void;
    rejectRequestPromise = new Promise((resolve) => { finish = resolve; });
    await openPage();
    const button = screen.getByRole("button", { name: "Reject guest request" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocks.apiRequest.mock.calls.filter(([path]) => path === "/admin/reservations/12/cancellation-request/reject")).toHaveLength(1);
    finish({});
    await waitFor(() => expect(detailReads).toBe(2));
  });

  it("sends the paid cancellation payload and refreshes authoritative detail after success", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "ارسال لغو" }));
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith(
      "/admin/reservations/12/cancel", expect.objectContaining({ method: "PUT" }),
    ));
    const call = mocks.apiRequest.mock.calls.find(([path]) => path === "/admin/reservations/12/cancel");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      reason: "GuestRequest", explanation: "درخواست مهمان", idempotencyKey: "cancel-key",
      financialResolution: { mode: "AutomaticFullRefundV1" },
    });
    await waitFor(() => expect(detailReads).toBe(2));
    expect(await screen.findByText("وضعیت جزئیات: Cancelled")).toBeTruthy();
    expect(screen.getByText("بازپرداخت در انتظار: true")).toBeTruthy();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("لغو و تعیین تکلیف مالی رزرو با موفقیت انجام شد.");
  });

  it("posts only refund execution facts, then re-reads pending state from backend", async () => {
    current = { ...initial, status: "Cancelled", cancellationFinancial: { ...financial } };
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "ارسال بازپرداخت" }));
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith(
      "/admin/reservations/12/refund", expect.objectContaining({ method: "POST" }),
    ));
    const call = mocks.apiRequest.mock.calls.find(([path]) => path === "/admin/reservations/12/refund");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      referenceNumber: "001234", refundedAt: "2026-09-29T10:00:00Z",
      reason: "اصلاح رزرو", note: null, idempotencyKey: "refund-key",
    });
    await waitFor(() => expect(detailReads).toBe(2));
    expect(await screen.findByText("بازپرداخت در انتظار: false")).toBeTruthy();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("بازپرداخت مهمان با موفقیت ثبت شد.");
  });

  it("shows the specific post-settlement conflict and leaves the reservation uncancelled", async () => {
    mutationFailure = new ApiRequestError("Conflict", 409, { code: "PostSettlementNettingRequired" });
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "ارسال لغو" }));
    await waitFor(() => expect(detailReads).toBe(2));
    expect(screen.getByText("وضعیت جزئیات: Confirmed")).toBeTruthy();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("فرآیند اصلاح تسویه"));
    expect(mocks.apiRequest.mock.calls.filter(([path]) => path === "/admin/reservations/12/cancel")).toHaveLength(1);
  });

  it.each([
    ["NoGuestRefundRequired", "مبلغی جهت بازپرداخت"],
    ["RefundAlreadyRecorded", "قبلاً ثبت شده است"],
    ["RefundIdempotencyConflict", "متفاوت است"],
  ])("shows %s without auto-retry and refreshes detail", async (code, message) => {
    current = { ...initial, status: "Cancelled", cancellationFinancial: { ...financial } };
    mutationFailure = new ApiRequestError("Conflict", 409, { code });
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "ارسال بازپرداخت" }));
    await waitFor(() => expect(detailReads).toBe(2));
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining(message));
    expect(mocks.apiRequest.mock.calls.filter(([path]) => path === "/admin/reservations/12/refund")).toHaveLength(1);
  });

  it("does not expose a refund callback without ManagePayments", async () => {
    mocks.permissions = ["ManageReservations"];
    await openPage();
    expect(mocks.detail?.onRefund).toBeUndefined();
    expect(mocks.apiRequest).not.toHaveBeenCalledWith("/admin/manual-payments/reservation/12");
  });
});
