"use client";
import { ReservationCancellationTerms } from "@/components/reservations/ReservationCancellationTerms";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { KoochBadge } from "@/components/KoochBadge";
import {
  resolveSessionDestination,
  useAuthSession,
} from "@/components/auth/AuthSessionProvider";
import { KoochButton } from "@/components/KoochButton";
import { KoochCard } from "@/components/KoochCard";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochField, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import { KoochPageHeader } from "@/components/KoochPageHeader";
import { BookingSupportContact, useBookingSupportPhone } from "@/components/booking/BookingSupportContact";
import { PropertyPhoto } from "@/components/booking/PropertyPhoto";
import { useVoucher } from "@/components/reservations/vouchers/useVoucher";
import {
  type AccountCancellationReason,
  type AccountCancellationRequest,
  type AccountReservation,
  formatDate,
  formatDateTime,
  formatDuration,
  formatNumber,
  guestPaymentMessage,
  isPaymentEligible,
  statusLabels,
  statusVariant,
  usePaymentCountdown,
} from "@/lib/account-reservations";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { reservationTimelineLabel } from "@/lib/reservation-timeline";
import { apiRequest, ApiRequestError } from "@/lib/owner-api";
import { getGuestVoucher } from "@/lib/guest-voucher";
import styles from "./page.module.css";

const manualPaymentMethods: Record<string, string> = {
  CardToCard: "کارت‌به‌کارت", BankTransfer: "واریز بانکی", Paya: "پایا",
  Satna: "ساتنا", AccountTransfer: "انتقال حساب", Other: "سایر",
};
const cancellationReasons = [
  ["GuestRequest", "درخواست مهمان"],
  ["NonPayment", "عدم پرداخت"],
  ["NoAvailability", "نبود ظرفیت"],
  ["PropertyRuleConflict", "تعارض با قوانین اقامتگاه"],
  ["DuplicateReservation", "رزرو تکراری"],
  ["InvalidGuestInformation", "اطلاعات نامعتبر مهمان"],
  ["PropertyMaintenanceOrForceMajeure", "تعمیرات اقامتگاه / شرایط اضطراری"],
  ["AdministrativeCorrection", "اصلاح اداری"],
  ["Other", "سایر"],
  ["PaymentExpired", "پایان مهلت پرداخت"],
] as const satisfies readonly (readonly [AccountCancellationReason, string])[];

const cancellationReasonLabels = Object.fromEntries(cancellationReasons);
const cancellationRequestSchema = z.object({
  reason: z.string().min(1, "دلیل درخواست را انتخاب کنید.").refine(
    (value) => cancellationReasons.some(([reason]) => reason === value),
    "دلیل درخواست معتبر نیست.",
  ),
  message: z.string().max(2000, "پیام نمی‌تواند بیش از ۲۰۰۰ نویسه باشد."),
});

type CancellationRequestForm = z.infer<typeof cancellationRequestSchema>;

type DetailItemProps = {
  label: string;
  value: ReactNode;
};

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function VoucherAction({ reservationNumber }: { reservationNumber: string }) {
  const load = useCallback((signal: AbortSignal) => getGuestVoucher(reservationNumber, signal), [reservationNumber]);
  const { state, retry } = useVoucher(load);
  if (state.status === "loading") return <p className={styles.muted} role="status">در حال بررسی ووچر…</p>;
  if (state.status === "missing") return <p className={styles.muted}>برای این رزرو هنوز ووچری صادر نشده است.</p>;
  if (state.status === "error") return <div className={styles.message}>
    <p>{state.message}</p>
    <KoochButton size="sm" variant="outline" onClick={retry}>تلاش دوباره برای ووچر</KoochButton>
  </div>;
  if (!state.data.voucherNumber) return null;
  return <Link className={styles.outlineLink}
    href={`/account/reservations/${encodeURIComponent(reservationNumber)}/voucher`}>مشاهده ووچر</Link>;
}

function FinancialFollowUp() {
  const { phone, loading } = useBookingSupportPhone();
  return <div className={styles.message}>
    {phone || loading ? <BookingSupportContact phone={phone} loading={loading} />
      : <p>شماره تماس پشتیبانی کوچ فعلاً در دسترس نیست.</p>}
  </div>;
}

type GuestCashbackSummary = {
  status: string;
  amount: number;
  currency: string;
  eligibleAtUtc: string;
  grantedAtUtc: string | null;
  expiresAtUtc: string | null;
};

type GuestCashbackResponse = { cashback: GuestCashbackSummary | null };

function ReservationCashbackSection({ reservationNumber, currencyLabel }: { reservationNumber: string; currencyLabel: string }) {
  const [cashback, setCashback] = useState<GuestCashbackSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setCashback(null);
    void apiRequest<GuestCashbackResponse>(
      `/account/reservations/${encodeURIComponent(reservationNumber)}/cashback`,
    ).then((response) => {
      if (!active) return;
      if (response.cashback && !["Pending", "Granted", "Voided"].includes(response.cashback.status)) {
        throw new Error("وضعیت کش‌بک این رزرو قابل نمایش نیست.");
      }
      setCashback(response.cashback);
    }).catch((caught) => {
      if (active) setError(caught instanceof Error ? caught.message : "دریافت کش‌بک انجام نشد.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [reservationNumber, retry]);

  if (!loading && !error && !cashback) return null;

  return <KoochCard aria-label="کش‌بک رزرو" className="grid gap-3" padding="sm" variant="elevated">
    <h2 className="text-sm font-bold text-foreground">کش‌بک این رزرو</h2>
    {loading ? <p className="text-sm text-muted-foreground" role="status">در حال دریافت وضعیت کش‌بک…</p>
      : error ? <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground" role="alert">{error}</p>
        <KoochButton onClick={() => setRetry((value) => value + 1)} size="sm" variant="outline">
          تلاش دوباره برای کش‌بک
        </KoochButton>
      </div>
        : cashback && <div className="grid gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <KoochBadge variant={cashback.status === "Granted" ? "success" : "muted"}>
              {cashback.status === "Pending" ? "در انتظار" : cashback.status === "Granted"
                ? "اضافه‌شده به کیف پول" : "لغوشده / اعطا نشده"}
            </KoochBadge>
            <span className="font-bold tabular-nums text-foreground">
              {formatCurrency(cashback.amount, { showCurrency: false })} <span>{currencyLabel}</span>
            </span>
          </div>
          {cashback.status === "Pending" && <>
            <p className="text-muted-foreground">
              این مبلغ هنوز به کیف پول شما اضافه نشده است. پس از پایان اقامت، در صورت لغو نشدن رزرو، امکان افزودن آن فراهم می‌شود.
            </p>
            <p className="text-muted-foreground">زمان واجد شرایط شدن: <time dateTime={cashback.eligibleAtUtc}>{formatDateTime(cashback.eligibleAtUtc)}</time></p>
            <p className="text-muted-foreground">کش‌بک به‌صورت اعتبار غیرقابل‌برداشت به کیف پول اضافه می‌شود.</p>
          </>}
          {cashback.status === "Granted" && <>
            <p className="text-muted-foreground">این کش‌بک به‌صورت اعتبار غیرقابل‌برداشت به کیف پول شما اضافه شده است.</p>
            {cashback.grantedAtUtc && <p className="text-muted-foreground">زمان افزودن: <time dateTime={cashback.grantedAtUtc}>{formatDateTime(cashback.grantedAtUtc)}</time></p>}
            {cashback.expiresAtUtc && <p className="text-muted-foreground">تاریخ انقضا: <time dateTime={cashback.expiresAtUtc}>{formatDateTime(cashback.expiresAtUtc)}</time></p>}
            <Link className="justify-self-start text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/account/wallet">
              مشاهده کیف پول
            </Link>
          </>}
          {cashback.status === "Voided" && <p className="text-muted-foreground">
            کش‌بک این رزرو به دلیل لغو رزرو پیش از اعطا، به کیف پول اضافه نشد.
          </p>}
        </div>}
  </KoochCard>;
}

export default function AccountReservationDetailsPage() {
  const siteCurrencyLabel = useSiteCurrencyLabel();
  const router = useRouter();
  const session = useAuthSession();
  const { authenticated, loading: sessionLoading, workspaces } = session;
  const searchParams = useSearchParams();
  const reservationNumber = decodeURIComponent(
    useParams<{ reservationNumber: string }>().reservationNumber,
  );
  const [reservation, setReservation] = useState<AccountReservation | null>(
    null,
  );
  const currencyLabel = reservation?.currencyLabel?.trim() || siteCurrencyLabel;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancellationRequest, setCancellationRequest] = useState<AccountCancellationRequest | null>(null);
  const [requestLoading, setRequestLoading] = useState(true);
  const [requestError, setRequestError] = useState("");
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const submittingRef = useRef(false);
  const requestForm = useForm<CancellationRequestForm>({
    resolver: zodResolver(cancellationRequestSchema),
    defaultValues: { reason: "", message: "" },
  });
  const expiryRefreshStartedRef = useRef(false);
  const remainingSeconds = usePaymentCountdown(reservation);
  const paymentToken = searchParams.get("token");
  const paymentHref = paymentToken
    ? `/account/reservations/${encodeURIComponent(
        reservationNumber,
      )}/payment?token=${encodeURIComponent(paymentToken)}`
    : null;

  const loadReservation = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await apiRequest<AccountReservation>(
        `/account/reservations/${encodeURIComponent(reservationNumber)}`,
      );
      setReservation(response);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "خطا در دریافت جزئیات رزرو.",
      );
    } finally {
      setLoading(false);
    }
  }, [reservationNumber]);

  const loadCancellationRequest = useCallback(async () => {
    setRequestLoading(true);
    setRequestError("");
    try {
      const response = await apiRequest<AccountCancellationRequest>(
        `/account/reservations/${encodeURIComponent(reservationNumber)}/cancellation-request`,
      );
      setCancellationRequest(response);
      return response;
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 404) {
        setCancellationRequest(null);
        return null;
      }
      setRequestError(caught instanceof Error ? caught.message : "خطا در دریافت وضعیت درخواست لغو.");
      return null;
    } finally {
      setRequestLoading(false);
    }
  }, [reservationNumber]);

  function openRequestDialog() {
    requestForm.reset({ reason: "", message: "" });
    setSubmitError("");
    setRequestDialogOpen(true);
  }

  const submitCancellationRequest = requestForm.handleSubmit(async (values) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitError("");
    try {
      await apiRequest<AccountCancellationRequest>(
        `/account/reservations/${encodeURIComponent(reservationNumber)}/cancellation-request`,
        { method: "POST", body: JSON.stringify({
          reason: values.reason,
          message: values.message.trim() || null,
        }) },
      );
      setRequestDialogOpen(false);
      await Promise.all([loadReservation(), loadCancellationRequest()]);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 409) {
        const latest = await loadCancellationRequest();
        if (latest?.status === "Pending") {
          setRequestDialogOpen(false);
          return;
        }
      }
      setSubmitError(caught instanceof Error ? caught.message : "ثبت درخواست لغو انجام نشد.");
    } finally {
      submittingRef.current = false;
    }
  });

  useEffect(() => {
    if (sessionLoading) return;

    if (!authenticated) {
      router.replace("/login");
      return;
    }

    if (!workspaces.includes("account")) {
      router.replace(resolveSessionDestination(session));
      return;
    }

    void loadReservation();
    void loadCancellationRequest();
  }, [
    authenticated,
    loadReservation,
    loadCancellationRequest,
    router,
    session,
    sessionLoading,
    workspaces,
  ]);

  useEffect(() => {
    expiryRefreshStartedRef.current = false;
  }, [reservation?.paymentExpiresAtUtc, reservation?.reservationId]);

  useEffect(() => {
    if (
      reservation?.status !== "ApprovedAwaitingPayment" ||
      remainingSeconds !== 0 ||
      expiryRefreshStartedRef.current
    ) {
      return;
    }

    expiryRefreshStartedRef.current = true;
    void loadReservation();
  }, [loadReservation, remainingSeconds, reservation?.status]);

  const eligible = reservation ? isPaymentEligible(reservation) : false;
  const financial = reservation?.guestPaymentSummary;
  const receipts = financial?.manualReceipts ?? [];
  const pendingReceipts = receipts.filter((receipt) => receipt.verificationStatus === "PendingVerification");
  const historical = !!reservation && ["Cancelled", "Expired", "PaymentExpired"].includes(reservation.status);
  const canRequestCancellation = !!reservation && !["Cancelled", "PaymentExpired"].includes(reservation.status);
  const money = (amount: number | null | undefined, label = currencyLabel) =>
    amount == null ? "نامشخص" : formatCurrency(amount, { currencyLabel: label });
  const nextStepTitle = historical
    ? pendingReceipts.length ? "پیگیری رسید پرداخت" : "وضعیت این رزرو"
    : pendingReceipts.length ? "رسید شما در حال بررسی است"
    : reservation?.status === "PendingApproval" ? "در انتظار تأیید اقامتگاه"
    : reservation?.status === "ApprovedAwaitingPayment" ? "پیگیری پرداخت"
    : reservation && ["Confirmed", "Paid", "Completed"].includes(reservation.status) ? "اقامت شما ثبت و تأیید شده است"
    : "گام بعدی رزرو";

  return (
    <main className={styles.page} dir="rtl">
      <KoochPageHeader
        appearance="plain"
        eyebrow={<Link className={styles.backLink} href="/account/reservations">بازگشت به رزروها</Link>}
        title="جزئیات رزرو"
        description={<>شماره رزرو <bdi>{reservation?.reservationNumber ?? reservationNumber}</bdi>
          {reservation?.guestOrder?.includesAllReservations && reservation.guestOrder.reservations.length === 1 &&
            <> · سفارش <bdi>{reservation.guestOrder.orderCode}</bdi></>}
        </>}
        actions={reservation && <KoochBadge className={styles.statusBadge} data-tone={statusVariant(reservation.status)} variant={statusVariant(reservation.status)}>
          {statusLabels[reservation.status] ?? reservation.status}
        </KoochBadge>}
      />

      {error && <KoochCard className={styles.error} padding="sm">
        <p className="text-sm text-destructive" role="alert">{error}</p>
        <KoochButton variant="outline" size="sm" onClick={() => void loadReservation()}>تلاش دوباره</KoochButton>
      </KoochCard>}

      {loading && !reservation ? <KoochCard padding="sm">
        <p className={styles.muted} role="status">در حال بارگذاری جزئیات رزرو…</p>
      </KoochCard> : reservation ? (
        <div className={styles.layout}>
          <KoochCard className={styles.stay} aria-label="اقامت">
            <div className={styles.propertyHeading}>
              <div className={styles.propertyThumbnail}>
                <PropertyPhoto alt={reservation.propertyName} fill sizes="80px"
                  className={styles.propertyPhoto} sources={[reservation.propertyCoverImageUrl]} />
              </div>
              <div>
                <h2>{reservation.propertySlug
                  ? <Link href={`/properties/${encodeURIComponent(reservation.propertySlug)}`}>{reservation.propertyName}</Link>
                  : reservation.propertyName}</h2>
                <p className={styles.room}>{reservation.roomName || reservation.roomTypeName}</p>
              </div>
            </div>
            <dl className={styles.dates}>
              <DetailItem label="ورود" value={<time dateTime={reservation.checkInDate}>{formatDate(reservation.checkInDate)}</time>} />
              <DetailItem label="خروج" value={<time dateTime={reservation.checkOutDate}>{formatDate(reservation.checkOutDate)}</time>} />
            </dl>
            <ul className={styles.occupancy} aria-label="جزئیات اقامت">
              <li><strong>{formatNumber(reservation.nightsCount)}</strong><span>شب</span></li>
              <li><strong>{formatNumber(reservation.adults)}</strong><span>بزرگسال</span></li>
              <li><strong>{formatNumber(reservation.children)}</strong><span>کودک</span></li>
              <li><strong>{formatNumber(reservation.roomCount)}</strong><span>اتاق</span></li>
            </ul>
          </KoochCard>

          <KoochCard className={styles.next} aria-label="گام بعدی">
            <h2>{nextStepTitle}</h2>
            <p className={styles.message} role="status">{guestPaymentMessage(reservation)}</p>
            {reservation.status === "ApprovedAwaitingPayment" && reservation.paymentExpiresAtUtc && (
              <dl className={styles.deadline}>
                <dt>مهلت اصلی پرداخت</dt>
                <dd><time dateTime={reservation.paymentExpiresAtUtc}>{formatDateTime(reservation.paymentExpiresAtUtc)}</time></dd>
                <dd>{reservation.isPaymentExpired || remainingSeconds === 0
                  ? "مهلت اصلی پرداخت تمام شده است."
                  : "زمان باقی‌مانده: " + formatDuration(remainingSeconds)}</dd>
              </dl>
            )}
            <div className={styles.actions}>
              {!historical && eligible && paymentHref ? (
                <Link className={styles.primaryLink} href={paymentHref}>ادامه پرداخت</Link>
              ) : !historical && eligible ? (
                <p className={styles.muted}>برای پرداخت از لینک ارسال‌شده استفاده کنید. لینک پرداخت در این صفحه موجود نیست.</p>
              ) : !historical && financial?.canPayOrder && reservation.guestOrder ? (
                <Link className={styles.primaryLink}
                  href={"/account/booking-sessions/" + encodeURIComponent(reservation.guestOrder.orderCode)}>
                  بررسی پرداخت سفارش
                </Link>
              ) : null}
              {["Confirmed", "Paid", "Completed", "Cancelled"].includes(reservation.status) && (
                <VoucherAction key={reservation.reservationNumber} reservationNumber={reservation.reservationNumber} />
              )}
              {historical && pendingReceipts.length > 0 && <FinancialFollowUp />}
            </div>
          </KoochCard>

          <KoochCard className={styles.finance} aria-label="خلاصه مالی">
            <h2>خلاصه مالی</h2>
            <dl className={styles.total}>
              <div><dt>مبلغ رزرو</dt><dd>{money(reservation.finalAmount ?? reservation.totalPrice)}</dd></div>
            </dl>
            <dl className={styles.moneyRows}>
              <DetailItem label="پرداخت تأییدشده" value={money(financial?.confirmedPaidAmount ?? reservation.paidAmount)} />
              <DetailItem label="رسید در انتظار بررسی (تأییدنشده)" value={money(financial?.pendingReviewAmount)} />
              <DetailItem label={historical ? "مانده تاریخی (غیرقابل پرداخت)" : "مانده پرداخت‌نشده"}
                value={money(financial?.unpaidAmount ?? reservation.remainingAmount)} />
              <DetailItem label="مبلغ قابل پرداخت در حال حاضر" value={money(financial?.collectibleAmount)} />
            </dl>
            {historical && <p className={styles.muted}>ماندهٔ بالا سابقهٔ این رزرو است، نه درخواست پرداخت.</p>}
            {pendingReceipts.map((receipt, index) => <div className={styles.reviewNotice} key={index}>
              <KoochBadge className={styles.statusBadge} data-tone="warning" variant="warning">در انتظار بررسی رسید</KoochBadge>
              {receipt.hasActiveReviewProtection ? <p>
                حفاظت موقت رزرو در زمان بررسی رسید تا {formatDateTime(receipt.reviewProtectionExpiresAtUtc)} فعال است؛ مهلت اصلی پرداخت تغییر نکرده است.
              </p> : <p>این رسید حفاظت فعال برای رزرو ندارد و نیازمند پیگیری مالی است.</p>}
            </div>)}
            <details className={styles.disclosure}>
              <summary>سوابق پرداخت و رسیدها</summary>
              <div role="region" aria-label="رسیدهای پرداخت">
                <p className={styles.muted}>مبالغ مربوط به همین رزرو هستند، نه مجموع سفارش. رسید تأییدنشده، پرداخت قطعی نیست.</p>
                {receipts.length > 0 ? <ul className={styles.receipts}>
                  {receipts.map((receipt, index) => <li className={styles.receipt} key={index}>
                    <div className={styles.receiptHeading}>
                      <strong>{money(receipt.amount, receipt.currencyLabel || currencyLabel)}</strong>
                      <KoochBadge className={styles.statusBadge} data-tone={receipt.verificationStatus === "PendingVerification" ? "warning" : undefined}
                        variant={receipt.verificationStatus === "Approved" ? "success" : receipt.verificationStatus === "Rejected" ? "destructive" : "warning"}>
                        {receipt.verificationStatus === "Approved" ? "رسید تأییدشده" : receipt.verificationStatus === "Rejected" ? "رسید ردشده" : "در انتظار بررسی رسید"}
                      </KoochBadge>
                    </div>
                    <dl className={styles.facts}>
                      <DetailItem label="روش پرداخت" value={manualPaymentMethods[receipt.method] ?? receipt.method} />
                      <DetailItem label="زمان ثبت رسید" value={<time dateTime={receipt.registeredAtUtc}>{formatDateTime(receipt.registeredAtUtc)}</time>} />
                      {receipt.reference && <DetailItem label="بخش پایانی شماره پیگیری" value={<bdi>{receipt.reference}</bdi>} />}
                      {receipt.reviewProtectionExpiresAtUtc && <DetailItem label="پایان بازهٔ حفاظت بررسی"
                        value={formatDateTime(receipt.reviewProtectionExpiresAtUtc)} />}
                    </dl>
                  </li>)}
                </ul> : <p className={styles.muted}>رسید دستی برای نمایش موجود نیست. پرداخت‌های تأییدشده در خلاصهٔ مالی آمده‌اند.</p>}
                {reservation.status !== "ApprovedAwaitingPayment" && reservation.paymentExpiresAtUtc && <dl className={styles.facts}>
                  <DetailItem label="مهلت اصلی پرداخت (سابقه)" value={formatDateTime(reservation.paymentExpiresAtUtc)} />
                </dl>}
              </div>
            </details>
          </KoochCard>

          <KoochCard className={styles.management} aria-label="اطلاعات و مدیریت رزرو">
            <h2>اطلاعات و مدیریت رزرو</h2>
            <details className={styles.disclosure}>
              <summary>مهمان و اتاق</summary>
              <div>
                <dl className={styles.facts}>
                  {reservation.guestFullName && <DetailItem label="نام مهمان" value={reservation.guestFullName} />}
                  {reservation.guestMobile && <DetailItem label="شماره تماس مهمان" value={<bdi>{reservation.guestMobile}</bdi>} />}
                  {reservation.guestEmail && <DetailItem label="ایمیل مهمان" value={<bdi>{reservation.guestEmail}</bdi>} />}
                  <DetailItem label="نوع اتاق" value={reservation.roomTypeName} />
                  {reservation.roomName && <DetailItem label="اتاق" value={reservation.roomName} />}
                  {reservation.ratePlanName && <DetailItem label="طرح اقامت" value={reservation.ratePlanName} />}
                  {reservation.mealPlanName && <DetailItem label="وعدهٔ غذایی" value={reservation.mealPlanName} />}
                </dl>
                {!reservation.guestFullName && !reservation.guestMobile && !reservation.guestEmail && (
                  <p className={styles.muted}>اطلاعات هویتی مهمان در دادهٔ قابل نمایش این رزرو موجود نیست.</p>
                )}
              </div>
            </details>

            <details className={styles.disclosure} open={!!cancellationRequest || !!requestError}>
              <summary>شرایط و درخواست لغو</summary>
              <div className={styles.cancellationContent}>
                <ReservationCancellationTerms policy={reservation.cancellationPolicySnapshot?.policy}
                  captured={!!reservation.cancellationPolicySnapshot?.capturedAtUtc} />
                <p className={styles.muted}>ثبت درخواست به معنی لغو قطعی یا اجرای بازپرداخت نیست.</p>
                {reservation.cancellationReason && <dl className={styles.facts}>
                  <DetailItem label="دلیل ثبت‌شدهٔ لغو" value={cancellationReasonLabels[reservation.cancellationReason] ?? reservation.cancellationReason} />
                  {reservation.cancelledAtUtc && <DetailItem label="زمان لغو" value={formatDateTime(reservation.cancelledAtUtc)} />}
                </dl>}
                {requestLoading ? <p className={styles.muted}>در حال دریافت وضعیت درخواست...</p> : requestError ? (
                  <div className={styles.error}>
                    <p className="text-sm text-destructive" role="alert">{requestError}</p>
                    <KoochButton onClick={() => void loadCancellationRequest()} size="sm" variant="outline">تلاش دوباره</KoochButton>
                  </div>
                ) : cancellationRequest ? (
                  <>
                    <KoochBadge className={styles.statusBadge} data-tone={cancellationRequest.status === "Pending" ? "warning" : undefined}
                      variant={cancellationRequest.status === "Pending" ? "warning" : "muted"}>
                      {cancellationRequest.status === "Pending" ? "درخواست لغو در حال بررسی است"
                        : cancellationRequest.status === "Rejected" ? "درخواست لغو رد شد" : "درخواست لغو انجام شد"}
                    </KoochBadge>
                    {cancellationRequest.status === "Pending" && reservation.status !== "Cancelled" && (
                      <p className={styles.muted}>درخواست لغو ثبت شده است، اما رزرو هنوز لغو نشده است.</p>
                    )}
                    <dl className={styles.facts}>
                      <DetailItem label="دلیل درخواست" value={cancellationReasonLabels[cancellationRequest.reason] ?? cancellationRequest.reason} />
                      <DetailItem label="زمان درخواست" value={formatDateTime(cancellationRequest.requestedAtUtc)} />
                      {cancellationRequest.message && <DetailItem label="پیام شما" value={cancellationRequest.message} />}
                      {cancellationRequest.resolvedAtUtc && <DetailItem label="زمان بررسی" value={formatDateTime(cancellationRequest.resolvedAtUtc)} />}
                    </dl>
                    {cancellationRequest.status === "Rejected" && canRequestCancellation && (
                      <KoochButton onClick={openRequestDialog} size="sm" variant="outline">درخواست لغو رزرو</KoochButton>
                    )}
                  </>
                ) : canRequestCancellation ? (
                  <KoochButton onClick={openRequestDialog} size="sm" variant="outline">درخواست لغو رزرو</KoochButton>
                ) : <p className={styles.muted}>{reservation.status === "Cancelled"
                  ? "این رزرو لغو شده است." : "برای رزروی که مهلت پرداخت آن گذشته است، درخواست لغو از این صفحه قابل ثبت نیست."}</p>}
              </div>
            </details>

            <details className={styles.disclosure}>
              <summary>فعالیت‌ها و یادداشت‌ها</summary>
              <div>
                <dl className={styles.facts}>
                  <DetailItem label="تاریخ ثبت رزرو" value={formatDateTime(reservation.createdAtUtc)} />
                </dl>
                {reservation.notes && <p className={styles.note}>{reservation.notes}</p>}
                {reservation.timeline?.length ? <ol className={styles.history}>
                  {reservation.timeline.map((event, index) => <li key={index}>
                    <div>
                      <strong>{event.type === "StatusChanged" && event.status
                        ? statusLabels[event.status] ?? event.status
                        : reservationTimelineLabel(event.type)}</strong>
                      {event.type !== "StatusChanged" && event.status && <p>{statusLabels[event.status] ?? event.status}</p>}
                      {event.cancellationReason && <p>{cancellationReasonLabels[event.cancellationReason] ?? event.cancellationReason}</p>}
                      {event.oldAmount != null && <p>مبلغ پیشین: {money(event.oldAmount)}</p>}
                      {event.newAmount != null && <p>مبلغ جدید: {money(event.newAmount)}</p>}
                    </div>
                    <time dateTime={event.timestampUtc}>{formatDateTime(event.timestampUtc)}</time>
                  </li>)}
                </ol> : <p className={styles.muted}>فعالیت دیگری برای نمایش در دادهٔ این رزرو موجود نیست.</p>}
              </div>
            </details>
          </KoochCard>

          {reservation.guestOrder && (reservation.guestOrder.reservations.length > 1 || !reservation.guestOrder.includesAllReservations) && (
            <KoochCard className={styles.order} aria-label="رزروهای مرتبط">
              <h2>سفارش <bdi>{reservation.guestOrder.orderCode}</bdi></h2>
              <p className={styles.muted}>{reservation.guestOrder.includesAllReservations
                ? formatNumber(reservation.guestOrder.reservations.length) + " رزرو مرتبط با این سفارش"
                : "فقط رزروهای متعلق به حساب شما نمایش داده می‌شوند؛ این فهرست تمام اعضای سفارش نیست."}</p>
              <ul className={styles.members}>
                {reservation.guestOrder.reservations.map((member) => <li key={member.reservationNumber}>
                  <div>
                    {member.reservationNumber === reservation.reservationNumber
                      ? <strong><bdi>{member.reservationNumber}</bdi> · این رزرو</strong>
                      : <Link href={"/account/reservations/" + encodeURIComponent(member.reservationNumber)}><bdi>{member.reservationNumber}</bdi></Link>}
                    <span className={styles.muted}>{member.roomTypeName}</span>
                  </div>
                  <KoochBadge className={styles.statusBadge} data-tone={statusVariant(member.status)} variant={statusVariant(member.status)}>{statusLabels[member.status] ?? member.status}</KoochBadge>
                </li>)}
              </ul>
            </KoochCard>
          )}

          {reservation.reservationNumber === reservationNumber && <div className={styles.cashback}>
            <ReservationCashbackSection key={reservationNumber} reservationNumber={reservationNumber} currencyLabel={currencyLabel} />
          </div>}
        </div>
      ) : !error && !loading ? <KoochCard padding="sm">
        <p className={styles.muted}>رزرو پیدا نشد.</p>
      </KoochCard> : null}

      <KoochDialog
        closeDisabled={requestForm.formState.isSubmitting}
        description="ثبت این درخواست به معنی لغو شدن رزرو نیست. درخواست شما توسط پشتیبانی بررسی خواهد شد."
        footer={<>
          <KoochButton disabled={requestForm.formState.isSubmitting} onClick={() => setRequestDialogOpen(false)} variant="outline">
            انصراف
          </KoochButton>
          <KoochButton form="guest-cancellation-request-form" loading={requestForm.formState.isSubmitting} type="submit">
            ثبت درخواست
          </KoochButton>
        </>}
        onOpenChange={(nextOpen) => {
          if (!requestForm.formState.isSubmitting) setRequestDialogOpen(nextOpen);
        }}
        open={requestDialogOpen}
        size="sm"
        title="درخواست لغو رزرو"
      >
        <form className="grid gap-4" id="guest-cancellation-request-form" onSubmit={submitCancellationRequest}>
          <Controller control={requestForm.control} name="reason" render={({ field }) => (
            <KoochField error={requestForm.formState.errors.reason?.message} label="دلیل درخواست" required>
              <KoochSelect name={field.name} onBlur={field.onBlur} onChange={field.onChange} value={field.value}>
                <option value="">انتخاب دلیل</option>
                {cancellationReasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </KoochSelect>
            </KoochField>
          )} />
          <Controller control={requestForm.control} name="message" render={({ field }) => (
            <KoochField error={requestForm.formState.errors.message?.message} label="پیام (اختیاری)">
              <KoochTextarea maxLength={2000} name={field.name} onBlur={field.onBlur}
                onChange={field.onChange} rows={3} value={field.value} />
            </KoochField>
          )} />
          {submitError && <p className="text-sm text-destructive" role="alert">{submitError}</p>}
        </form>
      </KoochDialog>
    </main>
  );
}
