"use client";

import {
  KoochField,
  KoochInput,
  KoochSelect,
  KoochTextarea,
} from "@/components/KoochFormControls";
import { KoochAlert } from "@/components/KoochAlert";
import { BookingSupportContact } from "@/components/booking/BookingSupportContact";
import type { BookingCheckoutStayDetails } from "@/components/booking/booking-checkout";
import {
  isArrivalWithinReceptionWindow,
  isOvernightReceptionWindow,
  type ReceptionHours,
} from "@/lib/reception-hours";

export const checkoutStayDetailsStorageKey =
  "kooch_booking_checkout_stay_details_v1";
const checkoutStayDetailsVersion = 3;

export interface CheckoutGuestDraft {
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  nationalCode: string;
}

export interface CheckoutStayDetailsDraft {
  bookingForSelf: boolean;
  primaryGuest: CheckoutGuestDraft;
  selfGuest?: CheckoutGuestDraft;
  otherGuest?: CheckoutGuestDraft;
  expectedArrivalTime: string;
  expectedArrivalDayOffset: 0 | 1 | null;
  specialRequest: string;
}

export type CheckoutStayDetailsErrors = Partial<
  Record<
    | "firstName"
    | "lastName"
    | "mobile"
    | "email"
    | "contact"
    | "nationalCode"
    | "specialRequest"
    | "expectedArrivalTime",
    string
  >
>;

export const emptyCheckoutGuestDraft: CheckoutGuestDraft = {
  firstName: "",
  lastName: "",
  mobile: "",
  email: "",
  nationalCode: "",
};

export const emptyCheckoutStayDetailsDraft: CheckoutStayDetailsDraft = {
  bookingForSelf: true,
  primaryGuest: emptyCheckoutGuestDraft,
  expectedArrivalTime: "",
  expectedArrivalDayOffset: null,
  specialRequest: "",
};

const arrivalOptions = [
  ...Array.from({ length: 10 }, (_, index) => {
    const hour = index + 14;
    const value = `${String(hour).padStart(2, "0")}:00:00`;

    return {
      value,
      label: `${toPersianDigits(String(hour).padStart(2, "0"))}:۰۰`,
    };
  }),
  {
    value: "23:59:00",
    label: "۲۳:۵۹",
  },
];

export function restoreCheckoutStayDetailsDraft(
  value: string | null,
): CheckoutStayDetailsDraft {
  if (!value) return emptyCheckoutStayDetailsDraft;
  try {
    const parsed = JSON.parse(value) as {
      version?: unknown;
      bookingForSelf?: unknown;
      primaryGuest?: Record<string, unknown>;
      selfGuest?: unknown;
      otherGuest?: unknown;
      expectedArrivalTime?: unknown;
      expectedArrivalDayOffset?: unknown;
      specialRequest?: unknown;
    };
    if (
      (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== checkoutStayDetailsVersion) ||
      typeof parsed.bookingForSelf !== "boolean" ||
      !isSafeText(parsed.primaryGuest?.firstName, 100) ||
      !isSafeText(parsed.primaryGuest?.lastName, 100) ||
      !isSafeText(parsed.primaryGuest?.mobile, 30) ||
      !isSafeText(parsed.primaryGuest?.email, 320) ||
      !isSafeText(parsed.primaryGuest?.nationalCode ?? "", 20) ||
      !isSafeText(parsed.specialRequest, 2000) ||
      typeof parsed.expectedArrivalTime !== "string" ||
      (parsed.version === checkoutStayDetailsVersion
        ? !isValidStoredArrival(parsed.expectedArrivalTime, parsed.expectedArrivalDayOffset)
        : parsed.expectedArrivalTime !== "" &&
          !arrivalOptions.some((option) => option.value === parsed.expectedArrivalTime))
    ) {
      return emptyCheckoutStayDetailsDraft;
    }
    return {
      bookingForSelf: parsed.bookingForSelf,
      primaryGuest: {
        firstName: parsed.primaryGuest!.firstName as string,
        lastName: parsed.primaryGuest!.lastName as string,
        mobile: parsed.primaryGuest!.mobile as string,
        email: parsed.primaryGuest!.email as string,
        nationalCode:
          (parsed.primaryGuest?.nationalCode as string | undefined) ?? "",
      },
      selfGuest: restoreGuestDraft(parsed.selfGuest),
      otherGuest: restoreGuestDraft(parsed.otherGuest),
      expectedArrivalTime: parsed.expectedArrivalTime,
      expectedArrivalDayOffset: parsed.version === checkoutStayDetailsVersion
        ? parsed.expectedArrivalDayOffset as 0 | 1 | null
        : parsed.expectedArrivalTime ? 0 : null,
      specialRequest: parsed.specialRequest as string,
    };
  } catch {
    return emptyCheckoutStayDetailsDraft;
  }
}

export function serializeCheckoutStayDetailsDraft(
  draft: CheckoutStayDetailsDraft,
) {
  return JSON.stringify({ version: checkoutStayDetailsVersion, ...draft });
}

export function validateCheckoutStayDetailsDraft(
  draft: CheckoutStayDetailsDraft,
): CheckoutStayDetailsErrors {
  const errors: CheckoutStayDetailsErrors = {};
  if (draft.specialRequest.length > 2000) {
    errors.specialRequest = "درخواست ویژه نمی‌تواند بیشتر از ۲۰۰۰ نویسه باشد.";
  }
  if (draft.expectedArrivalDayOffset === 1 && !isValidClockTime(draft.expectedArrivalTime)) {
    errors.expectedArrivalTime = "ساعت تقریبی ورود در بامداد روز بعد را وارد کنید.";
  } else if (
    (draft.expectedArrivalDayOffset === null && draft.expectedArrivalTime !== "") ||
    (draft.expectedArrivalDayOffset === 0 &&
      !arrivalOptions.some((option) => option.value === draft.expectedArrivalTime))
  ) {
    errors.expectedArrivalTime = "زمان تقریبی ورود را دوباره انتخاب کنید.";
  }
  if (!draft.primaryGuest.firstName.trim()) {
    errors.firstName = "نام مهمان اصلی را وارد کنید.";
  }
  if (!draft.primaryGuest.lastName.trim()) {
    errors.lastName = "نام خانوادگی مهمان اصلی را وارد کنید.";
  }
  const mobile = normalizeMobile(draft.primaryGuest.mobile);
  const email = draft.primaryGuest.email.trim();
  if (draft.bookingForSelf && !mobile) {
    errors.mobile = "شماره موبایل مهمان اصلی را وارد کنید.";
  } else if (!draft.bookingForSelf && !mobile && !email) {
    errors.contact = "حداقل شماره موبایل یا ایمیل مهمان اصلی را وارد کنید.";
  }
  if (mobile && !isValidMobile(mobile)) {
    errors.mobile = "فرمت شماره موبایل معتبر نیست.";
  }
  if (email && !isValidEmail(email)) {
    errors.email = "فرمت ایمیل معتبر نیست.";
  }
  if (draft.primaryGuest.nationalCode.length > 20) {
    errors.nationalCode = "کد ملی نمی‌تواند بیشتر از ۲۰ نویسه باشد.";
  }
  return errors;
}

export function toBookingCheckoutStayDetails(
  draft: CheckoutStayDetailsDraft,
): BookingCheckoutStayDetails {
  return {
    bookingForSelf: draft.bookingForSelf,
    primaryGuest: {
      firstName: draft.primaryGuest.firstName.trim(),
      lastName: draft.primaryGuest.lastName.trim(),
      mobile: normalizeMobile(draft.primaryGuest.mobile) || null,
      email: draft.primaryGuest.email.trim().toLowerCase() || null,
      nationalCode: draft.primaryGuest.nationalCode.trim() || null,
    },
    expectedArrivalTime: draft.expectedArrivalTime
      ? draft.expectedArrivalDayOffset === 1
        ? `${draft.expectedArrivalTime}:00`
        : draft.expectedArrivalTime
      : null,
    expectedArrivalDayOffset: draft.expectedArrivalTime ? draft.expectedArrivalDayOffset : null,
    specialRequest: draft.specialRequest.trim() || null,
  };
}

export function CheckoutStayDetails({
  draft,
  errors,
  onChange,
  receptionHours = null,
  receptionLoadFailed = false,
  supportPhone = null,
  supportLoading = false,
  accountNationalCode = "",
}: {
  draft: CheckoutStayDetailsDraft;
  errors: CheckoutStayDetailsErrors;
  onChange: (draft: CheckoutStayDetailsDraft) => void;
  receptionHours?: ReceptionHours | null;
  receptionLoadFailed?: boolean;
  supportPhone?: string | null;
  supportLoading?: boolean;
  accountNationalCode?: string;
}) {
  const reception = describeReceptionWindow(receptionHours);
  const outsideReception = isOutsideReceptionHours(draft.expectedArrivalTime, receptionHours);
  const updateGuest = (
    field: keyof CheckoutStayDetailsDraft["primaryGuest"],
    value: string,
  ) =>
    onChange({
      ...draft,
      primaryGuest: { ...draft.primaryGuest, [field]: value },
      ...(draft.bookingForSelf
        ? { selfGuest: { ...draft.primaryGuest, [field]: value } }
        : { otherGuest: { ...draft.primaryGuest, [field]: value } }),
    });

  const toggleOtherGuest = (checked: boolean) => {
    if (checked === !draft.bookingForSelf) return;
    if (checked) {
      onChange({
        ...draft,
        bookingForSelf: false,
        selfGuest: { ...draft.primaryGuest },
        primaryGuest: { ...(draft.otherGuest ?? emptyCheckoutGuestDraft) },
      });
      return;
    }
    onChange({
      ...draft,
      bookingForSelf: true,
      otherGuest: { ...draft.primaryGuest },
      primaryGuest: { ...(draft.selfGuest ?? emptyCheckoutGuestDraft) },
    });
  };

  const arrivalSelectValue = draft.expectedArrivalDayOffset === 1
    ? "next-day"
    : draft.expectedArrivalTime;

  return (
    <div className="min-w-0">
      <section aria-labelledby="primary-guest-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              className="text-lg font-bold text-foreground"
              id="primary-guest-title"
            >
              اطلاعات مهمان
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              اطلاعات مهمان اصلی این اقامت را وارد کنید.
            </p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-foreground">
            <input
              checked={!draft.bookingForSelf}
              className="h-4 w-4 accent-[var(--theme-primary)]"
              data-testid="checkout-other-guest-toggle"
              onChange={(event) => toggleOtherGuest(event.target.checked)}
              type="checkbox"
            />
            مهمان اصلی شخص دیگری است
          </label>
        </div>

        <div
          className="mt-4 grid min-w-0 items-start gap-4 sm:grid-cols-2"
          data-testid="checkout-primary-guest-panel"
        >
          <KoochField error={errors.firstName} label="نام" required>
            <KoochInput
              autoComplete="given-name"
              maxLength={100}
              onChange={(event) => updateGuest("firstName", event.target.value)}
              value={draft.primaryGuest.firstName}
            />
          </KoochField>
          <KoochField error={errors.lastName} label="نام خانوادگی" required>
            <KoochInput
              autoComplete="family-name"
              maxLength={100}
              onChange={(event) => updateGuest("lastName", event.target.value)}
              value={draft.primaryGuest.lastName}
            />
          </KoochField>
          <KoochField
            error={errors.mobile ?? errors.contact}
            helperText={
              draft.bookingForSelf
                ? undefined
                : "شماره موبایل یا ایمیل؛ وارد کردن یکی کافی است."
            }
            label="شماره موبایل"
            required={draft.bookingForSelf}
          >
            <KoochInput
              autoComplete="tel"
              dir="ltr"
              inputMode="tel"
              maxLength={30}
              onChange={(event) => updateGuest("mobile", event.target.value)}
              placeholder="مثلاً 09123456789"
              value={draft.primaryGuest.mobile}
            />
          </KoochField>
          <KoochField error={errors.email} label="ایمیل">
            <KoochInput
              autoComplete="email"
              dir="ltr"
              maxLength={320}
              onChange={(event) => updateGuest("email", event.target.value)}
              type="email"
              value={draft.primaryGuest.email}
            />
          </KoochField>
          <KoochField
            className="sm:max-w-sm"
            error={errors.nationalCode}
            label={draft.bookingForSelf && accountNationalCode ? "کد ملی" : "کد ملی (اختیاری)"}
          >
            <KoochInput
              autoComplete="off"
              dir="ltr"
              maxLength={20}
              readOnly={draft.bookingForSelf && Boolean(accountNationalCode)}
              onChange={(event) =>
                updateGuest("nationalCode", event.target.value)
              }
              value={draft.primaryGuest.nationalCode}
            />
          </KoochField>
        </div>
      </section>

      <section
        className="mt-6 border-t border-border pt-5"
        aria-labelledby="special-request-title"
      >
        <h3
          className="text-base font-bold text-foreground"
          id="special-request-title"
        >
          درخواست ویژه
        </h3>
        <KoochField
          className="mt-3"
          error={errors.specialRequest}
          helperText={`ثبت درخواست به معنی تضمین انجام آن نیست. ${toPersianDigits(String(draft.specialRequest.length))} از ۲۰۰۰ نویسه`}
        >
          <KoochTextarea
            aria-label="درخواست ویژه"
            className="min-h-20"
            maxLength={2000}
            onChange={(event) =>
              onChange({ ...draft, specialRequest: event.target.value })
            }
            placeholder="در صورت نیاز، درخواست خود را بنویسید."
            rows={3}
            value={draft.specialRequest}
          />
        </KoochField>
      </section>

      <section
        className="mt-6 border-t border-border pt-5"
        aria-labelledby="arrival-time-title"
      >
        <h3
          className="text-base font-bold text-foreground"
          id="arrival-time-title"
        >
          زمان تقریبی ورود
        </h3>
        <KoochField
          className="mt-3 max-w-sm"
          error={draft.expectedArrivalDayOffset === 1 ? undefined : errors.expectedArrivalTime}
        >
          <KoochSelect
            aria-label="زمان تقریبی ورود"
            onChange={(event) => {
              const value = event.target.value;
              onChange({
                ...draft,
                expectedArrivalTime: value === "next-day" ? "" : value,
                expectedArrivalDayOffset: value === "next-day" ? 1 : value ? 0 : null,
              });
            }}
            value={arrivalSelectValue}
          >
            <option value="">هنوز مشخص نیست</option>
            {arrivalOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            <option value="next-day">بعد از نیمه شب</option>
          </KoochSelect>
        </KoochField>
        {draft.expectedArrivalDayOffset === 1 ? (
          <KoochField
            className="mt-3 max-w-sm"
            error={errors.expectedArrivalTime}
            label="ساعت تقریبی ورود در بامداد روز بعد"
            required
          >
            <KoochInput
              dir="ltr"
              onChange={(event) => onChange({ ...draft, expectedArrivalTime: event.target.value })}
              type="time"
              value={draft.expectedArrivalTime}
            />
          </KoochField>
        ) : null}
        {reception ? (
          <KoochAlert
            className="mt-4"
            role={outsideReception ? "alert" : "status"}
            title={outsideReception ? "ورود خارج از ساعت پذیرش معمول" : "ساعت پذیرش معمول اقامتگاه"}
            variant={outsideReception ? "warning" : "info"}
          >
            {reception}
            {outsideReception
              ? " پیش از پرداخت، لطفاً با پشتیبانی کوچ هماهنگ کنید."
              : !draft.expectedArrivalTime
                ? " اگر خارج از این بازه می‌رسید، لطفاً زمان تقریبی ورود را مشخص کنید."
                : null}
            {outsideReception && (
              <div className="mt-2"><BookingSupportContact phone={supportPhone} loading={supportLoading} /></div>
            )}
          </KoochAlert>
        ) : receptionLoadFailed ? (
          <KoochAlert className="mt-4" role="status" variant="info">
            ساعت پذیرش اقامتگاه فعلاً در دسترس نیست. پیش از پرداخت، شرایط پذیرش را بررسی کنید.
          </KoochAlert>
        ) : null}
      </section>
    </div>
  );
}

export function CheckoutStayDetailsReview({
  draft,
  receptionHours = null,
  supportPhone = null,
  supportLoading = false,
}: {
  draft: CheckoutStayDetailsDraft;
  receptionHours?: ReceptionHours | null;
  supportPhone?: string | null;
  supportLoading?: boolean;
}) {
  const guest = toBookingCheckoutStayDetails(draft).primaryGuest;
  const outsideReception = isOutsideReceptionHours(draft.expectedArrivalTime, receptionHours);

  return (
    <div className="mt-5 divide-y divide-border border-y border-border">
      <ReviewSection title="اطلاعات مهمان">
        {guest ? (
          <ReviewGrid>
            <ReviewValue
              label="نام و نام خانوادگی"
              value={`${guest.firstName} ${guest.lastName}`}
            />
            {guest.mobile ? (
              <ReviewValue
                dir="ltr"
                label="شماره موبایل"
                value={toPersianDigits(guest.mobile)}
              />
            ) : null}
          </ReviewGrid>
        ) : null}
      </ReviewSection>

      {draft.expectedArrivalTime ? (
        <ReviewSection title="زمان تقریبی ورود">
          <p className="text-sm font-bold text-foreground">
            {toPersianDigits(draft.expectedArrivalTime.slice(0, 5))}
            {draft.expectedArrivalDayOffset === 1 ? " روز بعد" : null}
          </p>
          {outsideReception ? (
            <KoochAlert className="mt-3" variant="warning">
              پیش از پرداخت، برای ورود خارج از ساعت پذیرش معمول با پشتیبانی کوچ هماهنگ کنید.
              <div className="mt-2"><BookingSupportContact phone={supportPhone} loading={supportLoading} /></div>
            </KoochAlert>
          ) : null}
        </ReviewSection>
      ) : null}

      {draft.specialRequest.trim() ? (
        <ReviewSection title="درخواست ویژه">
          <p className="break-words text-sm leading-7 text-foreground">
            {draft.specialRequest.trim()}
          </p>
        </ReviewSection>
      ) : null}
    </div>
  );
}

function ReviewSection({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section className="py-4">
      <h2 className="text-sm font-bold text-muted-foreground">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function ReviewGrid({ children }: { children: React.ReactNode }) {
  return <dl className="grid gap-4 sm:grid-cols-2">{children}</dl>;
}

function ReviewValue({
  dir,
  label,
  value,
}: {
  dir?: "ltr" | "rtl";
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
      <dd
        className="mt-1 break-words text-sm font-bold text-foreground"
        dir={dir}
      >
        {value}
      </dd>
    </div>
  );
}

function isSafeText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function describeReceptionWindow(hours: ReceptionHours | null): string | null {
  const from = hours?.regularReceptionFrom;
  const until = hours?.regularReceptionUntil;
  if (!from || !until) return null;
  const overnight = isOvernightReceptionWindow(from, until);
  if (overnight === null) return null;

  return `ساعت پذیرش معمول این اقامتگاه از ${toPersianDigits(from.slice(0, 5))} تا ${toPersianDigits(until.slice(0, 5))}${overnight ? " روز بعد" : ""} است.`;
}

function isOutsideReceptionHours(time: string, hours: ReceptionHours | null): boolean {
  const from = hours?.regularReceptionFrom;
  const until = hours?.regularReceptionUntil;
  return Boolean(time && from && until &&
    isArrivalWithinReceptionWindow(time, from, until) === false);
}

function isValidClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isValidStoredArrival(time: string, offset: unknown): boolean {
  if (offset === null) return time === "";
  if (offset === 0) return arrivalOptions.some((option) => option.value === time);
  return offset === 1 && isValidClockTime(time);
}

function restoreGuestDraft(value: unknown): CheckoutGuestDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const guest = value as Partial<Record<keyof CheckoutGuestDraft, unknown>>;
  if (
    !isSafeText(guest.firstName, 100) ||
    !isSafeText(guest.lastName, 100) ||
    !isSafeText(guest.mobile, 30) ||
    !isSafeText(guest.email, 320) ||
    !isSafeText(guest.nationalCode, 20)
  )
    return undefined;
  return {
    firstName: guest.firstName,
    lastName: guest.lastName,
    mobile: guest.mobile,
    email: guest.email,
    nationalCode: guest.nationalCode,
  };
}

function normalizeMobile(value: string): string | null {
  let normalized = toLatinDigits(value).replace(/[^+\d]/g, "");
  if (normalized.startsWith("0098")) normalized = `0${normalized.slice(4)}`;
  else if (normalized.startsWith("+98")) normalized = `0${normalized.slice(3)}`;
  else if (normalized.startsWith("98") && normalized.length === 12)
    normalized = `0${normalized.slice(2)}`;
  return normalized || null;
}

function isValidMobile(value: string) {
  const digits = value.startsWith("+") ? value.slice(1) : value;
  return /^\d{8,15}$/.test(digits);
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function toLatinDigits(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 1776 ? code - 1776 : code - 1632);
  });
}

function toPersianDigits(value: string) {
  return value.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}
