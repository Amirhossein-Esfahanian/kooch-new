import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { GuestWalletReconciliation } from "@/components/guests/GuestWalletReconciliation";
import { GuestManagement } from "@/components/guests/GuestManagement";
import { ApiRequestError } from "@/lib/owner-api";
import { fetchWalletReconciliation, type WalletReconciliationReport } from "@/lib/wallet-reconciliation";

const mocks = vi.hoisted(() => ({ api: vi.fn(), role: "SuperAdmin", permissions: [] as string[], actor: 99, linkedUser: 7 as number | null }));
vi.mock("@/lib/owner-api", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({
  platformRole: mocks.role, platformPermissions: mocks.permissions, user: { userId: mocks.actor },
}) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const props = { guestId: 12, userId: 7, currency: "IRR", guestName: "مهمان نمونه" };
const endpoint = "/admin/wallet/reconciliation?userId=7&currency=IRR";
function ReconciliationHarness(input: typeof props) {
  const scope = `${input.guestId}:${input.userId}:${input.currency}`;
  const [selected, setSelected] = useState<string | null>(null);
  return <>
    <button onClick={() => setSelected(scope)} aria-label={`بررسی صحت کیف پول ${input.currency}`}>بررسی صحت کیف پول</button>
    {selected === scope && <GuestWalletReconciliation {...input} onClose={() => setSelected(null)} />}
  </>;
}
function report(overrides: Partial<WalletReconciliationReport> = {}): WalletReconciliationReport {
  return {
    userId: 7, currency: "IRR", walletAccountId: 1, referenceUtc: "2026-12-29T08:00:00Z",
    outcome: "NoFindingsInCoveredScope", rawAccountBalance: 120, observedFindingCount: 0, findings: [],
    lots: [{ lotId: 1, rawBalance: 120, activeHoldAmount: 10, reservedWithdrawalAmount: 20, expired: false }],
    coverage: { foundationComplete: true, isolation: "Serializable", maxRowsPerSet: 2000, findingsTruncated: false,
      truncatedSets: [], checkedAreas: ["RawBalances"], excludedAreas: ["ExternalPayoutVerification"], limitations: [] },
    ...overrides,
  };
}
const finding: WalletReconciliationReport["findings"][number] = {
  code: "NegativeRawLotBalance", severity: "Error", certainty: "Confirmed", records: [{ type: "WalletLot", id: 1 }], expected: ">= 0", actual: "-5",
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function clickRun(currency = "IRR") { fireEvent.click(screen.getByRole("button", { name: `بررسی صحت کیف پول ${currency}` })); }
function dialog() { return screen.getByRole("dialog", { name: "بررسی صحت کیف پول" }); }

beforeEach(() => {
  mocks.api.mockReset(); mocks.role = "SuperAdmin"; mocks.permissions = []; mocks.actor = 99; mocks.linkedUser = 7;
  mocks.api.mockImplementation(async (path: string) => {
    if (path === "/admin/guests") return [{ id: 12, userId: mocks.linkedUser, firstName: "مهمان", lastName: "نمونه", fullName: "مهمان نمونه" }];
    if (path.endsWith("/balances")) return [{ currency: "IRR", balance: 100, heldBalance: 10, reservedBalance: 20, withdrawableBalance: 100, nonWithdrawableBalance: 0 }];
    if (path.includes("/transactions?")) return { items: [] };
    if (path.startsWith("/admin/wallet/reconciliation?")) return report();
    throw new Error(`Unexpected API: ${path}`);
  });
});

describe("read-only reconciliation client", () => {
  it("uses the existing helper with an explicit bounded scope, no cache and cancellation", async () => {
    const controller = new AbortController();
    await fetchWalletReconciliation(7, "IRR", controller.signal);
    expect(mocks.api).toHaveBeenCalledWith(endpoint, { signal: controller.signal, cache: "no-store" });
    expect(mocks.api.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });
  it.each([[0, "IRR"], [-1, "IRR"], [1.5, "IRR"], [2147483648, "IRR"], [7, ""], [7, "IRR,USD"]])("rejects invalid scope %s/%s before fetching", async (user, currency) => {
    await expect(fetchWalletReconciliation(Number(user), String(currency), new AbortController().signal)).rejects.toThrow();
    expect(mocks.api).not.toHaveBeenCalled();
  });
});

describe("GuestWalletReconciliation dialog", () => {
  it("never runs on mount and displays the server's balances and scoped no-findings result", async () => {
    render(<ReconciliationHarness {...props} />);
    expect(mocks.api).not.toHaveBeenCalled();
    clickRun();
    expect(await screen.findByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).not.toBeNull();
    const view = within(dialog());
    expect(view.getByText("موجودی خام حساب")).not.toBeNull();
    expect(view.getAllByText(/۱۲۰ IRR/)).toHaveLength(2);
    expect(view.getByText("در نگه‌داشت فعال")).not.toBeNull();
    expect(view.getByText("تأیید پرداخت واقعی خارج از سامانه")).not.toBeNull();
    expect(view.queryByRole("button", { name: /اصلاح|ذخیره|تأیید/ })).toBeNull();
  });
  it("renders exact negative and expected/actual values, severity, certainty and references", async () => {
    mocks.api.mockResolvedValue(report({ outcome: "Findings", observedFindingCount: 1, findings: [finding], rawAccountBalance: -5,
      lots: [{ lotId: 1, rawBalance: -5, activeHoldAmount: 0, reservedWithdrawalAmount: 0, expired: true }] }));
    render(<ReconciliationHarness {...props} />); clickRun();
    expect(await screen.findByText("ناسازگاری شناسایی شد")).not.toBeNull();
    expect(screen.getByText("شدت: خطا")).not.toBeNull(); expect(screen.getByText("قطعیت: قطعی")).not.toBeNull();
    expect(screen.getByText(">= 0")).not.toBeNull(); expect(screen.getByText("-5")).not.toBeNull();
    expect(screen.getByText(/WalletLot #۱/)).not.toBeNull(); expect(screen.getByText("منقضی‌شده")).not.toBeNull();
    expect(screen.getAllByText(/۵ IRR/)).toHaveLength(2);
  });
  it.each([false, true])("keeps incomplete coverage distinct, including when findings exist (%s)", async hasFindings => {
    const data = report({ outcome: "Incomplete", observedFindingCount: hasFindings ? 1 : 0,
      findings: hasFindings ? [{ ...finding, severity: "Warning", certainty: "InsufficientEvidence" }] : [] });
    data.coverage = { ...data.coverage, foundationComplete: false, findingsTruncated: true, truncatedSets: ["Funding.Snapshots"],
      limitations: ["ConsumedHoldLedgerEntriesHaveNoOperationLink"] };
    mocks.api.mockResolvedValue(data);
    render(<ReconciliationHarness {...props} />); clickRun();
    expect(await screen.findByText("پوشش بررسی ناقص است")).not.toBeNull();
    expect(screen.queryByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).toBeNull();
    expect(screen.getByText(/تراکنش‌های مصرف نگه‌داشت، پیوند مستقیم/)).not.toBeNull();
    expect(screen.getByText("Funding.Snapshots")).not.toBeNull();
    expect(screen.getByText(/فهرست یافته‌ها به سقف گزارش رسیده/)).not.toBeNull();
    if (hasFindings) { expect(screen.getByText("شدت: هشدار")).not.toBeNull(); expect(screen.getByText("قطعیت: شواهد ناکافی")).not.toBeNull(); }
  });
  it("shows a structured 409 report without treating unknown balances as zero", async () => {
    const data = report({ outcome: "Incomplete", walletAccountId: null, rawAccountBalance: null, lots: [], observedFindingCount: 1,
      findings: [{ ...finding, code: "AmbiguousWalletAccount" }] });
    data.coverage = { ...data.coverage, foundationComplete: false, truncatedSets: ["AmbiguousAccountScope"] };
    mocks.api.mockRejectedValue(new ApiRequestError("چند حساب یافت شد.", 409, { code: "AmbiguousWalletAccount", reconciliation: data }));
    render(<ReconciliationHarness {...props} />); clickRun();
    expect(await screen.findByText("حساب کیف پول مبهم است")).not.toBeNull();
    expect(screen.getByText("چند حساب یافت شد.")).not.toBeNull();
    expect(screen.getByText("قابل تعیین نیست")).not.toBeNull();
    expect(screen.getByText("حساب یکتای کیف پول مشخص نیست.")).not.toBeNull();
    expect(screen.getByText("مقدار مورد انتظار")).not.toBeNull();
  });
  it("rejects malformed or mismatched reports rather than showing success", async () => {
    mocks.api.mockResolvedValue(report({ userId: 99 }));
    render(<ReconciliationHarness {...props} />); clickRun();
    expect(await screen.findByText("دریافت گزارش انجام نشد")).not.toBeNull();
    expect(screen.getByText(/پاسخ بررسی با کاربر و ارز/)).not.toBeNull();
    expect(screen.queryByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).toBeNull();
  });
  it("handles denied requests and retries only on another explicit action", async () => {
    mocks.api.mockRejectedValueOnce(new ApiRequestError("Forbidden", 403)).mockResolvedValue(report());
    render(<ReconciliationHarness {...props} />); clickRun();
    expect(await screen.findByText("مجوز بررسی صحت کیف پول را ندارید.")).not.toBeNull();
    expect(mocks.api).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
    expect(await screen.findByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).not.toBeNull();
    expect(mocks.api).toHaveBeenCalledTimes(2);
  });
  it("prevents duplicate requests, aborts on close, and ignores a late result after reopening", async () => {
    const old = deferred<WalletReconciliationReport>();
    mocks.api.mockReturnValueOnce(old.promise).mockResolvedValue(report({ rawAccountBalance: 88 }));
    render(<ReconciliationHarness {...props} />);
    clickRun(); clickRun(); expect(mocks.api).toHaveBeenCalledTimes(1);
    const signal = mocks.api.mock.calls[0][1].signal as AbortSignal;
    fireEvent.click(await screen.findByRole("button", { name: "بستن گزارش" }));
    expect(signal.aborted).toBe(true); expect(screen.queryByRole("dialog")).toBeNull();
    clickRun(); expect(await screen.findByText(/۸۸ IRR/)).not.toBeNull();
    await act(async () => old.resolve(report({ rawAccountBalance: 9999 })));
    expect(screen.queryByText(/۹٬۹۹۹ IRR/)).toBeNull();
    expect(mocks.api).toHaveBeenCalledTimes(2);
  });
  it("invalidates an in-flight report immediately when the guest/user/currency scope changes", async () => {
    const old = deferred<WalletReconciliationReport>();
    mocks.api.mockReturnValueOnce(old.promise).mockResolvedValue(report({ userId: 8, currency: "USD" }));
    const page = render(<ReconciliationHarness {...props} />); clickRun();
    const signal = mocks.api.mock.calls[0][1].signal as AbortSignal;
    page.rerender(<ReconciliationHarness {...props} guestId={13} userId={8} currency="USD" />);
    expect(signal.aborted).toBe(true); expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.api).toHaveBeenCalledTimes(1);
    await act(async () => old.resolve(report())); expect(screen.queryByRole("dialog")).toBeNull();
    clickRun("USD"); await screen.findByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد");
    expect(mocks.api.mock.calls[1][0]).toBe("/admin/wallet/reconciliation?userId=8&currency=USD");
  });
});

describe("Admin guest financial integration", () => {
  async function openGuestWallet() {
    fireEvent.click(await screen.findByRole("button", { name: "کیف پول مهمان نمونه" }));
    await screen.findByRole("dialog", { name: "کیف پول مهمان" });
  }
  it("reuses the linked User ID and never runs merely by opening the guest's financial section", async () => {
    render(<GuestManagement />); await openGuestWallet();
    await screen.findByRole("button", { name: "بررسی صحت کیف پول IRR" });
    expect(mocks.api.mock.calls.some(([path]) => path.includes("/reconciliation"))).toBe(false);
    clickRun(); await screen.findByRole("dialog", { name: "بررسی صحت کیف پول" });
    await screen.findByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد");
    expect(mocks.api).toHaveBeenCalledWith(endpoint, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(mocks.api.mock.calls.some(([path]) => path.includes("reconciliation?userId=12"))).toBe(false);
  });
  it.each(["AdminAssistant", "Owner"])("does not show reconciliation to unauthorized %s", async role => {
    mocks.role = role; mocks.permissions = role === "Owner" ? ["ManagePayments"] : ["ManageGuests"];
    render(<GuestManagement />);
    await screen.findByRole("button", { name: "ویرایش" });
    if (role === "Owner") { await openGuestWallet(); await screen.findByText("قابل استفاده"); }
    expect(screen.queryByRole("button", { name: /بررسی صحت کیف پول/ })).toBeNull();
    expect(mocks.api.mock.calls.some(([path]) => path.includes("/reconciliation"))).toBe(false);
  });
  it("allows an AdminAssistant with ManagePayments but requires a linked User", async () => {
    mocks.role = "AdminAssistant"; mocks.permissions = ["ManagePayments"]; mocks.linkedUser = null;
    const page = render(<GuestManagement />); await openGuestWallet();
    expect(screen.queryByRole("button", { name: /بررسی صحت کیف پول/ })).toBeNull();
    page.unmount(); mocks.linkedUser = 7;
    render(<GuestManagement />); await openGuestWallet();
    expect(await screen.findByRole("button", { name: "بررسی صحت کیف پول IRR" })).not.toBeNull();
  });
  it("cancels the report when the authenticated actor changes", async () => {
    const old = deferred<WalletReconciliationReport>();
    const implementation = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path: string, init?: RequestInit) => path.includes("/reconciliation") ? old.promise : implementation(path, init));
    const page = render(<GuestManagement />); await openGuestWallet();
    await screen.findByRole("button", { name: "بررسی صحت کیف پول IRR" }); clickRun();
    const signal = mocks.api.mock.calls.find(([path]) => path.includes("/reconciliation"))![1].signal as AbortSignal;
    mocks.actor = 100; page.rerender(<GuestManagement />);
    await waitFor(() => expect(signal.aborted).toBe(true));
    expect(screen.queryByRole("dialog", { name: "بررسی صحت کیف پول" })).toBeNull();
    await act(async () => old.resolve(report()));
    expect(screen.queryByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).toBeNull();
    mocks.actor = 99; page.rerender(<GuestManagement />);
    expect(screen.queryByRole("dialog", { name: "بررسی صحت کیف پول" })).toBeNull();
    expect(mocks.api.mock.calls.filter(([path]) => path.includes("/reconciliation"))).toHaveLength(1);
  });
  it("Escape closes only the report and restores the wallet without another scan", async () => {
    const old = deferred<WalletReconciliationReport>();
    const implementation = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path: string, init?: RequestInit) => path.includes("/reconciliation") ? old.promise : implementation(path, init));
    render(<GuestManagement />); await openGuestWallet();
    await screen.findByRole("button", { name: "بررسی صحت کیف پول IRR" }); clickRun();
    await screen.findByRole("dialog", { name: "بررسی صحت کیف پول" });
    expect(screen.queryByRole("dialog", { name: "کیف پول مهمان" })).toBeNull();
    const signal = mocks.api.mock.calls.find(([path]) => path.includes("/reconciliation"))![1].signal as AbortSignal;
    fireEvent.keyDown(document, { key: "Escape" });
    expect(signal.aborted).toBe(true);
    await screen.findByRole("dialog", { name: "کیف پول مهمان" });
    expect(screen.queryByRole("dialog", { name: "بررسی صحت کیف پول" })).toBeNull();
    await act(async () => old.resolve(report()));
    expect(screen.queryByText("ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد")).toBeNull();
    expect(mocks.api.mock.calls.filter(([path]) => path.includes("/reconciliation"))).toHaveLength(1);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "کیف پول مهمان" })).toBeNull());
  });
});
