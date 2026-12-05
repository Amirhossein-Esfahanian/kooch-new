"use client";

import Link from "next/link";
import { useCallback } from "react";
import { KoochButton } from "@/components/KoochButton";
import { getGuestVoucher } from "@/lib/guest-voucher";
import { useVoucher } from "./useVoucher";

export function GuestVoucherAction({ reservationNumber, className, messageClassName, errorClassName, compact = false }: {
  reservationNumber: string;
  className?: string;
  messageClassName?: string;
  errorClassName?: string;
  compact?: boolean;
}) {
  const load = useCallback((signal: AbortSignal) => getGuestVoucher(reservationNumber, signal), [reservationNumber]);
  const { state, retry } = useVoucher(load);
  if (state.status === "loading") return compact ? null : <p className={messageClassName} role="status">در حال بررسی ووچر…</p>;
  if (state.status === "missing") return compact ? null : <p className={messageClassName}>برای این رزرو هنوز ووچری صادر نشده است.</p>;
  if (state.status === "error") return <div className={errorClassName ?? messageClassName}>
    {!compact && <p>{state.message}</p>}
    <KoochButton size="sm" variant="outline" onClick={retry}>تلاش دوباره برای ووچر</KoochButton>
  </div>;
  if (!state.data.voucherNumber) return null;
  return <Link className={className}
    aria-label={compact ? `مشاهده ووچر رزرو ${reservationNumber}` : undefined}
    href={`/account/reservations/${encodeURIComponent(reservationNumber)}/voucher`}>مشاهده ووچر</Link>;
}
