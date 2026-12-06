"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KoochButton } from "@/components/KoochButton";
import { apiRequest } from "@/lib/owner-api";

// Account ownership is checked by the server before entering the existing token flow.
export function GuestReservationPaymentAction({ reservationNumber, compact = false }: {
  reservationNumber: string; compact?: boolean;
}) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function start() {
    if (inFlight.current) return;
    inFlight.current = true; setLoading(true); setError("");
    try {
      const response = await apiRequest<{ paymentLink: string }>(
        `/account/reservations/${encodeURIComponent(reservationNumber)}/payment-link`, { method: "POST" });
      const expectedPath = `/account/reservations/${encodeURIComponent(reservationNumber)}/payment`;
      const url = new URL(response.paymentLink, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname !== expectedPath || !url.searchParams.get("token"))
        throw new Error("مسیر پرداخت معتبر در دسترس نیست؛ دوباره تلاش کنید.");
      router.push(`${url.pathname}${url.search}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "شروع پرداخت انجام نشد؛ دوباره تلاش کنید.");
      inFlight.current = false; setLoading(false);
    }
  }
  return <>
    <KoochButton loading={loading} size={compact ? "sm" : "md"} onClick={() => void start()}>
      {compact ? "پرداخت" : "ادامه پرداخت"}
    </KoochButton>
    {error && <span role="alert">{error}</span>}
  </>;
}
