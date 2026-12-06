import { apiRequest } from "@/lib/owner-api";

export interface OwnerVoucher {
  hasNegotiatedPrice?: boolean;
  voucherNumber: string;
  reservationNumber: string;
  issuedAtUtc: string;
  propertyName: string;
  guestName: string;
  guestMobile?: string | null;
  roomTypeName: string;
  roomName: string | null;
  hasExplicitRatePlan: boolean;
  ratePlanName: string | null;
  mealPlanName: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  adultCount: number;
  childCount: number;
  grossAmount: number;
  currency: string;
  currencyLabel?: string | null;
  commissionRate: number;
  commissionAmount: number;
  propertyPayableAmount: number;
}

export function getOwnerVoucher(propertyId: number, reservationId: number, signal?: AbortSignal) {
  return apiRequest<OwnerVoucher>(
    `/owner/properties/${propertyId}/reservations/${reservationId}/voucher`,
    { signal },
  );
}
