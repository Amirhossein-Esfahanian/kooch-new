"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochCard } from "@/components/KoochCard";
import { KoochPageHeader } from "@/components/KoochPageHeader";
import { KoochCheckbox } from "@/components/KoochFormControls";
import { BookingSupportContact, useBookingSupportPhone } from "@/components/booking/BookingSupportContact";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import {
  bookingModePresentation,
  countBookingNights,
  formatBookingCountdown,
  formatBookingDate,
  formatBookingDeadline,
} from "@/components/booking/booking-display";
import {
  fetchAccountBookingSession,
  acknowledgeReceptionCoordination,
  fetchAccountPaymentProviders,
  initiateAccountBookingSessionPayment,
  type AccountBookingSession,
  type AccountPaymentProviderOption,
} from "@/lib/booking-sessions";
import { statusLabels, statusVariant } from "@/lib/account-reservations";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import {
  bindPaymentProviderForCurrentAttempt,
  getBoundPaymentFundingForCurrentAttempt,
  paymentAttemptScope,
  restoreAuthorizedPaymentAttemptScope,
} from "@/lib/payment-idempotency";
import { apiRequest } from "@/lib/owner-api";
import { getBookingSessionPaymentEligibility, isBookingSessionFundingConfirmed } from "@/lib/booking-payment-eligibility";
import { useReservationPaymentCountdown } from "@/lib/reservation-countdown";
import { CheckoutIdentityStep } from "@/components/booking/CheckoutIdentityStep";
import { isDirectSessionForProperty, type DirectSessionProperty } from "@/lib/property-booking-session";


export function BookingSessionDetail({ directProperty }: { directProperty?: DirectSessionProperty }) {
  const { sessionCode } = useParams<{ sessionCode: string }>();
  const auth = useAuthSession();
  return <BookingSessionDetailContent key={`${sessionCode}:${auth.user?.userId ?? "anonymous"}:${auth.authenticated}:${directProperty?.id ?? "account"}:${directProperty?.slug ?? ""}`} directProperty={directProperty} />;
}

function BookingSessionDetailContent({ directProperty }: { directProperty?: DirectSessionProperty }) {
  const { sessionCode } = useParams<{ sessionCode: string }>();
  const router = useRouter();
  const auth = useAuthSession();
  const siteCurrencyLabel = useSiteCurrencyLabel();
  const support = useBookingSupportPhone();
  const paymentLock = useRef(false);
  const scopeVersion = useRef(0);
  const scopeActive = useRef(false);
  useLayoutEffect(() => {
    scopeActive.current = auth.authenticated && !auth.loading;
    scopeVersion.current += 1;
    setInitiatingPayment(paymentLock.current);
    return () => { scopeActive.current = false; scopeVersion.current += 1; };
  }, [auth.authenticated, auth.loading]);
  const acknowledgementLock = useRef(false);
  const [coordinationChecked, setCoordinationChecked] = useState(false);
  const [savingCoordination, setSavingCoordination] = useState(false);
  const [coordinationError, setCoordinationError] = useState("");
  const [loadedSession, setSession] = useState<AccountBookingSession | null>(null);
  // Missing attribution (including an older API response) must fail closed.
  const session = loadedSession?.sessionCode === sessionCode && (!directProperty ||
    isDirectSessionForProperty(loadedSession, sessionCode, directProperty)) ? loadedSession : null;
  const currencyLabel = session?.currencyLabel?.trim() || siteCurrencyLabel;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [initiatingPayment, setInitiatingPayment] = useState(false);
  const [paymentProviders, setPaymentProviders] = useState<
    AccountPaymentProviderOption[]
  >([]);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [providersError, setProvidersError] = useState("");
  const [selectedProviderKey, setSelectedProviderKey] = useState("");
  const [boundFunding, setBoundFunding] = useState<ReturnType<typeof getBoundPaymentFundingForCurrentAttempt>>(null);
  const boundProviderKey = boundFunding?.providerKey ?? null;
  const attemptScope = paymentAttemptScope(sessionCode, auth.user?.userId);
  const [useWallet, setUseWallet] = useState(false);
  const [walletBalance, setWalletBalance] = useState<CheckoutWalletBalance | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [walletRefresh, setWalletRefresh] = useState(0);
  const [fundingNotice, setFundingNotice] = useState("");
  const walletEligible = session?.isWalletPaymentEligible === true;
  const coordinationPending = Boolean(session?.receptionCoordinationRequired &&
    !session.receptionCoordinationAcknowledgedAtUtc);
  const paymentEligibility = session
    ? getBookingSessionPaymentEligibility(session)
    : null;
  const isContinuationAvailable = paymentEligibility?.isContinuation ?? false;
  const paymentDeadlineUtc = paymentEligibility?.deadlineUtc ?? null;
  const approvalDeadlineUtc =
    session?.summary.earliestApprovalDeadlineUtc ?? null;
  const remainingPaymentSeconds = useReservationPaymentCountdown(
    Boolean(paymentDeadlineUtc),
    paymentDeadlineUtc,
    undefined,
    session?.sessionCode,
  );
  const remainingApprovalSeconds = useReservationPaymentCountdown(
    Boolean(session?.summary.hasPendingApprovals && approvalDeadlineUtc),
    approvalDeadlineUtc,
    undefined,
    `${session?.sessionCode ?? sessionCode}:approval`,
  );
  const sessionBookingMode = session?.reservations.some(
    (reservation) => reservation.approvalExpiresAtUtc !== null,
  )
    ? "OnRequest"
    : "Instant";
  const paymentDeadlineReached = remainingPaymentSeconds === 0;
  const canInitiateContinuation = Boolean(
    isContinuationAvailable &&
    (session?.summary.payableReservationCount ?? 0) > 0 &&
    paymentDeadlineUtc &&
    remainingPaymentSeconds !== null &&
    remainingPaymentSeconds > 0,
  );
  const canInitiatePayment = Boolean(
    (session?.summary.isPaymentReady || canInitiateContinuation) &&
    !paymentDeadlineReached,
  );
  const payableAmount = session?.summary.payableAmount ?? 0;
  const walletAmount = boundFunding?.walletAmount ??
    (walletEligible && useWallet && walletBalance?.currency === session?.currency
      ? Math.min(walletBalance.balance, payableAmount) : 0);
  const reviewedPayable = boundFunding?.payableAmount ?? payableAmount;
  const gatewayAmount = reviewedPayable - walletAmount;
  const walletOnly = walletAmount > 0 && gatewayAmount === 0;
  const paymentDueAmount = walletOnly ? walletAmount : gatewayAmount;
  const paymentDueLabel = walletOnly ? "مبلغ پرداخت از کیف پول" : walletAmount > 0 ? "مبلغ پرداخت در درگاه" : "مبلغ قابل پرداخت";
  const canRetryFunding = Boolean(boundFunding && session && !isBookingSessionFundingConfirmed(session));
  const paymentActionAvailable = canInitiatePayment || canRetryFunding;
  const fundingDisabled = !canRetryFunding && (coordinationPending ||
    !Number.isFinite(payableAmount) || payableAmount <= 0 ||
    (useWallet && walletEligible && (walletLoading || !walletBalance || Boolean(walletError))));
  const paymentActionLabel =
    walletOnly ? "پرداخت از کیف پول" : selectedProviderKey === "internal-test"
      ? "پرداخت آزمایشی"
      : session?.payment?.status === "Failed"
      ? "تلاش مجدد برای پرداخت"
      : isContinuationAvailable
        ? "ادامه با رزروهای تأییدشده"
        : "پرداخت";
  const selectedProviderAvailable = paymentProviders.some(
    (provider) => provider.value === selectedProviderKey,
  );
  const boundProviderUnavailable = Boolean(
    boundProviderKey &&
    !paymentProviders.some((provider) => provider.value === boundProviderKey),
  );
  const paymentActionDisabled = fundingDisabled || (!walletOnly && !canRetryFunding && !selectedProviderAvailable);
  const hasExpiredPaymentWindow = Boolean(
    session &&
    !canInitiatePayment &&
    (session.reservations.some(
      (reservation) => reservation.status === "PaymentExpired",
    ) ||
      (paymentDeadlineReached &&
        session.reservations.some(
          (reservation) => reservation.status === "ApprovedAwaitingPayment",
        ))),
  );
  const canRenderPaymentAction = Boolean(
    walletOnly || canRetryFunding || (!providersLoading &&
    !providersError &&
    paymentProviders.length > 0 &&
    !boundProviderUnavailable),
  );
  const paymentProviderSelector = paymentActionAvailable && !walletOnly ? (
    <PaymentProviderSelector
      boundProviderUnavailable={boundProviderUnavailable}
      disabled={initiatingPayment || boundProviderKey !== null}
      error={providersError}
      loading={providersLoading}
      onChange={setSelectedProviderKey}
      providers={paymentProviders}
      selectedProviderKey={selectedProviderKey}
    />
  ) : null;

  async function beginPayment() {
    if (
      !session ||
      !scopeActive.current || paymentLock.current || fundingDisabled ||
      !paymentActionAvailable ||
      (!canRetryFunding && !walletOnly && !selectedProviderAvailable)
    ) {
      return;
    }
    paymentLock.current = true;
    const version = scopeVersion.current;
    const isCurrent = () => scopeActive.current && scopeVersion.current === version;
    setInitiatingPayment(true);
    setError("");
    setFundingNotice("");
    try {
      // Check the reviewed totals before binding a new attempt. A retry retains its
      // original funding even when a pending hold changes balance or eligibility.
      {
        const latest = await fetchAccountBookingSession(session.sessionCode);
        if (!isCurrent()) return;
        if (latest.sessionCode !== session.sessionCode || (directProperty &&
          !isDirectSessionForProperty(latest, sessionCode, directProperty))) throw new Error("سفارش رزرو پیدا نشد.");
        const latestPayable = latest.summary.payableAmount;
        if (boundFunding) {
          if (!directProperty && isBookingSessionFundingConfirmed(latest)) {
            router.push(`/booking/sessions/${encodeURIComponent(sessionCode)}/success`);
            return;
          }
          if (boundFunding.currency !== undefined && (latest.currency !== boundFunding.currency ||
            latestPayable !== boundFunding.payableAmount)) {
            throw new Error("مبلغ سفارش تغییر کرده است. برای جلوگیری از تغییر مبلغ تلاش قبلی، وضعیت آن را با پشتیبانی بررسی کنید.");
          }
        } else {
          const balance = useWallet && latest.isWalletPaymentEligible === true
            ? await fetchCheckoutWalletBalance(latest.currency) : walletBalance;
          if (!isCurrent()) return;
          setSession(latest);
          setWalletBalance(balance);
          if (latestPayable !== payableAmount || latest.currency !== session.currency ||
            latest.isWalletPaymentEligible !== session.isWalletPaymentEligible ||
            (useWallet && balance?.balance !== walletBalance?.balance)) {
            setFundingNotice("موجودی کیف پول یا مبلغ قابل پرداخت تغییر کرده است. مقادیر جدید را بررسی و پرداخت را دوباره تأیید کنید.");
            return;
          }
          if (!getBookingSessionPaymentEligibility(latest).canPay ||
            (latest.receptionCoordinationRequired && !latest.receptionCoordinationAcknowledgedAtUtc)) {
            throw new Error("سفارش در حال حاضر آمادهٔ پرداخت نیست.");
          }
        }
      }
      const attempt = bindPaymentProviderForCurrentAttempt(
        attemptScope,
        session.payment?.status === "Failed" ? session.payment.paymentId : null,
        walletOnly ? "" : selectedProviderKey,
        walletAmount,
        { payableAmount: reviewedPayable, currency: session.currency },
      );
      setBoundFunding(attempt);
      setSelectedProviderKey(attempt.providerKey);
      const result = attempt.walletAmount > 0
        ? await initiateAccountBookingSessionPayment(session.sessionCode, attempt.idempotencyKey, attempt.providerKey, attempt.walletAmount)
        : await initiateAccountBookingSessionPayment(session.sessionCode, attempt.idempotencyKey, attempt.providerKey);
      if (!isCurrent()) return;
      // Do not redirect a mixed attempt to a gateway quoting the full order or a
      // different funding plan. Keep the existing key for investigation/replay.
      // Compare at the backend's monetary scale without IEEE subtraction noise.
      if (attempt.walletAmount > 0 && gatewayAmount > 0 &&
        (!Number.isFinite(result.amount) || result.amount < 0 || result.amount !== Number(result.amount.toFixed(2)) ||
          result.amount.toFixed(2) !== gatewayAmount.toFixed(2) || result.walletAmount !== attempt.walletAmount ||
          result.currency !== session.currency)) {
        throw new Error("مبلغ پرداخت درگاه با سهم کیف پول تأییدشده مطابقت ندارد. برای بررسی تلاش قبلی دوباره اقدام کنید؛ پرداخت کامل جایگزین نمی‌شود.");
      }
      if (result.fundingCompleted) {
        router.push(directProperty
          ? `/book/${encodeURIComponent(directProperty.slug)}/reservations/${encodeURIComponent(sessionCode)}/success`
          : `/booking/sessions/${encodeURIComponent(sessionCode)}/success`);
        return;
      }
      if (!result.checkoutDestination.startsWith("/") || (directProperty && result.checkoutDestination.startsWith("//"))) {
        throw new Error("مسیر پرداخت در دسترس نیست.");
      }
      router.push(result.checkoutDestination);
    } catch (caught) {
      if (!isCurrent()) return;
      setError(
        caught instanceof Error ? caught.message : "شروع پرداخت انجام نشد.",
      );
    } finally {
      paymentLock.current = false;
      if (scopeActive.current) setInitiatingPayment(false);
    }
  }

  async function saveCoordination() {
    if (!session || !coordinationPending || !coordinationChecked || !support.phone ||
      acknowledgementLock.current) return;
    acknowledgementLock.current = true;
    setSavingCoordination(true);
    setCoordinationError("");
    try {
      const updated = await acknowledgeReceptionCoordination(session.sessionCode);
      setSession(updated);
    } catch (caught) {
      setCoordinationError(caught instanceof Error ? caught.message : "ثبت هماهنگی انجام نشد. دوباره تلاش کنید.");
    } finally {
      acknowledgementLock.current = false;
      setSavingCoordination(false);
    }
  }

  useEffect(() => {
    if (!directProperty) return;
    return auth.registerInlineSessionRecovery?.(() => setSession(null));
  }, [auth.registerInlineSessionRecovery, directProperty]);

  useEffect(() => {
    if (auth.loading) return;
    if (!auth.authenticated) {
      if (directProperty) {
        setLoading(false);
        return;
      }
      router.replace(
        `/login?returnTo=${encodeURIComponent(`/account/booking-sessions/${sessionCode}`)}`,
      );
      return;
    }
    let active = true;
    setLoading(true);
    setCoordinationChecked(false);
    setCoordinationError("");
    fetchAccountBookingSession(sessionCode)
      .then((result) => active && setSession(result))
      .catch((caught: Error) => active && setError(caught.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [auth.authenticated, auth.loading, router, sessionCode, directProperty]);

  useEffect(() => {
    if (auth.loading || !auth.authenticated) return;
    if (!canInitiatePayment) return;

    let active = true;
    setProvidersLoading(true);
    setProvidersError("");
    fetchAccountPaymentProviders()
      .then((providers) => {
        if (!active) return;
        setPaymentProviders(providers);
        setSelectedProviderKey((current) =>
          providers.some((provider) => provider.value === current)
            ? current
            : providers.length === 1
              ? providers[0].value
              : "",
        );
      })
      .catch(() => {
        if (!active) return;
        setPaymentProviders([]);
        setProvidersError(
          "روش‌های پرداخت دریافت نشدند. کمی بعد دوباره تلاش کنید.",
        );
      })
      .finally(() => {
        if (active) setProvidersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [auth.authenticated, auth.loading, canInitiatePayment]);

  useLayoutEffect(() => {
    if (!session) return;

    const funding = getBoundPaymentFundingForCurrentAttempt(
      restoreAuthorizedPaymentAttemptScope(sessionCode, auth.user?.userId),
      session.payment?.status === "Failed" ? session.payment.paymentId : null,
    );
    const boundProvider = funding?.providerKey;
    setBoundFunding(funding);
    setSelectedProviderKey((current) => {
      if (
        boundProvider !== undefined
      ) {
        return boundProvider;
      }
      if (paymentProviders.some((provider) => provider.value === current)) {
        return current;
      }
      return paymentProviders.length === 1 ? paymentProviders[0].value : "";
    });
  }, [attemptScope, auth.user?.userId, paymentProviders, session, sessionCode]);

  useEffect(() => {
    if (!scopeActive.current || !walletEligible || !session) {
      setWalletBalance(null);
      setUseWallet(false);
      return;
    }
    const controller = new AbortController();
    setWalletLoading(true);
    setWalletError("");
    fetchCheckoutWalletBalance(session.currency, controller.signal).then(balance => {
      if (!controller.signal.aborted) setWalletBalance(balance);
    }).catch(caught => {
      if (!controller.signal.aborted) {
        setWalletBalance(null);
        setWalletError(caught instanceof Error ? caught.message : "موجودی کیف پول دریافت نشد.");
      }
    }).finally(() => { if (!controller.signal.aborted) setWalletLoading(false); });
    return () => controller.abort();
  }, [auth.loading, auth.authenticated, walletEligible, session?.currency, walletRefresh]);

  useEffect(() => {
    if (
      remainingApprovalSeconds !== 0 ||
      !approvalDeadlineUtc ||
      !session?.summary.hasPendingApprovals
    ) {
      return;
    }

    let active = true;
    let attempts = 0;
    const refreshStatus = async () => {
      attempts += 1;
      try {
        const result = await fetchAccountBookingSession(sessionCode);
        if (active) setSession(result);
      } catch {
        // The existing page error remains visible; a transient refresh failure must not rewrite status locally.
      }
    };
    void refreshStatus();
    const timer = window.setInterval(() => {
      if (attempts >= 12) {
        window.clearInterval(timer);
        return;
      }
      void refreshStatus();
    }, 5_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    approvalDeadlineUtc,
    remainingApprovalSeconds,
    session?.summary.hasPendingApprovals,
    sessionCode,
  ]);

  useEffect(() => {
    if (
      remainingPaymentSeconds !== 0 ||
      !paymentDeadlineUtc ||
      !(session?.summary.isPaymentReady || isContinuationAvailable)
    ) {
      return;
    }

    let active = true;
    let attempts = 0;
    const refreshStatus = async () => {
      attempts += 1;
      try {
        const result = await fetchAccountBookingSession(sessionCode);
        if (active) setSession(result);
      } catch {
        // A transient refresh failure must not make an expired payment action available locally.
      }
    };
    void refreshStatus();
    const timer = window.setInterval(() => {
      if (attempts >= 12) {
        window.clearInterval(timer);
        return;
      }
      void refreshStatus();
    }, 5_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    isContinuationAvailable,
    paymentDeadlineUtc,
    remainingPaymentSeconds,
    session?.summary.isPaymentReady,
    sessionCode,
  ]);

  useEffect(() => {
    const shouldPoll = Boolean(
      session?.summary.hasPendingApprovals ||
      session?.payment?.status === "Pending",
    );
    if (!shouldPoll) return;

    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const result = await fetchAccountBookingSession(sessionCode);
        if (active) setSession(result);
      } catch {
        // Keep the last authoritative state during transient polling failures.
      }
    }, 8_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    session?.payment?.status,
    session?.summary.hasPendingApprovals,
    sessionCode,
  ]);

  if (directProperty && !auth.loading && !auth.authenticated) {
    return <section className="mx-auto max-w-xl px-4 py-8" dir="rtl" aria-label="ورود برای مشاهده رزرو">
      <CheckoutIdentityStep allowAlternateLogin={false} onAuthenticated={() => undefined} />
    </section>;
  }
  if (auth.loading || loading) {
    return (
      <main
        className="mx-auto max-w-5xl px-4 py-10 text-center text-muted-foreground"
        dir="rtl"
      >
        در حال بارگذاری سفارش رزرو...
      </main>
    );
  }
  if (!session) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10" dir="rtl">
        <KoochAlert variant="destructive">
          {error || "سفارش رزرو پیدا نشد."}
        </KoochAlert>
      </main>
    );
  }

  const acceptedReservations = session.reservations.filter((reservation) =>
    ["ApprovedAwaitingPayment", "Confirmed", "Paid"].includes(
      reservation.status,
    ),
  );
  const rejectedReservations = session.reservations.filter(
    (reservation) => reservation.status === "Rejected",
  );
  const otherClosedReservations = session.reservations.filter(
    (reservation) =>
      !["ApprovedAwaitingPayment", "Confirmed", "Paid", "Rejected"].includes(
        reservation.status,
      ),
  );
  const fullyConfirmed =
    session.reservations.length > 0 &&
    session.reservations.every((reservation) =>
      ["Confirmed", "Paid", "Completed"].includes(reservation.status),
    );
  const fullyRejected =
    session.reservations.length > 0 &&
    session.reservations.every(
      (reservation) => reservation.status === "Rejected",
    );
  const failedPaymentStillPayable = Boolean(
    session.payment?.status === "Failed" && canInitiatePayment,
  );
  const bookingMode = bookingModePresentation(sessionBookingMode);
  const roomTypeGroups = groupSessionReservations(session.reservations);
  const checkInDate =
    session.summary.earliestCheckInDate ??
    session.reservations[0]?.checkInDate ??
    null;
  const checkOutDate =
    session.summary.latestCheckOutDate ??
    session.reservations[0]?.checkOutDate ??
    null;

  return (
    <main
      className="mx-auto grid max-w-5xl gap-5 px-4 pb-28 pt-8 sm:px-6 sm:pb-8"
      dir="rtl"
    >
      <KoochPageHeader
        actions={
          <KoochButton
            onClick={() => router.push(directProperty ? `/book/${encodeURIComponent(directProperty.slug)}` : "/account/orders")}
            variant="outline"
          >
            {directProperty ? "بازگشت به اقامتگاه" : "سفارش‌های من"}
          </KoochButton>
        }
        description={`${session.property.name} · ${session.reservations.length.toLocaleString("fa-IR")} رزرو مستقل`}
        eyebrow={session.displayCodeLabel || "کد سفارش"}
        title={
          <span className="block max-w-full [overflow-wrap:anywhere]" dir="ltr">
            {session.sessionCode}
          </span>
        }
      />

      {error && <KoochAlert variant="destructive">{error}</KoochAlert>}
      {fundingNotice && <KoochAlert variant="warning" role="alert">{fundingNotice}</KoochAlert>}

      {(walletEligible || walletAmount > 0) && canInitiatePayment && (
        <section aria-label="پرداخت با کیف پول" className="grid gap-3 rounded-lg border border-border bg-card p-4">
          {walletEligible && <>
          <KoochCheckbox
            label="استفاده از موجودی کیف پول"
            checked={boundFunding ? boundFunding.walletAmount > 0 : useWallet}
            disabled={initiatingPayment || Boolean(boundFunding) || walletLoading || !walletBalance || walletBalance.balance === 0}
            containerClassName="min-h-11 items-center"
            onChange={event => { setUseWallet(event.target.checked); setFundingNotice(""); }}
          />
          {walletLoading ? <p role="status" className="text-sm text-muted-foreground">در حال دریافت موجودی کیف پول...</p>
            : walletBalance && <p className="text-sm text-muted-foreground">موجودی قابل استفاده: {formatCurrency(walletBalance.balance, { currencyLabel })} <span dir="ltr">({walletBalance.currency})</span></p>}
          {walletError && <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-destructive">{walletError}</p>
            <KoochButton variant="ghost" size="sm" disabled={initiatingPayment} onClick={() => setWalletRefresh(value => value + 1)}>دریافت دوباره موجودی</KoochButton>
          </div>}
          </>}
          {walletAmount > 0 && <div aria-live="polite" className="grid gap-2 text-sm sm:grid-cols-2">
            <p>سهم کیف پول: <strong>{formatCurrency(walletAmount, { currencyLabel })}</strong></p>
            <p>باقی‌مانده درگاه: <strong>{formatCurrency(gatewayAmount, { currencyLabel })}</strong></p>
          </div>}
        </section>
      )}
      {canRetryFunding && !canInitiatePayment && <KoochAlert variant="info" title="بررسی تلاش قبلی پرداخت">
        <div className="grid justify-items-start gap-3">
          <p>با همان مبلغ و کلید تلاش قبلی ادامه دهید؛ مبلغ انتخاب‌شده تغییر نمی‌کند.</p>
          <p>سهم کیف پول: {formatCurrency(walletAmount, { currencyLabel })} · باقی‌مانده درگاه: {formatCurrency(gatewayAmount, { currencyLabel })}</p>
          <KoochButton loading={initiatingPayment} onClick={beginPayment}>بررسی مجدد پرداخت</KoochButton>
        </div>
      </KoochAlert>}

      {session.receptionCoordinationRequired && (
        <KoochAlert title="هماهنگی ورود با پشتیبانی کوچ" variant={coordinationPending ? "warning" : "success"} role="status">
          <div className="grid gap-3">
            <p>زمان ورود انتخاب‌شده خارج از ساعت پذیرش معمول اقامتگاه است.</p>
            {coordinationPending ? (
              <>
                <p>پیش از شروع پرداخت، با پشتیبانی کوچ هماهنگ کنید و سپس هماهنگی را ثبت کنید. مهلت پرداخت تغییر نمی‌کند.</p>
                <BookingSupportContact phone={support.phone} loading={support.loading} />
                {support.phone && !support.loading && (
                  <>
                    <KoochCheckbox
                      checked={coordinationChecked}
                      disabled={savingCoordination}
                      containerClassName="min-h-11 items-center"
                      label="برای ورود در این ساعت با پشتیبانی کوچ هماهنگ کرده‌ام."
                      onChange={(event) => setCoordinationChecked(event.target.checked)}
                    />
                    <KoochButton className="justify-self-start" disabled={!coordinationChecked} loading={savingCoordination} onClick={saveCoordination}>
                      {savingCoordination ? "در حال ثبت هماهنگی..." : "ثبت هماهنگی"}
                    </KoochButton>
                  </>
                )}
                {coordinationError && <p role="alert">{coordinationError}</p>}
              </>
            ) : <p>اعلام هماهنگی شما ثبت شد. ادامه پرداخت تابع وضعیت رزرو و مهلت پرداخت است.</p>}
            <p className="text-sm">این اعلام شماست؛ به معنی تأیید پشتیبانی یا اقامتگاه نیست.</p>
          </div>
        </KoochAlert>
      )}

      {session.summary.hasPendingApprovals && (
        <KoochAlert variant="info" title="در انتظار تأیید اقامتگاه">
          <div className="grid gap-3">
            <span>
              {session.reservations.some(
                (reservation) =>
                  reservation.status === "ApprovedAwaitingPayment",
              )
                ? "برخی رزروها تأیید شده‌اند، اما پرداخت تا مشخص‌شدن وضعیت همه رزروها در دسترس نیست."
                : "درخواست رزرو برای اقامتگاه ارسال شده است. پس از تأیید، امکان پرداخت برای شما فعال می‌شود."}
            </span>
            {approvalDeadlineUtc && remainingApprovalSeconds !== null && (
              <ReservationDeadline
                deadlineUtc={approvalDeadlineUtc}
                expiredLabel="مهلت پاسخ پایان یافته؛ وضعیت در حال به‌روزرسانی است."
                label="مهلت پاسخ اقامتگاه"
                remainingSeconds={remainingApprovalSeconds}
              />
            )}
          </div>
        </KoochAlert>
      )}
      {session.summary.hasRejectedReservations && isContinuationAvailable && (
        <KoochAlert variant="info" title="بخشی از درخواست رزرو تأیید شده است">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid gap-1">
              <span>
                برخی رزروها تأیید و برخی رد شده‌اند. می‌توانید همه رزروهای
                تأییدشده را با یک پرداخت ادامه دهید.
              </span>
              <span className="text-sm">
                امکان انتخاب یا پرداخت جداگانه رزروها وجود ندارد.
              </span>
              {paymentProviderSelector}
            </div>
            {canRenderPaymentAction && canInitiateContinuation && (
              <KoochButton
                className="hidden sm:inline-flex"
                disabled={paymentActionDisabled}
                loading={initiatingPayment}
                onClick={beginPayment}
              >
                {paymentActionLabel}
              </KoochButton>
            )}
          </div>
        </KoochAlert>
      )}
      {session.summary.hasRejectedReservations &&
        !isContinuationAvailable &&
        session.payment?.status !== "Successful" && (
          <KoochAlert
            variant="destructive"
            title={
              fullyRejected
                ? "درخواست رزرو تأیید نشد"
                : "بخشی از درخواست رزرو تأیید نشده است"
            }
          >
            {fullyRejected
              ? "اقامتگاه این درخواست را تأیید نکرده است. جزئیات رزرو برای سابقه سفارش حفظ شده‌اند."
              : "وضعیت هر رزرو را در ادامه بررسی کنید. در حال حاضر پرداختی برای این سفارش در دسترس نیست."}
          </KoochAlert>
        )}
      {session.summary.hasRejectedReservations &&
        session.payment?.status === "Successful" && (
          <KoochAlert variant="info" title="نتیجه این سفارش ترکیبی است">
            پرداخت رزروهای تأییدشده با موفقیت انجام شده و رزروهای ردشده برای حفظ
            سابقه سفارش نمایش داده می‌شوند.
          </KoochAlert>
        )}
      {fullyConfirmed && !session.summary.hasRejectedReservations && (
        <KoochAlert variant="success" title="رزرو شما تأیید شده است">
          پرداخت با موفقیت ثبت شده و رزروهای این سفارش تأیید شده‌اند.
        </KoochAlert>
      )}
      {failedPaymentStillPayable && (
        <KoochAlert variant="warning" title="تلاش قبلی پرداخت ناموفق بود">
          مهلت پرداخت هنوز فعال است و می‌توانید دوباره از همین سفارش برای پرداخت
          اقدام کنید.
        </KoochAlert>
      )}
      {canInitiatePayment && !isContinuationAvailable && (
        <KoochAlert
          variant="info"
          title={
            sessionBookingMode === "OnRequest"
              ? "اقامتگاه درخواست شما را تأیید کرد"
              : "رزرو ثبت شد؛ پرداخت را تکمیل کنید"
          }
        >
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="grid min-w-0 gap-3">
              <span>
                {sessionBookingMode === "OnRequest"
                  ? "برای تکمیل رزرو، پرداخت را تا پایان مهلت انجام دهید."
                  : "ظرفیت این رزرو تا پایان مهلت پرداخت برای شما نگه داشته شده است."}
              </span>
              <strong className="text-sm text-foreground">
                {paymentDueLabel}:{" "}
                {formatCurrency(paymentDueAmount, { currencyLabel })}
              </strong>
              {paymentDeadlineUtc && remainingPaymentSeconds !== null && (
                <ReservationDeadline
                  deadlineUtc={paymentDeadlineUtc}
                  expiredLabel="مهلت پرداخت پایان یافته است."
                  label="مهلت پرداخت"
                  remainingSeconds={remainingPaymentSeconds}
                />
              )}
              {paymentProviderSelector}
            </div>
            {canRenderPaymentAction && (
              <KoochButton
                className="hidden shrink-0 sm:inline-flex"
                disabled={paymentActionDisabled}
                loading={initiatingPayment}
                onClick={beginPayment}
              >
                {paymentActionLabel}
              </KoochButton>
            )}
          </div>
        </KoochAlert>
      )}
      {hasExpiredPaymentWindow && (
        <KoochAlert variant="destructive" title="مهلت پرداخت گذشته است">
          این رزرو دیگر برای پرداخت فعال نیست.
        </KoochAlert>
      )}

      <section aria-labelledby="stay-details-title" className="grid gap-3">
        <h2
          className="text-xl font-bold text-foreground"
          id="stay-details-title"
        >
          جزئیات اقامت
        </h2>
        <KoochCard className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Detail
              label={session.displayCodeLabel || "کد سفارش"}
              value={<span dir="ltr">{session.sessionCode}</span>}
            />
            <Detail
              label="اقامتگاه"
              value={
                <Link
                  className="font-bold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  href={directProperty ? `/book/${encodeURIComponent(directProperty.slug)}` : `/properties/${session.property.slug}`}
                >
                  {session.property.name}
                </Link>
              }
            />
            <Detail
              label="نوع رزرو"
              value={`${bookingMode.icon} ${bookingMode.label}`}
            />
            <Detail
              label="تاریخ ورود"
              value={checkInDate ? formatBookingDate(checkInDate) : "مشخص نشده"}
            />
            <Detail
              label="تاریخ خروج"
              value={
                checkOutDate ? formatBookingDate(checkOutDate) : "مشخص نشده"
              }
            />
            <Detail
              label="مدت اقامت"
              value={`${countBookingNights(
                session.reservations.map((reservation) => ({
                  checkIn: reservation.checkInDate,
                  checkOut: reservation.checkOutDate,
                })),
              ).toLocaleString("fa-IR")} شب`}
            />
            {session.summary.hasRejectedReservations ? (
              <>
                <Detail
                  label="مبلغ اولیه سفارش"
                  value={formatCurrency(session.summary.originalTotalAmount, {
                    currencyLabel,
                  })}
                />
                <Detail
                  label={
                    session.payment?.status === "Successful"
                      ? "مبلغ پرداخت‌شده"
                      : "مبلغ قابل پرداخت"
                  }
                  value={formatCurrency(
                    session.payment?.status === "Successful"
                      ? session.payment.amount
                      : session.summary.payableAmount,
                    { currencyLabel },
                  )}
                />
                {isContinuationAvailable && (
                  <Detail
                    label="تعداد رزروهای قابل پرداخت"
                    value={`${session.summary.payableReservationCount.toLocaleString("fa-IR")} رزرو`}
                  />
                )}
              </>
            ) : (
              <Detail
                label="مبلغ کل"
                value={formatCurrency(session.totalAmount, { currencyLabel })}
              />
            )}
            {session.payment && (
              <>
                <Detail
                  label="وضعیت پرداخت"
                  value={paymentStatusLabel(session.payment.status)}
                />
                {session.payment.status === "Successful" &&
                  !session.summary.hasRejectedReservations && (
                    <Detail
                      label="مبلغ پرداخت‌شده"
                      value={formatCurrency(session.payment.amount, {
                        currencyLabel,
                      })}
                    />
                  )}
              </>
            )}
          </div>

          <div className="border-t border-border pt-5">
            <h3 className="text-base font-bold text-foreground">اتاق‌ها</h3>
            <ul className="mt-3 grid gap-3" aria-label="خلاصه اتاق‌های سفارش">
              {roomTypeGroups.map((group) => (
                <li
                  className="grid min-w-0 gap-2 rounded-lg bg-muted px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  key={group.key}
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-foreground">
                      {group.roomTypeName}
                    </p>
                    <p className="mt-1 text-xs font-bold text-muted-foreground">
                      {group.statuses
                        .map((status) => statusLabels[status] ?? status)
                        .join("، ")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm sm:justify-end">
                    <span className="font-bold text-foreground">
                      {group.quantity.toLocaleString("fa-IR")} اتاق
                    </span>
                    <strong className="text-foreground">
                      {formatCurrency(group.amount, { currencyLabel })}
                    </strong>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </KoochCard>
      </section>

      <section aria-labelledby="guest-details-title" className="grid gap-3">
        <h2
          className="text-xl font-bold text-foreground"
          id="guest-details-title"
        >
          اطلاعات مهمان و اقامت
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {auth.user && (
            <KoochCard>
              <h3 className="text-base font-bold text-foreground">
                اطلاعات رزروکننده
              </h3>
              <div className="mt-4 grid gap-3">
                <Detail label="نام و نام خانوادگی" value={auth.user.fullName} />
                {auth.user.phoneNumber && (
                  <Detail
                    label="شماره موبایل"
                    value={
                      <span dir="ltr">
                        {toPersianDigits(auth.user.phoneNumber)}
                      </span>
                    }
                  />
                )}
                {auth.user.email && (
                  <Detail
                    label="ایمیل"
                    value={<span dir="ltr">{auth.user.email}</span>}
                  />
                )}
              </div>
            </KoochCard>
          )}
          <KoochCard>
            <h3 className="text-base font-bold text-foreground">مهمان اصلی</h3>
            <div className="mt-4 grid gap-3">
              {session.primaryGuest ? (
                <>
                  <Detail
                    label="نام و نام خانوادگی"
                    value={`${session.primaryGuest.firstName} ${session.primaryGuest.lastName}`}
                  />
                  {session.primaryGuest.mobile && (
                    <Detail
                      label="شماره موبایل"
                      value={
                        <span dir="ltr">
                          {toPersianDigits(session.primaryGuest.mobile)}
                        </span>
                      }
                    />
                  )}
                  {session.primaryGuest.email && (
                    <Detail
                      label="ایمیل"
                      value={
                        <span dir="ltr">{session.primaryGuest.email}</span>
                      }
                    />
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  اطلاعات مهمان اصلی در دسترس نیست.
                </p>
              )}
            </div>
          </KoochCard>
          <KoochCard>
            <h3 className="text-base font-bold text-foreground">
              زمان تقریبی ورود
            </h3>
            <p className="mt-4 text-sm font-bold text-foreground">
              {session.expectedArrivalTime
                ? `${session.expectedArrivalDayOffset === 1 ? "روز بعد، " : ""}${toPersianDigits(session.expectedArrivalTime.slice(0, 5))}`
                : "مشخص نشده"}
            </p>
          </KoochCard>
          {session.specialRequest?.trim() && (
            <KoochCard>
              <h3 className="text-base font-bold text-foreground">
                درخواست ویژه
              </h3>
              <p className="mt-4 break-words whitespace-pre-wrap text-sm leading-7 text-foreground">
                {session.specialRequest}
              </p>
            </KoochCard>
          )}
        </div>
      </section>

      <section
        aria-labelledby="session-reservations-title"
        className="grid gap-4"
      >
        <h2 className="text-xl font-bold" id="session-reservations-title">
          رزروهای این سفارش
        </h2>
        {session.summary.hasRejectedReservations &&
        !session.summary.hasPendingApprovals ? (
          <>
            <ReservationGroup
              currencyLabel={currencyLabel}
              reservations={acceptedReservations}
              testId="payable-reservations"
              title={
                session.payment?.status === "Successful"
                  ? "رزروهای تأییدشده"
                  : "تأییدشده و قابل پرداخت"
              }
            />
            <ReservationGroup
              currencyLabel={currencyLabel}
              reservations={rejectedReservations}
              testId="rejected-reservations"
              title="ردشده"
            />
            <ReservationGroup
              currencyLabel={currencyLabel}
              reservations={otherClosedReservations}
              testId="other-reservations"
              title="سایر رزروها"
            />
          </>
        ) : (
          <ReservationCards
            currencyLabel={currencyLabel}
            reservations={session.reservations}
          />
        )}
      </section>

      {canInitiatePayment && canRenderPaymentAction && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 p-3 shadow-lg backdrop-blur sm:hidden"
          data-testid="session-payment-mobile-action"
          dir="rtl"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-muted-foreground">
                {paymentDueLabel}
              </p>
              <p className="truncate font-bold text-foreground">
                {formatCurrency(paymentDueAmount, { currencyLabel })}
              </p>
              {remainingPaymentSeconds !== null && (
                <p className="text-xs font-bold text-primary">
                  {formatBookingCountdown(
                    remainingPaymentSeconds,
                    "مهلت پایان یافته است.",
                  )}
                </p>
              )}
            </div>
            <KoochButton
              disabled={paymentActionDisabled}
              loading={initiatingPayment}
              onClick={beginPayment}
            >
              {paymentActionLabel}
            </KoochButton>
          </div>
        </div>
      )}
    </main>
  );
}

type CheckoutWalletBalance = { currency: string; balance: number };

async function fetchCheckoutWalletBalance(currency: string, signal?: AbortSignal) {
  const balance = await apiRequest<CheckoutWalletBalance>(`/account/wallet?currency=${encodeURIComponent(currency)}`, { signal });
  if (balance.currency !== currency || !Number.isFinite(balance.balance) || balance.balance < 0) {
    throw new Error("موجودی معتبر کیف پول برای ارز سفارش دریافت نشد.");
  }
  return balance;
}

function PaymentProviderSelector({
  boundProviderUnavailable,
  disabled,
  error,
  loading,
  onChange,
  providers,
  selectedProviderKey,
}: {
  boundProviderUnavailable: boolean;
  disabled: boolean;
  error: string;
  loading: boolean;
  onChange: (providerKey: string) => void;
  providers: AccountPaymentProviderOption[];
  selectedProviderKey: string;
}) {
  if (loading) {
    return (
      <p aria-live="polite" className="text-sm text-muted-foreground">
        در حال دریافت روش‌های پرداخت...
      </p>
    );
  }

  if (error) {
    return (
      <p className="text-sm font-medium text-destructive" role="alert">
        {error}
      </p>
    );
  }

  if (boundProviderUnavailable) {
    return (
      <p className="text-sm font-medium text-destructive" role="alert">
        روش پرداخت این تلاش دیگر در دسترس نیست. وضعیت سفارش محفوظ مانده است.
      </p>
    );
  }

  if (providers.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        در حال حاضر روش پرداخت فعالی در دسترس نیست. وضعیت سفارش محفوظ می‌ماند.
      </p>
    );
  }

  return (
    <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
      <legend className="text-sm font-bold text-foreground">
        پرداخت از طریق
      </legend>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        {providers.map((provider) => {
          const selected = provider.value === selectedProviderKey;
          return (
            <label
              className={`flex min-h-11 min-w-0 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${
                selected
                  ? "border-primary bg-primary/10 font-bold text-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted"
              } ${disabled ? "cursor-default opacity-75" : "cursor-pointer"}`}
              key={provider.value}
            >
              <input
                checked={selected}
                className="h-4 w-4 shrink-0 accent-[var(--theme-primary)]"
                name="booking-session-payment-provider"
                onChange={() => onChange(provider.value)}
                type="radio"
                value={provider.value}
              />
              <span className="grid min-w-0 flex-1 gap-1 break-words">
                <span>{provider.value === "internal-test" ? "پرداخت آزمایشی" : provider.label}</span>
                {provider.value === "internal-test" && (
                  <span className="text-xs font-normal text-muted-foreground">
                    فقط برای محیط توسعه؛ هیچ تراکنش بانکی واقعی انجام نمی‌شود.
                  </span>
                )}
              </span>
              {selected && (
                <span className="shrink-0 text-xs text-primary">
                  انتخاب‌شده
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

type SessionReservation = AccountBookingSession["reservations"][number];

function ReservationGroup({
  currencyLabel,
  reservations,
  testId,
  title,
}: {
  currencyLabel: string;
  reservations: SessionReservation[];
  testId: string;
  title: string;
}) {
  if (reservations.length === 0) return null;
  return (
    <section
      aria-labelledby={`${testId}-title`}
      className="grid gap-3"
      data-testid={testId}
    >
      <h3
        className="text-base font-bold text-foreground"
        id={`${testId}-title`}
      >
        {title}
      </h3>
      <ReservationCards
        currencyLabel={currencyLabel}
        reservations={reservations}
      />
    </section>
  );
}

function ReservationCards({
  currencyLabel,
  reservations,
}: {
  currencyLabel: string;
  reservations: SessionReservation[];
}) {
  return reservations.map((reservation) => (
    <KoochCard
      className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"
      key={reservation.reservationNumber}
    >
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Detail
          label="شماره رزرو"
          value={<span dir="ltr">{reservation.reservationNumber}</span>}
        />
        <Detail
          label="اتاق"
          value={`${reservation.roomTypeName}${reservation.roomName ? `، ${reservation.roomName}` : ""}`}
        />
        <Detail
          label="تاریخ ورود"
          value={formatBookingDate(reservation.checkInDate)}
        />
        <Detail
          label="تاریخ خروج"
          value={formatBookingDate(reservation.checkOutDate)}
        />
      </div>
      <div className="flex min-w-36 flex-col items-start justify-between gap-3 sm:items-end">
        <KoochBadge variant={statusVariant(reservation.status)}>
          {statusLabels[reservation.status] ?? reservation.status}
        </KoochBadge>
        <strong>
          {formatCurrency(reservation.finalAmount, { currencyLabel: reservation.currencyLabel?.trim() || currencyLabel })}
        </strong>
      </div>
    </KoochCard>
  ));
}

function ReservationDeadline({
  deadlineUtc,
  expiredLabel,
  label,
  remainingSeconds,
}: {
  deadlineUtc: string;
  expiredLabel: string;
  label: string;
  remainingSeconds: number;
}) {
  return (
    <div className="min-w-0" aria-live="off">
      <p className="text-xs font-bold text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-semibold text-foreground">
        {formatBookingDeadline(deadlineUtc)}
      </p>
      <p className="mt-1 text-xs font-bold text-primary" role="timer">
        زمان باقی‌مانده:{" "}
        {formatBookingCountdown(remainingSeconds, expiredLabel)}
      </p>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-bold text-muted-foreground">{label}</p>
      <div className="mt-1 break-words text-sm font-semibold text-foreground">
        {value}
      </div>
    </div>
  );
}

function groupSessionReservations(reservations: SessionReservation[]) {
  const groups = new Map<
    number,
    {
      key: number;
      roomTypeName: string;
      quantity: number;
      amount: number;
      statuses: string[];
    }
  >();

  for (const reservation of reservations) {
    const current = groups.get(reservation.roomTypeId);
    if (current) {
      current.quantity += 1;
      current.amount += reservation.finalAmount;
      if (!current.statuses.includes(reservation.status)) {
        current.statuses.push(reservation.status);
      }
      continue;
    }

    groups.set(reservation.roomTypeId, {
      key: reservation.roomTypeId,
      roomTypeName: reservation.roomTypeName,
      quantity: 1,
      amount: reservation.finalAmount,
      statuses: [reservation.status],
    });
  }

  return [...groups.values()];
}

function paymentStatusLabel(status: string) {
  switch (status) {
    case "Successful":
      return "پرداخت موفق";
    case "Failed":
      return "پرداخت ناموفق";
    case "Pending":
      return "در انتظار پرداخت";
    default:
      return status;
  }
}

function toPersianDigits(value: string) {
  return value.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}
