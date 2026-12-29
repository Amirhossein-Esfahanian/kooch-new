import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { api, auth } = vi.hoisted(() => ({
  api: vi.fn(), auth: { authenticated: true, loading: false, workspaces: ["account"], user: { userId: 1 } },
}));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({ ...auth }), resolveSessionDestination: () => "/account",
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import Page from "@/app/account/wallet/page";
import { formatCurrency } from "@/lib/currency";

const path = "/account/wallet?currency=IRR";
const full = {
  currency: "IRR", balance: 7000, withdrawableBalance: 5000, nonWithdrawableBalance: 2000,
  heldBalance: 1200, reservedBalance: 1800, totalUnexpiredBalance: 10000,
  expiredHeldBalance: 0, expiredReservedBalance: 0,
};
let response: Record<string, unknown>;
const labels = {
  balance: "موجودی قابل استفاده", withdrawableBalance: "وجه نقد قابل برداشت",
  nonWithdrawableBalance: "اعتبار تبلیغاتی قابل استفاده", heldBalance: "اعتبار مسدود برای پرداخت رزرو",
  reservedBalance: "اعتبار رزروشده برای درخواست برداشت", totalUnexpiredBalance: "کل اعتبار باقی‌ماندهٔ منقضی‌نشده",
};
const amountArea = (key: keyof typeof labels) => within(screen.getByRole("heading", { name: labels[key] }).parentElement!);
const reads = () => api.mock.calls.filter(([url]) => url === path);
const noWrites = () => expect(api.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);

beforeEach(() => {
  response = { ...full }; auth.user = { userId: 1 }; api.mockReset();
  api.mockImplementation(async (url: string) => {
    if (url === path) return response;
    if (url.startsWith("/account/wallet/transactions?") || url.startsWith("/account/wallet/withdrawals?"))
      return { items: [], totalCount: 0, page: 1, pageSize: 20, totalPages: 0 };
    throw new Error(`Unexpected request: ${url}`);
  });
});

describe("Guest wallet authoritative balance breakdown", () => {
  it("displays all six server amounts without adding reserved credit to availability", async () => {
    render(<Page />); await screen.findByRole("region", { name: "خلاصه کیف پول" });
    for (const key of Object.keys(labels) as (keyof typeof labels)[])
      expect(amountArea(key).getByText(new RegExp(formatCurrency(full[key], { showCurrency: false })))).not.toBeNull();
    expect(screen.getByText(/موقتاً قابل استفاده نیست و لزوماً خرج نشده/)).not.toBeNull();
    expect(screen.getByText(/آن را با مبالغ بالا جمع نکنید/)).not.toBeNull();
    expect(screen.queryByText(/جزئیات کامل موجودی از سرویس دریافت نشده/)).toBeNull();
    expect(amountArea("balance").queryByText(/۱۰٬۰۰۰/)).toBeNull();
    expect(screen.getByRole("main").getAttribute("dir")).toBe("rtl");
    expect(reads()).toHaveLength(1); noWrites();
  });

  it("distinguishes known zero amounts from unavailable data", async () => {
    response = Object.fromEntries(Object.keys(full).map(key => [key, key === "currency" ? "IRR" : 0]));
    render(<Page />); await screen.findByRole("region", { name: "خلاصه کیف پول" });
    for (const key of Object.keys(labels) as (keyof typeof labels)[])
      expect(amountArea(key).getByText(/۰/)).not.toBeNull();
    expect(screen.queryByText("نامشخص")).toBeNull();
    expect(screen.queryByRole("button", { name: "درخواست برداشت" })).toBeNull();
    expect(screen.queryByText(/جزئیات کامل موجودی از سرویس دریافت نشده/)).toBeNull();
  });

  it("shows expired-lot reservations as subsets, retaining the server's unexpired total", async () => {
    response = { ...full, balance: 40000, withdrawableBalance: 40000, nonWithdrawableBalance: 0,
      heldBalance: 50000, reservedBalance: 50000, totalUnexpiredBalance: 100000,
      expiredHeldBalance: 30000, expiredReservedBalance: 10000 };
    render(<Page />); await screen.findByRole("region", { name: "خلاصه کیف پول" });
    expect(amountArea("balance").getByText(/۴۰٬۰۰۰/)).not.toBeNull();
    expect(amountArea("heldBalance").getByText(/۵۰٬۰۰۰/)).not.toBeNull();
    expect(amountArea("heldBalance").getByText(/از این مبلغ، ۳۰٬۰۰۰/)).not.toBeNull();
    expect(amountArea("reservedBalance").getByText(/از این مبلغ، ۱۰٬۰۰۰/)).not.toBeNull();
    expect(amountArea("totalUnexpiredBalance").getByText(/۱۰۰٬۰۰۰/)).not.toBeNull();
    expect(screen.queryByText(/۱۴۰٬۰۰۰/)).toBeNull();
    expect(screen.getByText(/با رفع مسدودی دوباره قابل استفاده نمی‌شود/)).not.toBeNull();
  });

  it.each(["balance", "withdrawableBalance", "nonWithdrawableBalance", "heldBalance", "reservedBalance",
    "totalUnexpiredBalance", "expiredHeldBalance", "expiredReservedBalance"] as const)
    ("does not replace missing %s with zero or a calculated value", async key => {
      response = { ...full, [key]: undefined };
      render(<Page />); await screen.findByRole("region", { name: "خلاصه کیف پول" });
      if (key === "expiredHeldBalance" || key === "expiredReservedBalance") {
        const area = amountArea(key === "expiredHeldBalance" ? "heldBalance" : "reservedBalance");
        expect(area.getByText("سهم اعتبار منقضی‌شده: نامشخص")).not.toBeNull();
      } else {
        expect(amountArea(key).getByText("نامشخص")).not.toBeNull();
        expect(amountArea(key).queryByText("۰", { exact: false })).toBeNull();
      }
      expect(screen.getByText(/مقادیر نامشخص، صفر محسوب نمی‌شوند/)).not.toBeNull();
      if (key !== "balance") expect(amountArea("balance").getByText(/۷٬۰۰۰/)).not.toBeNull();
      noWrites();
    });

  it.each([null, Number.NaN, "0"])("does not format an invalid total (%s) as money", async value => {
    response = { ...full, totalUnexpiredBalance: value };
    render(<Page />); await screen.findByRole("region", { name: "خلاصه کیف پول" });
    expect(amountArea("totalUnexpiredBalance").getByText("نامشخص")).not.toBeNull();
    expect(screen.getByText(/مقادیر نامشخص، صفر محسوب نمی‌شوند/)).not.toBeNull();
  });

  it("refreshes incomplete details explicitly without retaining old amounts or writing", async () => {
    response = { ...full, expiredHeldBalance: undefined };
    render(<Page />);
    const retry = await screen.findByRole("button", { name: "دریافت دوباره جزئیات موجودی" });
    expect(amountArea("totalUnexpiredBalance").getByText(/۱۰٬۰۰۰/)).not.toBeNull();
    response = { currency: "IRR", balance: 7000, withdrawableBalance: 5000, nonWithdrawableBalance: 2000 };
    fireEvent.click(retry);
    await waitFor(() => expect(amountArea("totalUnexpiredBalance").getByText("نامشخص")).not.toBeNull());
    expect(amountArea("heldBalance").getByText("نامشخص")).not.toBeNull();
    expect(amountArea("reservedBalance").getByText("نامشخص")).not.toBeNull();
    expect(reads()).toHaveLength(2); noWrites();
  });

  it("does not reveal a previous account's late breakdown in the next session", async () => {
    let resolve!: (value: typeof full) => void;
    const late = new Promise<typeof full>(done => { resolve = done; });
    const base = api.getMockImplementation()!;
    api.mockImplementation((url: string) => url === path && auth.user.userId === 1 ? late : base(url));
    const view = render(<Page />);
    response = { ...full, heldBalance: 34000, reservedBalance: 56000, totalUnexpiredBalance: 97000 };
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await screen.findByRole("region", { name: "خلاصه کیف پول" });
    expect(amountArea("totalUnexpiredBalance").getByText(/۹۷٬۰۰۰/)).not.toBeNull();
    await act(async () => { resolve(full); });
    expect(amountArea("heldBalance").getByText(/۳۴٬۰۰۰/)).not.toBeNull();
    expect(amountArea("reservedBalance").getByText(/۵۶٬۰۰۰/)).not.toBeNull();
    expect(amountArea("totalUnexpiredBalance").queryByText(/۱۰٬۰۰۰/)).toBeNull();
    expect(reads()).toHaveLength(2); noWrites();
  });
});
