export function isReservationPaymentRoute(pathname: string | null) {
  return /^\/account\/reservations\/[^/]+\/payment\/?$/.test(pathname ?? "");
}
