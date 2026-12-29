import { apiRequest, ApiRequestError } from "@/lib/owner-api";

export type WalletReconciliationReport = {
  userId: number;
  currency: string;
  walletAccountId: number | null;
  referenceUtc: string;
  outcome: "NoFindingsInCoveredScope" | "Findings" | "Incomplete";
  rawAccountBalance: number | null;
  lots: { lotId: number; rawBalance: number | null; activeHoldAmount: number; reservedWithdrawalAmount: number; expired: boolean }[];
  findings: {
    code: string;
    severity: "Warning" | "Error";
    certainty: "Confirmed" | "InsufficientEvidence";
    records: { type: string; id: number }[];
    expected: string;
    actual: string;
  }[];
  observedFindingCount: number;
  coverage: {
    foundationComplete: boolean;
    isolation: string;
    maxRowsPerSet: number;
    findingsTruncated: boolean;
    truncatedSets: string[];
    checkedAreas: string[];
    excludedAreas: string[];
    limitations: string[];
  };
};

export function validWalletReconciliationScope(userId: number | null | undefined, currency: string) {
  return Number.isSafeInteger(userId) && Number(userId) > 0 && Number(userId) <= 2147483647 && /^[A-Z]{3}$/.test(currency);
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nullableNumber = (value: unknown) => value === null || number(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

// Validate the transport shape, not financial invariants. Unknown/malformed reports
// must never turn into an empty findings list or a reassuring success state.
function isReport(value: unknown): value is WalletReconciliationReport {
  if (!object(value) || !number(value.userId) || typeof value.currency !== "string" ||
      !nullableNumber(value.walletAccountId) || typeof value.referenceUtc !== "string" ||
      !["NoFindingsInCoveredScope", "Findings", "Incomplete"].includes(String(value.outcome)) ||
      !nullableNumber(value.rawAccountBalance) || !number(value.observedFindingCount) || !Number.isInteger(value.observedFindingCount) || value.observedFindingCount < 0 ||
      !Array.isArray(value.lots) || !value.lots.every(l => object(l) && number(l.lotId) && nullableNumber(l.rawBalance) &&
        number(l.activeHoldAmount) && number(l.reservedWithdrawalAmount) && typeof l.expired === "boolean") ||
      !Array.isArray(value.findings) || !value.findings.every(f => object(f) && typeof f.code === "string" &&
        ["Warning", "Error"].includes(String(f.severity)) && ["Confirmed", "InsufficientEvidence"].includes(String(f.certainty)) &&
        typeof f.expected === "string" && typeof f.actual === "string" && Array.isArray(f.records) &&
        f.records.every(r => object(r) && typeof r.type === "string" && number(r.id))) || !object(value.coverage)) return false;
  const c = value.coverage;
  return typeof c.foundationComplete === "boolean" && typeof c.isolation === "string" && number(c.maxRowsPerSet) &&
    typeof c.findingsTruncated === "boolean" && strings(c.truncatedSets) && strings(c.checkedAreas) &&
    strings(c.excludedAreas) && strings(c.limitations);
}

export async function fetchWalletReconciliation(userId: number, currency: string, signal: AbortSignal) {
  if (!validWalletReconciliationScope(userId, currency)) throw new Error("کاربر متصل یا ارز کیف پول معتبر نیست.");
  let report: unknown;
  let conflict: string | null = null;
  try {
    report = await apiRequest<unknown>(`/admin/wallet/reconciliation?${new URLSearchParams({ userId: String(userId), currency })}`,
      { signal, cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) throw new Error("برای بررسی کیف پول دوباره وارد حساب کاربری شوید.");
    if (error instanceof ApiRequestError && error.status === 403) throw new Error("مجوز بررسی صحت کیف پول را ندارید.");
    if (error instanceof ApiRequestError && error.status === 404) throw new Error("کاربر یا مسیر بررسی کیف پول در دسترس نیست.");
    if (!(error instanceof ApiRequestError) || error.status !== 409 || !object(error.body) ||
        error.body.code !== "AmbiguousWalletAccount" || !isReport(error.body.reconciliation)) throw error;
    report = error.body.reconciliation;
    conflict = error.message;
  }
  if (!isReport(report) || report.userId !== userId || report.currency !== currency)
    throw new Error("پاسخ بررسی با کاربر و ارز انتخاب‌شده مطابقت ندارد یا کامل نیست. دوباره تلاش کنید.");
  return { report, conflict };
}

export const walletCoverageLabels: Record<string, string> = {
  RawBalances: "موجودی‌های خام", LedgerValidity: "اعتبار دفتر کیف پول", AccountAndLotOwnership: "مالکیت حساب و منابع اعتبار",
  HoldAllocations: "تخصیص نگه‌داشت‌ها", WithdrawalAllocations: "تخصیص برداشت‌ها", ActiveReservations: "مبالغ رزروشده فعال",
  PaidWithdrawalDebits: "کسر مبلغ برداشت‌های پرداخت‌شده", ReservationFunding: "منابع پرداخت رزرو", ConsumedFundingProvenance: "منشأ اعتبار مصرف‌شده",
  V2Refunds: "بازپرداخت V2", WalletRestoration: "بازگردانی اعتبار به منبع اصلی", WelcomeGiftCredits: "اعتبار هدیه خوشامدگویی", CashbackCredits: "اعتبار بازگشت وجه",
  InitialCreditProvenance: "منشأ اولیه اعتبارهای فاقد پیوند عملیاتی", PerHoldDebitAttribution: "پیوند هر کسر موجودی به عملیات نگه‌داشت",
  LegacyV1RefundSemantics: "تفکیک منابع بازپرداخت قدیمی V1", ReservationsWithoutFinancialSnapshot: "رزروهای فاقد snapshot مالی تاریخی",
  ExternalPayoutVerification: "تأیید پرداخت واقعی خارج از سامانه", AmbiguousAccountScope: "حساب کیف پول مبهم",
  ConsumedHoldLedgerEntriesHaveNoOperationLink: "تراکنش‌های مصرف نگه‌داشت، پیوند مستقیم به عملیات ندارند.",
  LegacyV1RefundsHaveNoV2SourceBreakdown: "بازپرداخت‌های V1 تفکیک منابع V2 ندارند.",
  NonV2ResolutionsHaveNoV2SourceBreakdown: "تسویه لغو قدیمی، تفکیک منابع V2 ندارد.",
  NonV2SourceDispositionsNotVerified: "تصمیم‌های منابع خارج از V2 قابل تطبیق نیستند.",
  PaidReservationHasNoHistoricalFundingSnapshot: "رزرو پرداخت‌شده فاقد snapshot تاریخی منابع پرداخت است.",
};

export const walletFindingLabels: Record<string, string> = {
  AmbiguousWalletAccount: "ابهام حساب کیف پول", NegativeRawAccountBalance: "موجودی خام حساب منفی است", NegativeRawLotBalance: "موجودی خام منبع اعتبار منفی است",
  InvalidLedgerAmount: "مبلغ نامعتبر در دفتر کیف پول", InvalidLedgerDirection: "جهت نامعتبر تراکنش", LedgerOwnershipMismatch: "ناسازگاری مالکیت تراکنش",
  AllocationOwnershipMismatch: "ناسازگاری مالکیت تخصیص", InvalidAllocationAmount: "مبلغ تخصیص نامعتبر", DuplicateLotAllocation: "تخصیص تکراری منبع اعتبار",
  WithdrawalFromNonWithdrawableLot: "برداشت از اعتبار غیرقابل برداشت", InvalidHoldAmount: "مبلغ نگه‌داشت نامعتبر", InvalidHoldLifecycle: "وضعیت نگه‌داشت ناسازگار",
  HoldAllocationMismatch: "تخصیص نگه‌داشت ناسازگار", WithdrawalAllocationMismatch: "تخصیص برداشت ناسازگار", WithdrawalDebitMismatch: "مبلغ کسر برداشت ناسازگار",
  WithdrawalDebitCountMismatch: "تعداد تراکنش‌های کسر برداشت ناسازگار", ReservedAmountExceedsRawBalance: "مبالغ رزروشده از موجودی خام بیشتر است",
  NonCanonicalCurrency: "کد ارز ناسازگار", DeletedFinancialRecord: "رکورد مالی حذف‌شده", InvalidLotSource: "نوع منبع اعتبار ناسازگار",
  FundingOwnershipMismatch: "مالکیت منابع پرداخت ناسازگار", ExternalFundingMismatch: "پرداخت بیرونی ناسازگار", ReservationWalletFundingMismatch: "مبلغ کیف پول رزرو ناسازگار",
  WalletFundingProvenanceMismatch: "منشأ اعتبار پرداخت ناسازگار", ConsumedAllocationProvenanceMismatch: "تخصیص اعتبار مصرف‌شده ناسازگار",
  RefundExceedsOriginalFunding: "بازپرداخت بیش از منبع اصلی", WalletRestorationMismatch: "اعتبار به حساب یا منبع اصلی بازنگشته است",
  V2CashExecutionMismatch: "اجرای بازپرداخت نقدی ناسازگار", WelcomeGiftCreditMismatch: "اعتبار هدیه با اعطا مطابقت ندارد",
  CashbackCreditMismatch: "اعتبار بازگشت وجه با اعطا مطابقت ندارد", CashbackOwnershipMismatch: "مالکیت بازگشت وجه ناسازگار",
  DuplicateLinkedWalletCredit: "یک تراکنش اعتبار به چند عملیات متصل است",
};
