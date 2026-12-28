import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { formatCalendarInput } from "@/lib/date-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { api, navigation } = vi.hoisted(() => ({ api: vi.fn(), navigation: { query: "" } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(navigation.query) }));
vi.mock("@/lib/owner-api", () => ({ apiRequest: api }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ user: { userId: 2 } }) }));
vi.mock("@/components/dashboard/DashboardLayouts", () => ({
  AdminLayout: ({ children, requiredPlatformPermission }: { children: ReactNode; requiredPlatformPermission: string }) =>
    <div data-permission={requiredPlatformPermission}>{children}</div>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import Page from "@/app/admin/wallet/withdrawals/page";

type WithdrawalFixture = { id: number; guestName: string; currency: string; amount: number; status: string;
  requestedAtUtc: string; processedAtUtc: string | null; paidAtUtc: string | null;
  payoutMethod: string | null; payoutReferenceNumber: string | null; payoutNote: string | null };
const pending: WithdrawalFixture = { id: 41, guestName: "مهمان نمونه", currency: "IRR", amount: 1250000,
  status: "Pending", requestedAtUtc: "2026-10-03T08:00:00Z", processedAtUtc: null,
  paidAtUtc: null, payoutMethod: null, payoutReferenceNumber: null, payoutNote: null };
const paged = (items: unknown[], page = 1, totalPages = 1) => ({ items, page, pageSize: 20, totalCount: 21, totalPages });
let current = { ...pending };
const mutationCalls = () => api.mock.calls.filter(([, init]) => init?.method === "PUT");

beforeEach(() => {
  navigation.query = "";
  current = { ...pending };
  api.mockReset();
  api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/admin/wallet/withdrawals/users/7") return { id: 7, name: "کاربر نمونه", email: null, phoneNumber: "09120000000" };
    if (path.startsWith("/admin/wallet/withdrawals/users?")) return [{ id: 7, name: "کاربر نمونه", email: null, phoneNumber: "09120000000" }];
    if (path === "/admin/wallet/withdrawals/users/7/balances") return [{ currency: "IRR", withdrawableBalance: 100, balance: 150, nonWithdrawableBalance: 50 }];
    if (path === "/admin/wallet/withdrawals" && init?.method === "POST") {
      current = { ...current, id: 42, guestName: "کاربر نمونه", amount: JSON.parse(String(init.body)).amount };
      return current;
    }
    if (init?.method === "PUT") {
      const action = path.split("/").at(-1);
      current = { ...current, status: action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Paid" };
      if (action === "paid") current = { ...current, paidAtUtc: "2026-10-03T10:00:00Z", payoutMethod: "BankTransfer",
        payoutReferenceNumber: "BANK-42", payoutNote: "ثبت شد" };
      return current;
    }
    if (path === "/admin/wallet/withdrawals/41") return current;
    if (path === "/admin/wallet/withdrawals/42") return current;
    if (path.startsWith("/admin/wallet/withdrawals?")) return paged([current], Number(new URLSearchParams(path.split("?")[1]).get("page")), 2);
    throw new Error(`Unexpected API: ${path}`);
  });
});

async function openDetails() {
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "جزئیات" }));
  return await screen.findByRole("dialog", { name: "جزئیات درخواست برداشت" });
}

describe("Admin wallet withdrawals", () => {
  it("preserves amount and idempotency key on timeout retry after funds have been reserved", async () => {
    navigation.query = "userId=7";
    const base = api.getMockImplementation()!;
    let remaining = 100;
    const posts = () => api.mock.calls.filter(([, init]) => init?.method === "POST");
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/admin/wallet/withdrawals/users/7/balances")
        return [{ currency: "IRR", withdrawableBalance: remaining }];
      if (init?.method === "POST" && posts().length === 1) {
        remaining = 0;
        throw new Error("پاسخ دریافت نشد");
      }
      return base(path, init);
    });
    render(<Page />);
    const dialog = await screen.findByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" });
    const amount = await within(dialog).findByRole("spinbutton", { name: /مبلغ درخواستی/ }) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "100" } });
    const submit = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    fireEvent.click(submit);
    await within(dialog).findByText("پاسخ دریافت نشد");
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(amount.value).toBe("100");
    fireEvent.click(submit);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1][1].body).toBe(posts()[0][1].body);
    expect(JSON.parse(posts()[0][1].body).idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole("dialog", { name: "جزئیات درخواست برداشت" })).not.toBeNull();
  });

  it("blocks concurrent create clicks and uses a fresh key for a changed intentional request", async () => {
    navigation.query = "userId=7";
    const base = api.getMockImplementation()!;
    let reject!: (error: Error) => void;
    const pending = new Promise((_, fail) => { reject = fail; });
    const posts = () => api.mock.calls.filter(([, init]) => init?.method === "POST");
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST" && posts().length === 1) return pending;
      return base(path, init);
    });
    render(<Page />);
    const dialog = await screen.findByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" });
    const amount = await within(dialog).findByRole("spinbutton", { name: /مبلغ درخواستی/ });
    fireEvent.change(amount, { target: { value: "70" } });
    const submit = within(dialog).getByRole("button", { name: "ثبت درخواست" }) as HTMLButtonElement;
    fireEvent.click(submit);
    fireEvent.submit(dialog.querySelector("form")!);
    expect(posts()).toHaveLength(1);
    reject(new Error("پاسخ دریافت نشد"));
    await within(dialog).findByText("پاسخ دریافت نشد");
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.change(amount, { target: { value: "60" } });
    fireEvent.click(submit);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(JSON.parse(posts()[1][1].body).idempotencyKey).not.toBe(JSON.parse(posts()[0][1].body).idempotencyKey);
  });

  it("preserves local initialization and precise time across date edits without bypassing final review", async () => {
    current = { ...pending, status: "Approved" };
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت پرداخت" }));
    const date = within(dialog).getByRole("textbox", { name: /تاریخ واقعی پرداخت/ }) as HTMLInputElement;
    const time = within(dialog).getByLabelText(/زمان واقعی پرداخت/) as HTMLInputElement;
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    expect(date.value).toBe(formatCalendarInput(localDate, "jalali"));
    expect(time.value).toBe(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    fireEvent.change(within(dialog).getByRole("combobox", { name: /روش پرداخت/ }), { target: { value: "BankTransfer" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /شماره\/مرجع پرداخت/ }), { target: { value: "P-123" } });
    fireEvent.change(time, { target: { value: "00:15:12.345" } });
    fireEvent.change(date, { target: { value: formatCalendarInput("2026-01-01", "jalali") } });
    fireEvent.keyDown(date, { key: "Enter" });
    fireEvent.blur(date);
    expect(time.value).toBe("00:15:12.345");
    fireEvent.change(date, { target: { value: "۱۴۰۴/۱۰/" } });
    fireEvent.submit(dialog.querySelector("form")!);
    expect(screen.queryByRole("button", { name: "ثبت نهایی پرداخت" })).toBeNull();
    expect(mutationCalls()).toHaveLength(0);
    fireEvent.keyDown(date, { key: "Escape" });
    fireEvent.submit(dialog.querySelector("form")!);
    expect(mutationCalls()).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "ثبت نهایی پرداخت" }));
    await waitFor(() => expect(mutationCalls()).toHaveLength(1));
    expect(JSON.parse(mutationCalls()[0][1].body).paidAtUtc).toBe(new Date("2026-01-01T00:15:12.345").toISOString());
  });
  it("preselects the authoritative linked User and reuses the existing balance and creation form", async () => {
    navigation.query = "userId=7";
    render(<Page />);
    const dialog = await screen.findByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" });
    expect(await within(dialog).findByText(/کاربر انتخاب‌شده:/)).not.toBeNull();
    expect(within(dialog).getByText("کاربر نمونه")).not.toBeNull();
    expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals/users/7");
    expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals/users/7/balances");
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "70" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    await waitFor(() => expect(api.mock.calls.some(([path, init]) => path === "/admin/wallet/withdrawals" && init?.method === "POST")).toBe(true));
    expect(JSON.parse(api.mock.calls.find(([, init]) => init?.method === "POST")![1].body)).toEqual({
      userId: 7, currency: "IRR", amount: 70, idempotencyKey: expect.any(String),
    });
  });

  it("ignores malformed deep-link IDs instead of selecting a User", async () => {
    navigation.query = "userId=7oops";
    render(<Page />);
    expect(await screen.findByText("مهمان نمونه")).not.toBeNull();
    expect(screen.queryByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" })).toBeNull();
    expect(api).not.toHaveBeenCalledWith("/admin/wallet/withdrawals/users/7");
  });
  it("searches wallet users, shows withdrawable balance, and creates a Pending request", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "ثبت درخواست برای کاربر" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "جستجوی کاربر" }), { target: { value: "کاربر" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: /کاربر نمونه/ }));
    expect(await within(dialog).findByRole("spinbutton", { name: /مبلغ درخواستی/ })).not.toBeNull();
    expect(within(dialog).getByText(/۱۰۰/)).not.toBeNull();
    expect(within(dialog).queryByText(/۱۵۰/)).toBeNull();
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "70" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    await waitFor(() => expect(api.mock.calls.some(([path, init]) => path === "/admin/wallet/withdrawals" && init?.method === "POST")).toBe(true));
    expect(JSON.parse(api.mock.calls.find(([, init]) => init?.method === "POST")![1].body)).toEqual({
      userId: 7, currency: "IRR", amount: 70, idempotencyKey: expect.any(String),
    });
    expect(await screen.findByRole("dialog", { name: "جزئیات درخواست برداشت" })).not.toBeNull();
  });

  it("blocks amounts above withdrawable balance without submitting", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "ثبت درخواست برای کاربر" }));
    const dialog = await screen.findByRole("dialog", { name: "ثبت درخواست برداشت برای کاربر" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "جستجوی کاربر" }), { target: { value: "کاربر" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: /کاربر نمونه/ }));
    await within(dialog).findByRole("spinbutton", { name: /مبلغ درخواستی/ });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: /مبلغ درخواستی/ }), { target: { value: "101" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت درخواست" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("موجودی قابل برداشت");
    expect(api.mock.calls.filter(([path, init]) => path === "/admin/wallet/withdrawals" && init?.method === "POST")).toHaveLength(0);
  });
  it("loads list, uses ManagePayments, and does not expose internal wallet IDs", async () => {
    render(<Page />);
    expect(await screen.findByText("مهمان نمونه")).not.toBeNull();
    expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals?page=1&pageSize=20");
    expect(document.querySelector('[data-permission="ManagePayments"]')).not.toBeNull();
    expect(screen.queryByText(/WalletAccountId|WalletLotId|WalletEntryId|UserId/)).toBeNull();
    expect(screen.getByText("تومان")).not.toBeNull();
  });

  it("filters on the server, resets page, and paginates", async () => {
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: "بعدی" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals?page=2&pageSize=20"));
    fireEvent.change(screen.getByRole("combobox", { name: "وضعیت" }), { target: { value: "Approved" } });
    await waitFor(() => expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals?page=1&pageSize=20&status=Approved"));
  });

  it("opens authoritative detail and confirms approval without presenting payout as completed", async () => {
    const dialog = await openDetails();
    expect(api).toHaveBeenCalledWith("/admin/wallet/withdrawals/41");
    expect(within(dialog).getByText("مهمان نمونه")).not.toBeNull();
    expect(within(dialog).getByRole("button", { name: "رد درخواست" })).not.toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    expect(within(dialog).getByText(/وجه همچنان رزرو می‌ماند/)).not.toBeNull();
    expect(mutationCalls()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    await waitFor(() => expect(mutationCalls()).toHaveLength(1));
    expect(mutationCalls()[0][0]).toBe("/admin/wallet/withdrawals/41/approve");
    expect(mutationCalls()[0][1]).toEqual({ method: "PUT" });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "ثبت پرداخت" })).not.toBeNull());
    expect(within(dialog).queryByText("پرداخت‌شده")).toBeNull();
    expect(api.mock.calls.filter(([path]) => path === "/admin/wallet/withdrawals/41")).toHaveLength(2);
    expect(api.mock.calls.filter(([path]) => path.startsWith("/admin/wallet/withdrawals?"))).toHaveLength(2);
  });

  it("rejects with no unsupported note payload and becomes read-only", async () => {
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "رد درخواست" }));
    expect(within(dialog).getByText(/قوانین انقضای کیف پول/)).not.toBeNull();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "رد درخواست" }));
    await waitFor(() => expect(within(dialog).getByText("ردشده")).not.toBeNull());
    expect(mutationCalls()[0]).toEqual(["/admin/wallet/withdrawals/41/reject", { method: "PUT" }]);
    expect(within(dialog).queryByRole("button", { name: "ثبت پرداخت" })).toBeNull();
  });

  it("shows paid form and final authoritative amount, then sends only backend fields", async () => {
    current = { ...pending, status: "Approved" };
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت پرداخت" }));
    fireEvent.change(within(dialog).getByRole("combobox", { name: /روش پرداخت/ }), { target: { value: "BankTransfer" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /شماره\/مرجع پرداخت/ }), { target: { value: "BANK-42" } });
    const date = within(dialog).getByRole("textbox", { name: /تاریخ واقعی پرداخت/ });
    fireEvent.change(date, { target: { value: formatCalendarInput("2026-10-03", "jalali") } });
    fireEvent.keyDown(date, { key: "Enter" });
    fireEvent.change(within(dialog).getByLabelText(/زمان واقعی پرداخت/), { target: { value: "10:00" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "یادداشت پرداخت" }), { target: { value: "ثبت شد" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "بررسی نهایی" }));
    expect(within(dialog).getByText(/مبلغ پرداختی:/)).not.toBeNull();
    expect(mutationCalls()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "ثبت نهایی پرداخت" }));
    await waitFor(() => expect(mutationCalls()).toHaveLength(1));
    expect(mutationCalls()[0][0]).toBe("/admin/wallet/withdrawals/41/paid");
    expect(JSON.parse(mutationCalls()[0][1].body)).toEqual({ payoutMethod: "BankTransfer", referenceNumber: "BANK-42",
      paidAtUtc: new Date("2026-10-03T10:00").toISOString(), note: "ثبت شد" });
    await waitFor(() => expect(within(dialog).getByText("پرداخت‌شده")).not.toBeNull());
    expect(within(dialog).getByText("BANK-42")).not.toBeNull();
    expect(within(dialog).queryByRole("button", { name: "ثبت پرداخت" })).toBeNull();
    expect(api.mock.calls.filter(([path]) => path === "/admin/wallet/withdrawals/41")).toHaveLength(2);
    expect(api.mock.calls.filter(([path]) => path.startsWith("/admin/wallet/withdrawals?"))).toHaveLength(2);
  });

  it("keeps backend state on mutation failure", async () => {
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "PUT") throw new Error("خطای سرور");
      return path === "/admin/wallet/withdrawals/41" ? current : paged([current]);
    });
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("خطای سرور");
    expect(within(dialog).getByText("در انتظار بررسی")).not.toBeNull();
  });

  it("does not expose stale actions if authoritative detail refetch fails after approval", async () => {
    let detailReads = 0;
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "PUT") return { ...current, status: "Approved" };
      if (path === "/admin/wallet/withdrawals/41") {
        detailReads += 1;
        if (detailReads > 1) throw new Error("دریافت جزئیات ناموفق بود");
        return current;
      }
      return paged([current]);
    });
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    expect(await within(dialog).findByRole("alert")).not.toBeNull();
    expect(within(dialog).queryByRole("button", { name: "تأیید درخواست" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "رد درخواست" })).toBeNull();
  });

  it("prevents duplicate submissions while a mutation is pending", async () => {
    let release: (() => void) | undefined;
    const pendingMutation = new Promise<void>(resolve => { release = resolve; });
    api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "PUT") { await pendingMutation; current = { ...current, status: "Approved" }; return current; }
      return path === "/admin/wallet/withdrawals/41" ? current : paged([current]);
    });
    const dialog = await openDetails();
    fireEvent.click(within(dialog).getByRole("button", { name: "تأیید درخواست" }));
    const confirm = within(dialog).getByRole("button", { name: "تأیید درخواست" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mutationCalls()).toHaveLength(1);
    release?.();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "ثبت پرداخت" })).not.toBeNull());
  });
});
