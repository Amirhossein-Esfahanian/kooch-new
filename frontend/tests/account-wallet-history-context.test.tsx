import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { api, auth } = vi.hoisted(() => ({
  api: vi.fn(), auth: { authenticated: true, loading: false, workspaces: ["account"], user: { userId: 1 } },
}));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ ...auth }), resolveSessionDestination: () => "/account" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import Page from "@/app/account/wallet/page";
import { formatDate, formatDateTime } from "@/lib/account-reservations";

const stamp = "2026-12-29T08:30:00Z";
const expiry = "2027-01-29T08:30:00Z";
const cash = { source: "CashReceived", classification: "Cash", expiresAtUtc: null };
const promo = { source: "PromotionalCredit", classification: "Promotional", expiresAtUtc: expiry };
const entry = (id = 701, overrides: Record<string, unknown> = {}) => ({
  id, amount: 123456, direction: "Credit", currency: "IRR", createdAtUtc: stamp,
  credit: cash, context: { type: "Credit", status: "Unavailable" }, ...overrides,
});
const paged = (items: ReturnType<typeof entry>[], number = 1, totalPages = 1) => ({
  items, page: number, pageSize: 20, totalPages, totalCount: items.length,
});
let items: ReturnType<typeof entry>[];
const ledger = () => screen.getByRole("region", { name: "تراکنش‌های کیف پول" });
async function show() { render(<Page />); return within(ledger()).findByRole("table"); }
const rowWith = (title: string) => within(within(ledger()).getByText(title).closest("tr")!);

beforeEach(() => {
  auth.user = { userId: 1 }; items = [entry()]; api.mockReset();
  api.mockImplementation(async (path: string) => {
    if (path === "/account/wallet?currency=IRR") return {
      currency: "IRR", balance: 0, withdrawableBalance: 0, nonWithdrawableBalance: 0,
      heldBalance: 0, reservedBalance: 0, totalUnexpiredBalance: 0, expiredHeldBalance: 0, expiredReservedBalance: 0,
    };
    if (path.startsWith("/account/wallet/transactions?")) return paged(items);
    if (path.startsWith("/account/wallet/withdrawals?")) return paged([]);
    throw new Error(`Unexpected request: ${path}`);
  });
});

describe("Guest wallet transaction context presentation", () => {
  it.each([
    ["Credit", "Credit", "افزایش موجودی"], ["Debit", "Debit", "کاهش موجودی"],
    ["Withdrawal", "Debit", "برداشت از کیف پول"], ["WelcomeGift", "Credit", "هدیه خوشامدگویی"],
    ["Cashback", "Credit", "اعتبار بازگشت وجه (کش‌بک)"], ["WalletRestoration", "Credit", "بازپرداخت به کیف پول"],
  ])("localizes linked %s while signing by ledger direction", async (type, direction, title) => {
    items = [entry(701, { direction, context: { type, status: "Linked" } })];
    await show();
    const row = rowWith(title);
    const amount = row.getByText(`${direction === "Credit" ? "+" : "−"}۱۲۳٬۴۵۶`);
    expect(amount.getAttribute("dir")).toBe("ltr");
    expect(row.getByText(direction === "Credit" ? "افزایش:" : "کاهش:")).not.toBeNull();
    expect(row.getByText("اعتبار نقدی")).not.toBeNull();
    expect(row.getByText("بدون تاریخ انقضا")).not.toBeNull();
    expect(row.getByText(formatDateTime(stamp)).getAttribute("dateTime")).toBe(stamp);
    expect(row.queryByText(/جزئیات عملیات در دسترس نیست/)).toBeNull();
  });

  it("shows a cashback's verified reservation and original credit expiry", async () => {
    items = [entry(701, { credit: promo, context: { type: "Cashback", status: "Linked", reservationNumber: "R-20261229" } })];
    await show();
    const row = rowWith("اعتبار بازگشت وجه (کش‌بک)");
    expect(row.getByText("اعتبار تبلیغاتی")).not.toBeNull();
    expect(row.getByText("شماره رزرو:", { exact: false })).not.toBeNull();
    expect(row.getByText("R-20261229").getAttribute("dir")).toBe("auto");
    expect(row.getByText(formatDate(expiry)).getAttribute("dateTime")).toBe(expiry);
    expect(row.getByText("انقضای اعتبار:", { exact: false })).not.toBeNull();
    expect(row.queryByText(/مرجع برداشت/)).toBeNull();
  });

  it("shows the supplied withdrawal reference, never synthesizing one from its ID", async () => {
    items = [entry(701, { direction: "Debit", context: { type: "Withdrawal", status: "Linked", withdrawalReference: "PAY-440", withdrawalRequestId: 313 } })];
    await show();
    expect(rowWith("برداشت از کیف پول").getByText("PAY-440")).not.toBeNull();
    expect(within(ledger()).queryByText(/313|۳۱۳/)).toBeNull();
  });

  it("does not invent a missing withdrawal reference or a reservation for welcome gifts", async () => {
    items = [entry(701, { direction: "Debit", context: { type: "Withdrawal", status: "Linked", withdrawalReference: null, withdrawalRequestId: 313 } }),
      entry(702, { credit: promo, context: { type: "WelcomeGift", status: "Linked", reservationNumber: null } })];
    await show();
    expect(rowWith("برداشت از کیف پول").queryByText(/مرجع برداشت|313|۳۱۳/)).toBeNull();
    expect(rowWith("هدیه خوشامدگویی").queryByText(/شماره رزرو/)).toBeNull();
  });

  it("shows a restoration without reclassifying the original promotional source as cash", async () => {
    items = [entry(701, { credit: promo, context: { type: "WalletRestoration", status: "Linked", reservationNumber: "R-RESTORED" } })];
    await show();
    const row = rowWith("بازپرداخت به کیف پول");
    expect(row.getByText("R-RESTORED")).not.toBeNull();
    expect(row.getByText("اعتبار تبلیغاتی")).not.toBeNull();
    expect(row.queryByText("اعتبار نقدی")).toBeNull();
  });

  it.each([
    ["Unavailable", "جزئیات عملیات در دسترس نیست."], ["Ambiguous", "اطلاعات مرتبط با این تراکنش قطعی نیست."],
    ["Inconsistent", "اطلاعات مرتبط با این تراکنش ناسازگار است."], ["FutureStatus", "جزئیات عملیات در دسترس نیست."],
  ])("uses neutral descriptions and hides references for %s context", async (status, message) => {
    items = [entry(701, { context: { type: "Cashback", status, reservationNumber: "DO-NOT-DISPLAY", withdrawalReference: "PRIVATE-REF" } })];
    await show();
    const row = rowWith("افزایش موجودی");
    expect(row.getByText(message)).not.toBeNull();
    expect(row.queryByText(/کش‌بک|DO-NOT-DISPLAY|PRIVATE-REF/)).toBeNull();
    expect(row.getByText("+۱۲۳٬۴۵۶")).not.toBeNull();
  });

  it.each([null, undefined])("keeps legacy consumed debits neutral when context is %s", async context => {
    items = [entry(701, { direction: "Debit", credit: null, context })];
    await show();
    const row = rowWith("کاهش موجودی");
    expect(row.getByText("نوع اعتبار نامشخص")).not.toBeNull();
    expect(row.getByText("انقضای اعتبار نامشخص")).not.toBeNull();
    expect(row.queryByText(/پرداخت رزرو|بازپرداخت|هدیه|کش‌بک|بدون تاریخ انقضا/)).toBeNull();
  });

  it.each([["UnknownOperation", "جزئیات عملیات در دسترس نیست."], ["Cashback", "اطلاعات مرتبط با این تراکنش ناسازگار است."]])
    ("does not trust unknown or direction-incompatible linked %s", async (type, message) => {
    items = [entry(701, { direction: "Debit", context: { type, status: "Linked", reservationNumber: "HIDE-ME" } })];
    await show();
    const row = rowWith("کاهش موجودی");
    expect(row.getByText(message)).not.toBeNull();
    expect(row.queryByText(/HIDE-ME|کش‌بک/)).toBeNull();
  });

  it.each([undefined, "not-a-date"])("does not present missing/invalid expiry %s as no expiry", async expiresAtUtc => {
    items = [entry(701, { credit: { ...promo, classification: "Unavailable", expiresAtUtc } })];
    await show();
    const row = rowWith("افزایش موجودی");
    expect(row.getByText("نوع اعتبار نامشخص")).not.toBeNull();
    expect(row.getByText("انقضای اعتبار نامشخص")).not.toBeNull();
    expect(row.queryByText(/not-a-date|بدون تاریخ انقضا/)).toBeNull();
  });

  it("retains metadata and deduplication across existing load-more pagination", async () => {
    const base = api.getMockImplementation()!;
    const first = entry();
    const second = entry(702, { context: { type: "Cashback", status: "Linked", reservationNumber: "PAGE-TWO" } });
    api.mockImplementation((path: string) => path.startsWith("/account/wallet/transactions?")
      ? Promise.resolve(paged(path.includes("page=2") ? [first, second] : [first], path.includes("page=2") ? 2 : 1, 2)) : base(path));
    await show();
    fireEvent.click(await within(ledger()).findByRole("button", { name: "نمایش بیشتر" }));
    await within(ledger()).findByText("PAGE-TWO");
    expect(within(ledger()).getAllByRole("row")).toHaveLength(3);
    expect(within(ledger()).queryByRole("button", { name: "نمایش بیشتر" })).toBeNull();
    expect(api.mock.calls.filter(([path]) => path.startsWith("/account/wallet/transactions?"))).toHaveLength(2);
  });

  it("ignores a previous account's delayed reservation and withdrawal context", async () => {
    let finish!: (value: ReturnType<typeof paged>) => void;
    const late = new Promise<ReturnType<typeof paged>>(done => { finish = done; });
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string) => path.startsWith("/account/wallet/transactions?") && auth.user.userId === 1 ? late : base(path));
    const view = render(<Page />);
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await within(ledger()).findByRole("table");
    await act(async () => { finish(paged([
      entry(703, { context: { type: "Cashback", status: "Linked", reservationNumber: "PREVIOUS-RESERVATION" } }),
      entry(704, { direction: "Debit", context: { type: "Withdrawal", status: "Linked", withdrawalReference: "PREVIOUS-WITHDRAWAL" } }),
    ])); });
    expect(within(ledger()).queryByText(/PREVIOUS-/)).toBeNull();
    expect(within(ledger()).getAllByRole("row")).toHaveLength(2);
  });

  it("uses local semantic styles and wrapping without adding icons or changing the table layout", async () => {
    await show();
    const css = readFileSync(resolve("app/account/wallet/page.module.css"), "utf8");
    expect(css).toMatch(/\.transactionMeta\s*\{[^}]*color:\s*var\(--muted-foreground\)[^}]*overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.transactionIssue\s*\{[^}]*color:\s*var\(--destructive\)/);
    expect(within(ledger()).getAllByRole("columnheader")).toHaveLength(3);
    expect(ledger().querySelectorAll("svg, img")).toHaveLength(0);
    expect(screen.getByRole("main").getAttribute("dir")).toBe("rtl");
  });
});
