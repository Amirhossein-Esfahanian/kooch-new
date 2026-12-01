"use client";

import { groupBookingCartItems } from "@/components/booking/BookingCart";
import type { BookingCartItem } from "@/components/booking/BookingCartProvider";
import {
  bookingModePresentation,
  countBookingNights,
  formatBookingDate,
} from "@/components/booking/booking-display";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { ReservationCancellationTerms } from "@/components/reservations/ReservationCancellationTerms";

export function BookingCheckoutSummary({
  items,
  total,
  priceNotice,
}: {
  items: BookingCartItem[];
  total: number;
  priceNotice?: string;
}) {
  const currencyLabel = useSiteCurrencyLabel();
  const first = items[0];
  if (!first) return null;
  const lines = groupBookingCartItems(items);

  return (
    <div className="grid gap-4" data-testid="checkout-summary-stack">
      <SummaryCard testId="checkout-date-summary" title="تاریخ اقامت">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <SummaryValue label="ورود" value={formatBookingDate(first.checkIn)} />
          <SummaryValue
            label="خروج"
            value={formatBookingDate(first.checkOut)}
          />
          <SummaryValue
            className="col-span-2 border-t border-border pt-3"
            label="مدت اقامت"
            value={`${countBookingNights(items).toLocaleString("fa-IR")} شب`}
          />
        </dl>
      </SummaryCard>

      <SummaryCard
        testId="checkout-property-summary"
        title="اقامتگاه و اتاق‌ها"
      >
        <p className="break-words text-base font-bold text-foreground">
          {first.propertyName}
        </p>
        <p className="mt-1 text-xs font-bold text-muted-foreground">
          {first.adults.toLocaleString("fa-IR")} بزرگسال
          {first.children > 0
            ? ` · ${first.children.toLocaleString("fa-IR")} کودک (${first.childAges.map((age) => `${age.toLocaleString("fa-IR")} سال`).join("، ")})`
            : " · بدون کودک"}
        </p>
        <ul
          className="mt-3 divide-y divide-border"
          aria-label="اتاق‌های انتخاب‌شده"
        >
          {lines.map((line) => {
            const mode = bookingModePresentation(line.item.bookingMode);
            return (
              <li
                className="grid min-w-0 gap-1 py-3 first:pt-0 last:pb-0"
                key={line.key}
              >
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <span className="break-words text-sm font-bold text-foreground">
                    {line.item.roomTypeName}
                  </span>
                  <span className="shrink-0 text-sm font-bold text-foreground">
                    {line.quantity.toLocaleString("fa-IR")} اتاق
                  </span>
                </div>
                <span className="text-xs font-bold text-muted-foreground">
                  <span aria-hidden="true">{mode.icon}</span> {mode.label}
                </span>
                {line.item.stayRooms && line.item.stayRooms > 1 &&
                  line.item.allocatedAdults !== undefined && (
                    <span className="text-xs text-muted-foreground">
                      تخصیص هر واحد: {line.item.allocatedAdults.toLocaleString("fa-IR")} بزرگسال
                      {line.item.allocatedChildAges?.length
                        ? ` · ${line.item.allocatedChildAges.length.toLocaleString("fa-IR")} کودک`
                        : ""}
                    </span>
                  )}
                <details className="mt-1 text-sm" open={!!line.item.cancellationPolicy}>
                  <summary className="cursor-pointer font-bold">شرایط لغو</summary>
                  <div className="pt-2">
                    {line.item.ratePlanId && !line.item.cancellationPolicyReviewHash
                      ? <p className="text-muted-foreground">شرایط به‌روز پیش از ثبت نهایی دریافت می‌شود.</p>
                      : <ReservationCancellationTerms policy={line.item.cancellationPolicy} captured />}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </SummaryCard>

      <SummaryCard testId="checkout-price-summary" title="جزئیات قیمت">
        {priceNotice && <p className="mb-3 text-xs leading-6 text-muted-foreground">{priceNotice}</p>}
        <dl className="grid gap-3">
          {lines.map((line) => (
            <div
              className="flex min-w-0 items-start justify-between gap-3 text-sm"
              key={line.key}
            >
              <dt className="min-w-0 break-words text-muted-foreground">
                {line.item.roomTypeName} ×{" "}
                {line.quantity.toLocaleString("fa-IR")}
              </dt>
              <dd className="shrink-0 font-bold text-foreground">
                {formatCurrency(line.total, { currencyLabel })}
              </dd>
            </div>
          ))}
          <div className="flex items-end justify-between gap-3 border-t border-border pt-4">
            <dt className="font-bold text-foreground">{priceNotice ? "مبلغ انتخاب‌شده" : "مبلغ کل"}</dt>
            <dd className="text-lg font-bold text-foreground">
              {formatCurrency(total, { currencyLabel })}
            </dd>
          </div>
        </dl>
      </SummaryCard>
    </div>
  );
}

function SummaryCard({
  children,
  testId,
  title,
}: {
  children: React.ReactNode;
  testId: string;
  title: string;
}) {
  return (
    <section
      className="rounded-lg border border-border bg-card p-4"
      data-testid={testId}
    >
      <h2 className="text-base font-bold text-foreground">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function SummaryValue({
  className = "",
  label,
  value,
}: {
  className?: string;
  label: string;
  value: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-bold text-foreground">
        {value}
      </dd>
    </div>
  );
}
