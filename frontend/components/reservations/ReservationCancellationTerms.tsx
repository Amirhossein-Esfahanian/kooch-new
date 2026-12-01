import type { CancellationPolicyTerms } from "@/lib/cancellation-policy";

export function ReservationCancellationTerms({ policy, captured }: {
  policy?: CancellationPolicyTerms | null;
  captured: boolean;
}) {
  if (!captured) return <p className="text-sm text-muted-foreground">شرایط لغو زمان ثبت این رزرو در دسترس نیست.</p>;
  if (!policy) return <p className="text-sm text-muted-foreground">برای این رزرو شرایط لغو اختصاصی تعیین نشده است.</p>;
  return (
    <div className="grid min-w-0 gap-2 text-sm leading-7">
      <p className="font-bold text-foreground">{policy.name}</p>
      {policy.description && <p className="whitespace-pre-wrap break-words text-muted-foreground">{policy.description}</p>}
      {policy.freeCancellationDays != null && <p>مهلت ثبت‌شدهٔ لغو رایگان: {policy.freeCancellationDays.toLocaleString("fa-IR")} روز</p>}
      {policy.penaltyPercentage != null && <p>درصد جریمهٔ ثبت‌شده: {policy.penaltyPercentage.toLocaleString("fa-IR")}٪</p>}
    </div>
  );
}
