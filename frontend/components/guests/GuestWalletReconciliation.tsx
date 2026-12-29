"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { formatDateTime } from "@/lib/account-reservations";
import { formatCurrency } from "@/lib/currency";
import {
  fetchWalletReconciliation, validWalletReconciliationScope, walletCoverageLabels, walletFindingLabels,
  type WalletReconciliationReport,
} from "@/lib/wallet-reconciliation";

type State = { scope: string; open: boolean; loading: boolean; report: WalletReconciliationReport | null; conflict: string | null; error: string };
const empty = (scope: string): State => ({ scope, open: false, loading: false, report: null, conflict: null, error: "" });
const number = (value: number) => formatCurrency(value, { showCurrency: false });
const amount = (value: number | null, currency: string) => value === null ? "قابل تعیین نیست" : `${number(value)} ${currency}`;

function CoverageList({ title, values }: { title: string; values: string[] }) {
  if (!values.length) return null;
  return <div className="space-y-1">
    <h4 className="text-sm font-semibold text-foreground">{title}</h4>
    <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
      {values.map(code => <li key={code} className="break-words [overflow-wrap:anywhere]">{walletCoverageLabels[code] ?? <bdi>{code}</bdi>}</li>)}
    </ul>
  </div>;
}

function Report({ report }: { report: WalletReconciliationReport }) {
  const { coverage } = report;
  const hasFindings = report.outcome === "Findings" || report.observedFindingCount > 0 || report.findings.length > 0;
  const incomplete = report.outcome === "Incomplete" || !coverage.foundationComplete || coverage.findingsTruncated ||
    coverage.truncatedSets.length > 0 || coverage.limitations.length > 0;
  const title = incomplete ? "پوشش بررسی ناقص است" : hasFindings ? "ناسازگاری شناسایی شد" : "ناسازگاری‌ای در محدوده بررسی‌شده شناسایی نشد";
  return <div className="space-y-5">
    <KoochAlert variant={hasFindings ? "destructive" : incomplete ? "warning" : "success"} title={title} role="status">
      {hasFindings && <p>{number(report.observedFindingCount)} یافته ثبت شده است. این گزارش فقط‌خواندنی است و تغییری در کیف پول ایجاد نمی‌کند.</p>}
      {incomplete ? <p>نبود یافته در بخش‌های بررسی‌شده به معنی تأیید کامل صحت کیف پول نیست. محدودیت‌های پوشش را بررسی کنید.</p> :
        <p>نتیجه فقط به محدوده و زمان این بررسی مربوط است؛ موارد خارج از پوشش، تأیید نشده‌اند.</p>}
    </KoochAlert>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      <div><dt className="text-muted-foreground">موجودی خام حساب</dt><dd className="mt-1 font-semibold tabular-nums text-foreground"><bdi>{amount(report.rawAccountBalance, report.currency)}</bdi></dd></div>
      <div><dt className="text-muted-foreground">زمان مرجع گزارش</dt><dd className="mt-1 text-foreground"><time dateTime={report.referenceUtc}>{formatDateTime(report.referenceUtc)}</time></dd></div>
    </dl>
    <p className="text-xs leading-6 text-muted-foreground">موجودی خام شامل مانده منابع منقضی‌شده است و با موجودی قابل استفاده یکسان نیست. مبلغ نامشخص، صفر محسوب نمی‌شود.</p>
    {report.walletAccountId === null && <p className="text-sm text-muted-foreground">
      {coverage.truncatedSets.includes("AmbiguousAccountScope") ? "حساب یکتای کیف پول مشخص نیست." : "برای این ارز حساب کیف پول ثبت نشده است."}
    </p>}
    {report.lots.length > 0 && <section aria-label="مانده منابع اعتبار" className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">مانده منابع اعتبار</h3>
      <ul className="divide-y divide-border">
        {report.lots.map(lot => <li key={lot.lotId} className="space-y-2 py-3 first:pt-0">
          <div className="flex flex-wrap items-center gap-2 text-sm"><span>منبع اعتبار {number(lot.lotId)}</span>{lot.expired && <KoochBadge variant="muted">منقضی‌شده</KoochBadge>}</div>
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            {([["مانده خام", lot.rawBalance], ["در نگه‌داشت فعال", lot.activeHoldAmount], ["رزروشده برای برداشت", lot.reservedWithdrawalAmount]] as const).map(([label, value]) =>
              <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 tabular-nums text-foreground"><bdi>{amount(value, report.currency)}</bdi></dd></div>)}
          </dl>
        </li>)}
      </ul>
    </section>}
    <section aria-label="یافته‌های بررسی" className="space-y-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground">یافته‌های بررسی</h3>
      {report.findings.length === 0 ? <p className="text-sm text-muted-foreground">یافته‌ای در بخش‌های بررسی‌شده ثبت نشده است.</p> :
        <ol className="divide-y divide-border">{report.findings.map((finding, index) => <li key={`${finding.code}:${index}`} className="space-y-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">{walletFindingLabels[finding.code] ?? <bdi>{finding.code}</bdi>}</h4>
            <KoochBadge variant={finding.severity === "Error" ? "destructive" : "muted"}>شدت: {finding.severity === "Error" ? "خطا" : "هشدار"}</KoochBadge>
            <KoochBadge variant="muted">قطعیت: {finding.certainty === "Confirmed" ? "قطعی" : "شواهد ناکافی"}</KoochBadge>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">مقدار مورد انتظار</dt><dd className="mt-1 break-words [overflow-wrap:anywhere]"><bdi>{finding.expected}</bdi></dd></div>
            <div><dt className="text-muted-foreground">مقدار واقعی</dt><dd className="mt-1 break-words [overflow-wrap:anywhere]"><bdi>{finding.actual}</bdi></dd></div>
          </dl>
          <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">مراجع رکورد: {finding.records.map((r, i) => <span key={`${r.type}:${r.id}:${i}`}>{i > 0 && "، "}<bdi>{r.type} #{number(r.id)}</bdi></span>)}</p>
        </li>)}</ol>}
      {coverage.findingsTruncated && <KoochAlert variant="warning">فهرست یافته‌ها به سقف گزارش رسیده و کامل نیست.</KoochAlert>}
    </section>
    <section aria-label="پوشش بررسی" className="space-y-3 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground">پوشش بررسی</h3>
      <CoverageList title="محدودیت‌های گزارش" values={coverage.limitations} />
      <CoverageList title="مجموعه‌های با خواندن ناقص" values={coverage.truncatedSets} />
      <CoverageList title="خارج از پوشش" values={coverage.excludedAreas} />
      <CoverageList title="حوزه‌های بررسی" values={coverage.checkedAreas} />
      <p className="text-xs leading-6 text-muted-foreground">سقف خواندن هر مجموعه: {number(coverage.maxRowsPerSet)} رکورد. در صورت خواندن ناقص، پوشش کامل محسوب نمی‌شود.</p>
    </section>
  </div>;
}

export function GuestWalletReconciliation({ guestId, userId, currency, guestName, onClose }: {
  guestId: number; userId: number; currency: string; guestName: string; onClose: () => void;
}) {
  const scope = `${guestId}:${userId}:${currency}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>(() => empty(scope));

  function close() {
    generation.current++;
    pending.current?.abort();
    pending.current = null;
    setState(empty(scope));
    onClose();
  }
  const run = useCallback(async () => {
    if (pending.current || !validWalletReconciliationScope(userId, currency)) return;
    const request = ++generation.current;
    const controller = new AbortController();
    pending.current = controller;
    setState({ ...empty(scope), open: true, loading: true });
    const active = () => generation.current === request && currentScope.current === scope && !controller.signal.aborted;
    try {
      const { report, conflict } = await fetchWalletReconciliation(userId, currency, controller.signal);
      if (active()) setState({ scope, open: true, loading: false, report, conflict, error: "" });
    } catch (error) {
      if (active()) setState({ ...empty(scope), open: true, error: error instanceof Error ? error.message : "گزارش بررسی دریافت نشد." });
    } finally { if (generation.current === request) pending.current = null; }
  }, [scope, userId, currency]);
  // Mounted only after explicit activation. The host suspends its wallet dialog
  // instead of stacking competing modal focus traps and Escape handlers.
  useEffect(() => {
    void run();
    return () => { generation.current++; pending.current?.abort(); pending.current = null; };
  }, [run]);
  if (!validWalletReconciliationScope(userId, currency)) return null;
  return <KoochDialog open={state.scope === scope && state.open} onOpenChange={open => { if (!open) close(); }} title="بررسی صحت کیف پول" size="md"
      description={<>{guestName} · واحد گزارش: <bdi>{currency}</bdi></>}
      footer={<><KoochButton type="button" variant="outline" size="sm" onClick={close}>بستن گزارش</KoochButton>
        {state.error && <KoochButton type="button" size="sm" onClick={() => void run()}>تلاش دوباره</KoochButton>}</>}>
      <div aria-busy={state.loading} className="min-w-0 space-y-4">
        {state.loading && <p role="status" className="text-sm text-muted-foreground">در حال بررسی صحت کیف پول...</p>}
        {state.error && <KoochAlert variant="destructive" title="دریافت گزارش انجام نشد">{state.error}</KoochAlert>}
        {state.conflict && <KoochAlert variant="warning" title="حساب کیف پول مبهم است">{state.conflict}</KoochAlert>}
        {state.report && <Report report={state.report} />}
      </div>
    </KoochDialog>;
}
