export interface ReservationOccupancy {
  adults: number;
  children: number;
  originalLimits?: { maxAdults: number; maxChildren: number; allowExtraGuest: boolean; maxExtraGuests: number } | null;
  additionalAdultEquivalentGuests?: number | null;
}

export interface ReservationOccupancyAdmin {
  reason: string;
  actorUserId: number;
  capturedAtUtc: string;
  ownerGuestSafetyConfirmed: boolean;
  referencePricingBasis: string;
  referenceAmount: number;
  finalAmount: number;
}
