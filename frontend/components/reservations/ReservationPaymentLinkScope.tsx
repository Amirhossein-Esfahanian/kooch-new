"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { apiRequest } from "@/lib/owner-api";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { formatDateTime } from "@/lib/account-reservations";
import { toPersianDigits } from "@/lib/persian-digits";
import type { ReservationTableItem } from "./ReservationTable";
import { ReservationPaymentLinkValue } from "./ReservationPaymentLinkValue";

export type OrderLinkQuote = {
  bookingSessionId: number; orderCode: string; currencyLabel: string; totalAmount: number;
  expiresAtUtc: string | null; canCreate: boolean; blockingReason: string | null; quoteHash: string;
  members: { reservationId: number; reservationNumber: string; included: boolean; amount: number;
    currencyLabel: string; exclusionReason: string | null }[];
};

export function ReservationPaymentLinkScope({ reservation, canLinkCurrent, primary, onCreate, paymentLink, orderOnly = false, triggerIcon }: {
  reservation: ReservationTableItem; canLinkCurrent: boolean; primary: boolean;
  onCreate: (reservation: ReservationTableItem, quoteHash?: string) => void | Promise<void>;
  paymentLink?: { reservationId: number; paymentLink: string; expiresAtUtc: string } | null;
  orderOnly?: boolean;
  triggerIcon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"current" | "order">("current");
  const [quote, setQuote] = useState<OrderLinkQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const id = reservation.reservationId ?? reservation.id;
  const currencyLabel = useSiteCurrencyLabel(quote?.currencyLabel ?? reservation.currencyLabel);
  useEffect(() => {
    if (!open) return;
    setMode(canLinkCurrent ? "current" : "order"); setQuote(null); setCreated(false);
    void load();
    return () => { generation.current++; };
    // Each opening is bound to the current reservation, not a mutable callback identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);
  async function load() {
    const version = ++generation.current;
    setLoading(true); setError("");
    try {
      const result = await apiRequest<OrderLinkQuote>(`/admin/reservations/${id}/payment-link/order`);
      if (version === generation.current) setQuote(result);
    } catch (caught) {
      if (version === generation.current) { setQuote(null); setError(caught instanceof Error ? caught.message : "بررسی سفارش انجام نشد."); }
    } finally { if (version === generation.current) setLoading(false); }
  }
  const allowed = mode === "current" ? canLinkCurrent : quote?.canCreate === true && !loading;
  async function create() {
    if (!allowed || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try { await onCreate(reservation, mode === "order" ? quote!.quoteHash : undefined); if (mode === "order") setCreated(true); else setOpen(false); }
    catch (caught) { if (mode === "order") setQuote(null); setError(caught instanceof Error ? caught.message : "لینک ایجاد نشد؛ اعضا را دوباره دریافت کنید."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <>
    <KoochButton type="button" variant={primary ? "primary" : "outline"} leftIcon={triggerIcon} onClick={() => setOpen(true)}>{orderOnly ? "لینک پرداخت سفارش" : "ارسال لینک پرداخت"}</KoochButton>
    <KoochDialog open={open} onOpenChange={value => { if (!inFlight.current) setOpen(value); }} title="دامنهٔ لینک پرداخت"
      size="sm" closeDisabled={busy} footer={<>
        <KoochButton type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{created ? "بستن" : "انصراف"}</KoochButton>
        {!created && <KoochButton type="button" disabled={!allowed || busy} loading={busy} onClick={() => void create()}>ایجاد لینک پرداخت</KoochButton>}
      </>}>
      <div className="grid min-w-0 gap-3 text-sm" dir="rtl" aria-busy={loading || busy}>
        {created ? <section aria-label="لینک پرداخت سفارش" className="grid min-w-0 gap-3">
          <p role="status">لینک پرداخت سفارش <bdi>{quote?.orderCode}</bdi> ایجاد شد.</p>
          {paymentLink && paymentLink.reservationId === id && Date.parse(paymentLink.expiresAtUtc) > Date.now()
            ? <><p>مهلت لینک: {formatDateTime(paymentLink.expiresAtUtc)}</p><ReservationPaymentLinkValue url={paymentLink.paymentLink} /></>
            : <p>لینک معتبر در اطلاعات فعلی در دسترس نیست؛ دوباره بررسی کنید.</p>}
        </section> : <>
        <fieldset className="grid gap-1" disabled={busy}>
          <legend className="mb-1 font-semibold">پرداخت برای</legend>
          {!orderOnly && <label className="flex min-h-11 items-center gap-2"><input type="radio" name="link-scope" checked={mode === "current"}
            disabled={!canLinkCurrent} onChange={() => setMode("current")} />فقط این رزرو</label>}
          <label className="flex min-h-11 items-center gap-2"><input type="radio" name="link-scope" checked={mode === "order"}
            onChange={() => setMode("order")} />کل ماندهٔ قابل پرداخت سفارش</label>
        </fieldset>
        {mode === "current" && <p>فقط رزرو <bdi>{reservation.reservationNumber}</bdi> در لینک قرار می‌گیرد.</p>}
        {loading && <p role="status">در حال بررسی اعضای سفارش…</p>}
        {error && <KoochAlert variant="destructive">{error}</KoochAlert>}
        {mode === "order" && quote && <>
          <p className="font-semibold">سفارش <bdi>{quote.orderCode}</bdi> · {toPersianDigits(quote.members.filter(row => row.included).length)} از {toPersianDigits(quote.members.length)} رزرو</p>
          <ul className="grid gap-2">{quote.members.map(row => <li key={row.reservationId} className="border-b border-border pb-2">
            <div className="flex flex-wrap justify-between gap-2"><bdi>{row.reservationNumber}</bdi>
              <span>{formatCurrency(row.amount, { currencyLabel: row.currencyLabel || currencyLabel })}</span></div>
            {!row.included && <p className="mt-1 text-muted-foreground">در این پرداخت نیست: {row.exclusionReason}</p>}
          </li>)}</ul>
          <p className="font-bold">مجموع قابل پرداخت: {formatCurrency(quote.totalAmount, { currencyLabel })}</p>
          {quote.expiresAtUtc && <p>مهلت لینک: {formatDateTime(quote.expiresAtUtc)}</p>}
          <p className="text-muted-foreground">مهلت رزروها تمدید نمی‌شود؛ رزروهای مستثنا با این لینک پرداخت یا تأیید نمی‌شوند.</p>
          {quote.blockingReason && <KoochAlert>{quote.blockingReason}</KoochAlert>}
        </>}
        <KoochButton type="button" variant="ghost" size="sm" disabled={loading || busy} onClick={() => void load()}>دریافت دوبارهٔ اعضا</KoochButton>
        </>}
      </div>
    </KoochDialog>
  </>;
}
