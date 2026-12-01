export interface CancellationPolicyTerms {
  name: string;
  description: string;
  freeCancellationDays: number | null;
  penaltyPercentage: number | null;
}

export interface CancellationPolicySnapshot {
  capturedAtUtc: string | null;
  policy: CancellationPolicyTerms | null;
}

export interface CancellationPolicyOption {
  id: number;
  policy: CancellationPolicyTerms;
  reviewHash: string;
}

export const cancellationPolicyChangedMessage = "شرایط لغو تغییر کرده است؛ شرایط به‌روز را بررسی و دوباره ثبت کنید.";

export function isCancellationPolicyTerms(value: unknown): value is CancellationPolicyTerms {
  if (!value || typeof value !== "object") return false;
  const policy = value as Partial<CancellationPolicyTerms>;
  return typeof policy.name === "string" && typeof policy.description === "string" &&
    (policy.freeCancellationDays === null || Number.isInteger(policy.freeCancellationDays)) &&
    (policy.penaltyPercentage === null || typeof policy.penaltyPercentage === "number" && Number.isFinite(policy.penaltyPercentage));
}
