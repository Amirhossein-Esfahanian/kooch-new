"use client";

import { useEffect, useRef, useState } from "react";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { apiRequest } from "@/lib/owner-api";
import { toPersianDigits } from "@/lib/persian-digits";
import type { ReservationTableItem } from "./ReservationTable";

export type ManualPreparationPreview = {
  bookingSessionId: number; orderCode: string; currencyLabel?: string | null;
  canPrepare: boolean; blockingReason: string | null; eligibleCount: number; eligibleAmount: number;
  reservations: { reservationId: number; reservationNumber: string | null; status: string; amount: number;
    currencyLabel?: string | null; eligible: boolean; exclusionReason: string | null }[];
};

export function ManualPaymentPreparation({ reservation, onPrepare, primary, actionLabel = "آماده‌سازی برای پرداخت" }: {
  reservation: ReservationTableItem;
  onPrepare: (reservation: ReservationTableItem, reservationIds?: number[]) => Promise<void>;
  primary: boolean;
  actionLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"current" | "order">("current");
  const [preview, setPreview] = useState<ManualPreparationPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const id = reservation.reservationId ?? reservation.id;
  const label = useSiteCurrencyLabel(preview?.currencyLabel ?? reservation.currencyLabel);

  useEffect(() => {
    if (!open) return;
    setMode("current"); setPreview(null);
    void load();
    return () => { generation.current++; };
    // The read is scoped to this dialog opening and reservation, not mutable render callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  async function load() {
    const requestId = ++generation.current;
    setLoading(true); setError("");
    try {
      const result = await apiRequest<ManualPreparationPreview>(`/admin/reservations/${id}/prepare-payment/order`);
      if (requestId === generation.current) {
        setPreview(result);
        if (!result.reservations.some(row => row.reservationId === id && row.eligible)) setMode("order");
      }
    } catch (caught) {
      if (requestId === generation.current) { setPreview(null); setError(caught instanceof Error ? caught.message : "دریافت اعضای سفارش انجام نشد."); }
    } finally { if (requestId === generation.current) setLoading(false); }
  }

  const affected = preview?.reservations.filter(row => mode === "order" ? row.eligible : row.reservationId === id) ?? [];
  const allowed = !loading && (mode === "current" ? affected.length === 1 && affected[0].eligible : preview?.canPrepare === true);
  async function submit() {
    if (!allowed || inFlight.current) return;
    inFlight.current = true; setSubmitting(true); setError("");
    try {
      await onPrepare(reservation, mode === "order" ? affected.map(row => row.reservationId) : undefined);
      setOpen(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "آماده‌سازی انجام نشد؛ فهرست را دوباره دریافت کنید."); }
    finally { inFlight.current = false; setSubmitting(false); }
  }

  return <>
    <KoochButton type="button" variant={primary ? "primary" : "outline"} onClick={() => setOpen(true)}>{actionLabel}</KoochButton>
    <KoochDialog open={open} onOpenChange={value => { if (!inFlight.current) setOpen(value); }}
      title="آماده‌سازی برای پرداخت" size="sm" closeDisabled={submitting} footer={<>
        <KoochButton type="button" variant="outline" disabled={submitting} onClick={() => setOpen(false)}>انصراف</KoochButton>
        <KoochButton type="button" disabled={!allowed || submitting} loading={submitting} onClick={() => void submit()}>تأیید آماده‌سازی</KoochButton>
      </>}>
      <div className="grid min-w-0 gap-3 text-sm" dir="rtl" aria-busy={loading || submitting}>
        <p className="text-muted-foreground">ظرفیت رزروهای انتخاب‌شده نگه داشته می‌شود و مهلت پرداخت آغاز می‌شود. هیچ وجهی دریافت و هیچ رزروی نهایی تأیید نمی‌شود.</p>
        {loading && <p role="status">در حال بررسی اعضای سفارش…</p>}
        {error && <KoochAlert variant="destructive" title="آماده‌سازی انجام نشد">{error}</KoochAlert>}
        {preview && <>
          <p>سفارش <bdi>{preview.orderCode}</bdi></p>
          <fieldset className="grid gap-2" disabled={submitting}>
            <legend className="mb-1 font-semibold">دامنهٔ آماده‌سازی</legend>
            <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="radio" name="preparation-scope" value="current"
              disabled={!preview.reservations.some(row => row.reservationId === id && row.eligible)}
              checked={mode === "current"} onChange={() => setMode("current")} />فقط این رزرو</label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2"><input type="radio" name="preparation-scope" value="order"
              checked={mode === "order"} onChange={() => setMode("order")} />تمام رزروهای واجد شرایط سفارش ({toPersianDigits(preview.eligibleCount)})</label>
          </fieldset>
          {mode === "order" && preview.blockingReason && <KoochAlert title="آماده‌سازی گروهی در دسترس نیست">{preview.blockingReason}</KoochAlert>}
          <section aria-label="رزروهای انتخاب‌شده" className="grid gap-2">
            <p className="font-semibold">{toPersianDigits(mode === "order" ? preview.eligibleCount : affected.length)} رزرو · مجموع {formatCurrency(mode === "order" ? preview.eligibleAmount : affected[0]?.amount ?? 0, { currencyLabel: label })}</p>
            <ul className="grid gap-2">{affected.map(row => <li key={row.reservationId} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2">
              <bdi>{row.reservationNumber ?? toPersianDigits(row.reservationId)}</bdi>
              <span>{formatCurrency(row.amount, { currencyLabel: row.currencyLabel || label })}</span>
            </li>)}</ul>
          </section>
          {preview.reservations.some(row => !row.eligible) && <details>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">رزروهای مستثنا و علت</summary>
            <ul className="grid gap-2 text-muted-foreground">{preview.reservations.filter(row => !row.eligible).map(row =>
              <li key={row.reservationId}><bdi>{row.reservationNumber ?? row.reservationId}</bdi> — {row.exclusionReason}</li>)}</ul>
          </details>}
        </>}
        <KoochButton type="button" size="sm" variant="ghost" disabled={loading || submitting} onClick={() => void load()}>دریافت دوبارهٔ اعضا</KoochButton>
      </div>
    </KoochDialog>
  </>;
}
