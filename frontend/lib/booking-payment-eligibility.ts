import type { AccountBookingSession } from "@/lib/booking-sessions";

export interface BookingSessionPaymentEligibility {
  canPay: boolean;
  deadlineUtc: string | null;
  isContinuation: boolean;
}

// Wallet-only completion has no external Payment. Use the same authoritative
// confirmed reservation states as the existing order detail, including rejected siblings.
export function isBookingSessionFundingConfirmed(session: AccountBookingSession) {
  if (session.payment?.status === "Successful") return true;
  if (session.payment && session.payment.status !== "Failed") return false;
  const confirmed = ["Confirmed", "Paid", "Completed"];
  return session.reservations.some(reservation => confirmed.includes(reservation.status)) &&
    session.reservations.every(reservation => confirmed.includes(reservation.status) || reservation.status === "Rejected");
}

export function getBookingSessionPaymentEligibility(
  session: AccountBookingSession,
  now = Date.now(),
): BookingSessionPaymentEligibility {
  const isContinuation = Boolean(
    session.summary.canContinueWithApprovedReservations &&
      session.summary.payableReservationCount > 0,
  );
  const deadlineUtc = isContinuation
    ? session.summary.continuationPaymentDeadlineUtc
    : session.summary.isPaymentReady
      ? session.commonPaymentDeadlineUtc ??
        session.summary.earliestPaymentDeadlineUtc
      : null;
  const deadline = deadlineUtc ? Date.parse(deadlineUtc) : Number.NaN;

  return {
    canPay: Boolean(deadlineUtc && Number.isFinite(deadline) && deadline > now),
    deadlineUtc,
    isContinuation,
  };
}
