"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochCard } from "@/components/KoochCard";
import { KoochPageHeader } from "@/components/KoochPageHeader";
import { formatDate, formatDateTime, formatDuration, statusLabels, statusVariant } from "@/lib/account-reservations";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { useReservationPaymentCountdown } from "@/lib/reservation-countdown";

type Preparation = {
  isValid: boolean; canInitiate: boolean; invalidReason?: string | null; message: string;
  reservationId?: number | null; reservationNumber: string; propertyName: string; roomTypeName: string;
  checkInDate?: string | null; checkOutDate?: string | null; status?: string | null;
  totalPrice: number; paidAmount: number; pendingReviewAmount: number; remainingAmount: number;
  currencyLabel?: string | null; paymentExpiresAtUtc?: string | null; remainingPaymentSeconds?: number | null;
  paymentId?: number | null; paymentState?: string | null;
  isAggregate?: boolean; orderCode?: string | null;
  members?: { reservationId: number; reservationNumber: string; propertyName: string; roomTypeName: string;
    checkInDate: string; checkOutDate: string; amount: number; currencyLabel: string; included: boolean;
    exclusionReason: string | null; status: string }[];
};
const outcomeMessages: Record<string, string> = {
  confirmed: "پرداخت تأیید شد و رزرو شما قطعی است.",
  paid: "پرداخت ثبت شده است؛ وضعیت فعلی رزرو را در جزئیات بررسی کنید.",
  failed: "پرداخت ناموفق بود و رزرو تأیید نشد. در صورت باقی‌بودن مهلت می‌توانید دوباره تلاش کنید.",
  capacity_lost: "وجه دریافت شد، اما ظرفیت از دست رفته است؛ رزرو تأیید نشده و پیگیری مالی لازم است.",
  financial_follow_up: "نتیجهٔ موفق این پرداخت دریافت شده، اما روی رزرو اعمال نشده است؛ دوباره پرداخت نکنید و موضوع را با پشتیبانی پیگیری کنید.",
};

export default function ReservationPaymentPage() {
  const number = useParams<{ reservationNumber: string }>().reservationNumber;
  const token = useSearchParams().get("token") ?? "";
  const [preparation, setPreparation] = useState<Preparation | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"continue" | "success" | "failure" | null>(null);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<{ state: string; message: string } | null>(null);
  const inFlight = useRef(false);
  const readId = useRef(0);
  const currencyLabel = useSiteCurrencyLabel(preparation?.currencyLabel);
  const base = `/api/backend/account/reservations/${encodeURIComponent(number)}/payment`;
  const query = new URLSearchParams({ token }).toString();
  const remainingSeconds = useReservationPaymentCountdown(preparation?.isValid === true,
    preparation?.paymentExpiresAtUtc, preparation?.remainingPaymentSeconds, preparation?.reservationId ?? number);
  const payable = preparation?.isValid === true && preparation.canInitiate && remainingSeconds !== 0;
  const activeAttempt = payable && preparation?.paymentId && preparation.paymentState === "pending";

  const load = useCallback(async () => {
    const requestId = ++readId.current;
    setLoading(true); setError("");
    try {
      const response = await fetch(`${base}?${query}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.message ?? "بررسی لینک پرداخت انجام نشد.");
      if (requestId === readId.current) setPreparation(body as Preparation);
    } catch (caught) {
      if (requestId === readId.current) { setPreparation(null); setError(caught instanceof Error ? caught.message : "بررسی لینک پرداخت انجام نشد."); }
    } finally { if (requestId === readId.current) setLoading(false); }
  }, [base, query]);

  useEffect(() => {
    setPreparation(null); setOutcome(null);
    void load();
    return () => { readId.current++; };
  }, [load]);
  useEffect(() => {
    if (remainingSeconds === 0 && preparation?.isValid) void load();
  }, [load, remainingSeconds, preparation?.isValid]);

  async function act(succeeded?: boolean) {
    if (!payable || inFlight.current) return;
    inFlight.current = true; setBusy(succeeded === undefined ? "continue" : succeeded ? "success" : "failure"); setError(""); setOutcome(null);
    try {
      const simulation = succeeded !== undefined;
      const path = simulation
        ? `/api/backend/dev/reservations/${encodeURIComponent(number)}/mock-payment?${query}`
        : `${base}/continue?${query}`;
      const response = await fetch(path, simulation ? {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: preparation?.paymentId, succeeded }),
      } : { method: "POST" });
      const body = await response.json();
      if (!response.ok || (!simulation && !body.isValid)) throw new Error(body?.message ?? "پرداخت انجام نشد.");
      if (simulation) setOutcome(body as { state: string; message: string });
      await load();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "پرداخت انجام نشد.";
      await load(); setError(message);
    } finally { inFlight.current = false; setBusy(null); }
  }

  const state = outcome?.state ?? preparation?.paymentState;
  const message = outcome?.message ?? (state ? outcomeMessages[state] : null);
  return <main className="mx-auto grid w-full max-w-2xl min-w-0 gap-4 px-4 py-5 text-foreground" dir="rtl">
    <KoochPageHeader appearance="plain" eyebrow="رزرو مهمان" title="پرداخت رزرو" description={<bdi>{number}</bdi>} actions={
      <Link className="inline-flex min-h-11 items-center rounded text-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        href={`/account/reservations/${encodeURIComponent(number)}`}>جزئیات رزرو</Link>} />
    {loading && !preparation && <p role="status" className="text-sm text-muted-foreground">در حال بررسی لینک پرداخت…</p>}
    {error && <KoochAlert variant="destructive" title="پرداخت انجام نشد">{error}</KoochAlert>}
    {message && <KoochAlert variant={state === "confirmed" || state === "paid" ? "success" : "warning"} title="نتیجهٔ پرداخت">{message}</KoochAlert>}
    {preparation && <KoochCard className="grid min-w-0 gap-4" padding="md">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid min-w-0 gap-1"><h2 className="break-words text-lg font-bold">{preparation.isAggregate ? <>پرداخت سفارش <bdi>{preparation.orderCode}</bdi></> : preparation.propertyName || "وضعیت لینک پرداخت"}</h2>
          {!preparation.isAggregate && preparation.roomTypeName && <p className="text-sm text-muted-foreground">{preparation.roomTypeName}</p>}</div>
        {!preparation.isAggregate && preparation.status && <KoochBadge variant={statusVariant(preparation.status)}>{statusLabels[preparation.status] ?? preparation.status}</KoochBadge>}
      </div>
      {preparation.isAggregate && <section aria-label="رزروهای سفارش" className="grid gap-2 text-sm">
        <p className="text-muted-foreground">این پرداخت فقط شامل رزروهای مشخص‌شده است؛ وضعیت هر رزرو مستقل است.</p>
        <ul className="grid gap-3">{preparation.members?.map(member => <li key={member.reservationId} className="grid min-w-0 gap-1 border-b border-border pb-3">
          <div className="flex flex-wrap justify-between gap-2"><bdi className="font-semibold">{member.reservationNumber}</bdi>
            <KoochBadge variant={statusVariant(member.status)}>{statusLabels[member.status] ?? member.status}</KoochBadge></div>
          <p className="break-words">{member.propertyName} · {member.roomTypeName}</p>
          <div className="flex flex-wrap justify-between gap-2 text-muted-foreground"><span>ورود: {formatDate(member.checkInDate)} · خروج: {formatDate(member.checkOutDate)}</span>
            <span>{formatCurrency(member.amount, { currencyLabel: member.currencyLabel || currencyLabel })}</span></div>
          {!member.included && <p className="text-muted-foreground">در این پرداخت نیست: {member.exclusionReason}</p>}
        </li>)}</ul>
      </section>}
      {!preparation.isAggregate && preparation.checkInDate && <dl className="grid grid-cols-2 gap-3 border-y border-border py-3 text-sm">
        <div><dt className="text-xs text-muted-foreground">ورود</dt><dd className="mt-1 font-semibold">{formatDate(preparation.checkInDate)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">خروج</dt><dd className="mt-1 font-semibold">{formatDate(preparation.checkOutDate)}</dd></div>
      </dl>}
      {preparation.propertyName && <dl className="grid gap-2 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><dt>{payable ? "مبلغ قابل پرداخت" : "ماندهٔ ثبت‌شدهٔ رزرو"}</dt><dd className="font-bold">{formatCurrency(preparation.remainingAmount, { currencyLabel })}</dd></div>
        {preparation.paidAmount > 0 && <div className="flex flex-wrap justify-between gap-2"><dt>پرداخت تأییدشده</dt><dd>{formatCurrency(preparation.paidAmount, { currencyLabel })}</dd></div>}
        {preparation.paymentExpiresAtUtc && <div><dt className="text-xs text-muted-foreground">مهلت اصلی پرداخت</dt>
          <dd>{formatDateTime(preparation.paymentExpiresAtUtc)}{preparation.isValid && <> · {formatDuration(remainingSeconds)}</>}</dd></div>}
      </dl>}
      {preparation.pendingReviewAmount > 0 && <KoochAlert variant="warning">رسید دستی به مبلغ {formatCurrency(preparation.pendingReviewAmount, { currencyLabel })} در انتظار بررسی است و پرداخت قطعی نیست. پیش از پرداخت دوباره، وضعیت رسید را بررسی کنید.</KoochAlert>}
      {!preparation.isValid ? <p role="status" className="text-sm leading-7">{preparation.invalidReason}</p>
        : <p className="text-sm leading-7 text-muted-foreground">{preparation.message}</p>}
      {activeAttempt ? <section aria-label="درگاه آزمایشی" className="grid gap-3 border-t border-border pt-3">
        <h3 className="text-sm font-bold">درگاه آزمایشی</h3>
        <p className="text-sm text-muted-foreground">هیچ اطلاعات بانکی وارد نکنید؛ این مرحله فقط نتیجهٔ آزمایشی را از مسیر تأیید سرور ثبت می‌کند و وجه واقعی دریافت نمی‌شود.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <KoochButton disabled={busy !== null || loading} loading={busy === "success"} onClick={() => void act(true)}>پرداخت موفق آزمایشی</KoochButton>
          <KoochButton variant="outline" disabled={busy !== null || loading} loading={busy === "failure"} onClick={() => void act(false)}>شکست پرداخت آزمایشی</KoochButton>
        </div>
      </section> : payable && <KoochButton disabled={busy !== null || loading} loading={busy === "continue"} onClick={() => void act()}>
        {state === "failed" ? "تلاش دوباره برای پرداخت" : "ادامه پرداخت"}</KoochButton>}
    </KoochCard>}
    <KoochButton className="justify-self-start" variant="ghost" size="sm" disabled={loading || busy !== null} onClick={() => void load()}>بررسی دوبارهٔ وضعیت</KoochButton>
  </main>;
}
