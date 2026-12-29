import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const api = vi.hoisted(() => vi.fn());
const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  resolveSessionDestination: () => "/",
  useAuthSession: () => ({ authenticated: true, loading: false, workspaces: ["account"], user: { userId: 1 } }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import Page from "@/app/account/wallet/page";
import AccountPage from "@/app/account/page";

const balance = { currency: "IRR", balance: 7000000, withdrawableBalance: 5000000, nonWithdrawableBalance: 2000000 };
const request = { id: 27, currency: "IRR", amount: 1000000, status: "Pending", requestedAtUtc: "2026-10-03T10:00:00Z" };
const credit = { id: 901, amount: 150000, direction: "Credit", currency: "IRR", createdAtUtc: "2026-10-03T08:00:00Z" };
const debit = { id: 902, amount: 25000, direction: "Debit", currency: "IRR", createdAtUtc: "2026-10-03T09:00:00Z" };
const paged = (items: unknown[]) => ({ items, totalCount: items.length, page: 1, pageSize: 10, totalPages: 1 });
let currentBalance = { ...balance };
let history = [request];
let transactionItems = [credit, debit];
const postCalls = () => api.mock.calls.filter(([, init]) => init?.method === "POST");

beforeEach(() => {
  api.mockReset();
  navigation.replace.mockReset();
  currentBalance = { ...balance };
  history = [request];
  transactionItems = [credit, debit];
  api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") return request;
    if (path === "/account/wallet?currency=IRR") return currentBalance;
    if (path.startsWith("/account/wallet/transactions?")) return { ...paged(transactionItems), pageSize: 20 };
    if (path.startsWith("/account/wallet/withdrawals?")) return paged(history);
    throw new Error(`Unexpected API: ${path}`);
  });
});

async function openDialog() {
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "درخواست برداشت" }));
  return await screen.findByRole("dialog", { name: "درخواست برداشت" });
}

describe("Guest account wallet", () => {
  it("loads the first ledger page for the balance currency and keeps withdrawal requests separate", async () => {
    render(<Page />);
    const ledger = await screen.findByRole("region", { name: "تراکنش‌های کیف پول" });
    await within(ledger).findByText("افزایش موجودی");
    expect(api).toHaveBeenCalledWith("/account/wallet/transactions?currency=IRR&page=1&pageSize=20");
    expect(within(ledger).getByText("کاهش موجودی")).not.toBeNull();
    expect(within(ledger).getByText(/۱۵۰٬۰۰۰/)).not.toBeNull();
    expect(within(ledger).getByText(/۲۵٬۰۰۰/)).not.toBeNull();
    expect(within(ledger).getAllByText("تومان")).toHaveLength(2);
    expect(within(ledger).queryByText("در انتظار بررسی")).toBeNull();
    expect(within(ledger).queryByText(/901|902|cashback|برداشت/)).toBeNull();
    expect(await screen.findByText("در انتظار بررسی")).not.toBeNull();
  });

  it("keeps local loading and empty ledger states independent of balance and withdrawal history", async () => {
    let release: ((result: ReturnType<typeof paged>) => void) | undefined;
    const pending = new Promise<ReturnType<typeof paged>>(resolve => { release = resolve; });
    api.mockImplementation(async (path: string) => {
      if (path === "/account/wallet?currency=IRR") return currentBalance;
      if (path.startsWith("/account/wallet/transactions?")) return pending;
      return paged(history);
    });
    render(<Page />);
    const ledger = await screen.findByRole("region", { name: "تراکنش‌های کیف پول" });
    expect(await within(ledger).findByText("در حال بارگذاری تراکنش‌ها...")).not.toBeNull();
    expect(await screen.findByText("در انتظار بررسی")).not.toBeNull();
    release?.({ ...paged([]), pageSize: 20 });
    expect(await within(ledger).findByText("هنوز تراکنشی در کیف پول شما ثبت نشده است.")).not.toBeNull();
  });

  it("shows a local ledger error and retries without hiding balance or withdrawals", async () => {
    let attempts = 0;
    api.mockImplementation(async (path: string) => {
      if (path === "/account/wallet?currency=IRR") return currentBalance;
      if (path.startsWith("/account/wallet/transactions?")) {
        attempts += 1;
        if (attempts === 1) throw new Error("دریافت تراکنش‌ها ناموفق بود");
        return { ...paged([credit]), pageSize: 20 };
      }
      return paged(history);
    });
    render(<Page />);
    const ledger = await screen.findByRole("region", { name: "تراکنش‌های کیف پول" });
    expect(await within(ledger).findByText("تراکنش‌ها در دسترس نیستند.")).not.toBeNull();
    expect(screen.getByText("موجودی قابل استفاده")).not.toBeNull();
    expect(await screen.findByText("در انتظار بررسی")).not.toBeNull();
    fireEvent.click(within(ledger).getByRole("button", { name: "تلاش دوباره" }));
    expect(await within(ledger).findByText("افزایش موجودی")).not.toBeNull();
    expect(attempts).toBe(2);
  });

  it("appends separate ledger rows, removes duplicates, and stops at the last page", async () => {
    const anotherDebit = { ...debit, id: 903, amount: 35000 };
    api.mockImplementation(async (path: string) => {
      if (path === "/account/wallet?currency=IRR") return currentBalance;
      if (path.startsWith("/account/wallet/transactions?")) {
        const page = path.includes("page=2") ? 2 : 1;
        return { items: page === 1 ? [credit, debit] : [debit, anotherDebit], totalCount: 3, page, pageSize: 20, totalPages: 2 };
      }
      return paged(history);
    });
    render(<Page />);
    const ledger = await screen.findByRole("region", { name: "تراکنش‌های کیف پول" });
    fireEvent.click(await within(ledger).findByRole("button", { name: "نمایش بیشتر" }));
    await within(ledger).findByText(/۳۵٬۰۰۰/);
    expect(api).toHaveBeenCalledWith("/account/wallet/transactions?currency=IRR&page=2&pageSize=20");
    expect(within(ledger).getAllByText("کاهش موجودی")).toHaveLength(2);
    expect(within(ledger).queryByRole("button", { name: "نمایش بیشتر" })).toBeNull();
  });

  it("preserves loaded rows and retries the same next page after load-more fails", async () => {
    let secondPageAttempts = 0;
    api.mockImplementation(async (path: string) => {
      if (path === "/account/wallet?currency=IRR") return currentBalance;
      if (path.startsWith("/account/wallet/transactions?")) {
        if (path.includes("page=2")) {
          secondPageAttempts += 1;
          if (secondPageAttempts === 1) throw new Error("بارگذاری بیشتر ناموفق بود");
          return { items: [debit], totalCount: 2, page: 2, pageSize: 20, totalPages: 2 };
        }
        return { items: [credit], totalCount: 2, page: 1, pageSize: 20, totalPages: 2 };
      }
      return paged(history);
    });
    render(<Page />);
    const ledger = await screen.findByRole("region", { name: "تراکنش‌های کیف پول" });
    fireEvent.click(await within(ledger).findByRole("button", { name: "نمایش بیشتر" }));
    expect(await within(ledger).findByText("بارگذاری بیشتر ناموفق بود")).not.toBeNull();
    expect(within(ledger).getByText("افزایش موجودی")).not.toBeNull();
    fireEvent.click(within(ledger).getByRole("button", { name: "نمایش بیشتر" }));
    expect(await within(ledger).findByText("کاهش موجودی")).not.toBeNull();
    expect(secondPageAttempts).toBe(2);
  });
  it("links wallet from the existing account landing page", () => {
    render(<AccountPage />);
    expect(screen.getByRole("link", { name: "مشاهده کیف پول" }).getAttribute("href")).toBe("/account/wallet");
  });

  it("shows three authoritative available balances separately and one currency", async () => {
    render(<Page />);
    expect(await screen.findByText("موجودی قابل استفاده")).not.toBeNull();
    expect(screen.getByText("وجه نقد قابل برداشت")).not.toBeNull();
    expect(screen.getByText("اعتبار تبلیغاتی قابل استفاده")).not.toBeNull();
    expect(screen.getByText(/۷٬۰۰۰٬۰۰۰/)).not.toBeNull();
    expect(screen.getByText(/۵٬۰۰۰٬۰۰۰/)).not.toBeNull();
    expect(within(screen.getByText("اعتبار تبلیغاتی قابل استفاده").parentElement as HTMLElement).getByText(/۲٬۰۰۰٬۰۰۰/)).not.toBeNull();
    expect(api).toHaveBeenCalledWith("/account/wallet?currency=IRR");
    expect(within(screen.getByRole("region", { name: "خلاصه کیف پول" })).getAllByText("تومان")).toHaveLength(3);
    expect(screen.queryByText(/IRR|EUR|USD/)).toBeNull();
  });

  it("hides withdrawal action when only nonwithdrawable funds are available", async () => {
    currentBalance = { currency: "IRR", balance: 2000000, withdrawableBalance: 0, nonWithdrawableBalance: 2000000 };
    render(<Page />);
    await screen.findByText("اعتبار تبلیغاتی قابل استفاده");
    expect(screen.queryByRole("button", { name: "درخواست برداشت" })).toBeNull();
  });

  it("validates required, positive, and available amount before POST", async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByText(/موجودی قابل برداشت:/)).not.toBeNull();
    const amount = within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(await within(dialog).findByText("مبلغ درخواست را وارد کنید.")).not.toBeNull();
    fireEvent.change(amount, { target: { value: "-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(await within(dialog).findByText("مبلغ باید بیشتر از صفر باشد.")).not.toBeNull();
    fireEvent.change(amount, { target: { value: "5000001" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(await within(dialog).findByText("مبلغ از موجودی قابل برداشت بیشتر است.")).not.toBeNull();
    expect(postCalls()).toHaveLength(0);
  });

  it("submits only currency and amount, then refetches authoritative balance/history and shows guidance", async () => {
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        currentBalance = { ...balance, balance: 4000000, withdrawableBalance: 2000000 };
        return request;
      }
      return path === "/account/wallet?currency=IRR" ? currentBalance : paged(history);
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "3000000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(postCalls()[0][0]).toBe("/account/wallet/withdrawals");
    expect(JSON.parse(postCalls()[0][1].body)).toEqual({ currency: "IRR", amount: 3000000, idempotencyKey: expect.any(String) });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "درخواست برداشت" })).toBeNull());
    expect(await screen.findByText(/برای تکمیل فرایند و هماهنگی اطلاعات پرداخت/)).not.toBeNull();
    await waitFor(() => expect(api.mock.calls.filter(([path]) => path === "/account/wallet?currency=IRR")).toHaveLength(2));
    await waitFor(() => expect(api.mock.calls.filter(([path]) => path.startsWith("/account/wallet/withdrawals?"))).toHaveLength(2));
    expect(screen.getByText(/۴٬۰۰۰٬۰۰۰/)).not.toBeNull();
    expect(within(screen.getByText("وجه نقد قابل برداشت").parentElement as HTMLElement).getByText(/۲٬۰۰۰٬۰۰۰/)).not.toBeNull();
  });

  it("retries a timeout with the same key even after the reserved balance becomes zero", async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        if (postCalls().length === 1) {
          currentBalance = { ...balance, withdrawableBalance: 0 };
          throw new Error("پاسخ دریافت نشد");
        }
        return { ...request, status: "Paid" };
      }
      return base(path, init);
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "5000000" } });
    const submit = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    fireEvent.click(submit);
    await within(dialog).findByText("پاسخ دریافت نشد");
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(postCalls()[1][1].body).toBe(postCalls()[0][1].body);
    expect(JSON.parse(postCalls()[0][1].body).idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "درخواست برداشت" })).toBeNull());
  });

  it("uses a fresh key for a new intentional withdrawal after success", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "1000000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "درخواست برداشت" })).toBeNull());
    const open = screen.getByRole("button", { name: "درخواست برداشت" }) as HTMLButtonElement;
    await waitFor(() => expect(open.disabled).toBe(false));
    fireEvent.click(open);
    const next = await screen.findByRole("dialog", { name: "درخواست برداشت" });
    fireEvent.change(within(next).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "1000000" } });
    fireEvent.click(within(next).getByRole("button", { name: "ثبت درخواست" }));
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(JSON.parse(postCalls()[1][1].body).idempotencyKey).not.toBe(JSON.parse(postCalls()[0][1].body).idempotencyKey);
  });

  it("prevents duplicate submission while POST is in flight", async () => {
    let release: (() => void) | undefined;
    const pending = new Promise<void>(resolve => { release = resolve; });
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") { await pending; return request; }
      return path === "/account/wallet?currency=IRR" ? currentBalance : paged(history);
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "1000000" } });
    const submit = within(dialog).getByRole("button", { name: "ثبت درخواست" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(postCalls()).toHaveLength(1));
    release?.();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "درخواست برداشت" })).toBeNull());
  });

  it("renders all exact backend statuses without exposing internal IDs", async () => {
    history = (["Pending", "Approved", "Paid", "Rejected", "Cancelled"] as const).map((status, index) =>
      ({ ...request, id: index + 1, status }));
    render(<Page />);
    expect(await screen.findByText("در انتظار بررسی")).not.toBeNull();
    expect(screen.getByText("تأییدشده؛ در انتظار پرداخت")).not.toBeNull();
    expect(screen.getByText("پرداخت‌شده")).not.toBeNull();
    expect(screen.getByText("ردشده")).not.toBeNull();
    expect(screen.getByText("لغوشده")).not.toBeNull();
    expect(screen.queryByText(/WalletAccountId|WalletLotId|WalletEntryId|UserId/)).toBeNull();
    expect(screen.queryByRole("button", { name: /لغو درخواست/ })).toBeNull();
  });

  it("shows a safe empty history state", async () => {
    history = [];
    render(<Page />);
    expect(await screen.findByText("هنوز درخواست برداشتی ثبت نکرده‌اید.")).not.toBeNull();
    expect(within(screen.getByRole("region", { name: "تاریخچه درخواست‌های برداشت" })).queryByRole("table")).toBeNull();
  });

  it("does not mislabel an unavailable history as empty", async () => {
    api.mockImplementation(async (path: string) => {
      if (path === "/account/wallet?currency=IRR") return currentBalance;
      throw new Error("دریافت تاریخچه ناموفق بود");
    });
    render(<Page />);
    expect(await screen.findByText("تاریخچه در دسترس نیست.")).not.toBeNull();
    expect(screen.queryByText("هنوز درخواست برداشتی ثبت نکرده‌اید.")).toBeNull();
  });

  it("hides stale balance and withdrawal action if an authoritative refetch fails", async () => {
    let reads = 0;
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") return request;
      if (path === "/account/wallet?currency=IRR") {
        reads += 1;
        if (reads > 1) throw new Error("دریافت موجودی ناموفق بود");
        return currentBalance;
      }
      return paged(history);
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "1000000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(await screen.findByText(/دریافت موجودی ناموفق بود/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "درخواست برداشت" })).toBeNull();
    expect(screen.queryByText(/۵٬۰۰۰٬۰۰۰/)).toBeNull();
  });

  it("preserves the form and refetches balance when the backend rejects stale availability", async () => {
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new Error("موجودی کافی نیست");
      return path === "/account/wallet?currency=IRR" ? currentBalance : paged(history);
    });
    const dialog = await openDialog();
    const amount = within(dialog).getByRole<HTMLInputElement>("spinbutton", { name: /مبلغ درخواستی/ });
    fireEvent.change(amount, { target: { value: "1000000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(await within(dialog).findByRole("alert")).not.toBeNull();
    expect(amount.value).toBe("1000000");
    expect(within(dialog).getByText("موجودی کافی نیست")).not.toBeNull();
    await waitFor(() => expect(api.mock.calls.filter(([path]) => path === "/account/wallet?currency=IRR")).toHaveLength(2));
  });

  it("groups all three zero balances in one card with no withdrawal action or empty tables", async () => {
    currentBalance = { currency: "IRR", balance: 0, withdrawableBalance: 0, nonWithdrawableBalance: 0 };
    history = []; transactionItems = [];
    render(<Page />);
    const summary = await screen.findByRole("region", { name: "خلاصه کیف پول" });
    expect(within(summary).getAllByText("۰", { exact: false })).toHaveLength(3);
    expect(summary.querySelectorAll("section")).toHaveLength(0);
    expect(within(summary).getByText("موجودی قابل استفاده")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "درخواست برداشت" })).toBeNull();
    await screen.findByText("هنوز تراکنشی در کیف پول شما ثبت نشده است.");
    await screen.findByText("هنوز درخواست برداشتی ثبت نکرده‌اید.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("heading", { name: "کیف پول من", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "بازگشت به حساب کاربری" })).toBeNull();
    expect(screen.getByRole("main").getAttribute("dir")).toBe("rtl");
  });

  it("uses the single configured display title without converting amounts or changing financial request codes", async () => {
    currentBalance = { currency: "EUR", balance: 25, withdrawableBalance: 20, nonWithdrawableBalance: 5 };
    history = [{ ...request, currency: "EUR", amount: 10 }];
    transactionItems = [{ ...credit, currency: "USD", amount: 15 }];
    render(<Page />);
    const summary = await screen.findByRole("region", { name: "خلاصه کیف پول" });
    expect(within(summary).getAllByText("تومان")).toHaveLength(3);
    expect(within(summary).getByText("۲۵", { exact: false })).toBeTruthy();
    const ledger = screen.getByRole("region", { name: "تراکنش‌های کیف پول" });
    expect(await within(ledger).findByText("تومان")).toBeTruthy();
    expect(screen.queryByText("ریال")).toBeNull();
    expect(screen.queryByText(/IRR|EUR|USD/)).toBeNull();
    expect(api).toHaveBeenCalledWith("/account/wallet?currency=IRR");
    expect(api).toHaveBeenCalledWith("/account/wallet/transactions?currency=EUR&page=1&pageSize=20");
  });

  it("uses content-shaped skeletons during actual balance/history loading without fake values or tables", () => {
    api.mockReturnValue(new Promise(() => {}));
    render(<Page />);
    expect(screen.getAllByRole("status")).toHaveLength(3);
    screen.getAllByRole("status").forEach(status => {
      expect(status.getAttribute("aria-busy")).toBe("true");
      expect(status.querySelectorAll("a, button, header, aside, nav")).toHaveLength(0);
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("۰", { exact: true })).toBeNull();
  });

  it("does not show a permanent transaction skeleton or fabricated empty history when the balance currency is unavailable", async () => {
    const original = api.getMockImplementation()!;
    let reads = 0;
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/account/wallet?currency=IRR" && reads++ === 0) throw new Error("دریافت موجودی ناموفق بود");
      return original(path, init);
    });
    render(<Page />);
    const ledger = screen.getByRole("region", { name: "تراکنش‌های کیف پول" });
    await within(ledger).findByText("برای نمایش تراکنش‌ها، دریافت موجودی را دوباره امتحان کنید.");
    expect(within(ledger).queryByRole("status")).toBeNull();
    expect(within(ledger).queryByText("هنوز تراکنشی در کیف پول شما ثبت نشده است.")).toBeNull();
    expect(api.mock.calls.some(([path]) => path.includes("/transactions?"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
    expect(await within(ledger).findByText("افزایش موجودی")).toBeTruthy();
  });

  it("preserves populated tables and server-side withdrawal pagination", async () => {
    const original = api.getMockImplementation()!;
    api.mockImplementation(async (path: string, init?: RequestInit) => path.startsWith("/account/wallet/withdrawals?")
      ? { ...paged(history), page: path.includes("page=2") ? 2 : 1, totalPages: 2, totalCount: 11 }
      : original(path, init));
    render(<Page />);
    const withdrawals = screen.getByRole("region", { name: "تاریخچه درخواست‌های برداشت" });
    await within(withdrawals).findByRole("table");
    expect(await within(screen.getByRole("region", { name: "تراکنش‌های کیف پول" })).findByRole("table")).toBeTruthy();
    const pagination = within(withdrawals).getByRole("navigation");
    fireEvent.click(within(pagination).getByRole("button", { name: "بعدی" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/account/wallet/withdrawals?page=2&pageSize=10"));
    await within(withdrawals).findByRole("table");
    expect((within(pagination).getByRole("button", { name: "بعدی" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(withdrawals).getByText("تومان")).toBeTruthy();
  });

  it("uses scoped theme tokens and responsive balance/skeleton layouts without new motion or icons", () => {
    const css = readFileSync(resolve("app/account/wallet/page.module.css"), "utf8");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(css).toContain("var(--primary) 7%, var(--card)");
    expect(css).toContain("overflow-wrap: anywhere"); expect(css).toContain(":focus-visible");
    expect(css).not.toMatch(/#[\da-f]{3,8}\b|100vw|:global|animation:|box-shadow:/i);
    const skeletonCss = readFileSync(resolve("components/account/AccountSkeleton.module.css"), "utf8");
    expect(skeletonCss).toContain("prefers-reduced-motion: reduce");
    expect(skeletonCss).toContain("animation: none");
  });
});
