"use client";
import { ReservationOccupancySummary } from "./ReservationOccupancySummary";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { createUuid } from "@/lib/uuid";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochAmountInWords } from "@/components/KoochAmountInWords";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";
import { KoochCard } from "@/components/KoochCard";
import { KoochConfirmDialog } from "@/components/KoochConfirmDialog";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { financialDateOptions } from "@/lib/financial-date-options";
import { KoochTimeline } from "@/components/KoochTimeline";
import { ManualOrderSettlement, type ManualOrderBalance } from "./ManualOrderSettlement";
import { ManualPaymentPreparation } from "./ManualPaymentPreparation";
import { ReservationPaymentLinkScope } from "./ReservationPaymentLinkScope";
import { ReservationPaymentLinkValue, validPaymentLinkUrl } from "./ReservationPaymentLinkValue";
import { cancellationCashStatus, ReservationFinancialSummary, ReservationOrderFinancialSummary, ReservationFinancialDetails, ReservationPricingBreakdown, ReservationPaymentRow } from "./ReservationFinancialTab";
import { ReservationDetailsSurface, ReservationDetailsTabs, type ReservationDetailsTab } from "./ReservationDetailsSurface";
import {
  KoochCheckbox,
  KoochDropdownChevron,
  KoochAmountInput,
  KoochField,
  KoochInput,
  KoochSelect,
  KoochTextarea,
} from "@/components/KoochFormControls";
import type {
  ReservationCancellationPayload,
  ReservationCancellationFinancialState,
  ReservationCancellationReason,
  ReservationTimelineEvent,
  ReservationTableItem,
  ReservationTableStatus,
} from "@/components/reservations/ReservationTable";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { bookedRatePlanLabel } from "@/lib/booked-rate-plan";
import { reservationTimelineLabel } from "@/lib/reservation-timeline";
import { toPersianDigits } from "@/lib/persian-digits";
import { useReservationPaymentCountdown } from "@/lib/reservation-countdown";
import { apiRequest, ApiRequestError } from "@/lib/owner-api";
import cancellationStyles from "./ReservationCancellationDialog.module.css";
import { ReservationCancellationTerms } from "./ReservationCancellationTerms";
import detailsStyles from "./ReservationDetailsSurface.module.css";
import { KoochTable, KoochTableHeader, KoochTableBody, KoochTableRow, KoochTableHead, KoochTableCell } from "@/components/KoochTable";

interface ReservationDetailsDialogProps {
  initialTab?: ReservationDetailsTab;
  allowOrderPaymentLink?: boolean;
  paymentLink?: { reservationId: number; paymentLink: string; expiresAtUtc: string } | null;
  presentation?: "dialog" | "page";
  showAdminActivities?: boolean;
  ownerActivityPropertyId?: number;
  canAddInternalNote?: boolean;
  onAssignTask?: (reservation: ReservationTableItem) => void;
  loading?: boolean;

  onCancel?: (
    reservation: ReservationTableItem,
    cancellation: ReservationCancellationPayload,
  ) => void | Promise<void>;
  onRejectCancellationRequest?: (
    reservation: ReservationTableItem,
    note: string | null,
  ) => Promise<void>;
  onCreateCancellationRequest?: (
    reservation: ReservationTableItem,
    request: { reason: ReservationCancellationReason | "PaymentExpired"; message: string | null },
  ) => Promise<void>;
  onRefund?: (
    reservation: ReservationTableItem,
    refund: ReservationRefundPayload,
  ) => void | Promise<void>;
  onEdit?: (reservation: ReservationTableItem) => void;
  onViewVoucher?: (reservation: ReservationTableItem) => void;
  onSendPaymentLink?: (
    reservation: ReservationTableItem,
    orderQuoteHash?: string,
  ) => void | Promise<void>;
  onRefresh?: (reservation: ReservationTableItem) => void | Promise<void>;
  onOrderSettled?: (reservation: ReservationTableItem) => void | Promise<void>;
  onPrepareManualPayment?: (reservation: ReservationTableItem, reservationIds?: number[]) => Promise<void>;
  manualPayments?: AdminManualPayment[];
  manualPaymentsLoading?: boolean;
  onCreateManualPayment?: (
    reservation: ReservationTableItem,
    payment: AdminManualPaymentCreatePayload,
  ) => void | Promise<void>;
  onApproveManualPayment?: (paymentId: number) => void | Promise<void>;
  onRejectManualPayment?: (
    paymentId: number,
    reason: string,
  ) => void | Promise<void>;
  onStatusChange?: (
    reservation: ReservationTableItem,
    status: ReservationTableStatus,
  ) => void | Promise<void>;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  reservation: ReservationTableItem | null;
}

export interface ReservationRefundPayload {
  referenceNumber: string;
  refundedAt: string;
  reason: string;
  note: string | null;
  idempotencyKey: string;
}

export type ManualPaymentMethod =
  | "CardToCard"
  | "BankTransfer"
  | "Paya"
  | "Satna"
  | "AccountTransfer"
  | "Other";

export interface AdminManualPaymentCreatePayload {
  amount: number;
  currency: string;
  method: ManualPaymentMethod;
  paymentDate: string;
  paymentTime: string | null;
  referenceNumber: string | null;
  destinationBank: string | null;
  destinationAccountReference: string | null;
  notes: string | null;
}

export interface AdminManualPayment extends AdminManualPaymentCreatePayload {
  currencyLabel?: string | null;
  paymentId: number;
  reservationId: number;
  status: "Pending" | "Successful" | "Failed" | "Refunded";
  verificationStatus: "PendingVerification" | "Approved" | "Rejected";
  submittedByUserId?: number | null;
  submittedBy?: string | null;
  submittedAtUtc: string;
  verifiedByUserId?: number | null;
  verifiedBy?: string | null;
  verifiedAtUtc?: string | null;
  rejectedByUserId?: number | null;
  rejectedBy?: string | null;
  rejectedAtUtc?: string | null;
  rejectionReason?: string | null;
}

const manualPaymentMethodOptions: Array<{
  value: ManualPaymentMethod;
  label: string;
}> = [
  { value: "CardToCard", label: "کارت‌به‌کارت" },
  { value: "BankTransfer", label: "واریز بانکی" },
  { value: "Paya", label: "پایا" },
  { value: "Satna", label: "ساتنا" },
  { value: "AccountTransfer", label: "انتقال حساب" },
  { value: "Other", label: "سایر" },
];

const manualPaymentMethodLabels = Object.fromEntries(
  manualPaymentMethodOptions.map((option) => [option.value, option.label]),
) as Record<ManualPaymentMethod, string>;

const manualPaymentVerificationLabels = {
  PendingVerification: "در انتظار بررسی",
  Approved: "تأیید شده",
  Rejected: "رد شده",
} as const;

const manualPaymentStatusLabels = {
  Pending: "در انتظار",
  Successful: "موفق",
  Failed: "ناموفق",
  Refunded: "بازگشت داده‌شده",
} as const;

function localIsoToday() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function moneyCents(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

const statusLabels: Record<string, string> = {
  Pending: "در انتظار",
  Confirmed: "تایید شده",
  Rejected: "رد شده",
  Cancelled: "لغو شده",
  Paid: "پرداخت شده",
  Completed: "تکمیل شده",
  OnHold: "در انتظار بررسی",
  Expired: "منقضی شده",
  PendingApproval: "در انتظار تایید",
  ApprovedAwaitingPayment: "در انتظار پرداخت",
  PaymentExpired: "مهلت پرداخت گذشته",
  CapacityLost: "ظرفیت از دست رفته",
};

const sourceLabels: Record<string, string> = {
  Website: "وب‌سایت",
  OwnerManual: "ثبت مالک",
  PhoneReferral: "ارجاع تلفنی",
  AdminCreated: "ثبت ادمین",
  ExternalChannel: "کانال بیرونی",
};

const cancellationReasonOptions: Array<{
  value: ReservationCancellationReason;
  label: string;
}> = [
  { value: "GuestRequest", label: "درخواست مهمان" },
  { value: "NonPayment", label: "عدم پرداخت" },
  { value: "NoAvailability", label: "نبود ظرفیت" },
  { value: "PropertyRuleConflict", label: "تعارض با قوانین اقامتگاه" },
  { value: "DuplicateReservation", label: "رزرو تکراری" },
  { value: "InvalidGuestInformation", label: "اطلاعات نامعتبر مهمان" },
  {
    value: "PropertyMaintenanceOrForceMajeure",
    label: "تعمیرات اقامتگاه / شرایط اضطراری",
  },
  { value: "AdministrativeCorrection", label: "اصلاح اداری" },
  { value: "Other", label: "سایر" },
];

const cancellationReasonLabels = Object.fromEntries(
  cancellationReasonOptions.map((option) => [option.value, option.label]),
) as Record<ReservationCancellationReason, string>;

const cancellationRequestReasonOptions = [
  ...cancellationReasonOptions,
  { value: "PaymentExpired", label: "پایان مهلت پرداخت" },
] as const;

const supportRequestSchema = z.object({
  reason: z.string().min(1, "دلیل درخواست را انتخاب کنید.").refine(
    (value) => cancellationRequestReasonOptions.some((option) => option.value === value),
    "دلیل درخواست معتبر نیست.",
  ),
  message: z.string().max(2000, "پیام نمی‌تواند بیش از ۲۰۰۰ نویسه باشد."),
});

function SupportCancellationRequestDialog({
  onClose,
  onSubmit,
  open,
}: {
  onClose: () => void;
  onSubmit: (request: { reason: ReservationCancellationReason | "PaymentExpired"; message: string | null }) => Promise<void>;
  open: boolean;
}) {
  const [submitError, setSubmitError] = useState("");
  const submittingRef = useRef(false);
  const form = useForm<z.infer<typeof supportRequestSchema>>({
    resolver: zodResolver(supportRequestSchema),
    defaultValues: { reason: "", message: "" },
  });

  async function submit(values: z.infer<typeof supportRequestSchema>) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitError("");
    try {
      await onSubmit({
        reason: values.reason as ReservationCancellationReason | "PaymentExpired",
        message: values.message.trim() || null,
      });
      onClose();
      form.reset();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "ثبت درخواست لغو انجام نشد.");
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <KoochDialog
      closeDisabled={form.formState.isSubmitting}
      description="این درخواست به نمایندگی از مهمان ثبت می‌شود و به معنی لغو فوری رزرو نیست."
      footer={<>
        <KoochButton disabled={form.formState.isSubmitting} onClick={onClose} variant="outline">انصراف</KoochButton>
        <KoochButton form="support-cancellation-request-form" loading={form.formState.isSubmitting} type="submit">ثبت درخواست</KoochButton>
      </>}
      onOpenChange={(next) => { if (!next && !form.formState.isSubmitting) onClose(); }}
      open={open}
      size="sm"
      title="ثبت درخواست لغو از طرف مهمان"
    >
      <form className="grid gap-4" id="support-cancellation-request-form" onSubmit={form.handleSubmit(submit)}>
        <Controller control={form.control} name="reason" render={({ field }) => (
          <KoochField error={form.formState.errors.reason?.message} label="دلیل درخواست" required>
            <KoochSelect error={form.formState.errors.reason?.message} name={field.name} onBlur={field.onBlur} onChange={field.onChange} value={field.value}>
              <option value="">انتخاب دلیل</option>
              {cancellationRequestReasonOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </KoochSelect>
          </KoochField>
        )} />
        <Controller control={form.control} name="message" render={({ field }) => (
          <KoochField error={form.formState.errors.message?.message} label="پیام (اختیاری)">
            <KoochTextarea error={form.formState.errors.message?.message} maxLength={2000} name={field.name} onBlur={field.onBlur} onChange={field.onChange} rows={3} value={field.value} />
          </KoochField>
        )} />
        {submitError && <p className="text-sm text-destructive" role="alert">{submitError}</p>}
      </form>
    </KoochDialog>
  );
}

const statusActionText: Record<
  string,
  {
    label: string;
    description: string;
    variant?: "information" | "question" | "warning" | "destructive";
  }
> = {
  ApprovedAwaitingPayment: {
    label: "آماده پرداخت",
    description:
      "رزرو به وضعیت آماده پرداخت منتقل می‌شود و اطلاع‌رسانی برای مهمان ثبت خواهد شد.",
    variant: "warning",
  },
  Rejected: {
    label: "رد درخواست",
    description: "درخواست رزرو رد می‌شود و دیگر قابل ویرایش نخواهد بود.",
    variant: "destructive",
  },
  Confirmed: {
    label: "تایید رزرو",
    description: "رزرو تایید می‌شود. پرداخت یا کاهش موجودی انجام نمی‌شود.",
    variant: "information",
  },
  Completed: {
    label: "تکمیل / خروج",
    description: "رزرو تکمیل‌شده علامت می‌خورد.",
    variant: "warning",
  },
  PaymentExpired: {
    label: "اتمام مهلت پرداخت",
    description: "رزرو به وضعیت اتمام مهلت پرداخت منتقل می‌شود.",
    variant: "destructive",
  },
};

function statusVariant(status?: ReservationTableStatus) {
  if (status === "Confirmed" || status === "Paid" || status === "Completed") {
    return "success" as const;
  }

  if (
    status === "Pending" ||
    status === "OnHold" ||
    status === "PendingApproval" ||
    status === "ApprovedAwaitingPayment"
  ) {
    return "warning" as const;
  }

  if (
    status === "Cancelled" ||
    status === "Rejected" ||
    status === "Expired" ||
    status === "PaymentExpired" ||
    status === "CapacityLost"
  ) {
    return "destructive" as const;
  }

  return "muted" as const;
}

function formatDate(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return toPersianDigits(
    new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date),
  );
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return toPersianDigits(
    new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  );
}

function formatNumber(value?: number | null) {
  if (value === null || value === undefined) return "-";
  return toPersianDigits(new Intl.NumberFormat("fa-IR").format(value));
}

function formatSource(value?: string | null) {
  if (!value) return "-";
  return sourceLabels[value] ?? value;
}

function formatDuration(seconds?: number | null) {
  if (seconds === null || seconds === undefined) return "-";

  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  const formatter = new Intl.NumberFormat("fa-IR", {
    minimumIntegerDigits: 2,
  });

  return toPersianDigits(
    `${formatter.format(minutes)}:${formatter.format(remainingSeconds)}`,
  );
}

function isUnpaidReservation(reservation: ReservationTableItem) {
  if (typeof reservation.remainingAmount === "number") {
    return reservation.remainingAmount > 0;
  }

  const totalAmount = reservation.finalAmount ?? reservation.totalPrice;
  if (
    typeof totalAmount === "number" &&
    typeof reservation.paidAmount === "number"
  ) {
    return reservation.paidAmount < totalAmount;
  }

  return reservation.status !== "Paid";
}

function DetailItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div data-reservation-item className="grid gap-1 rounded-md border border-border bg-background px-3 py-2">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="min-h-6 text-sm font-bold text-foreground">{value}</dd>
    </div>
  );
}

function DetailSection({
  action,
  children,
  footer,
  title,
}: {
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  title: string;
}) {
  return (
    <KoochCard data-reservation-section className="grid gap-3" padding="sm" variant="elevated">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
        {action}
      </div>
      <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</dl>
      {footer}
    </KoochCard>
  );
}

function TimelineSection({ events, journey = false, currencyLabel }: { events: ReservationTimelineEvent[]; journey?: boolean; currencyLabel: string }) {
  const displayedEvents = journey
    ? [...events].sort((a, b) => Date.parse(a.timestampUtc) - Date.parse(b.timestampUtc))
    : events;

  return (
    <KoochCard className="grid gap-3" padding="sm" variant="elevated">
      <h3 className="text-sm font-bold text-foreground">خط زمانی</h3>
      {events.length === 0 ? (
        <p className="text-sm font-semibold text-muted-foreground">
          رویدادی برای این رزرو ثبت نشده است.
        </p>
      ) : (
        <KoochTimeline orientation={journey ? "horizontal" : "vertical"} label={journey ? "مسیر رزرو" : "خط زمانی رزرو"}
          items={displayedEvents.map((event, index) => {
            const reason = event.cancellationReason
              ? cancellationReasonLabels[event.cancellationReason]
              : null;
            const status = event.status
              ? (statusLabels[event.status] ?? event.status)
              : null;

            return {
                id: `${event.type}-${event.timestampUtc}-${index}`,
                title: reservationTimelineLabel(event.type),
                timestamp: <time dateTime={event.timestampUtc}>
                    {formatDateTime(event.timestampUtc)}
                  </time>,
                actor: event.actor?.trim() ? `توسط ${toPersianDigits(event.actor)}` : undefined,
                status: status ? `وضعیت: ${status}` : undefined,
                description: reason || event.note || event.oldAmount != null || event.newAmount != null ? <>
                {reason && <p>دلیل: {reason}</p>}
                {(event.oldAmount !== null && event.oldAmount !== undefined) ||
                (event.newAmount !== null && event.newAmount !== undefined) ? (
                  <span className="text-xs font-semibold text-muted-foreground">
                    از{" "}
                    {toPersianDigits(
                      formatCurrency(event.oldAmount, { currencyLabel }),
                    )}{" "}
                    به{" "}
                    {toPersianDigits(
                      formatCurrency(event.newAmount, { currencyLabel }),
                    )}
                  </span>
                ) : null}
                {event.note && (
                  <p className="whitespace-pre-wrap break-words text-xs leading-6 text-muted-foreground">
                    {event.note}
                  </p>
                )}
                </> : undefined,
            };
          })} />
      )}
    </KoochCard>
  );
}

interface ActivityDisplay {
  id?: number;
  actorUserId?: number | null;
  actorDisplayName: string;
  activityType: string;
  title: string;
  details: string | null;
  occurredAtUtc: string;
}

interface ReservationActivity extends ActivityDisplay {
  id: number;
  actorUserId: number | null;
}

interface OwnerActivityPage {
  items: ActivityDisplay[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function ActivityEntries({ activities, deduplicate = false, compact = false }: { activities: ActivityDisplay[]; deduplicate?: boolean; compact?: boolean }) {
  const entries: ActivityDisplay[] = [];
  for (const activity of activities) {
    const existing = deduplicate && activity.id !== undefined ? entries.find(item => item.id === activity.id) : undefined;
    if (existing) {
      existing.details = [...new Set([existing.details, activity.details].filter(Boolean))].join("\n") || null;
    } else entries.push({ ...activity });
  }
  return (
    <ol className={compact ? detailsStyles.activityList : "grid gap-0"} aria-label="سابقه فعالیت‌ها">
      {entries.map((activity, index) => (
        <li className={compact ? detailsStyles.activityItem : "relative grid gap-1 border-r-2 border-border py-3 pr-5 first:pt-1 last:border-transparent last:pb-1"} key={activity.id ?? index}>
          {!compact && <span aria-hidden="true" className="absolute -right-[5px] top-4 h-2 w-2 rounded-full bg-primary/70" />}
          <div className={compact ? detailsStyles.eventHeading : "flex flex-wrap items-center justify-between gap-2"}>
            <strong className="text-sm text-foreground">{compact && activity.activityType === "PaymentPrepared" ? "آماده‌سازی برای پرداخت" : activity.title}</strong>
            <time className="text-xs text-muted-foreground" dateTime={activity.occurredAtUtc}>{formatDateTime(activity.occurredAtUtc)}</time>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{activity.actorUserId === null || (activity.actorUserId === undefined && activity.actorDisplayName === "System") ? "سیستم" : activity.actorDisplayName}</span>
            <span aria-label="نوع فعالیت" className="rounded-md border border-border px-1.5 py-0.5">{activity.activityType === "InternalNote" ? "یادداشت داخلی" : "فعالیت"}</span>
          </div>
          {activity.details && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{activity.details}</p>}
        </li>
      ))}
    </ol>
  );
}

function AdminActivitySection({ reservationId, canAddNote, deduplicate = false, compact = false }: { reservationId: number; canAddNote: boolean; deduplicate?: boolean; compact?: boolean }) {
  const [activities, setActivities] = useState<ReservationActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    setActivities([]);
    setNote("");
    setNoteError("");
    apiRequest<ReservationActivity[]>(`/admin/reservations/${reservationId}/activities`)
      .then((result) => { if (active) setActivities(result); })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "دریافت تاریخچه فعالیت‌ها انجام نشد.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reservationId, reload]);

  async function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = note.trim();
    if (!details) {
      setNoteError("متن یادداشت را وارد کنید.");
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setNoteError("");
    try {
      const created = await apiRequest<ReservationActivity>(
        `/admin/reservations/${reservationId}/activities/internal-notes`,
        { method: "POST", body: JSON.stringify({ details }) },
      );
      setActivities((current) => [...current, created].sort((a, b) =>
        Date.parse(a.occurredAtUtc) - Date.parse(b.occurredAtUtc) || a.id - b.id));
      setNote("");
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : "ثبت یادداشت انجام نشد.");
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <KoochCard className="grid gap-3" padding="sm" variant="elevated">
      <h3 className="text-sm font-bold text-foreground">تاریخچه فعالیت‌ها</h3>
      {loading ? <p className="text-sm text-muted-foreground" role="status">در حال دریافت فعالیت‌ها...</p> :
        loadError ? <div className="grid justify-items-start gap-2" role="alert">
          <p className="text-sm text-destructive">{loadError}</p>
          <KoochButton onClick={() => setReload((value) => value + 1)} size="sm" variant="outline">تلاش دوباره</KoochButton>
        </div> : activities.length === 0 ?
          <p className="text-sm text-muted-foreground">هنوز فعالیتی ثبت نشده است.</p> :
          <ActivityEntries activities={activities} deduplicate={deduplicate} compact={compact} />}
      {canAddNote && (
        <form className="grid gap-2 border-t border-border pt-3" onSubmit={submitNote}>
          <KoochField error={noteError || undefined} helperText="این یادداشت فقط برای مدیران است و به اقامتگاه یا مهمان نمایش داده نمی‌شود." label="یادداشت داخلی">
            <KoochTextarea maxLength={4000} onChange={(event) => { setNote(event.target.value); if (noteError) setNoteError(""); }} rows={2} value={note} />
          </KoochField>
          <KoochButton className="justify-self-start" loading={saving} size="sm" type="submit">افزودن یادداشت داخلی</KoochButton>
        </form>
      )}
    </KoochCard>
  );
}

function OwnerActivitySection({ propertyId, reservationId }: { propertyId: number; reservationId: number }) {
  const [pages, setPages] = useState<Record<number, ActivityDisplay[]>>({});
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const generationRef = useRef(0);
  const requestInFlightRef = useRef(false);

  const loadPage = useCallback(async (nextPage: number, generation: number) => {
    if (requestInFlightRef.current) return;
    requestInFlightRef.current = true;
    setLoading(true);
    setLoadError("");
    try {
      const result = await apiRequest<OwnerActivityPage>(
        `/owner/properties/${propertyId}/reservations/${reservationId}/activities?page=${nextPage}&pageSize=20`,
      );
      if (generationRef.current !== generation) return;
      setPages((current) => ({ ...current, [nextPage]: result.items }));
      setPage(nextPage);
      setTotalPages(result.totalPages);
    } catch (error) {
      if (generationRef.current === generation) {
        setLoadError(error instanceof Error ? error.message : "دریافت تاریخچه فعالیت‌ها انجام نشد.");
      }
    } finally {
      if (generationRef.current === generation) {
        requestInFlightRef.current = false;
        setLoading(false);
      }
    }
  }, [propertyId, reservationId]);

  useEffect(() => {
    const generation = ++generationRef.current;
    requestInFlightRef.current = false;
    setPages({});
    setPage(0);
    setTotalPages(0);
    void loadPage(1, generation);
    return () => { generationRef.current += 1; };
  }, [loadPage]);

  const activities = Object.keys(pages)
    .map(Number)
    .sort((left, right) => left - right)
    .flatMap((loadedPage) => pages[loadedPage]);

  return (
    <KoochCard className="grid gap-3" padding="sm" variant="elevated">
      <h3 className="text-sm font-bold text-foreground">تاریخچه فعالیت‌ها</h3>
      {loading && page === 0 && <p className="text-sm text-muted-foreground" role="status">در حال دریافت فعالیت‌ها...</p>}
      {activities.length > 0 && <ActivityEntries activities={activities} />}
      {!loading && page > 0 && activities.length === 0 && !loadError && (
        <p className="text-sm text-muted-foreground">هنوز فعالیتی ثبت نشده است.</p>
      )}
      {loadError && (
        <div className="grid justify-items-start gap-2" role="alert">
          <p className="text-sm text-destructive">{loadError}</p>
          <KoochButton onClick={() => void loadPage(page + 1, generationRef.current)} size="sm" variant="outline">تلاش دوباره</KoochButton>
        </div>
      )}
      {page > 0 && page < totalPages && !loadError && (
        <KoochButton className="justify-self-start" loading={loading} onClick={() => void loadPage(page + 1, generationRef.current)} size="sm" variant="outline">
          نمایش فعالیت‌های بیشتر
        </KoochButton>
      )}
    </KoochCard>
  );
}



function fundingSourceLabel(source: { sourceType: string; withdrawable: boolean }) {
  return source.sourceType === "ExternalPayment" ? "پرداخت خارجی" :
    source.withdrawable ? "اعتبار قابل برداشت" : "اعتبار غیرقابل برداشت";
}

function ReservationCancellationDialog({
  onClose,
  onConfirm,
  reservation,
  financial,
  financialLoading,
  mode,
}: {
  onClose: () => void;
  onConfirm: (cancellation: ReservationCancellationPayload) => Promise<void>;
  reservation: ReservationTableItem;
  financial?: ReservationCancellationFinancialState | null;
  financialLoading: boolean;
  mode: "direct" | "guestRequest";
}) {
  const reviewingGuestRequest = mode === "guestRequest";
  const guestRequest = reviewingGuestRequest ? reservation.cancellationRequest : null;
  const currencyLabel = useSiteCurrencyLabel(reservation.currencyLabel);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const reviewRef = useRef<HTMLButtonElement>(null);
  const [confirmationReady, setConfirmationReady] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const [editingFinancial, setEditingFinancial] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const blockingReasonId = useId();
  const previousView = useRef("form");
  const financialSnapshot = useRef<ReturnType<typeof financialValues> | null>(null);
  const [serverError, setServerError] = useState("");
  const [reason, setReason] = useState<ReservationCancellationReason | "">(reviewingGuestRequest ? "GuestRequest" : "");
  const [explanation, setExplanation] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [explanationError, setExplanationError] = useState("");
  const [manual, setManual] = useState(false);
  const [guestRefund, setGuestRefund] = useState("");
  const [propertyShare, setPropertyShare] = useState("");
  const [koochShare, setKoochShare] = useState("");
  const [financialNote, setFinancialNote] = useState("");
  const [financialNoteOpen, setFinancialNoteOpen] = useState(false);
  const financialNoteId = useId();
  const [forfeited, setForfeited] = useState("");
  const [sourceValues, setSourceValues] = useState<Record<string, { cash: string; wallet: string; retained: string }>>({});
  const funding = financial?.funding;
  const requiresManual = Boolean(funding && funding.walletAmount > 0);
  const fundingManual = Boolean(funding && (requiresManual || manual));
  const forfeitedCents = moneyCents(forfeited);
  const sourceRows = funding?.sources.map((source) => {
    const values = sourceValues[source.sourceToken] ?? { cash: "", wallet: "", retained: "" };
    const cash = source.maxCashRefundAmount > 0 ? moneyCents(values.cash) : 0;
    const wallet = source.maxWalletRestoreAmount > 0 ? moneyCents(values.wallet) : 0;
    const retained = moneyCents(values.retained);
    const valid = cash !== null && wallet !== null && retained !== null &&
      cash + wallet + retained === moneyCents(String(source.fundedAmount)) &&
      cash <= (moneyCents(String(source.maxCashRefundAmount)) ?? 0) &&
      wallet <= (moneyCents(String(source.maxWalletRestoreAmount)) ?? 0);
    return { source, values, cash, wallet, retained, valid };
  }) ?? [];
  const cashTotal = sourceRows.reduce((sum, row) => sum + (row.cash ?? 0), 0);
  const walletTotal = sourceRows.reduce((sum, row) => sum + (row.wallet ?? 0), 0);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const operationKeyRef = useRef<string | null>(null);
  const paid = financial?.paidCancellation === true;
  const grossCents = paid && financial.grossPaidAmount !== null
    ? moneyCents(String(financial.grossPaidAmount)) : null;
  const guestCents = moneyCents(guestRefund);
  const propertyCents = moneyCents(propertyShare);
  const koochCents = moneyCents(koochShare);
  const splitCents = guestCents !== null && propertyCents !== null && koochCents !== null
    ? guestCents + propertyCents + koochCents : null;
  const fundingTotal = cashTotal + walletTotal + (propertyCents ?? 0) + (koochCents ?? 0) + (forfeitedCents ?? 0);
  const fundingAmountsKnown = sourceRows.length > 0 && sourceRows.every(row =>
    row.cash !== null && row.wallet !== null && row.retained !== null) &&
    propertyCents !== null && koochCents !== null && forfeitedCents !== null;
  const validSplit = fundingManual
    ? grossCents !== null && sourceRows.length > 0 && sourceRows.every((r) => r.valid) &&
      propertyCents !== null && koochCents !== null && forfeitedCents !== null && fundingTotal === grossCents
    : grossCents !== null && splitCents === grossCents;
  const displayMoney = (amount: number | null) =>
    toPersianDigits(formatCurrency(amount, { currencyLabel }));
  const financialMoney = (amount: number | null | undefined) => amount == null
    ? <span className={cancellationStyles.unknown}>نامشخص</span> : displayMoney(amount);
  const tableCurrencyLabel = currencyLabel;
  const tableMoney = (amount: number | null | undefined) => amount == null
    ? <span className={cancellationStyles.unknown}>نامشخص</span>
    : tableCurrencyLabel ? toPersianDigits(formatCurrency(amount, { showCurrency: false })) : displayMoney(amount);
  const invalidateOperation = () => {
    if (!editingFinancial) { operationKeyRef.current = null; setServerError(""); }
  };

  function financialValues() {
    return { manual, guestRefund, propertyShare, koochShare, financialNote, forfeited, sourceValues };
  }

  function editFinancial() {
    financialSnapshot.current = financialValues();
    setFinancialNoteOpen(Boolean(financialNote.trim()));
    setValidationAttempted(false);
    setEditingFinancial(true);
  }

  function discardFinancial() {
    const saved = financialSnapshot.current;
    if (saved) {
      setManual(saved.manual); setGuestRefund(saved.guestRefund);
      setPropertyShare(saved.propertyShare); setKoochShare(saved.koochShare);
      setFinancialNote(saved.financialNote); setForfeited(saved.forfeited);
      setSourceValues(saved.sourceValues);
    }
    setValidationAttempted(false);
    setEditingFinancial(false);
    financialSnapshot.current = null;
  }

  function applyFinancial() {
    setValidationAttempted(true);
    if (financialDataIssue || grossCents === null || (manual || fundingManual) && !validSplit) return;
    if (JSON.stringify(financialValues()) !== JSON.stringify(financialSnapshot.current)) {
      operationKeyRef.current = null;
      setServerError("");
    }
    financialSnapshot.current = null;
    setEditingFinancial(false);
    setValidationAttempted(false);
  }

  const hasAppliedManual = (manual || fundingManual) && validSplit;
  const serverAllocation = financial?.mode != null;
  const refundAmount = manual || fundingManual
    ? hasAppliedManual ? fundingManual ? (cashTotal + walletTotal) / 100 : guestCents! / 100 : null
    : financial?.guestRefundAmount != null
      ? financial.mode === "ManualFundingV2"
        ? financial.guestWalletRestoreAmount != null ? financial.guestRefundAmount + financial.guestWalletRestoreAmount : null
        : financial.guestRefundAmount
      : null;
  const allocatedProperty = hasAppliedManual ? propertyCents! / 100 : financial?.finalPropertyShare;
  const allocatedKooch = hasAppliedManual ? koochCents! / 100 : financial?.finalKoochShare;
  const allocatedForfeit = hasAppliedManual && fundingManual ? forfeitedCents! / 100 : financial?.forfeitedAmount;
  const assignedCents = fundingManual ? fundingAmountsKnown ? fundingTotal : null : splitCents;
  const displayedAssignedCents = manual || fundingManual ? assignedCents : null;

  const financialDataIssue = financialLoading
    ? "در حال دریافت اطلاعات مالی رزرو؛ تا پایان بارگذاری امکان تأیید وجود ندارد."
    // An explicit zero paid balance also supports unpaid cancellation without ManagePayments.
    : !financial && reservation.paidAmount !== 0
      ? "اطلاعات مالی لغو در دسترس نیست؛ دیالوگ را ببندید و جزئیات رزرو را دوباره دریافت کنید. نبود اطلاعات به معنی پرداخت‌نشده بودن رزرو نیست."
      : paid && grossCents === null
        ? "مبلغ پرداخت‌شده در دسترس نیست؛ دیالوگ را ببندید و جزئیات رزرو را دوباره دریافت کنید."
        : "";
  const amountIssue = (value: string, cents: number | null, limit?: number) => cents === null
    ? value.trim() ? "مبلغ نامنفی با حداکثر دو رقم اعشار وارد کنید." : "مبلغ را وارد کنید؛ اگر سهمی ندارد، صفر وارد کنید."
    : limit !== undefined && cents > (moneyCents(String(limit)) ?? 0) ? `سقف مجاز ${displayMoney(limit)} است.` : "";
  const differenceMessage = (difference: number, subject: string) =>
    `${subject} ${displayMoney(Math.abs(difference) / 100)} ${difference > 0 ? "کمتر" : "بیشتر"} از مبلغ پرداخت‌شده است.`;
  function sourceIssues({ source, values, cash, wallet, retained }: (typeof sourceRows)[number]) {
    const issues: string[] = [];
    const channels: Array<[string, string, number | null, number | null]> = [
      ...(source.maxCashRefundAmount > 0 ? [["بازپرداخت نقدی", values.cash, cash, source.maxCashRefundAmount] as [string, string, number | null, number]] : []),
      ...(source.maxWalletRestoreAmount > 0 ? [["بازگردانی به کیف پول", values.wallet, wallet, source.maxWalletRestoreAmount] as [string, string, number | null, number]] : []),
      ["بازگردانده نمی‌شود", values.retained, retained, null],
    ];
    for (const [label, value, cents, limit] of channels) {
      const error = amountIssue(value, cents, limit ?? undefined);
      if (error) issues.push(`${label}: ${error}`);
    }
    if (cash !== null && wallet !== null && retained !== null) {
      const difference = (moneyCents(String(source.fundedAmount)) ?? 0) - cash - wallet - retained;
      if (difference !== 0) issues.push(differenceMessage(difference, "جمع تخصیص این منبع"));
    }
    return issues;
  }
  const allocationIssues: string[] = [];
  if (paid && (manual || fundingManual) && !validSplit) {
    if (fundingManual) {
      if (!sourceRows.length) allocationIssues.push("جزئیات منابع پرداخت موجود نیست؛ جزئیات رزرو را دوباره دریافت کنید.");
      sourceRows.forEach((row, index) => sourceIssues(row).forEach(issue =>
        allocationIssues.push(`${fundingSourceLabel(row.source)} (${toPersianDigits(String(index + 1))}): ${issue}`)));
    } else {
      const error = amountIssue(guestRefund, guestCents);
      if (error) allocationIssues.push(`مبلغ بازپرداخت به مهمان: ${error}`);
    }
    for (const [label, value, cents] of [
      ["سهم نهایی اقامتگاه", propertyShare, propertyCents], ["سهم نهایی کوچ", koochShare, koochCents],
      ...(fundingManual ? [["اعتبار/مبلغ سوخت‌شده", forfeited, forfeitedCents] as const] : []),
    ] as const) {
      const error = amountIssue(value, cents);
      if (error) allocationIssues.push(`${label}: ${error}`);
    }
    if (grossCents !== null && displayedAssignedCents !== null && grossCents !== displayedAssignedCents)
      allocationIssues.push(differenceMessage(grossCents - displayedAssignedCents, "جمع کل تخصیص"));
  }
  const blockingReasons = submitting ? ["در حال ثبت لغو رزرو؛ لطفاً منتظر بمانید."] :
    financialDataIssue ? [financialDataIssue] : allocationIssues;

  useEffect(() => {
    const view = editingFinancial ? "editor" : confirmationReady ? "confirmation" : "form";
    const previous = previousView.current;
    if (previous === view) return;
    previousView.current = view;
    const frame = window.requestAnimationFrame(() => {
      (view !== "form" ? cancelRef : previous === "editor" ? editRef : reviewRef).current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [confirmationReady, editingFinancial]);

  function validateCancellation() {
    const trimmedExplanation = explanation.trim();
    const nextReasonError = reason ? "" : "دلیل لغو را انتخاب کنید.";
    const nextExplanationError = trimmedExplanation
      ? ""
      : "توضیحات لغو را وارد کنید.";

    setReasonError(nextReasonError);
    setExplanationError(nextExplanationError);
    setValidationAttempted(true);
    if (financialDataIssue || nextReasonError || nextExplanationError || !reason || paid && (manual || fundingManual) && !validSplit ||
        paid && grossCents === null) return false;
    return true;
  }

  async function confirmCancellation() {
    if (!confirmationReady || editingFinancial || submittingRef.current) return;
    if (!validateCancellation() || !reason) {
      setConfirmationReady(false);
      return;
    }
    setServerError("");
    submittingRef.current = true;
    setSubmitting(true);
    try {
      operationKeyRef.current ??= createUuid();
      const financialResolution = paid ? fundingManual ? {
        mode: "ManualFundingV2" as const,
        finalPropertyShare: propertyCents! / 100,
        finalKoochShare: koochCents! / 100,
        forfeitedAmount: forfeitedCents! / 100,
        sourceDispositions: sourceRows.map((r) => ({ sourceToken: r.source.sourceToken,
          cashRefundAmount: r.cash! / 100, walletRestoreAmount: r.wallet! / 100, notReturnedAmount: r.retained! / 100 })),
        ...(financialNote.trim() ? { note: financialNote.trim() } : {}),
      } : manual ? {
        mode: "ManualOverride" as const,
        guestRefundAmount: guestCents! / 100,
        finalPropertyShare: propertyCents! / 100,
        finalKoochShare: koochCents! / 100,
        ...(financialNote.trim() ? { note: financialNote.trim() } : {}),
      } : {
        mode: "AutomaticFullRefundV1" as const,
        ...(financialNote.trim() ? { note: financialNote.trim() } : {}),
      } : undefined;
      await onConfirm({
        reason, explanation: explanation.trim(), idempotencyKey: operationKeyRef.current,
        ...(financialResolution ? { financialResolution } : {}),
      });
      operationKeyRef.current = null;
      onClose();
    } catch (error) {
      setConfirmationReady(false);
      // Retain the decision and idempotency key for an exact retry.
      const body = error instanceof ApiRequestError && error.body && typeof error.body === "object"
        ? error.body as { code?: string; errors?: Record<string, unknown> } : null;
      const messages = Object.values(body?.errors ?? {}).flatMap((value) =>
        Array.isArray(value) ? value.filter((message): message is string => typeof message === "string") : []);
      setServerError(body?.code === "PostSettlementNettingRequired"
        ? "این رزرو قبلاً تسویه شده است؛ لغو مالی به فرایند اصلاح تسویه نیاز دارد."
        : messages.length ? messages.join(" ")
        : error instanceof Error ? error.message : "لغو رزرو انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const summary = <section className={cancellationStyles.summary} aria-label="خلاصه رزرو">
    <div className={cancellationStyles.property}>{reservation.propertyName || "-"}</div>
    {([
      ["مهمان", reservation.guestName?.trim() || reservation.guestFullName?.trim() || "نامشخص"],
      ["وضعیت", statusLabels[reservation.status] ?? reservation.status],
      ["ورود", formatDate(reservation.checkInDate)],
      ["خروج", formatDate(reservation.checkOutDate)],
      ["مبلغ رزرو", displayMoney(reservation.finalAmount ?? reservation.totalPrice ?? null)],
      ...(paid && financial.grossPaidAmount != null && financial.grossPaidAmount > 0
        ? [["مبلغ پرداخت‌شده", displayMoney(financial.grossPaidAmount)]] : []),
    ]).map(([label, value]) => <dl key={label} className={cancellationStyles.summaryItem}>
      <dt>{label}</dt><dd className={value === "نامشخص" ? cancellationStyles.unknown : undefined}>{value}</dd>
    </dl>)}
    <details className="col-span-full text-sm">
      <summary className="cursor-pointer font-semibold">شرایط لغو زمان ثبت</summary>
      <div className="pt-2"><ReservationCancellationTerms policy={reservation.cancellationPolicySnapshot?.policy}
        captured={!!reservation.cancellationPolicySnapshot?.capturedAtUtc} /></div>
    </details>
  </section>;

  const financialEditor = <section className={cancellationStyles.body} aria-label="تسویه مالی لغو رزرو">
    <p className="text-sm text-muted-foreground">این ویرایش فقط تخصیص محلی مبالغ است؛ لغو یا بازپرداختی انجام نمی‌شود.</p>
    {grossCents === null && <KoochAlert variant="warning" title="اطلاعات مالی کامل نیست">مبلغ پرداخت‌شده در دسترس نیست؛ جزئیات رزرو را دوباره دریافت کنید.</KoochAlert>}
    {!requiresManual && <KoochButton type="button" size="sm" variant="outline" className="justify-self-start" disabled={Boolean(financialDataIssue)}
      onClick={() => setManual(current => !current)}>{manual ? "بازگردانی پیش‌فرض سرور" : "تعیین دستی مبالغ"}</KoochButton>}
    {!manual && !fundingManual && <p className="text-sm">تخصیص پیش‌فرض سرور اعمال خواهد شد؛ نتیجهٔ نهایی پس از ثبت مشخص می‌شود.</p>}
              {manual && !fundingManual && (
                <>
                  <section className={cancellationStyles.editorSection} aria-label="تخصیص منابع پرداخت">
                    <h3>تخصیص منابع پرداخت</h3>
                    <KoochField label="مبلغ بازپرداخت به مهمان" required
                      error={validationAttempted && guestCents === null ? "مبلغ معتبر و نامنفی با حداکثر دو رقم اعشار وارد کنید." : undefined}>
                      <KoochAmountInput currencyLabel={currencyLabel} value={guestRefund}
                        onValueChange={value => { invalidateOperation(); setGuestRefund(value); }} />
                    </KoochField>
                  </section>
                  <section className={cancellationStyles.editorSection} aria-label="سهم‌های نهایی">
                    <h3>سهم‌های نهایی</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                    {([
                      ["سهم نهایی اقامتگاه", propertyShare, setPropertyShare, propertyCents],
                      ["سهم نهایی کوچ", koochShare, setKoochShare, koochCents],
                    ] as const).map(([label, value, setValue, cents]) => (
                      <KoochField key={label} label={label} required
                        error={validationAttempted && cents === null ? "مبلغ معتبر و نامنفی با حداکثر دو رقم اعشار وارد کنید." : undefined}>
                        <KoochAmountInput currencyLabel={currencyLabel} value={value}
                          onValueChange={(value) => { invalidateOperation(); setValue(value); }} />
                      </KoochField>
                    ))}
                  </div>
                  </section>
                </>
              )}
              {fundingManual && (
                <>
                  <section className={cancellationStyles.editorSection} aria-label="تخصیص منابع پرداخت">
                  <h3>تخصیص منابع پرداخت</h3>
                  <p className="text-sm text-muted-foreground">برای هر منبع، همه مبالغ را مشخص کنید؛ برای گزینه‌های بدون سهم، صفر وارد کنید.</p>
                  {sourceRows.map((row) => {
                    const { source, values, cash, wallet, retained } = row;
                    const issues = sourceIssues(row);
                    return (
                    <fieldset key={source.sourceToken} className="grid gap-3 border-t border-border pt-3">
                      <legend className="font-medium text-foreground">
                        {fundingSourceLabel(source)}
                        {" — "}{displayMoney(source.fundedAmount)}
                      </legend>
                      {(source.reference || source.reason) && <p className="text-sm text-muted-foreground">{source.reference} {source.reason}</p>}
                      {source.paymentMethod && <p className="text-sm text-muted-foreground">روش پرداخت: {source.paymentMethod === "Online" ? "آنلاین" : manualPaymentMethodLabels[source.paymentMethod as ManualPaymentMethod] ?? "دستی"}{source.paymentStatus ? ` — ${manualPaymentStatusLabels[source.paymentStatus as keyof typeof manualPaymentStatusLabels] ?? "وضعیت نامشخص"}` : ""}</p>}
                      {source.expiresAtUtc && <p className="text-sm">تاریخ انقضا: {formatDateTime(source.expiresAtUtc)}</p>}
                      {!source.withdrawable && <p className="text-sm text-muted-foreground">اعتبار غیرنقدی قابل بازپرداخت نقدی نیست.</p>}
                      {source.expired && <p className="text-sm text-destructive">اعتبار بازگردانده‌شده منقضی شده و قابل استفاده نخواهد بود.</p>}
                      <div className="grid gap-3 sm:grid-cols-3">
                        {([
                          ...(source.maxCashRefundAmount > 0 ? [["cash", "بازپرداخت نقدی"] as const] : []),
                          ...(source.maxWalletRestoreAmount > 0 ? [["wallet", "بازگردانی به منبع اصلی کیف پول"] as const] : []),
                          ["retained", "بازگردانده نمی‌شود"] as const,
                        ]).map(([key, label]) => (
                          <KoochField key={key} label={label} required error={
                            amountIssue(values[key], key === "cash" ? cash : key === "wallet" ? wallet : retained,
                              key === "cash" ? source.maxCashRefundAmount : key === "wallet" ? source.maxWalletRestoreAmount : undefined) || undefined}>
                            <KoochAmountInput currencyLabel={currencyLabel} value={values[key]}
                              onValueChange={(value) => { invalidateOperation(); setSourceValues((current) => ({
                                ...current, [source.sourceToken]: { ...values, [key]: value },
                              })); }} />
                          </KoochField>
                        ))}
                      </div>
                      {issues.length > 0 && <ul aria-label="خطاهای تخصیص این منبع" className="grid gap-1 text-sm text-destructive" aria-live="polite">
                        {issues.map(issue => <li key={issue}>{issue}</li>)}
                      </ul>}
                    </fieldset>
                  ); })}
                  </section>
                  <section className={cancellationStyles.editorSection} aria-label="سهم‌های نهایی">
                  <h3>سهم‌های نهایی</h3>
                  <p className="text-sm text-muted-foreground">جمع مبالغ «بازگردانده نمی‌شود» باید بین سهم اقامتگاه، سهم کوچ و مبلغ سوخت‌شده تخصیص یابد.</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {([
                      ["سهم نهایی اقامتگاه", propertyShare, setPropertyShare],
                      ["سهم نهایی کوچ", koochShare, setKoochShare],
                      ["اعتبار/مبلغ سوخت‌شده", forfeited, setForfeited],
                    ] as const).map(([label, value, setValue]) => (
                      <KoochField key={label} label={label} required error={amountIssue(value, moneyCents(value)) || undefined}>
                        <KoochAmountInput currencyLabel={currencyLabel} value={value}
                          onValueChange={(value) => { invalidateOperation(); setValue(value); }} />
                      </KoochField>
                    ))}
                  </div>
                  </section>
                </>
              )}

    <div>
      <KoochButton type="button" size="sm" variant="ghost" aria-expanded={financialNoteOpen}
        aria-controls={financialNoteId} onClick={() => setFinancialNoteOpen(current => !current)}>
        {financialNoteOpen ? "بستن یادداشت مالی" : financialNote.trim() ? "نمایش یادداشت مالی (دارای متن)" : "افزودن یادداشت مالی"}
      </KoochButton>
      <div id={financialNoteId} hidden={!financialNoteOpen}>
        <KoochField label="یادداشت تصمیم مالی (اختیاری)">
          <KoochTextarea rows={2} maxLength={2000} value={financialNote}
            onChange={event => setFinancialNote(event.target.value)} />
        </KoochField>
      </div>
    </div>
    <div className={cancellationStyles.balance} aria-live="polite" aria-label="تطبیق مبالغ">
      <dl>
        <div><dt>مبلغ پرداخت‌شده</dt><dd>{financialMoney(financial?.grossPaidAmount)}</dd></div>
        <div><dt>جمع تخصیص</dt><dd>{financialMoney(displayedAssignedCents === null ? null : displayedAssignedCents / 100)}</dd></div>
        <div><dt>اختلاف</dt><dd>{financialMoney(grossCents !== null && displayedAssignedCents !== null ? (grossCents - displayedAssignedCents) / 100 : null)}</dd></div>
      </dl>
      {(manual || fundingManual) && validationAttempted && !validSplit && <p role="alert" className="text-sm text-destructive">همهٔ مبالغ را تکمیل کنید؛ جمع تخصیص باید دقیقاً برابر مبلغ پرداخت‌شده باشد.</p>}
    </div>
  </section>;

  return (
    <KoochDialog open title={editingFinancial ? "ویرایش مبالغ لغو رزرو" : reviewingGuestRequest ? "بررسی درخواست لغو" : confirmationReady ? "تأیید نهایی لغو رزرو" : <>لغو رزرو <span className={cancellationStyles.reference}>{reservation.reservationNumber}</span></>}
      size="sm" className={cancellationStyles.dialog} bodyClassName={cancellationStyles.dialogBody}
      closeDisabled={submitting} initialFocusRef={cancelRef}
      onOpenChange={(open) => {
        if (!open && !submittingRef.current) {
          if (editingFinancial) discardFinancial();
          else if (confirmationReady) setConfirmationReady(false);
          else onClose();
        }
      }}
      footer={<>
        {blockingReasons.length > 0 && <div id={blockingReasonId} role="status" className="max-h-28 basis-full overflow-y-auto text-sm text-muted-foreground">
          {!editingFinancial && !financialDataIssue && !submitting && <p>برای ادامه، «ویرایش مبالغ» را باز کنید و تخصیص مالی را تکمیل کنید.</p>}
          <ul className="grid gap-1">{blockingReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>}
        {editingFinancial ? <>
        <KoochButton key="apply" type="button" disabled={Boolean(financialDataIssue)} aria-describedby={blockingReasons.length ? blockingReasonId : undefined} onClick={applyFinancial}>اعمال مبالغ</KoochButton>
        <KoochButton ref={cancelRef} type="button" variant="outline" onClick={discardFinancial}>بازگشت</KoochButton>
      </> : <>
        <KoochButton key={confirmationReady ? "confirm" : "review"} ref={reviewRef} type="button" variant="destructive" loading={submitting}
          disabled={Boolean(financialDataIssue) || paid && (manual || fundingManual) && !validSplit}
          aria-describedby={blockingReasons.length ? blockingReasonId : undefined}
          onClick={() => {
            if (confirmationReady) void confirmCancellation();
            else if (validateCancellation()) setConfirmationReady(true);
          }}>{reviewingGuestRequest ? "تأیید درخواست و لغو رزرو" : confirmationReady ? "لغو قطعی رزرو" : "تأیید و لغو رزرو"}</KoochButton>
        <KoochButton ref={cancelRef} type="button" variant="outline" disabled={submitting}
          onClick={() => confirmationReady ? setConfirmationReady(false) : onClose()}>{confirmationReady ? "بازگشت به فرم" : "انصراف"}</KoochButton>
      </>}</>}>
      {guestRequest && !editingFinancial && <section aria-label="درخواست اصلی مهمان" className="mb-3 grid gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <dl className="grid gap-2">
          <div><dt className="text-xs text-muted-foreground">دلیل درخواست مهمان</dt>
            <dd className="mt-1 break-words text-foreground">{guestRequest.reason === "PaymentExpired" ? "پایان مهلت پرداخت" : cancellationReasonLabels[guestRequest.reason] ?? guestRequest.reason}</dd></div>
          <div><dt className="text-xs text-muted-foreground">توضیحات مهمان</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-foreground">{guestRequest.guestMessage?.trim() ? guestRequest.guestMessage : "توضیحی از طرف مهمان ثبت نشده است."}</dd></div>
        </dl>
      </section>}
      {confirmationReady ? <div className={cancellationStyles.body}>
        {summary}
        <KoochAlert variant="destructive" title="لغو رزرو قابل بازگشت نیست">
          با تأیید نهایی، این رزرو لغو می‌شود و امکان بازگرداندن آن وجود ندارد. این اقدام سایر رزروهای سفارش را لغو نمی‌کند.
        </KoochAlert>
        <dl className="grid gap-2 text-sm">
          <div><dt className="text-muted-foreground">دلیل لغو</dt><dd>{reason ? cancellationReasonLabels[reason] : "-"}</dd></div>
          <div><dt className="text-muted-foreground">توضیحات لغو</dt><dd className="whitespace-pre-wrap break-words">{explanation.trim()}</dd></div>
          {paid && <div><dt className="text-muted-foreground">تخصیص مالی درخواستی</dt><dd>{manual || fundingManual ? "تخصیص دستی واردشده" : "پیش‌فرض سرور"}</dd></div>}
        </dl>
        {paid && <>
          <section aria-label="خلاصه عددی تخصیص مالی" className="grid gap-2 text-sm">
            <dl className={cancellationStyles.finalShares}>
              {([
                ["مبلغ پرداخت‌شده", financial.grossPaidAmount],
                ["بازپرداخت نقدی", fundingManual ? cashTotal / 100 : manual ? guestCents! / 100 : financial.grossPaidAmount],
                ["بازگردانی به منابع اصلی کیف پول", fundingManual ? walletTotal / 100 : 0],
                ["سهم نهایی اقامتگاه", manual || fundingManual ? allocatedProperty : 0],
                ["سهم نهایی کوچ", manual || fundingManual ? allocatedKooch : 0],
                ...(fundingManual ? [["اعتبار/مبلغ سوخت‌شده", allocatedForfeit]] : []),
              ] as Array<[string, number | null | undefined]>).map(([label, amount]) =>
                <div key={label}><dt>{label}</dt><dd>{financialMoney(amount)}</dd></div>)}
            </dl>
            {!manual && !fundingManual && <p className="text-muted-foreground">حالت پیش‌فرض سرور: بازپرداخت کامل وجه پرداخت‌شده (بدون محاسبهٔ جریمه در این فرم).</p>}
            {fundingManual && sourceRows.map(row => <dl key={row.source.sourceToken} className="grid gap-1 border-t border-border pt-2">
              <dt>{fundingSourceLabel(row.source)} — {displayMoney(row.source.fundedAmount)}</dt>
              <dd>نقدی: {financialMoney(row.cash! / 100)}؛ کیف پول: {financialMoney(row.wallet! / 100)}؛ بازگردانده نمی‌شود: {financialMoney(row.retained! / 100)}</dd>
            </dl>)}
          </section>
          <p className="text-sm text-muted-foreground">نتیجهٔ مالی پس از ثبت از پاسخ سرور نمایش داده می‌شود. لغو، به معنی انجام بازپرداخت نقدی نیست.</p>
        </>}
      </div> : editingFinancial ? financialEditor :
      <fieldset aria-label="اطلاعات لغو رزرو" disabled={submitting} className={cancellationStyles.fields}>
        <div className={cancellationStyles.body}>
          {serverError && <KoochAlert variant="destructive" title="لغو رزرو انجام نشد">{serverError}</KoochAlert>}
          {paid && grossCents === null && <KoochAlert variant="warning" title="اطلاعات مالی کامل نیست">مبلغ پرداخت‌شده در دسترس نیست. دیالوگ را ببندید و جزئیات رزرو را دوباره دریافت کنید.</KoochAlert>}
          {summary}
          <KoochField error={reasonError} label="دلیل لغو" required>
            <KoochSelect
              required
              disabled={reviewingGuestRequest}
              error={reasonError}
              onChange={(event) => {
                if (reviewingGuestRequest) return;
                invalidateOperation();
                const nextReason = event.target.value as
                  | ReservationCancellationReason
                  | "";
                setReason(nextReason);
                setReasonError("");
              }}
              value={reason}
            >
              <option value="">انتخاب دلیل لغو</option>
              {cancellationReasonOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </KoochSelect>
          </KoochField>

          <KoochField error={explanationError} label={reviewingGuestRequest ? "توضیحات لغو توسط مدیر" : "توضیحات لغو"} required>
            <KoochTextarea
              required
              error={explanationError}
              rows={2}
              maxLength={2000}
              onChange={(event) => {
                invalidateOperation();
                setExplanation(event.target.value);
                setExplanationError("");
              }}
              placeholder="توضیحات دلیل لغو را وارد کنید."
              value={explanation}
            />
          </KoochField>

          {paid && <section className={cancellationStyles.impact} aria-label="تسویه مالی لغو رزرو">
            <div className={cancellationStyles.financialHeader}>
              <div className="grid gap-1">
                <span className="text-xs text-muted-foreground">مبلغ تعیین‌شده برای بازپرداخت</span>
                {refundAmount == null
                  ? <span data-testid="cancellation-refund-amount" className={cancellationStyles.unknown}>نامشخص</span>
                  : <strong data-testid="cancellation-refund-amount">{financialMoney(refundAmount)}</strong>}
              </div>
              <KoochButton ref={editRef} type="button" size="sm" variant="outline" onClick={editFinancial}>ویرایش مبالغ</KoochButton>
            </div>
            <p className="text-xs text-muted-foreground">جمع بازپرداخت نقدی و بازگردانی به منابع اصلی کیف پول؛ این مبلغ به معنی انجام بازپرداخت نیست.</p>
            <KoochButton type="button" size="sm" variant="ghost" className="justify-self-start underline underline-offset-4"
              aria-expanded={detailsOpen} aria-controls={detailsId} onClick={() => setDetailsOpen(current => !current)}>
              {detailsOpen ? "بستن جزئیات" : "مشاهدهٔ جزئیات"}
            </KoochButton>
            <div id={detailsId} hidden={!detailsOpen}>
              {funding?.sources.length ? <>
                <p className={cancellationStyles.tableCurrency}>واحد مبالغ: {tableCurrencyLabel || "نامشخص"}</p>
                <KoochTable role="table" className={cancellationStyles.sourcesTable} aria-label="جزئیات تخصیص منابع پرداخت">
                <KoochTableHeader><KoochTableRow>
                  {["منبع", "پرداخت‌شده", "بازپرداخت نقدی", "بازگردانی کیف پول", "بازگردانده‌نشده"].map(label =>
                    <KoochTableHead key={label}>{label}</KoochTableHead>)}
                </KoochTableRow></KoochTableHeader>
                <KoochTableBody role="rowgroup">{sourceRows.map(({ source, cash, wallet, retained }) => {
                  const values: Array<[string, ReactNode]> = [
                    ["منبع", <><strong>{fundingSourceLabel(source)}</strong>
                      {source.expiresAtUtc && <span className="block text-xs">انقضا: {formatDateTime(source.expiresAtUtc)}</span>}
                      {source.expired && <span className="block text-xs text-destructive">منقضی‌شده</span>}</>],
                    ["مبلغ پرداخت‌شده", tableMoney(source.fundedAmount)],
                    ["بازپرداخت نقدی", tableMoney(hasAppliedManual && fundingManual ? cash! / 100 : serverAllocation ? source.cashRefundAmount : null)],
                    ["بازگردانی به منبع اصلی کیف پول", tableMoney(hasAppliedManual && fundingManual ? wallet! / 100 : serverAllocation ? source.walletRestoreAmount : null)],
                    ["مبلغ بازگردانده‌نشده", tableMoney(hasAppliedManual && fundingManual ? retained! / 100 : serverAllocation ? source.notReturnedAmount : null)],
                  ];
                  return <KoochTableRow role="row" key={source.sourceToken}>{values.map(([label, value]) =>
                    <KoochTableCell role="cell" key={label}><span className={cancellationStyles.mobileLabel} aria-hidden="true">{label}</span><span>{value}</span></KoochTableCell>)}</KoochTableRow>;
                })}</KoochTableBody>
              </KoochTable></> : <p className="text-sm text-muted-foreground">جزئیات منابع پرداخت در پاسخ سرور موجود نیست.</p>}
              <dl className={cancellationStyles.finalShares} aria-label="تخصیص نهایی">
                {[["سهم نهایی اقامتگاه", allocatedProperty], ["سهم نهایی کوچ", allocatedKooch],
                  ...(fundingManual || financial?.mode === "ManualFundingV2" ? [["اعتبار/مبلغ سوخت‌شده", allocatedForfeit]] : []),
                ].map(([label, amount]) => <div key={String(label)}><dt>{label}</dt><dd>{financialMoney(typeof amount === "number" ? amount : null)}</dd></div>)}
              </dl>
              {financialNote.trim() && <p className="mt-3 whitespace-pre-wrap break-words text-sm">یادداشت مالی: {financialNote.trim()}</p>}
            </div>
          </section>}

          <section className={cancellationStyles.consequences} aria-label="پیامدهای لغو">
            <h3 className="font-semibold">پیامدهای لغو</h3>
            <p>پس از تأیید، این رزرو لغو و فقط قابل مشاهده خواهد بود. سایر رزروهای سفارش با این اقدام لغو نمی‌شوند.</p>
            {!paid && !financialDataIssue && <p>این رزرو پرداخت‌شده نیست؛ در این فرم مبلغی برای استرداد تعیین نمی‌شود.</p>}
            {paid && <>
              <p>مبالغ تخصیص‌یافته برای بازپرداخت، با بازپرداخت انجام‌شده متفاوت‌اند. پرداخت نقدی در فرایند جداگانه ثبت می‌شود.</p>
            </>}
          </section>
        </div>
      </fieldset>}
    </KoochDialog>
  );
}

function ReservationRefundDialog({
  onOpenChange,
  onSubmit,
  open,
  reservation,
}: {
  onOpenChange: (open: boolean) => void;
  onSubmit: (refund: ReservationRefundPayload) => Promise<void>;
  open: boolean;
  reservation: ReservationTableItem;
}) {
  const currencyLabel = useSiteCurrencyLabel(reservation.currencyLabel);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [refundDate, setRefundDate] = useState<string | null>(localIsoToday());
  const [refundTime, setRefundTime] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  });
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const operationKeyRef = useRef<string | null>(null);
  const financial = reservation.cancellationFinancial;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const actualTime = refundDate && refundTime ? new Date(`${refundDate}T${refundTime}:00`) : null;
    const nextErrors: Record<string, string> = {};
    if (!referenceNumber.trim()) nextErrors.referenceNumber = "مرجع انتقال را وارد کنید.";
    if (!reason.trim()) nextErrors.reason = "دلیل بازپرداخت را وارد کنید.";
    if (!actualTime || Number.isNaN(actualTime.getTime()) || actualTime.getTime() > Date.now())
      nextErrors.refundedAt = "تاریخ و زمان واقعی بازپرداخت را وارد کنید؛ زمان آینده مجاز نیست.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !actualTime) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      operationKeyRef.current ??= createUuid();
      await onSubmit({
        referenceNumber: referenceNumber.trim(), refundedAt: actualTime.toISOString(),
        reason: reason.trim(), note: note.trim() || null,
        idempotencyKey: operationKeyRef.current,
      });
      operationKeyRef.current = null;
      onOpenChange(false);
    } catch {
      // The page reports the API error; preserve execution facts and key for an exact retry.
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <KoochDialog open={open} onOpenChange={(next) => { if (!submitting) onOpenChange(next); }}
      closeDisabled={submitting} size="sm" title="ثبت بازپرداخت">
      <form id="reservation-refund-form" className="grid gap-4" onSubmit={submit}>
        <p className="rounded-lg border border-border bg-muted p-3 text-sm text-foreground">
          مبلغ بازپرداخت: {toPersianDigits(formatCurrency(financial?.cashRefundPendingAmount ?? financial?.guestRefundAmount, { currencyLabel }))}
        </p>
        <KoochField label="مرجع انتقال" error={errors.referenceNumber} required>
          <KoochInput value={referenceNumber} maxLength={200} dir="ltr" error={errors.referenceNumber}
            onChange={(event) => { operationKeyRef.current = null; setReferenceNumber(event.target.value); }} />
        </KoochField>
        <div className="grid gap-3 sm:grid-cols-2">
          <KoochField label="تاریخ بازپرداخت" error={errors.refundedAt} required>
            <KoochDatePicker mode="single" {...financialDateOptions} size="compact" label={null}
              value={refundDate} onChange={(value) => {
                operationKeyRef.current = null; setRefundDate(value);
                setErrors((current) => ({ ...current, refundedAt: "" }));
              }} />
          </KoochField>
          <KoochField label="زمان بازپرداخت" error={errors.refundedAt} required>
            <KoochInput type="time" value={refundTime} error={errors.refundedAt}
              onChange={(event) => { operationKeyRef.current = null; setRefundTime(event.target.value); }} />
          </KoochField>
        </div>
        <KoochField label="دلیل بازپرداخت" error={errors.reason} required>
          <KoochTextarea value={reason} maxLength={1000} error={errors.reason}
            onChange={(event) => { operationKeyRef.current = null; setReason(event.target.value); }} />
        </KoochField>
        <KoochField label="یادداشت (اختیاری)">
          <KoochTextarea value={note} maxLength={2000}
            onChange={(event) => { operationKeyRef.current = null; setNote(event.target.value); }} />
        </KoochField>
        <div className="flex flex-wrap justify-end gap-2">
          <KoochButton type="button" variant="outline" disabled={submitting}
            onClick={() => onOpenChange(false)}>انصراف</KoochButton>
          <KoochButton type="submit" loading={submitting}>ثبت بازپرداخت</KoochButton>
        </div>
      </form>
    </KoochDialog>
  );
}

function ManualPaymentCreateDialog({
  onOpenChange,
  onSubmit,
  open,
  reservation,
  orderReceiptAction,
}: {
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: AdminManualPaymentCreatePayload) => Promise<void>;
  open: boolean;
  reservation: ReservationTableItem;
  orderReceiptAction?: ReactNode;
}) {
  const reservationId = reservation.reservationId ?? reservation.id;
  const [balanceSource, setBalanceSource] = useState(reservation);
  const amount = balanceSource.remainingAmount;
  const knownBalance = typeof amount === "number" && Number.isFinite(amount) && amount >= 0;
  const validBalance = knownBalance && amount > 0;
  const inFlight = useRef(false);
  const [method, setMethod] = useState<ManualPaymentMethod>("BankTransfer");
  const [paymentDate, setPaymentDate] = useState<string | null>(localIsoToday());
  const [paymentTime, setPaymentTime] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [destinationBank, setDestinationBank] = useState("");
  const [destinationAccountReference, setDestinationAccountReference] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const currency = balanceSource.currency?.trim().toUpperCase() ?? "";
  const currencyLabel = useSiteCurrencyLabel(balanceSource.currencyLabel);

  useEffect(() => {
    if (!open) return;
    setBalanceSource(reservation);
    setMethod("BankTransfer");
    setPaymentDate(localIsoToday());
    setPaymentTime("");
    setReferenceNumber("");
    setDestinationBank("");
    setDestinationAccountReference("");
    setNotes("");
    setErrors({});
  // Balance refreshes must not clear operator-entered receipt details.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservationId, open]);

  useEffect(() => {
    if (!open) return;
    if (reservation.remainingAmount !== balanceSource.remainingAmount || reservation.currency !== balanceSource.currency) {
      setBalanceSource(reservation);
      setErrors({ submit: "مانده یا واحد پول تغییر کرده است؛ مبلغ جدید را بررسی و دوباره ثبت کنید." });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reservation.remainingAmount, reservation.currency]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const nextErrors: Record<string, string> = {};
    if (!validBalance) nextErrors.submit = "ماندهٔ معتبر و قابل دریافت در دسترس نیست؛ اطلاعات رزرو را تازه‌سازی کنید.";
    if (!currency) nextErrors.currency = "واحد پول رزرو در دسترس نیست.";
    if (!paymentDate) nextErrors.paymentDate = "تاریخ پرداخت را انتخاب کنید.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !paymentDate) return;

    inFlight.current = true;
    setSubmitting(true);
    try {
      const fresh = await apiRequest<ReservationTableItem>(`/admin/reservations/${reservationId}`);
      if (fresh.remainingAmount !== amount || fresh.currency?.trim().toUpperCase() !== currency) {
        setBalanceSource(fresh);
        setErrors({ submit: "مانده یا واحد پول تغییر کرده است؛ مبلغ جدید را بررسی و دوباره ثبت کنید." });
        return;
      }
      if (fresh.status !== "ApprovedAwaitingPayment" || !validBalance) {
        setErrors({ submit: "این رزرو در وضعیت فعلی قابل دریافت وجه نیست؛ جزئیات رزرو را تازه‌سازی کنید." });
        return;
      }
      await onSubmit({
        amount: fresh.remainingAmount!,
        currency,
        method,
        paymentDate,
        paymentTime: paymentTime || null,
        referenceNumber: referenceNumber.trim() || null,
        destinationBank: destinationBank.trim() || null,
        destinationAccountReference: destinationAccountReference.trim() || null,
        notes: notes.trim() || null,
      });
      onOpenChange(false);
    } catch (caught) {
      setErrors({ submit: caught instanceof Error ? caught.message : "ثبت رسید انجام نشد؛ دوباره تلاش کنید." });
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <KoochDialog
      closeDisabled={submitting}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <KoochButton disabled={submitting} onClick={() => onOpenChange(false)} type="button" variant="outline">
            انصراف
          </KoochButton>
          <KoochButton form="manual-payment-form" disabled={!validBalance || !currency} loading={submitting} type="submit">
            ثبت پرداخت
          </KoochButton>
        </div>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="sm"
      title="ثبت پرداخت دستی"
    >
      <div className="mb-3 grid gap-2 text-sm">
        <p>ثبت دریافت برای رزرو <bdi>{reservation.reservationNumber}</bdi></p>
        <div className="grid gap-1 py-2">
          <span className="text-muted-foreground">مبلغ دریافت کامل ماندهٔ این رزرو</span>
          <output aria-label="مبلغ دریافت" className="text-xl font-bold tabular-nums">{knownBalance ? formatCurrency(amount, { currencyLabel }) : "نامشخص"}</output>
          {knownBalance && <KoochAmountInWords value={amount} currencyLabel={currencyLabel} />}
        </div>
        <p className="text-muted-foreground">این رسید برای بررسی ثبت می‌شود؛ ثبت آن به‌تنهایی تأیید پرداخت یا رزرو نیست. فقط وجه قبلاً دریافت‌شده را ثبت کنید؛ این اقدام از مهمان وجه برداشت نمی‌کند.</p>
        {errors.submit && <KoochAlert title="ثبت رسید انجام نشد" variant="destructive">{errors.submit}</KoochAlert>}
        {errors.currency && <KoochAlert title="واحد پول در دسترس نیست" variant="destructive">{errors.currency}</KoochAlert>}
        {orderReceiptAction && <div className="grid justify-items-start gap-2 border-b border-border pb-3">
          <p className="text-muted-foreground">مسیر جداگانهٔ کل سفارش، رسید را طبق قواعد موجود به‌صورت تأییدشده ثبت می‌کند.</p>
          {orderReceiptAction}
        </div>}
      </div>
      <form className="grid gap-3 sm:grid-cols-2" id="manual-payment-form" onSubmit={submit}>

        <KoochField label="روش پرداخت" required>
          <KoochSelect onChange={(event) => setMethod(event.target.value as ManualPaymentMethod)} value={method}>
            {manualPaymentMethodOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </KoochSelect>
        </KoochField>
        <KoochField error={errors.paymentDate} label="تاریخ پرداخت" required>
          <KoochDatePicker
            {...financialDateOptions}
            label={null}
            mode="single"
            portal="dialog"
            onChange={(value) => {
              setPaymentDate(value);
              setErrors((current) => ({ ...current, paymentDate: "" }));
            }}
            size="compact"
            value={paymentDate}
          />
        </KoochField>
        <KoochField label="شماره پیگیری">
          <KoochInput maxLength={200} onChange={(event) => setReferenceNumber(event.target.value)} value={referenceNumber} />
        </KoochField>
        <details className="sm:col-span-2">
          <summary className="cursor-pointer py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">جزئیات اختیاری</summary>
          <div className="grid gap-3 pt-2 sm:grid-cols-2">
        <KoochField label="ساعت پرداخت (اختیاری)">
          <KoochInput onChange={(event) => setPaymentTime(event.target.value)} type="time" value={paymentTime} />
        </KoochField>
        <KoochField label="بانک مقصد">
          <KoochInput maxLength={100} onChange={(event) => setDestinationBank(event.target.value)} value={destinationBank} />
        </KoochField>
        <KoochField label="شناسه حساب مقصد">
          <KoochInput maxLength={200} onChange={(event) => setDestinationAccountReference(event.target.value)} value={destinationAccountReference} />
        </KoochField>
        <KoochField className="md:col-span-2" label="یادداشت">
          <KoochTextarea maxLength={2000} onChange={(event) => setNotes(event.target.value)} value={notes} />
        </KoochField>
          </div>
        </details>
      </form>
    </KoochDialog>
  );
}

function ManualPaymentRejectDialog({
  onOpenChange,
  onSubmit,
  open,
}: {
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: string) => Promise<void>;
  open: boolean;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setError("");
    }
  }, [open]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const normalized = reason.trim();
    if (!normalized) {
      setError("دلیل رد پرداخت را وارد کنید.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(normalized);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KoochDialog
      closeDisabled={submitting}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <KoochButton disabled={submitting} onClick={() => onOpenChange(false)} type="button" variant="outline">انصراف</KoochButton>
          <KoochButton form="manual-payment-reject-form" loading={submitting} type="submit" variant="destructive">رد پرداخت</KoochButton>
        </div>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="sm"
      title="رد پرداخت دستی"
    >
      <form id="manual-payment-reject-form" onSubmit={submit}>
        <KoochField error={error} label="دلیل رد" required>
          <KoochTextarea
            error={error}
            maxLength={1000}
            onChange={(event) => {
              setReason(event.target.value);
              setError("");
            }}
            value={reason}
          />
        </KoochField>
      </form>
    </KoochDialog>
  );
}

function ReservationActionGroup({ kind, children, presentation }: {
  kind: string; children: ReactNode; presentation: "dialog" | "page";
}) {
  return presentation === "page" ? <div data-action-group={kind}>{children}</div> : <>{children}</>;
}

export function ReservationDetailsDialog({
  initialTab = "reservation",
  allowOrderPaymentLink = false,
  paymentLink,
  presentation = "dialog",
  showAdminActivities = false,
  ownerActivityPropertyId,
  canAddInternalNote = false,
  onAssignTask,
  loading = false,
  manualPayments = [],
  manualPaymentsLoading = false,

  onApproveManualPayment,
  onCancel,
  onCreateCancellationRequest,
  onRejectCancellationRequest,
  onRefund,
  onCreateManualPayment,
  onEdit,
  onViewVoucher,
  onRejectManualPayment,
  onRefresh,
  onOrderSettled,
  onPrepareManualPayment,
  onSendPaymentLink,
  onStatusChange,
  onOpenChange,
  open,
  reservation,
}: ReservationDetailsDialogProps) {
  const siteCurrencyLabel = useSiteCurrencyLabel();
  const [activeTab, setActiveTab] = useState<ReservationDetailsTab>(initialTab);
  useEffect(() => { setActiveTab(initialTab); }, [initialTab, reservation?.id, reservation?.reservationId]);
  const tabsId = useId();
  const currencyLabel = reservation?.currencyLabel?.trim() || siteCurrencyLabel;
  const cancellationCurrencyLabel = currencyLabel;
  const guestName = reservation?.guestName ?? reservation?.guestFullName ?? "-";
  const guestEmail = reservation?.guestEmail ?? reservation?.email ?? "-";
  const identityNumber =
    reservation?.guestNationalCode ?? reservation?.guestPassportNumber ?? "-";
  const roomName = reservation?.roomName ?? reservation?.roomTypeName ?? "-";
  const manualAdjustment = reservation?.manualAdjustment ?? 0;
  const calculatedPrice =
    reservation?.calculatedPrice ?? reservation?.totalPrice ?? 0;
  const totalAmount =
    reservation?.finalAmount ?? calculatedPrice + manualAdjustment;
  const baseAmount = reservation?.baseAmount ?? reservation?.basePrice;
  const childAmount = reservation?.childAmount ?? reservation?.childCharge;
  const extraGuestAmount =
    reservation?.extraGuestAmount ?? reservation?.extraGuestCharge;
  const promotionDiscount =
    reservation?.discountAmount ?? reservation?.promotionDiscount;
  const couponDiscount = reservation?.couponDiscountAmount ?? 0;
  const paidAmount =
    reservation?.paidAmount ??
    (typeof totalAmount === "number" &&
    typeof reservation?.remainingAmount === "number"
      ? Math.max(totalAmount - reservation.remainingAmount, 0)
      : null);
  const statusActions = (reservation?.allowedStatusTransitions ?? []).filter(status =>
    status !== "Completed" || reservation?.cancellationRequest?.status !== "Pending");
  const isReadOnly =
    reservation !== null &&
    [
      "Cancelled",
      "Rejected",
      "PaymentExpired",
      "CapacityLost",
      "Completed",
    ].includes(reservation.status);

  const canCancel =
    !isReadOnly && Boolean(onCancel) && statusActions.includes("Cancelled");
  const pendingCancellationRequest =
    reservation?.cancellationRequest?.status === "Pending";
  const canCreateCancellationRequest = !isReadOnly && statusActions.includes("Cancelled") && Boolean(onCreateCancellationRequest) &&
    (!reservation?.cancellationRequest || reservation.cancellationRequest.status === "Rejected");
  const canRefund = reservation?.status === "Cancelled" &&
    reservation.cancellationFinancial?.refundPending === true && Boolean(onRefund);
  const timelineEvents: ReservationTimelineEvent[] =
    reservation?.timeline && reservation.timeline.length > 0
      ? reservation.timeline
      : [
          ...(reservation?.createdAtUtc
            ? [
                {
                  type: "Created" as const,
                  timestampUtc: reservation.createdAtUtc,
                  actorUserId: reservation.createdByUserId,
                  actor: reservation.createdBy,
                },
              ]
            : []),
          ...(reservation?.changedAtUtc
            ? [
                {
                  type: "Updated" as const,
                  timestampUtc: reservation.changedAtUtc,
                  actorUserId: reservation.changedByUserId,
                },
              ]
            : []),
        ];
  const [cancellationMode, setCancellationMode] = useState<"direct" | "guestRequest" | null>(null);
  const cancellationOpen = cancellationMode !== null;
  const cancellationTriggerRef = useRef<HTMLButtonElement>(null);
  const moreActionsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open || presentation !== "page") return;
    const closeOutside = (event: PointerEvent) => {
      const menu = moreActionsRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open, presentation]);
  const [supportRequestOpen, setSupportRequestOpen] = useState(false);
  const [rejectRequestOpen, setRejectRequestOpen] = useState(false);
  const [rejectRequestNote, setRejectRequestNote] = useState("");
  const [refundOpen, setRefundOpen] = useState(false);


  const [manualPaymentCreateOpen, setManualPaymentCreateOpen] = useState(false);
  const [orderSettlementOpen, setOrderSettlementOpen] = useState(false);
  const [orderBalance, setOrderBalance] = useState<ManualOrderBalance | null>(null);
  useEffect(() => { setOrderBalance(null); }, [reservation]);
  const [approvePaymentId, setApprovePaymentId] = useState<number | null>(null);
  const [rejectPaymentId, setRejectPaymentId] = useState<number | null>(null);
  const [manualPaymentMutationId, setManualPaymentMutationId] = useState<number | null>(null);
  const expiryRefreshStartedRef = useRef(false);
  const shouldShowPaymentCountdown =
    open && reservation?.status === "ApprovedAwaitingPayment";
  const remainingPaymentSeconds = useReservationPaymentCountdown(
    shouldShowPaymentCountdown,
    reservation?.paymentExpiresAtUtc,
    reservation?.remainingPaymentSeconds,
    reservation?.reservationId ?? reservation?.id,
  );
  const linkRemainingSeconds = useReservationPaymentCountdown(
    presentation === "page" && shouldShowPaymentCountdown && paymentLink?.reservationId === (reservation?.reservationId ?? reservation?.id),
    paymentLink?.expiresAtUtc,
  );
  let usablePaymentUrl: string | null = null;
  if (paymentLink && reservation && isUnpaidReservation(reservation) && paymentLink.reservationId === (reservation.reservationId ?? reservation.id) &&
      !reservation?.isPaymentExpired && remainingPaymentSeconds !== null && remainingPaymentSeconds > 0 &&
      linkRemainingSeconds !== null && linkRemainingSeconds > 0) {
    usablePaymentUrl = validPaymentLinkUrl(paymentLink.paymentLink);
  }
  const canSendPaymentLink =
    reservation !== null &&
    !isReadOnly &&
    reservation.status === "ApprovedAwaitingPayment" &&
    !reservation.isPaymentExpired &&
    reservation.isPaymentEligible !== false &&
    isUnpaidReservation(reservation);

  function closeCancellation() {
    setCancellationMode(null);
  }

  useEffect(() => {
    if (open) {
      expiryRefreshStartedRef.current = false;
    }
  }, [
    open,
    reservation?.paymentExpiresAtUtc,
    reservation?.reservationId,
    reservation?.id,
  ]);

  useEffect(() => {
    if (!open) {
      setCancellationMode(null);
      setSupportRequestOpen(false);
      setRejectRequestOpen(false);
      setRejectRequestNote("");
      setRefundOpen(false);
      setManualPaymentCreateOpen(false);
      setOrderSettlementOpen(false);
      setApprovePaymentId(null);
      setRejectPaymentId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!pendingCancellationRequest) {
      setRejectRequestOpen(false);
      setRejectRequestNote("");
    }
  }, [pendingCancellationRequest, reservation?.reservationNumber]);

  useEffect(() => {
    if (!canCreateCancellationRequest) setSupportRequestOpen(false);
  }, [canCreateCancellationRequest]);

  useEffect(() => {
    if (reservation?.cancellationFinancial?.refundPending === false) setRefundOpen(false);
  }, [reservation?.cancellationFinancial?.refundPending]);

  useEffect(() => {
    if (!shouldShowPaymentCountdown || remainingPaymentSeconds === null) {
      return;
    }

    if (remainingPaymentSeconds <= 0) {
      if (reservation && onRefresh && !expiryRefreshStartedRef.current) {
        expiryRefreshStartedRef.current = true;
        void onRefresh(reservation);
      }
      return;
    }
  }, [
    onRefresh,
    remainingPaymentSeconds,
    reservation,
    shouldShowPaymentCountdown,
  ]);

  const primaryStatus = !isReadOnly && onStatusChange
    ? statusActions.find(status => ["ApprovedAwaitingPayment", "Confirmed", "Completed"].includes(status)) : undefined;
  const canPrepareManualPayment = !isReadOnly &&
    reservation?.canPrepareManualPayment === true && Boolean(onPrepareManualPayment);
  const primaryPaymentLink = !canPrepareManualPayment && !primaryStatus && Boolean(onSendPaymentLink) && canSendPaymentLink;
  const verifiedOrder = Boolean(reservation?.bookingSessionId && reservation.bookingSessionCode &&
    Number.isSafeInteger(reservation.linkedReservationCount) && reservation.linkedReservationCount! > 0);
  const singleReservationOrder = verifiedOrder && reservation?.linkedReservationCount === 1;
  const prepareSiblingsOnly = !isReadOnly && !canPrepareManualPayment && verifiedOrder &&
    reservation!.linkedReservationCount! > 1 && reservation?.canPrepareManualOrderPayment === true && Boolean(onPrepareManualPayment);
  const canOfferOrderLink = allowOrderPaymentLink && verifiedOrder && reservation!.linkedReservationCount! > 1 &&
    reservation?.source === "AdminCreated" && !isReadOnly && orderBalance?.remainingAmount !== 0;

  const canRegisterPayment = !isReadOnly && reservation?.status === "ApprovedAwaitingPayment" &&
    !reservation.isPaymentExpired && reservation.isPaymentEligible !== false && isUnpaidReservation(reservation) &&
    !manualPayments.some(payment => payment.verificationStatus === "PendingVerification") && Boolean(onCreateManualPayment);
  const primaryKind = canPrepareManualPayment ? "prepare" : canRegisterPayment ? "manual" :
    primaryStatus ? "status" : primaryPaymentLink ? "link" : null;
  const taskAction = reservation && onAssignTask && (
              <KoochButton variant={presentation === "page" ? "ghost" : "outline"} onClick={() => onAssignTask(reservation)}>
                ارجاع کار
              </KoochButton>
            );
  const voucherAction = reservation && onViewVoucher && (
              <KoochButton variant={presentation === "page" ? "ghost" : "outline"} onClick={() => onViewVoucher(reservation)}>
                مشاهده ووچر
              </KoochButton>
            );
  const editAction = reservation && !isReadOnly && onEdit && (
              <KoochButton
                onClick={() => {

                  onEdit(reservation);
                }}
                variant={presentation === "page" ? "ghost" : "outline"}
              >
                ویرایش
              </KoochButton>
            );
  const orderAction = reservation?.bookingSessionId && reservation.source === "AdminCreated" && reservation.status !== "Cancelled" && onOrderSettled && (
              <ManualOrderSettlement key={reservation.bookingSessionId} bookingSessionId={reservation.bookingSessionId} refreshKey={reservation}
                triggerIcon={presentation === "page" ? <KoochSvgIcon src="/svgs/receipt.svg" /> : undefined}
                actionLabel={presentation === "page" ? "ثبت دریافت کل ماندهٔ سفارش" : undefined}
                open={orderSettlementOpen} onOpenChange={setOrderSettlementOpen} onBalance={setOrderBalance}
                hideTrigger={presentation === "page" && singleReservationOrder && canRegisterPayment}
                onSettled={() => onOrderSettled(reservation)} />
            );
  const linkAction = reservation &&
              !isReadOnly &&
              onSendPaymentLink &&
              (canSendPaymentLink || canOfferOrderLink) && (canOfferOrderLink && presentation !== "page"
                ? <ReservationPaymentLinkScope key={reservation.reservationId ?? reservation.id} reservation={reservation}
                    paymentLink={paymentLink} canLinkCurrent={canSendPaymentLink} primary={false} onCreate={onSendPaymentLink} />
                : <KoochConfirmDialog
                  cancelText="انصراف"
                  confirmText="ارسال لینک پرداخت"
                  description="لینک پرداخت جدید ساخته می‌شود، لینک‌های فعال قبلی باطل می‌شوند و اطلاع‌رسانی پیامک و ایمیل فقط در لاگ ثبت خواهد شد."
                  onConfirm={() => onSendPaymentLink(reservation)}
                  title="ارسال لینک پرداخت"
                  trigger={
                    <KoochButton variant={presentation === "page" && primaryKind === "link" ? "primary" : "outline"}
                      leftIcon={presentation === "page" ? <KoochSvgIcon src="/svgs/message-l.svg" /> : undefined}>
                      ارسال لینک پرداخت
                    </KoochButton>
                  }
                  variant="warning"
                />
              );
  const prepareAction = reservation && canPrepareManualPayment && onPrepareManualPayment &&
    (verifiedOrder && reservation.linkedReservationCount! > 1
      ? <ManualPaymentPreparation key={reservation.reservationId ?? reservation.id} reservation={reservation}
          onPrepare={onPrepareManualPayment} primary={presentation === "page"} />
      : <KoochConfirmDialog
              title="آماده‌سازی برای پرداخت" confirmText="آماده‌سازی برای پرداخت" cancelText="انصراف" variant="question"
              description="فقط این رزرو برای پرداخت آماده می‌شود، ظرفیت نگه داشته می‌شود و مهلت پرداخت آغاز می‌شود. هیچ وجهی دریافت و رزرو نهایی تأیید نمی‌شود."
              onConfirm={() => onPrepareManualPayment(reservation)}
              trigger={<KoochButton variant={presentation === "page" ? "primary" : "outline"}>آماده‌سازی برای پرداخت</KoochButton>} />);
  const siblingPreparationAction = prepareSiblingsOnly && reservation && onPrepareManualPayment &&
    <ManualPaymentPreparation reservation={reservation} onPrepare={onPrepareManualPayment} primary={false}
      actionLabel="آماده‌سازی سایر رزروهای سفارش" />;
  const manualPaymentAction = canRegisterPayment && <KoochButton type="button"
    variant={presentation === "page" && primaryKind === "manual" ? "primary" : "outline"}
    leftIcon={presentation === "page" ? <KoochSvgIcon src="/svgs/receipt.svg" /> : undefined}
    onClick={() => setManualPaymentCreateOpen(true)} size={presentation === "page" ? "md" : "sm"}>{presentation !== "page" ? "ثبت پرداخت دستی" :
      singleReservationOrder ? "ثبت دریافت وجه" : "ثبت دریافت برای این رزرو"}</KoochButton>;
  function transitionAction(nextStatus: ReservationTableStatus) {
    if (!reservation || isReadOnly || !onStatusChange) return null;
    const text = statusActionText[nextStatus] ?? {
      label: statusLabels[nextStatus] ?? nextStatus, description: "وضعیت رزرو تغییر می‌کند.", variant: "warning" as const,
    };
    return <KoochConfirmDialog key={nextStatus} cancelText="انصراف" confirmText={text.label}
      description={text.description} title={text.label} variant={text.variant}
      onConfirm={() => onStatusChange(reservation, nextStatus)}
      trigger={<KoochButton variant={presentation === "page" && primaryKind === "status" && nextStatus === primaryStatus
        ? "primary" : text.variant === "destructive" ? "destructive" : "outline"}>{text.label}</KoochButton>} />;
  }
  const cancelAction = reservation && canCancel && (presentation === "page" || !pendingCancellationRequest) &&
    <KoochButton ref={cancellationTriggerRef} onClick={() => setCancellationMode("direct")} variant={presentation === "page" ? "ghost" : "destructive"} className={presentation === "page" ? detailsStyles.destructiveMenuRow : undefined}>لغو رزرو</KoochButton>;
  const requestAction = reservation && canCreateCancellationRequest &&
    (presentation === "page" || !reservation.cancellationRequest) &&
    <KoochButton onClick={() => setSupportRequestOpen(true)} variant={presentation === "page" ? "ghost" : "outline"} className={presentation === "page" ? detailsStyles.destructiveMenuRow : undefined}>ثبت درخواست لغو از طرف مهمان</KoochButton>;
  const refundAction = reservation && canRefund &&
    <KoochButton onClick={() => setRefundOpen(true)} variant={presentation === "page" ? "destructive" : "outline"}>ثبت بازپرداخت</KoochButton>;
  const primaryAction = primaryKind === "prepare" ? prepareAction :
    primaryKind === "status" && primaryStatus ? transitionAction(primaryStatus) : null;



  const sections = reservation ? {
    request: <>            {reservation.cancellationRequest && (
              <KoochCard className="grid gap-3" padding="sm" variant="muted" aria-label="درخواست لغو مهمان">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">درخواست لغو مهمان</h3>
                  <KoochBadge variant={pendingCancellationRequest ? "default" : "muted"}>
                    {pendingCancellationRequest
                      ? "درخواست لغو در انتظار بررسی"
                      : reservation.cancellationRequest.status === "Rejected" ? "درخواست رد شده" : "درخواست بررسی‌شده"}
                  </KoochBadge>
                </div>
                {reservation.cancellationRequest.requestSource && (
                  <p className="text-xs text-muted-foreground">
                    {reservation.cancellationRequest.requestSource === "Support"
                      ? "ثبت‌شده توسط پشتیبانی"
                      : reservation.cancellationRequest.requestSource === "GuestOnline"
                        ? "ثبت‌شده توسط مهمان"
                        : null}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  ثبت این درخواست به‌معنی لغو رزرو نیست؛ وضعیت رزرو جداگانه در بالا نمایش داده می‌شود.
                </p>
                <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-muted-foreground">دلیل درخواست</dt>
                    <dd className="mt-1 text-foreground">{reservation.cancellationRequest.reason === "PaymentExpired"
                      ? "پایان مهلت پرداخت"
                      : cancellationReasonLabels[reservation.cancellationRequest.reason] ?? reservation.cancellationRequest.reason}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">زمان درخواست</dt>
                    <dd className="mt-1 text-foreground">{formatDateTime(reservation.cancellationRequest.requestedAtUtc)}</dd></div>
                  {reservation.cancellationRequest.guestMessage && (
                    <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">پیام مهمان</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-foreground">{reservation.cancellationRequest.guestMessage}</dd></div>
                  )}
                  {reservation.cancellationRequest.resolvedAtUtc && (
                    <div><dt className="text-xs text-muted-foreground">زمان بررسی</dt>
                      <dd className="mt-1 text-foreground">{formatDateTime(reservation.cancellationRequest.resolvedAtUtc)}</dd></div>
                  )}
                  {reservation.cancellationRequest.resolutionNote && (
                    <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">یادداشت بررسی</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-foreground">{reservation.cancellationRequest.resolutionNote}</dd></div>
                  )}
                </dl>
                {presentation === "dialog" && canCreateCancellationRequest && (
                  <KoochButton className="justify-self-start" onClick={() => setSupportRequestOpen(true)} size="sm" variant="outline">
                    ثبت درخواست لغو از طرف مهمان
                  </KoochButton>
                )}
                {pendingCancellationRequest && (
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    {onRejectCancellationRequest && (
                      <KoochButton onClick={() => setRejectRequestOpen(true)} variant="outline">
                        رد درخواست
                      </KoochButton>
                    )}
                    {canCancel && (
                      <KoochButton ref={cancellationTriggerRef} onClick={() => setCancellationMode("guestRequest")} variant="destructive">
                        بررسی و انجام لغو
                      </KoochButton>
                    )}
                  </div>
                )}
              </KoochCard>
            )}

</>,
    refund: <>            {reservation.status === "Cancelled" && reservation.cancellationFinancial?.paidCancellation && (
              <DetailSection title="تسویه مالی لغو رزرو">
                <div className="grid gap-3 sm:grid-cols-2">
                  {reservation.cancellationFinancial.grossPaidAmount != null && reservation.cancellationFinancial.grossPaidAmount > 0 && <DetailItem label="مبلغ پرداخت‌شده"
                    value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.grossPaidAmount, { currencyLabel: cancellationCurrencyLabel }))} />}
                  {reservation.cancellationFinancial.mode !== null && (
                    <DetailItem label="حالت مالی" value={reservation.cancellationFinancial.mode !== "AutomaticFullRefundV1"
                      ? "تعیین دستی مبالغ" : "بازپرداخت کامل پیش‌فرض"} />
                  )}
                  {reservation.cancellationFinancial.guestRefundAmount != null && (
                    <DetailItem label="مبلغ تخصیص‌یافته به بازپرداخت نقدی"
                      value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.guestRefundAmount, { currencyLabel: cancellationCurrencyLabel }))} />
                  )}
                  {reservation.cancellationFinancial.mode === "ManualFundingV2" && <>
                    {reservation.cancellationFinancial.guestWalletRestoreAmount != null && <DetailItem label="بازگردانی به منابع اصلی کیف پول" value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.guestWalletRestoreAmount, { currencyLabel: cancellationCurrencyLabel }))} />}
                    {reservation.cancellationFinancial.forfeitedAmount != null && <DetailItem label="اعتبار/مبلغ سوخت‌شده" value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.forfeitedAmount, { currencyLabel: cancellationCurrencyLabel }))} />}
                    {reservation.cancellationFinancial.cashRefundExecutedAmount != null && reservation.cancellationFinancial.cashRefundExecutedAmount > 0 && <DetailItem label="بازپرداخت نقدی انجام‌شده" value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.cashRefundExecutedAmount, { currencyLabel: cancellationCurrencyLabel }))} />}
                    {reservation.cancellationFinancial.cashRefundPendingAmount != null && reservation.cancellationFinancial.cashRefundPendingAmount > 0 && <DetailItem label="مبلغ بازپرداخت نقدی در انتظار انجام" value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.cashRefundPendingAmount, { currencyLabel: cancellationCurrencyLabel }))} />}
                  </>}
                  {reservation.cancellationFinancial.finalPropertyShare !== null && (
                    <DetailItem label="سهم نهایی اقامتگاه"
                      value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.finalPropertyShare, { currencyLabel: cancellationCurrencyLabel }))} />
                  )}
                  {reservation.cancellationFinancial.finalKoochShare !== null && (
                    <DetailItem label="سهم نهایی کوچ"
                      value={toPersianDigits(formatCurrency(reservation.cancellationFinancial.finalKoochShare, { currencyLabel: cancellationCurrencyLabel }))} />
                  )}
                  <DetailItem label="وضعیت بازپرداخت" value={presentation === "page" ? cancellationCashStatus(reservation.cancellationFinancial) :
                    reservation.cancellationFinancial.refundPending === true
                      ? "بازپرداخت نقدی در انتظار انجام"
                      : reservation.cancellationFinancial.alreadyHandledByLegacyRefundV1
                        ? "بازپرداخت نقدی قبلاً ثبت شده است."
                        : reservation.cancellationFinancial.guestRefundAmount === 0
                          ? "بازپرداخت نقدی لازم نیست."
                          : reservation.cancellationFinancial.refundPending === false && reservation.cancellationFinancial.guestRefundAmount != null
                            ? "بازپرداخت نقدی ثبت شده است."
                            : "وضعیت اجرای بازپرداخت در دسترس نیست."
                  } />
                </div>
                {reservation.cancellationFinancial.mode === "ManualFundingV2" &&
                  reservation.cancellationFinancial.funding?.sources && (
                    <section className="mt-4 grid gap-2 border-t border-border pt-3 text-sm" aria-label="تصمیم نهایی منابع پرداخت">
                      <h3 className="font-medium text-foreground">تصمیم نهایی منابع پرداخت</h3>
                      {reservation.cancellationFinancial.funding.sources.map((source) => (
                        <div key={source.sourceToken} className="grid gap-1 rounded-lg border border-border p-3">
                          <p className="font-medium">{fundingSourceLabel(source)} — {toPersianDigits(formatCurrency(source.fundedAmount, { currencyLabel: cancellationCurrencyLabel }))}</p>
                          <p>بازپرداخت نقدی: {toPersianDigits(formatCurrency(source.cashRefundAmount, { currencyLabel: cancellationCurrencyLabel }))}</p>
                          <p>بازگردانی به منبع اصلی کیف پول: {toPersianDigits(formatCurrency(source.walletRestoreAmount, { currencyLabel: cancellationCurrencyLabel }))}</p>
                          <p>بازگردانده نمی‌شود: {toPersianDigits(formatCurrency(source.notReturnedAmount, { currencyLabel: cancellationCurrencyLabel }))}</p>
                          {source.expiresAtUtc && <p>تاریخ انقضا: {formatDateTime(source.expiresAtUtc)}</p>}
                          {source.expired && <p className="text-destructive">منقضی‌شده</p>}
                        </div>
                      ))}
                    </section>
                  )}
              </DetailSection>
            )}

</>,
    info: <>            <DetailSection title={presentation === "page" ? "ایجاد رزرو" : "رزرو"}>
              {presentation === "dialog" && <DetailItem label="شماره رزرو" value={toPersianDigits(reservation.reservationNumber || "-")} />}
              <DetailItem
                label="منبع"
                value={formatSource(reservation.source)}
              />
              <DetailItem
                label="تاریخ ایجاد"
                value={formatDateTime(reservation.createdAtUtc)}
              />
              <DetailItem
                label="ایجادکننده"
                value={reservation.createdBy ?? "-"}
              />
            </DetailSection>

            <DetailSection title="مهمان">
              <DetailItem label="نام کامل" value={guestName} />
              {reservation.guestMobile && (
                <DetailItem
                  label="شماره تماس"
                  value={toPersianDigits(reservation.guestMobile)}
                />
              )}
              <DetailItem label="ایمیل" value={guestEmail} />
              <DetailItem
                label="کد ملی / شماره پاسپورت"
                value={toPersianDigits(identityNumber)}
              />
              <DetailItem
                label="ملیت"
                value={reservation.guestNationality ?? "-"}
              />
            </DetailSection>

            <DetailSection title="اقامت">
              <DetailItem
                label="اقامتگاه"
                value={toPersianDigits(reservation.propertyName ?? "-")}
              />
              <DetailItem label="نوع اتاق" value={toPersianDigits(roomName)} />
              {reservation.ratePlanId !== undefined && (
                <DetailItem
                  label="نوع نرخ"
                  value={bookedRatePlanLabel(reservation.ratePlanId != null, reservation.ratePlanName)}
                />
              )}
              {reservation.ratePlanId != null && reservation.mealPlanName && (
                <DetailItem label="وعده غذایی" value={reservation.mealPlanName} />
              )}
              <DetailItem
                label="تاریخ ورود"
                value={formatDate(reservation.checkInDate)}
              />
              <DetailItem
                label="تاریخ خروج"
                value={formatDate(reservation.checkOutDate)}
              />
              <DetailItem
                label="تعداد شب"
                value={formatNumber(reservation.nightsCount)}
              />
              <DetailItem
                label="بزرگسال"
                value={formatNumber(reservation.occupancyOverride?.adults ?? reservation.adults)}
              />
              <DetailItem
                label="کودک"
                value={formatNumber(reservation.occupancyOverride?.children ?? reservation.children)}
              />
              <DetailItem
                label="تعداد اتاق"
                value={formatNumber(reservation.roomCount)}
              />
            </DetailSection>

</>,
    financial: <>            <DetailSection
              title={presentation === "page" ? "مبالغ این رزرو" : "مالی"}
            >
              <DetailItem
                label="قیمت پایه"
                value={toPersianDigits(formatCurrency(baseAmount, { currencyLabel }))}
              />
              <DetailItem
                label="هزینه کودک"
                value={toPersianDigits(formatCurrency(childAmount, { currencyLabel }))}
              />
              <DetailItem
                label="هزینه نفر اضافه"
                value={toPersianDigits(formatCurrency(extraGuestAmount, { currencyLabel }))}
              />
              <DetailItem
                label="تخفیف پروموشن"
                value={toPersianDigits(formatCurrency(promotionDiscount, { currencyLabel }))}
              />
              <DetailItem
                label="تخفیف کوپن"
                value={toPersianDigits(formatCurrency(couponDiscount, { currencyLabel }))}
              />
              <DetailItem
                label="هزینه خدمات"
                value={toPersianDigits(formatCurrency(reservation.serviceFeeAmount, {
                  currencyLabel,
                }))}
              />
              <DetailItem
                label="مالیات"
                value={toPersianDigits(formatCurrency(reservation.taxAmount, { currencyLabel }))}
              />
              <DetailItem
                label="قیمت محاسبه‌شده"
                value={toPersianDigits(formatCurrency(calculatedPrice, { currencyLabel }))}
              />
              <DetailItem
                label="اصلاح دستی"
                value={toPersianDigits(formatCurrency(manualAdjustment, { currencyLabel }))}
              />
              <DetailItem
                label="مبلغ نهایی"
                value={toPersianDigits(formatCurrency(totalAmount, { currencyLabel }))}
              />
              <DetailItem
                label={presentation === "page" && reservation.status === "Cancelled" ? "مبلغ قابل پرداخت (سابقه)" : "مبلغ قابل پرداخت"}
                value={toPersianDigits(formatCurrency(reservation.payableAmount, {
                  currencyLabel,
                }))}
              />
              <DetailItem
                label="مبلغ پرداخت‌شده"
                value={toPersianDigits(formatCurrency(paidAmount, { currencyLabel }))}
              />
              <DetailItem
                label={presentation === "page" && reservation.status === "Cancelled" ? "ماندهٔ ثبت‌شده (سابقه)" : "باقی‌مانده"}
                value={toPersianDigits(formatCurrency(reservation.remainingAmount, {
                  currencyLabel,
                }))}
              />
              <DetailItem label="واحد پول" value={currencyLabel} />
            </DetailSection>

</>,
    payments: <>            {(onCreateManualPayment || manualPayments.length > 0 || manualPaymentsLoading) && (
              <KoochCard className={presentation === "page" ? "grid gap-2" : "grid gap-3"} padding="sm" variant={presentation === "page" ? "default" : "elevated"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">پرداخت‌های دستی</h3>
                  {presentation === "dialog" && manualPaymentAction}
                </div>
                {manualPaymentsLoading ? (
                  <p className="text-sm font-semibold text-muted-foreground">در حال دریافت پرداخت‌ها...</p>
                ) : manualPayments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">پرداخت دستی برای این رزرو ثبت نشده است.</p>
                ) : (
                  <div className={presentation === "page" ? "grid gap-2" : "grid gap-3"}>
                    {manualPayments.map((payment) => {
                      const isPending = payment.verificationStatus === "PendingVerification";
                      const actor = payment.submittedBy ??
                        (payment.submittedByUserId ? `کاربر ${toPersianDigits(payment.submittedByUserId)}` : "-");
                      const paymentActions = isPending && (onApproveManualPayment || onRejectManualPayment) && (
                            <div className={presentation === "page" ? "flex flex-wrap gap-2" : "flex flex-wrap gap-2 border-t border-border pt-3"}>
                              {onApproveManualPayment && (
                                <KoochButton
                                  disabled={manualPaymentMutationId !== null}
                                  onClick={() => setApprovePaymentId(payment.paymentId)}
                                  size={presentation === "page" ? "md" : "sm"}
                                >
                                  تأیید پرداخت
                                </KoochButton>
                              )}
                              {onRejectManualPayment && (
                                <KoochButton
                                  disabled={manualPaymentMutationId !== null}
                                  onClick={() => setRejectPaymentId(payment.paymentId)}
                                  size={presentation === "page" ? "md" : "sm"}
                                  variant="destructive"
                                >
                                  رد پرداخت
                                </KoochButton>
                              )}
                            </div>
                          );
                      if (presentation === "page") return <ReservationPaymentRow key={payment.paymentId}
                        payment={payment} methodLabel={manualPaymentMethodLabels[payment.method]}
                        deadlineLabel={isPending && !shouldShowPaymentCountdown && reservation.paymentExpiresAtUtc ? formatDateTime(reservation.paymentExpiresAtUtc) : undefined}
                        statusLabel={manualPaymentStatusLabels[payment.status]}
                        verificationLabel={manualPaymentVerificationLabels[payment.verificationStatus]}
                        dateLabel={`${formatDate(payment.paymentDate)}${payment.paymentTime ? ` - ${toPersianDigits(payment.paymentTime.slice(0, 5))}` : ""}`}
                        metadata={[
                          ["بانک مقصد", payment.destinationBank], ["شناسه حساب مقصد", payment.destinationAccountReference],
                          ["یادداشت", payment.notes],
                          ["ثبت‌کننده", actor !== "-" ? actor : null],
                          ["زمان ثبت", payment.submittedAtUtc ? formatDateTime(payment.submittedAtUtc) : null],
                          ["تأییدکننده", payment.verifiedBy],
                          ["زمان تأیید", payment.verifiedAtUtc ? formatDateTime(payment.verifiedAtUtc) : null],
                          ["ردکننده", payment.rejectedBy],
                          ["زمان رد", payment.rejectedAtUtc ? formatDateTime(payment.rejectedAtUtc) : null],
                          ["دلیل رد", payment.rejectionReason],
                        ]} actions={paymentActions} />;
                      return (
                        <article className="grid gap-3 rounded-lg border border-border bg-background p-3" key={payment.paymentId}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-sm text-foreground">
                                {toPersianDigits(formatCurrency(payment.amount, { currencyLabel: payment.currencyLabel?.trim() || currencyLabel, showCurrency: false }))}
                              </strong>
                              <span className="text-xs font-semibold text-muted-foreground">{payment.currencyLabel?.trim() || currencyLabel}</span>
                            </div>
                            <KoochBadge
                              variant={
                                payment.verificationStatus === "Approved"
                                  ? "success"
                                  : payment.verificationStatus === "Rejected"
                                    ? "destructive"
                                    : "warning"
                              }
                            >
                              {manualPaymentVerificationLabels[payment.verificationStatus]}
                            </KoochBadge>
                          </div>
                          <dl className="grid gap-2 text-sm md:grid-cols-2 xl:grid-cols-3">
                            <DetailItem label="روش پرداخت" value={manualPaymentMethodLabels[payment.method]} />
                            <DetailItem label="وضعیت پرداخت" value={manualPaymentStatusLabels[payment.status]} />
                            <DetailItem label="تاریخ پرداخت" value={`${formatDate(payment.paymentDate)}${payment.paymentTime ? ` - ${toPersianDigits(payment.paymentTime.slice(0, 5))}` : ""}`} />
                            <DetailItem label="شماره پیگیری" value={payment.referenceNumber ?? "-"} />
                            <DetailItem label="بانک مقصد" value={payment.destinationBank ?? "-"} />
                            <DetailItem label="شناسه حساب مقصد" value={payment.destinationAccountReference ?? "-"} />
                            <DetailItem label="ثبت‌کننده" value={`${actor} - ${formatDateTime(payment.submittedAtUtc)}`} />
                            {payment.verifiedAtUtc && (
                              <DetailItem label="تأییدکننده" value={`${payment.verifiedBy ?? "-"} - ${formatDateTime(payment.verifiedAtUtc)}`} />
                            )}
                            {payment.rejectedAtUtc && (
                              <DetailItem label="ردکننده" value={`${payment.rejectedBy ?? "-"} - ${formatDateTime(payment.rejectedAtUtc)}`} />
                            )}
                            <DetailItem label="یادداشت" value={payment.notes ?? "-"} />
                            {payment.rejectionReason && (
                              <DetailItem label="دلیل رد" value={payment.rejectionReason} />
                            )}
                          </dl>
                          {paymentActions}
                        </article>
                      );
                    })}
                  </div>
                )}
              </KoochCard>
            )}

</>,
    activity: <>            <TimelineSection events={timelineEvents} journey={presentation === "page"} currencyLabel={currencyLabel} />
            {showAdminActivities && typeof (reservation.reservationId ?? reservation.id) === "number" && (
              <AdminActivitySection
                deduplicate={presentation === "page"}
                compact={presentation === "page"}
                canAddNote={canAddInternalNote}
                key={reservation.reservationId ?? reservation.id}
                reservationId={(reservation.reservationId ?? reservation.id)!}
              />
            )}
            {ownerActivityPropertyId && typeof (reservation.reservationId ?? reservation.id) === "number" && (
              <OwnerActivitySection
                key={`${ownerActivityPropertyId}-${reservation.reservationId ?? reservation.id}`}
                propertyId={ownerActivityPropertyId}
                reservationId={(reservation.reservationId ?? reservation.id)!}
              />
            )}

</>,
    deadline: <>            <DetailSection title="مهلت پرداخت">
              <DetailItem
                label="مهلت پرداخت"
                value={formatDateTime(reservation.paymentExpiresAtUtc)}
              />
              {shouldShowPaymentCountdown && (
                <DetailItem
                  label="زمان باقی‌مانده"
                  value={
                    <KoochBadge
                      variant={
                        reservation.isPaymentExpired ||
                        remainingPaymentSeconds === 0
                          ? "destructive"
                          : "warning"
                      }
                    >
                      {reservation.isPaymentExpired ||
                      remainingPaymentSeconds === 0
                        ? "مهلت پرداخت تمام شده است."
                        : formatDuration(remainingPaymentSeconds)}
                    </KoochBadge>
                  }
                />
              )}
            </DetailSection>

</>,
    notes: <>            <DetailSection title="یادداشت">
              <DetailItem
                label="توضیحات رزرو"
                value={reservation.notes ?? "-"}
              />
              <DetailItem
                label="توضیحات لغو"
                value={reservation.cancellationNote ?? "-"}
              />
            </DetailSection>
</>,
  } : null;

  return (
    <>
      <ReservationDetailsSurface
        presentation={presentation}
        pageHeader={reservation ? <>
          <div className={detailsStyles.headerMain}>
            <div className={detailsStyles.titleRow}><h1>رزرو <bdi>{toPersianDigits(reservation.reservationNumber)}</bdi></h1>
              <KoochBadge variant={statusVariant(reservation.status)}>{statusLabels[reservation.status] ?? reservation.status}</KoochBadge>
            </div>
            <dl className={detailsStyles.headerDetails}>
              <div><dt>مهمان</dt><dd>{guestName}</dd></div>
              <div><dt>اقامتگاه</dt><dd>{reservation.propertyName || "-"}</dd></div>
              <div><dt>ورود</dt><dd>{formatDate(reservation.checkInDate)}</dd></div>
              <div><dt>خروج</dt><dd>{formatDate(reservation.checkOutDate)}</dd></div>
              <div><dt>وضعیت پرداخت</dt><dd>{paidAmount === null ? "نامشخص" :
                paidAmount <= 0 ? "بدون پرداخت ثبت‌شده" : typeof reservation.remainingAmount === "number"
                  ? reservation.remainingAmount > 0 ? "پرداخت جزئی" : "پرداخت کامل" : "پرداخت ثبت‌شده"}</dd></div>
              {reservation.status === "Cancelled" && reservation.cancellationReason &&
                <div><dt>دلیل لغو</dt><dd>{cancellationReasonLabels[reservation.cancellationReason] ?? reservation.cancellationReason}</dd></div>}
              {reservation.bookingSessionCode && <div><dt>سفارش</dt><dd><bdi>{toPersianDigits(reservation.bookingSessionCode)}</bdi></dd></div>}
            </dl>
            {shouldShowPaymentCountdown && <section aria-label="اطلاعات پرداخت رزرو" className="grid min-w-0 gap-2 border-t border-border pt-2 text-xs">
              <dl className="flex flex-wrap gap-x-5 gap-y-2">
                <div className="flex flex-wrap gap-1"><dt className="text-muted-foreground">مهلت پرداخت:</dt><dd>{formatDateTime(reservation.paymentExpiresAtUtc)}</dd></div>
                <div className="flex flex-wrap gap-1"><dt className="text-muted-foreground">زمان باقی‌مانده:</dt><dd>{reservation.isPaymentExpired || remainingPaymentSeconds === 0 ? "مهلت پرداخت تمام شده است." : formatDuration(remainingPaymentSeconds)}</dd></div>
              </dl>
              {usablePaymentUrl ? <ReservationPaymentLinkValue url={usablePaymentUrl} /> : <p className="text-muted-foreground">{paymentLink ? "لینک پرداخت معتبر در دسترس نیست." : reservation.timeline?.some(event => event.type === "PaymentLinkCreated") ? "لینک پرداخت قبلی در اطلاعات فعلی در دسترس نیست." : "لینک پرداخت ایجاد نشده"}</p>}
            </section>}
            {verifiedOrder && reservation.linkedReservationCount! > 1 && <p className="text-sm text-muted-foreground">
              این رزرو یکی از {toPersianDigits(reservation.linkedReservationCount!)} رزرو سفارش <bdi>{reservation.bookingSessionCode}</bdi> است
            </p>}
            {reservation.bookingSessionId && !verifiedOrder && <p className="text-sm text-muted-foreground">اطلاعات کامل عضویت سفارش در دسترس نیست؛ تعداد رزروهای سفارش مشخص نیست.</p>}
          </div>
          <div className={detailsStyles.headerActions}>
            {primaryAction}
            {(cancelAction || requestAction || siblingPreparationAction) && <details ref={moreActionsRef} className={detailsStyles.moreActions} onKeyDown={event => {
              if (event.key === "Escape") {
                event.preventDefault(); event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}>
              <summary>اقدامات بیشتر<KoochDropdownChevron open={false} /></summary>
              <div className={detailsStyles.moreActionsPanel} role="group" aria-label="اقدامات بیشتر" onClick={event => {
                const menu = moreActionsRef.current;
                if (menu && event.target instanceof Element && event.target.closest("button") && menu.contains(event.target)) {
                  menu.open = false;
                  menu.querySelector("summary")?.focus();
                }
              }}>{siblingPreparationAction}{requestAction}{cancelAction}</div>
            </details>}
          </div>
        </> : <h1>جزئیات رزرو</h1>}
        description={reservation?.reservationNumber ?? undefined}
        footer={presentation === "dialog" ? <>
          <ReservationActionGroup kind="routine" presentation={presentation}>
            {taskAction}{voucherAction}{editAction}{orderAction}{linkAction}{prepareAction}
            {statusActions.filter(status => status !== "Cancelled").map(transitionAction)}
          </ReservationActionGroup>
          <ReservationActionGroup kind="cancellation" presentation={presentation}>{cancelAction}{requestAction}{refundAction}</ReservationActionGroup>
          <KoochButton onClick={() => { setCancellationMode(null); onOpenChange(false); }} variant="outline">بستن</KoochButton>
        </> : undefined}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setCancellationMode(null);
          }
          onOpenChange(nextOpen);
        }}
        open={open}
        closeDisabled={cancellationOpen}
        size="xl"
        title="جزئیات رزرو"
      >
        {loading && !reservation ? (
          <p className="text-sm font-semibold text-muted-foreground">
            در حال بارگذاری...
          </p>
        ) : reservation ? (
          <div className="grid gap-4">
            {pendingCancellationRequest && reservation.status === "Confirmed" && (
              <p role="status" className="text-sm text-muted-foreground">تا تعیین تکلیف درخواست لغو مهمان، تکمیل رزرو مجاز نیست.</p>
            )}
            {loading && (
              <p className="text-xs font-semibold text-muted-foreground">
                در حال به‌روزرسانی جزئیات...
              </p>
            )}

            {cancellationMode && canCancel && (
                <ReservationCancellationDialog
                  key={`${reservation.reservationNumber}:${cancellationMode}`}
                  mode={cancellationMode}
                  financial={reservation.cancellationFinancial}
                  financialLoading={loading}
                  onClose={closeCancellation}
                  onConfirm={async (cancellation) => {
                    if (onCancel) await onCancel(reservation, cancellation);
                  }}
                  reservation={reservation}
                />
            )}

            {presentation === "dialog" && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  وضعیت فعلی رزرو
                </p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {statusLabels[reservation.status] ?? reservation.status}
                </p>
              </div>
              <KoochBadge variant={statusVariant(reservation.status)}>
                {statusLabels[reservation.status] ?? reservation.status}
              </KoochBadge>
            </div>

            }
            {presentation === "page" ? <>
              <ReservationDetailsTabs id={tabsId} active={activeTab} onChange={setActiveTab} />
              <section className={detailsStyles.panel} role="tabpanel" id={`${tabsId}-reservation-panel`}
                aria-labelledby={`${tabsId}-reservation-tab`} hidden={activeTab !== "reservation"} tabIndex={0}>
                <div className={detailsStyles.sectionActions}>{editAction}{voucherAction}</div>
                {sections?.request}{sections?.info}
                <ReservationOccupancySummary occupancy={reservation.occupancyOverride}
                  adminDetails={reservation.occupancyOverrideAdmin} currencyLabel={currencyLabel} />
                <details className="text-sm">
                  <summary className="cursor-pointer py-2 font-semibold">شرایط لغو زمان ثبت</summary>
                  <ReservationCancellationTerms policy={reservation.cancellationPolicySnapshot?.policy}
                    captured={!!reservation.cancellationPolicySnapshot?.capturedAtUtc} />
                </details>
              </section>
              <section className={detailsStyles.panel} data-reservation-financial role="tabpanel" id={`${tabsId}-financial-panel`}
                aria-labelledby={`${tabsId}-financial-tab`} hidden={activeTab !== "financial"} tabIndex={0}>
                <ReservationFinancialSummary reservation={reservation} currencyLabel={currencyLabel}
                  collectible={(canRegisterPayment || canSendPaymentLink) && remainingPaymentSeconds !== 0} refundAction={refundAction}
                  actions={<>{manualPaymentAction}{canSendPaymentLink && linkAction}{!verifiedOrder || singleReservationOrder ? orderAction : null}</>} />
                {verifiedOrder && !singleReservationOrder && (orderAction || canOfferOrderLink) &&
                  <ReservationOrderFinancialSummary balance={orderBalance} orderCode={reservation.bookingSessionCode!} currencyLabel={currencyLabel}>
                    {orderAction}
                    {canOfferOrderLink && onSendPaymentLink && <ReservationPaymentLinkScope reservation={reservation}
                      triggerIcon={<KoochSvgIcon src="/svgs/message-l.svg" />}
                      paymentLink={paymentLink} canLinkCurrent={false} primary={false} orderOnly onCreate={onSendPaymentLink} />}
                  </ReservationOrderFinancialSummary>}
                <div className={detailsStyles.sectionActions}>
                  {statusActions.filter(status => status !== "Cancelled" && !(primaryKind === "status" && status === primaryStatus)).map(transitionAction)}
                </div>
                {(!verifiedOrder || singleReservationOrder) && orderBalance && !orderBalance.canSettle && <KoochAlert title={`دریافت کل ماندهٔ سفارش ${orderBalance.sessionCode} در دسترس نیست`}>{orderBalance.unavailableReason || "علت در پاسخ سرور مشخص نشده است."}</KoochAlert>}
                {sections?.payments}
                <ReservationFinancialDetails>
                  <ReservationPricingBreakdown reservation={reservation} currencyLabel={currencyLabel}
                    action={null} editor={null} />
                  {sections?.refund}
                  {!shouldShowPaymentCountdown && reservation.paymentExpiresAtUtc && sections?.deadline}
                </ReservationFinancialDetails>
              </section>
              <section className={detailsStyles.panel} role="tabpanel" id={`${tabsId}-activity-panel`}
                aria-labelledby={`${tabsId}-activity-tab`} hidden={activeTab !== "activity"} tabIndex={0}>
                <div className={detailsStyles.sectionActions}>{taskAction}</div>
                {sections?.notes}{sections?.activity}
              </section>
            </> : <>{sections?.request}{sections?.refund}{sections?.info}
              <ReservationOccupancySummary occupancy={reservation.occupancyOverride}
                adminDetails={reservation.occupancyOverrideAdmin} currencyLabel={currencyLabel} />
              {sections?.financial}{sections?.payments}{sections?.activity}{sections?.deadline}{sections?.notes}</>}
          </div>
        ) : (
          <p className="text-sm font-semibold text-muted-foreground">
            رزروی برای نمایش انتخاب نشده است.
          </p>
        )}
      </ReservationDetailsSurface>

      {reservation && onCreateCancellationRequest && (
        <SupportCancellationRequestDialog
          key={reservation.reservationNumber}
          onClose={() => setSupportRequestOpen(false)}
          onSubmit={(request) => onCreateCancellationRequest(reservation, request)}
          open={supportRequestOpen && canCreateCancellationRequest}
        />
      )}

      {reservation && pendingCancellationRequest && onRejectCancellationRequest && (
        <KoochConfirmDialog
          cancelText="انصراف"
          confirmText="رد درخواست"
          description="فقط درخواست مهمان رد می‌شود؛ وضعیت رزرو و تصمیم مالی تغییر نمی‌کند."
          onConfirm={async () => {
            await onRejectCancellationRequest(reservation, rejectRequestNote.trim() || null);
            setRejectRequestNote("");
          }}
          onOpenChange={(nextOpen) => {
            setRejectRequestOpen(nextOpen);
            if (!nextOpen) setRejectRequestNote("");
          }}
          open={rejectRequestOpen}
          title="رد درخواست لغو"
          variant="warning"
        >
          <KoochField label="یادداشت رد (اختیاری)">
            <KoochTextarea
              maxLength={2000}
              onChange={(event) => setRejectRequestNote(event.target.value)}
              rows={3}
              value={rejectRequestNote}
            />
          </KoochField>
        </KoochConfirmDialog>
      )}

      {reservation && onRefund && refundOpen && canRefund && (
        <ReservationRefundDialog open={refundOpen} onOpenChange={setRefundOpen}
          reservation={reservation} onSubmit={async (refund) => onRefund(reservation, refund)} />
      )}


      {reservation && onCreateManualPayment && (
        <ManualPaymentCreateDialog
          onOpenChange={setManualPaymentCreateOpen}
          onSubmit={async (payload) => {
            await onCreateManualPayment(reservation, payload);
          }}
          open={manualPaymentCreateOpen}
          reservation={reservation}
          orderReceiptAction={presentation === "page" && singleReservationOrder && orderAction ?
            <KoochButton type="button" variant="outline" leftIcon={<KoochSvgIcon src="/svgs/receipt.svg" />} onClick={() => {
              setManualPaymentCreateOpen(false); setOrderSettlementOpen(true);
            }}>ثبت دریافت کل ماندهٔ سفارش</KoochButton> : undefined}
        />
      )}
      {approvePaymentId !== null && onApproveManualPayment && (
        <KoochConfirmDialog
          cancelText="انصراف"
          confirmText="تأیید پرداخت"
          description="با تأیید، پرداخت موفق ثبت می‌شود، شناسایی مالی انجام می‌گیرد و در صورت وجود ظرفیت، رزرو تأیید خواهد شد. اگر ظرفیت دیگر موجود نباشد، وضعیت دقیق رزرو پس از بررسی سامانه نمایش داده می‌شود."
          loading={manualPaymentMutationId === approvePaymentId}
          onConfirm={async () => {
            setManualPaymentMutationId(approvePaymentId);
            try {
              await onApproveManualPayment(approvePaymentId);
              setApprovePaymentId(null);
            } finally {
              setManualPaymentMutationId(null);
            }
          }}
          onOpenChange={(nextOpen) => {
            if (!nextOpen && manualPaymentMutationId === null) setApprovePaymentId(null);
          }}
          open
          title="تأیید پرداخت دستی"
          variant="warning"
        />
      )}
      {rejectPaymentId !== null && onRejectManualPayment && (
        <ManualPaymentRejectDialog
          onOpenChange={(nextOpen) => {
            if (!nextOpen && manualPaymentMutationId === null) setRejectPaymentId(null);
          }}
          onSubmit={async (reason) => {
            setManualPaymentMutationId(rejectPaymentId);
            try {
              await onRejectManualPayment(rejectPaymentId, reason);
              setRejectPaymentId(null);
            } finally {
              setManualPaymentMutationId(null);
            }
          }}
          open
        />
      )}
    </>
  );
}
