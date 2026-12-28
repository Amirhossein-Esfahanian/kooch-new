import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { api, navigation, notifications, auth } = vi.hoisted(() => ({
  api: vi.fn(), navigation: { replace: vi.fn() }, notifications: { success: vi.fn(), error: vi.fn() },
  auth: { authenticated: true, loading: false, workspaces: ["account"], user: { userId: 1 } as { userId: number } | null },
}));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({ ...auth }), resolveSessionDestination: () => "/owner",
}));
vi.mock("sonner", () => ({ toast: notifications }));
import Page from "@/app/account/wallet/page";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const wallet = (userId: number) => ({ currency: "IRR", balance: userId === 1 ? 111000 : 222000,
  withdrawableBalance: userId === 1 ? 111000 : 222000, nonWithdrawableBalance: 0 });
const withdrawal = (userId: number) => ({ id: userId, currency: "IRR", amount: userId === 1 ? 333000 : 444000,
  status: "Pending", requestedAtUtc: "2026-12-28T08:00:00Z" });
const transaction = (userId: number) => ({ id: userId, currency: "IRR", amount: userId === 1 ? 555000 : 666000,
  direction: "Credit", createdAtUtc: "2026-12-28T08:00:00Z" });
const page = <T,>(items: T[], totalPages = 1, number = 1) => ({ items, page: number, pageSize: 20,
  totalPages, totalCount: items.length });
const balancePath = "/account/wallet?currency=IRR";
const posts = () => api.mock.calls.filter(([, init]) => init?.method === "POST");
const balanceReads = () => api.mock.calls.filter(([path]) => path === balancePath).length;

beforeEach(() => {
  auth.user = { userId: 1 }; auth.authenticated = true; auth.loading = false; auth.workspaces = ["account"];
  api.mockReset(); notifications.success.mockReset(); notifications.error.mockReset(); navigation.replace.mockReset();
  api.mockImplementation(async (path: string, init?: RequestInit) => {
    const userId = auth.user!.userId;
    if (init?.method === "POST") return withdrawal(userId);
    if (path === balancePath) return wallet(userId);
    if (path.startsWith("/account/wallet/transactions?")) return page([transaction(userId)]);
    if (path.startsWith("/account/wallet/withdrawals?")) return page([withdrawal(userId)]);
    throw new Error(`Unexpected API: ${path}`);
  });
});

async function openWithdrawal() {
  fireEvent.click(await screen.findByRole("button", { name: "درخواست برداشت" }));
  return screen.findByRole("dialog", { name: "درخواست برداشت" });
}
async function submit(dialog: HTMLElement, amount = "10000") {
  fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: amount } });
  fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
  await waitFor(() => expect(posts().length).toBeGreaterThan(0));
}

describe("wallet authenticated account isolation", () => {
  it("clears loaded balances, transactions, withdrawals and the draft on a direct identity change", async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) => auth.user?.userId === 2 ? new Promise(() => {}) : base(path, init));
    const view = render(<Page />);
    await screen.findByText(/۵۵۵٬۰۰۰/); await screen.findByText(/۳۳۳٬۰۰۰/);
    const dialog = await openWithdrawal();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "10000" } });
    auth.user = { userId: 2 }; view.rerender(<Page />);
    expect(screen.queryAllByText(/۱۱۱٬۰۰۰|۵۵۵٬۰۰۰|۳۳۳٬۰۰۰/)).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(balanceReads()).toBe(2);
    expect(posts()).toHaveLength(0);
  });

  it.each(["success", "error"])("ignores a late previous balance %s after the next account loads", async outcome => {
    const pending = deferred<ReturnType<typeof wallet>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) =>
      path === balancePath && auth.user?.userId === 1 ? pending.promise : base(path, init));
    const view = render(<Page />);
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await act(async () => {
      if (outcome === "success") pending.resolve(wallet(1)); else pending.reject(new Error("خطای حساب قبلی"));
    });
    expect(screen.queryAllByText(/۱۱۱٬۰۰۰|خطای حساب قبلی/)).toHaveLength(0);
    expect(await screen.findAllByText(/۲۲۲٬۰۰۰/)).not.toHaveLength(0);
  });

  it.each(["transactions", "withdrawals"])("ignores late first-page %s from a previous identity", async kind => {
    const pending = deferred<ReturnType<typeof page>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) =>
      path.startsWith(`/account/wallet/${kind}?`) && auth.user?.userId === 1 ? pending.promise : base(path, init));
    const view = render(<Page />);
    await waitFor(() => expect(api.mock.calls.some(([path]) => path.startsWith(`/account/wallet/${kind}?`))).toBe(true));
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await act(async () => { pending.resolve(page([kind === "transactions" ? transaction(1) : withdrawal(1)])); });
    expect(screen.queryByText(kind === "transactions" ? /۵۵۵٬۰۰۰/ : /۳۳۳٬۰۰۰/)).toBeNull();
    expect(await screen.findByText(kind === "transactions" ? /۶۶۶٬۰۰۰/ : /۴۴۴٬۰۰۰/)).not.toBeNull();
  });

  it("cannot append a previous account's late transaction load-more page", async () => {
    const pending = deferred<ReturnType<typeof page>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) => {
      if (auth.user?.userId === 1 && path.startsWith("/account/wallet/transactions?"))
        return path.includes("page=2") ? pending.promise : Promise.resolve(page([transaction(1)], 2));
      return base(path, init);
    });
    const view = render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: "نمایش بیشتر" }));
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await act(async () => { pending.resolve(page([{ ...transaction(1), id: 99, amount: 777000 }], 2, 2)); });
    expect(screen.queryAllByText(/۵۵۵٬۰۰۰|۷۷۷٬۰۰۰/)).toHaveLength(0);
    expect(await screen.findByText(/۶۶۶٬۰۰۰/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "نمایش بیشتر" })).toBeNull();
  });

  it.each(["success", "error"])("ignores previous withdrawal %s without feedback or follow-up reads in another session", async outcome => {
    const pending = deferred<ReturnType<typeof withdrawal>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) => init?.method === "POST" ? pending.promise : base(path, init));
    const view = render(<Page />);
    await submit(await openWithdrawal());
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await act(async () => {});
    const readsBeforeCompletion = balanceReads();
    await act(async () => {
      if (outcome === "success") pending.resolve(withdrawal(1)); else pending.reject(new Error("خطای برداشت حساب قبلی"));
    });
    expect(screen.queryByText(/برای تکمیل فرایند|خطای برداشت حساب قبلی/)).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(balanceReads()).toBe(readsBeforeCompletion);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the next account's pending request locked and its retry key independent of the old request", async () => {
    const old = deferred<ReturnType<typeof withdrawal>>();
    const next = deferred<ReturnType<typeof withdrawal>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST") return posts().length === 1 ? old.promise : posts().length === 2 ? next.promise : Promise.resolve(withdrawal(2));
      return base(path, init);
    });
    const view = render(<Page />);
    await submit(await openWithdrawal());
    const oldKey = JSON.parse(posts()[0][1].body).idempotencyKey;
    auth.user = { userId: 2 }; view.rerender(<Page />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const dialog = await openWithdrawal();
    await submit(dialog);
    await waitFor(() => expect(posts()).toHaveLength(2));
    const nextKey = JSON.parse(posts()[1][1].body).idempotencyKey;
    expect(nextKey).not.toBe(oldKey);
    await act(async () => { old.resolve(withdrawal(1)); });
    expect(screen.getByRole("dialog", { name: "درخواست برداشت" })).toBe(dialog);
    expect((within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(dialog.querySelector("form")!);
    await act(async () => {});
    expect(posts()).toHaveLength(2);
    await act(async () => { next.reject(new Error("مهلت پاسخ تمام شد")); });
    const retry = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    await waitFor(() => expect(retry.disabled).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(posts()).toHaveLength(3));
    expect(JSON.parse(posts()[2][1].body).idempotencyKey).toBe(nextKey);
  });

  it("discards data and old requests on logout even when the same user logs in again", async () => {
    const pending = deferred<ReturnType<typeof wallet>>();
    const base = api.getMockImplementation()!;
    let balanceCalls = 0;
    api.mockImplementation((path: string, init?: RequestInit) =>
      path === balancePath && ++balanceCalls === 1 ? pending.promise : base(path, init));
    const view = render(<Page />);
    auth.authenticated = false; auth.user = null; view.rerender(<Page />);
    expect(navigation.replace).toHaveBeenCalledWith("/login?returnTo=%2Faccount%2Fwallet");
    auth.authenticated = true; auth.user = { userId: 1 }; view.rerender(<Page />);
    await screen.findAllByText(/۱۱۱٬۰۰۰/);
    await act(async () => { pending.resolve({ ...wallet(1), balance: 888000 }); });
    expect(screen.queryByText(/۸۸۸٬۰۰۰/)).toBeNull();
  });

  it("preserves a same-user draft and retry key during equivalent session rerenders", async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST" && posts().length === 1) return Promise.reject(new Error("مهلت پاسخ تمام شد"));
      return base(path, init);
    });
    const view = render(<Page />);
    const dialog = await openWithdrawal(); await submit(dialog);
    await within(dialog).findByText("مهلت پاسخ تمام شد");
    const readsBefore = balanceReads();
    auth.user = { userId: 1 }; view.rerender(<Page />);
    expect(screen.getByRole("dialog", { name: "درخواست برداشت" })).toBe(dialog);
    const retry = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    await waitFor(() => expect(retry.disabled).toBe(false));
    expect(balanceReads()).toBe(readsBefore);
    fireEvent.click(retry);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1][1].body).toBe(posts()[0][1].body);
  });

  it("preserves a same-user retry key during session refresh but suppresses unverified withdrawal feedback", async () => {
    const pending = deferred<ReturnType<typeof withdrawal>>();
    const base = api.getMockImplementation()!;
    api.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "POST" && posts().length === 1 ? pending.promise : base(path, init));
    const view = render(<Page />);
    await submit(await openWithdrawal());
    const key = JSON.parse(posts()[0][1].body).idempotencyKey;
    auth.loading = true; view.rerender(<Page />);
    const readsBeforeCompletion = balanceReads();
    await act(async () => { pending.resolve(withdrawal(1)); });
    expect(notifications.success).not.toHaveBeenCalled();
    expect(balanceReads()).toBe(readsBeforeCompletion);
    auth.loading = false; view.rerender(<Page />);
    const dialog = await screen.findByRole("dialog", { name: "درخواست برداشت" });
    const retry = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    await waitFor(() => expect(retry.disabled).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(JSON.parse(posts()[1][1].body).idempotencyKey).toBe(key);
  });

  it("clears account data when account workspace access is lost", async () => {
    const view = render(<Page />);
    await screen.findByText(/۵۵۵٬۰۰۰/);
    auth.workspaces = ["owner"]; view.rerender(<Page />);
    const reads = balanceReads();
    expect(screen.queryAllByText(/۱۱۱٬۰۰۰|۵۵۵٬۰۰۰/)).toHaveLength(0);
    expect(navigation.replace).toHaveBeenCalledWith("/owner");
    await act(async () => {});
    expect(balanceReads()).toBe(reads);
  });

  it("does not fetch wallet data until an authenticated user identity is available", async () => {
    auth.user = null;
    render(<Page />);
    await act(async () => {});
    expect(api).not.toHaveBeenCalled();
    expect(screen.queryByRole("main")).toBeNull();
  });
});
