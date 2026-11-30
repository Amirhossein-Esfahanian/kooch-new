// Shared terminology for the server-projected milestones, not status inference.
export const reservationTimelineLabels = {
  Created: "ثبت رزرو",
  GuestRequested: "ثبت درخواست رزرو مهمان",
  AdminCreated: "ثبت رزرو توسط مدیر",
  Updated: "به‌روزرسانی رزرو",
  // Older ApprovedAtUtc snapshots do not identify approval versus preparation.
  Approved: "ثبت مرحلهٔ پیش از پرداخت",
  RequestApproved: "تأیید درخواست رزرو",
  PaymentPrepared: "آماده‌سازی برای پرداخت",
  ManualReceiptSubmitted: "ثبت رسید پرداخت",
  PaymentApproved: "تأیید رسید پرداخت",
  PaymentRejected: "رد رسید پرداخت",
  PaymentLinkCreated: "ایجاد لینک پرداخت",
  Paid: "ثبت پرداخت",
  Confirmed: "تأیید نهایی رزرو",
  PaymentExpired: "پایان مهلت پرداخت",
  ApprovalExpired: "پایان مهلت بررسی درخواست",
  ExpirationRecorded: "ثبت پایان مهلت رزرو",
  StatusChanged: "تغییر ثبت‌شدهٔ رزرو",
  Cancelled: "لغو رزرو",
  PriceAdjusted: "اصلاح مبلغ رزرو",
} as const;

export type ReservationTimelineEventType = keyof typeof reservationTimelineLabels;

export function reservationTimelineLabel(type: string): string {
  return Object.prototype.hasOwnProperty.call(reservationTimelineLabels, type)
    ? reservationTimelineLabels[type as ReservationTimelineEventType]
    : "رویداد رزرو";
}
