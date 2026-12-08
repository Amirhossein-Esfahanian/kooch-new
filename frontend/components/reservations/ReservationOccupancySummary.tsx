import { KoochIcon } from "@/components/KoochIcon";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime, formatNumber } from "@/lib/account-reservations";
import type { ReservationOccupancy, ReservationOccupancyAdmin } from "@/lib/reservation-occupancy";

export function ReservationOccupancySummary({ occupancy, adminDetails, currencyLabel, guest = false }: {
  occupancy?: ReservationOccupancy | null;
  adminDetails?: ReservationOccupancyAdmin | null;
  currencyLabel?: string;
  guest?: boolean;
}) {
  if (!occupancy) return null;
  const limits = occupancy.originalLimits;
  return <section aria-label="ظرفیت هماهنگ‌شده" className="grid gap-2 rounded-lg border border-warning p-3 text-sm">
    <h3 className="flex items-center gap-2 font-semibold text-warning"><KoochIcon name="warning" className="!h-4 !w-4" />اقامت با استثنای ظرفیت</h3>
    <p>تعداد واقعی مهمانان: {formatNumber(occupancy.adults)} بزرگسال، {formatNumber(occupancy.children)} کودک</p>
    {guest ? <p className="text-muted-foreground">ظرفیت این اقامت با هماهنگی مالک و مهمان تأیید شده است.</p> : <>
      {limits && <p>حدود عادی زمان ثبت: {formatNumber(limits.maxAdults)} بزرگسال پایه، {formatNumber(limits.allowExtraGuest ? limits.maxExtraGuests : 0)} نفر اضافه و {formatNumber(limits.maxChildren)} کودک</p>}
      {occupancy.additionalAdultEquivalentGuests != null && <p>افزایش تأییدشده: {formatNumber(occupancy.additionalAdultEquivalentGuests)} مهمان معادل بزرگسال</p>}
    </>}
    {!guest && adminDetails && <details>
      <summary className="cursor-pointer py-2 font-semibold">جزئیات تأیید و قیمت مرجع</summary>
      <dl className="grid gap-x-4 gap-y-2 pt-2 sm:grid-cols-2">
        <div><dt className="text-muted-foreground">مبنای قیمت مرجع</dt><dd>{adminDetails.referencePricingBasis === "BaseStayRate" ? "نرخ پایهٔ اقامت"
          : adminDetails.referencePricingBasis === "BaseStayWithGuestCharges" ? "نرخ پایه با هزینه‌های مهمان و تخفیف‌های قابل اعمال" : "نامشخص"}</dd></div>
        <div><dt className="text-muted-foreground">مبلغ مرجع زمان ثبت</dt><dd>{formatCurrency(adminDetails.referenceAmount, { currencyLabel })}</dd></div>
        <div><dt className="text-muted-foreground">مبلغ نهایی رزرو</dt><dd>{formatCurrency(adminDetails.finalAmount, { currencyLabel })}</dd></div>
        <div><dt className="text-muted-foreground">دلیل داخلی استثنا</dt><dd className="break-words">{adminDetails.reason}</dd></div>
        <div><dt className="text-muted-foreground">شناسهٔ ثبت‌کننده</dt><dd>{formatNumber(adminDetails.actorUserId)}</dd></div>
        <div><dt className="text-muted-foreground">زمان ثبت تأیید</dt><dd>{formatDateTime(adminDetails.capturedAtUtc)}</dd></div>
        <div><dt className="text-muted-foreground">هماهنگی و ایمنی</dt><dd>{adminDetails.ownerGuestSafetyConfirmed ? "تأیید شده" : "تأیید ثبت نشده است"}</dd></div>
      </dl>
    </details>}
  </section>;
}
