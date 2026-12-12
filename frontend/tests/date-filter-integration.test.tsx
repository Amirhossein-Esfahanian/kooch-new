import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  api: vi.fn(), router: { push: vi.fn(), replace: vi.fn() },
  session: { authenticated: true, loading: false, workspaces: ["admin", "owner"], platformRole: "SuperAdmin", platformPermissions: ["ViewReports"], user: { userId: 1 } },
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, useParams: () => ({ id: "7" }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => mocks.session }));
vi.mock("@/components/owner/OwnerPropertyProvider", () => ({ useOwnerProperty: () => ({ propertyName: "اقامتگاه آزمون", effectivePermissions: [] }) }));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({ AdminLayout: ({ children }: { children: ReactNode }) => children, OwnerLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));
vi.mock("@/components/reservations/ReservationTable", () => ({ ReservationTable: () => null }));
vi.mock("@/components/reservations/ReservationDetailsDialog", () => ({ ReservationDetailsDialog: () => null }));
vi.mock("@/components/reservations/ManualReservationDialog", () => ({ ManualReservationDialog: () => null }));
vi.mock("@/components/admin/ReservationFollowUpRecipients", () => ({ ReservationFollowUpRecipients: () => null }));
vi.mock("@/components/admin/AdminReportChart", () => ({ AdminReportChart: () => null }));

import OwnerPage from "@/app/owner/properties/[id]/reservations/page";
import AdminPage from "@/app/admin/reservations/page";
import ReportsPage from "@/app/admin/reports/page";
import ActivityPage from "@/app/admin/activity-history/page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.api.mockImplementation((path: string) => {
    if (path === "/admin/properties" || path.includes("filter-options/")) return Promise.resolve([]);
    if (path.startsWith("/admin/reports/")) return Promise.reject(new Error("گزارش آزمایشی"));
    return Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 10, totalPages: 0 });
  });
});
const requests = (prefix: string) => mocks.api.mock.calls.filter(([path]) => String(path).startsWith(prefix));
function typeDate(input: HTMLElement, value = "۱۳۷۰/۰۱/۰۱") {
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
}
it("keeps Owner property scope and other filters while editing, rejecting and clearing date filters", async () => {
  render(<OwnerPage />);
  await waitFor(() => expect(requests("/owner/properties/7/reservations?")).toHaveLength(1));
  const input = screen.getByRole("textbox", { name: "تاریخ ورود از" });
  fireEvent.change(screen.getByLabelText("جستجوی مهمان"), { target: { value: "مهمان" } });
  typeDate(input);
  expect(requests("/owner/properties/7/reservations?")).toHaveLength(1);
  const form = input.closest("form")!;
  fireEvent.submit(form);
  await waitFor(() => expect(requests("/owner/properties/7/reservations?")).toHaveLength(2));
  expect(requests("/owner/properties/7/reservations?")[1][0]).toContain("checkInFrom=1991-03-21");
  fireEvent.change(input, { target: { value: "۱۳۷۰/۰۱/" } });
  fireEvent.submit(form);
  expect(requests("/owner/properties/7/reservations?")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  fireEvent.submit(form);
  await waitFor(() => expect(requests("/owner/properties/7/reservations?")).toHaveLength(3));
  const params = new URL(requests("/owner/properties/7/reservations?")[2][0], "https://kooch.test").searchParams;
  expect(params.has("checkInFrom")).toBe(false);
  expect(params.get("guestSearch")).toBe("مهمان");
  expect(params.get("page")).toBe("1");
});
it("keeps Admin dates draft-only, prevents stale submission and preserves other query filters", async () => {
  render(<AdminPage />);
  await waitFor(() => expect(requests("/admin/reservations?")).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "باز کردن فیلترهای پیشرفته" }));
  const input = screen.getByRole("textbox", { name: "ورود از" });
  typeDate(input);
  expect(requests("/admin/reservations?")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("مبلغ کل از"), { target: { value: "1000" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(requests("/admin/reservations?")).toHaveLength(2));
  const params = new URL(requests("/admin/reservations?")[1][0], "https://kooch.test").searchParams;
  expect(params.get("checkInFrom")).toBe("1991-03-21");
  expect(params.get("totalPriceMin")).toBe("1000");
  fireEvent.change(input, { target: { value: "۱۳۷۰/۱۲/۳۰" } });
  fireEvent.submit(input.closest("form")!);
  expect(requests("/admin/reservations?")).toHaveLength(2);
});
it("keeps historical Owner dates accessible without adding year bounds", async () => {
  render(<OwnerPage />);
  await waitFor(() => expect(requests("/owner/properties/7/reservations?")).toHaveLength(1));
  const input = screen.getByRole("textbox", { name: "تاریخ ورود از" });
  typeDate(input, "۱۲۰۰/۰۱/۰۱");
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(requests("/owner/properties/7/reservations?")).toHaveLength(2));
  expect(requests("/owner/properties/7/reservations?")[1][0]).toContain("checkInFrom=1821-03-21");
});
it("rejects report start dates after the existing local-today maximum", async () => {
  render(<ReportsPage />);
  await screen.findByText("گزارش آزمایشی");
  const input = screen.getByRole("textbox", { name: "از تاریخ" }) as HTMLInputElement;
  typeDate(input, "۱۴۹۰/۰۱/۰۱");
  fireEvent.submit(input.closest("form")!);
  expect(input.validationMessage).not.toBe("");
  expect(requests("/admin/reports/")).toHaveLength(1);
});
it("preserves report bounds and both-date clearing through the built-in clear action", async () => {
  render(<ReportsPage />);
  await screen.findByText("گزارش آزمایشی");
  const from = screen.getByRole("textbox", { name: "از تاریخ" });
  const to = screen.getByRole("textbox", { name: "تا تاریخ" }) as HTMLInputElement;
  expect(to.matches(":disabled")).toBe(true);
  typeDate(from);
  typeDate(to, "۱۳۷۰/۰۱/۰۲");
  fireEvent.submit(from.closest("form")!);
  await waitFor(() => expect(requests("/admin/reports/")).toHaveLength(2));
  expect(requests("/admin/reports/")[1][0]).toBe("/admin/reports/reservations?from=1991-03-21&to=1991-03-22");
  await screen.findByText("گزارش آزمایشی");
  fireEvent.change(to, { target: { value: "۱۳۶۹/۰۱/۰۱" } });
  fireEvent.blur(to);
  fireEvent.submit(from.closest("form")!);
  expect(requests("/admin/reports/")).toHaveLength(2);
  fireEvent.keyDown(to, { key: "Escape" });
  fireEvent.click(screen.getAllByRole("button", { name: "پاک کردن تاریخ" })[0]);
  expect((from as HTMLInputElement).value).toBe("");
  expect(to.value).toBe("");
  expect(to.matches(":disabled")).toBe(true);
});
it("auto-applies activity dates once with existing Tehran boundaries and ignores incomplete text", async () => {
  render(<ActivityPage />);
  await waitFor(() => expect(requests("/admin/audit-logs?")).toHaveLength(1));
  const from = screen.getByRole("textbox", { name: "از تاریخ" });
  typeDate(from);
  await waitFor(() => expect(requests("/admin/audit-logs?")).toHaveLength(2));
  const params = new URL(requests("/admin/audit-logs?")[1][0], "https://kooch.test").searchParams;
  expect(params.get("fromUtc")).toBe("1991-03-20T20:30:00.000Z");
  fireEvent.change(from, { target: { value: "۱۳۷۰/۰۱/" } });
  fireEvent.keyDown(from, { key: "Enter" });
  fireEvent.blur(from);
  expect(requests("/admin/audit-logs?")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  await waitFor(() => expect(requests("/admin/audit-logs?")).toHaveLength(3));
  expect(requests("/admin/audit-logs?")[2][0]).toBe("/admin/audit-logs?page=1&pageSize=25");
});
