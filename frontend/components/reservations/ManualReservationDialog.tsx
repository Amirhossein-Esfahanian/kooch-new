"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createUuid } from "@/lib/uuid";
import disclosureStyles from "@/components/KoochDisclosure.module.css";
import Link from "next/link";
import { toast } from "sonner";
import { KoochAlert } from "@/components/KoochAlert";
import { NumberedSteps } from "@/components/NumberedSteps";
import { GuestSelector, type GuestSelectorValue } from "@/components/GuestSelector";
import styles from "./ManualReservationDialog.module.css";
import { type OccupancyEvaluation, type ExplicitGuestAllocation } from "./ManualOccupancyEditor";
import { ManualReceiptFields } from "./ManualReceiptFields";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochInfoHint } from "@/components/KoochInfoHint";
import { KoochCard } from "@/components/KoochCard";
import { KoochConfirmDialog } from "@/components/KoochConfirmDialog";
import { KoochDialog } from "@/components/KoochDialog";
import {
  KoochField,
  KoochAmountInput,
  KoochInput,
  KoochMultiSelect,
  KoochSearchableSelect,
  KoochSelect,
  KoochTextarea,
  type KoochSearchableSelectOption,
} from "@/components/KoochFormControls";
import type { GuestResponse } from "@/components/guests/GuestManagement";
import {
  ApiRequestError,
  apiRequest,
  type PricingGuestType,
  type PropertyResponse,
} from "@/lib/owner-api";
import { formatCurrency, useSiteCurrencyLabel } from "@/lib/currency";
import { cancellationPolicyChangedMessage, type CancellationPolicyOption } from "@/lib/cancellation-policy";
import { ReservationCancellationTerms } from "./ReservationCancellationTerms";
import { toPersianDigits } from "@/lib/persian-digits";
import { KoochDatePicker } from "../KoochDatePicker";
import { displayDateParts } from "../SharedDateRangePicker";
import type {
  ReservationTableItem,
  ReservationTableStatus,
} from "./ReservationTable";

type ReservationContext = "admin" | "owner";

interface ManualReservationDialogProps {
  context: ReservationContext;
  fixedPropertyId?: number;
  mode?: "create" | "edit";
  onCreated: () => void | Promise<void>;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  reservation?: ReservationTableItem | null;
  onReviewCreatedReservation?: (reservationId: number) => void;
  canReviewCreatedReservation?: (propertyId: number) => boolean;
  canRecordReceivedPayment?: (propertyId: number) => boolean;
  canNegotiatePrice?: (propertyId: number) => boolean;
}

type GuestDraft = {
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  nationalCode: string;
  passportNumber: string;
  nationality: string;
};

type ReservationDraft = {
  propertyId: string;
  roomTypeId: string;
  roomIds: string[];
  typeQuantities: Record<string, string>;
  requestedRooms: string;
  guestId: string;
  guestSearch: string;
  checkInDate: string;
  checkOutDate: string;
  adults: string;
  children: string;
  childAges: string[];
  guestType: PricingGuestType;
  notes: string;
};

export type ReservationMutationPayload = {
  unitGuestAllocations?: ExplicitGuestAllocation[];
  occupancyReviewHash?: string;
  idempotencyKey?: string;
  negotiatedPrices?: Array<{ unitIndex: number; roomTypeId: number; roomId: number | null;
    originalAmount: number; finalAmount: number; currency: string; reason: string; confirmed: boolean }>;
  cancellationPolicyId?: number;
  cancellationPolicyReviewHash?: string;
  receivedPayment?: {
    idempotencyKey: string; confirmedAmount: number; currency: string;
    method: string; referenceNumber: string | null; paymentDate: string;
  };
  reviewedRoomAmounts?: number[];
  status?: ReservationTableStatus;
  propertyId: number;
  roomTypeId: number;
  roomId: number;
  guestId: number | null;
  checkInDate: string;
  checkOutDate: string;
  adults: number;
  children: number;
  childAges: number[];
  roomCount: number;
  roomIds: number[];
  roomTypeSelections?: Array<{ roomTypeId: number; quantity: number }>;
  guestType: PricingGuestType;
  notes: string | null;
};

export function buildReservationMutationPayload(
  payload: ReservationMutationPayload,
): ReservationMutationPayload {
  return payload;
}

type ReservationPricePreviewResponse = {
  occupancyEvaluation?: OccupancyEvaluation;
  occupancyReviewHash?: string;
  nightsCount: number;
  roomCount: number;
  baseAmount: number;
  childAmount: number;
  extraGuestAmount: number;
  exceptionalGuestAmount?: number;
  pricingWarnings?: Array<{ code: string; roomTypeId: number; dates: string[]; selectedRoomIndex?: number | null }>;
  discountAmount: number;
  finalAmount: number;
  currency: string;
  roomPrices?: Array<{ adults: number; children: number; finalAmount: number; currency: string; exceptionalGuestAmount?: number | null }>;
};

// Consent metadata is revalidated at submission; all prices, limits and actual allocations must still match review.
function pricingReviewSignature(preview: ReservationPricePreviewResponse) {
  const { occupancyReviewHash: _hash, occupancyEvaluation, ...pricing } = preview;
  return JSON.stringify({ pricing, occupancy: occupancyEvaluation && {
    status: occupancyEvaluation.status, units: occupancyEvaluation.units,
    allocations: occupancyEvaluation.allocations?.map(({ reason: _reason, ownerGuestSafetyConfirmed: _consent, ...allocation }) => allocation),
  } });
}

type ManualBookingCreateResponse = {
  bookingSessionId: number;
  sessionCode: string;
  totalAmount: number;
  currency: string;
  currencyLabel?: string | null;
  reservations: Array<{
    id: number;
    reservationNumber: string;
    roomName: string | null;
    roomTypeName: string;
    finalAmount: number;
    status?: ReservationTableStatus;
    canPrepareManualPayment?: boolean;
    allowedStatusTransitions?: ReservationTableStatus[];
    propertyId?: number;
  }>;
};

type EffectiveReservationRules = {
  propertyId: number;
  roomTypeId: number;
  baseCapacity: number;
  maxDeclaredChildren: number;
  extraGuestAllowed: boolean;
  maxExtraGuests: number;
  extraGuestPrice: number;
  freeChildMaxAge: number | null;
  halfPriceChildMinAge: number | null;
  halfPriceChildMaxAge: number | null;
  childPrice: number | null;
  childRate: number;
  ruleSource: "Property" | "SiteDefault";
};

type AvailableRoomResponse = {
  roomId: number;
  roomName: string;
  baseCapacity: number;
  roomTypeId: number;
  extraGuestAllowed: boolean;
  maxExtraGuests: number;
  bookingMode: "Instant" | "OnRequest";
  isTemporary?: boolean;
};

type AvailableRoomApiResponse = Partial<AvailableRoomResponse> & {
  id?: number;
  name?: string;
  capacity?: number;
  allowExtraGuest?: boolean;
};

type ManualRoomTypeOption = {
  roomTypeId: number;
  name: string;
  inventoryMode: "NamedRooms" | "TypeBasedInventory";
  availableCount: number;
  baseCapacity?: number | null;
  maxExtraGuests?: number | null;
  bookingMode: "Instant" | "OnRequest";
  rooms: AvailableRoomApiResponse[];
  eligibility?: { status: "Normal" | "Exceptional" | "Undetermined" | "Invalid"; reasons: string[] };
};
type ManualAvailability = {
  options: ManualRoomTypeOption[];
  excluded: Array<{ roomTypeId: number; name: string;
    reason: "NoAvailability" | "MissingNightlyPricing" | "NoEligibleNamedRooms" | "GuestCapacityExceeded"; missingDates: string[] }>;
};

type ChildRuleSummary = {
  source: string;
  freeChildText: string;
  childPricingText: string;
  adultText: string;
  roomText: string;
};

const emptyGuestDraft: GuestDraft = {
  firstName: "",
  lastName: "",
  mobile: "",
  email: "",
  nationalCode: "",
  passportNumber: "",
  nationality: "",
};

const initialDraft: ReservationDraft = {
  propertyId: "",
  roomTypeId: "",
  roomIds: [],
  typeQuantities: {},
  requestedRooms: "1",
  guestId: "",
  guestSearch: "",
  checkInDate: "",
  checkOutDate: "",
  adults: "1",
  children: "0",
  childAges: [],
  guestType: "Iranian",
  notes: "",
};

const statusLabels: Record<string, string> = {
  Pending: "در انتظار",
  Confirmed: "تایید شده",
  Rejected: "رد شده",
  Cancelled: "لغو شده",
  Paid: "پرداخت شده",
  Completed: "تکمیل شده",
  PendingApproval: "در انتظار تایید",
  ApprovedAwaitingPayment: "در انتظار پرداخت",
  PaymentExpired: "مهلت پرداخت گذشته",
  CapacityLost: "ظرفیت از دست رفته",
  Draft: "پیش‌نویس",
};

function statusVariant(status?: ReservationTableStatus) {
  if (status === "Confirmed" || status === "Paid" || status === "Completed") {
    return "success" as const;
  }

  if (
    status === "Pending" ||
    status === "PendingApproval" ||
    status === "ApprovedAwaitingPayment"
  ) {
    return "warning" as const;
  }

  if (
    status === "Cancelled" ||
    status === "Rejected" ||
    status === "PaymentExpired" ||
    status === "CapacityLost"
  ) {
    return "destructive" as const;
  }

  return "muted" as const;
}

function reservationDraft(
  reservation: ReservationTableItem | null | undefined,
  fixedPropertyId?: number,
): ReservationDraft {
  if (!reservation) {
    return {
      ...initialDraft,
      propertyId: fixedPropertyId?.toString() ?? "",
    };
  }

  return {
    propertyId:
      fixedPropertyId?.toString() ?? reservation.propertyId?.toString() ?? "",
    roomTypeId: reservation.roomTypeId?.toString() ?? "",
    roomIds: reservation.roomId ? [reservation.roomId.toString()] : [],
    typeQuantities: {},
    requestedRooms: "1",
    guestId: reservation.guestId?.toString() ?? "",
    guestSearch: reservation.guestName ?? reservation.guestFullName ?? "",
    checkInDate: reservation.checkInDate ?? "",
    checkOutDate: reservation.checkOutDate ?? "",
    adults: Math.max(1, reservation.adults ?? 1).toString(),
    children: Math.max(0, reservation.children ?? 0).toString(),
    childAges: normalizeChildAges([], Math.max(0, reservation.children ?? 0)),
    guestType: reservation.guestType === "Foreign" ? "Foreign" : "Iranian",
    notes: reservation.notes ?? "",
  };
}

function toPositiveInt(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function toNonNegativeInt(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

function normalizeChildAges(childAges: string[], childrenCount: number) {
  return Array.from(
    { length: Math.max(0, childrenCount) },
    (_, index) => childAges[index] ?? "",
  );
}

function childAgesPayload(childAges: string[], childrenCount: number) {
  return normalizeChildAges(childAges, childrenCount).map((value) =>
    toNonNegativeInt(value),
  );
}

function daysBetween(checkInDate: string, checkOutDate: string) {
  if (!checkInDate || !checkOutDate) return 0;
  const checkIn = new Date(`${checkInDate}T00:00:00`);
  const checkOut = new Date(`${checkOutDate}T00:00:00`);
  const diff = checkOut.getTime() - checkIn.getTime();
  return diff > 0 ? Math.round(diff / 86_400_000) : 0;
}

function formatAge(value: number) {
  return toPersianDigits(new Intl.NumberFormat("fa-IR").format(value));
}

function formatPercent(value: number) {
  return toPersianDigits(new Intl.NumberFormat("fa-IR").format(value));
}

function buildChildRuleSummary(
  rules: EffectiveReservationRules,
  currencyLabel: string,
): ChildRuleSummary {
  return {
    source:
      rules.ruleSource === "Property" ? "تنظیمات اقامتگاه" : "پیش‌فرض سایت",
    freeChildText:
      rules.halfPriceChildMinAge !== null
        ? `از ۱ تا ${formatAge(Math.max(1, rules.halfPriceChildMinAge - 1))} سال رایگان است.`
        : "سن کودک رایگان ثبت نشده است.",
    childPricingText:
      rules.halfPriceChildMinAge !== null && rules.halfPriceChildMaxAge !== null
        ? `از ${formatAge(rules.halfPriceChildMinAge)} تا ${formatAge(rules.halfPriceChildMaxAge)} سال با ${rules.childPrice !== null ? formatCurrency(rules.childPrice, { currencyLabel }) : `${formatPercent(rules.childRate)}٪ نرخ پایه`} محاسبه می‌شود.`
        : "بازه کودک نیم‌بها در پیش‌فرض سایت کامل نیست.",
    adultText:
      rules.halfPriceChildMaxAge !== null
        ? `سن بالاتر از ${formatAge(rules.halfPriceChildMaxAge)} سال به ظرفیت بزرگسال اضافه می‌شود.`
        : "سن‌های خارج از بازه کودک به ظرفیت بزرگسال اضافه می‌شوند.",
    roomText: rules.extraGuestAllowed
      ? `حداکثر ${formatAge(rules.maxExtraGuests)} نفر اضافه با نرخ ${formatCurrency(rules.extraGuestPrice, { currencyLabel })} پذیرفته می‌شود.`
      : "این اتاق نفر اضافه نمی‌پذیرد.",
  };
}

type ChildAgeToggleOption = {
  adultEquivalent: boolean;
  label: string;
  maximumAge: number | null;
  minimumAge: number;
  value: number;
};

function childAgeToggleOptions(
  rules: EffectiveReservationRules,
): ChildAgeToggleOption[] {
  const options: ChildAgeToggleOption[] = [];
  const freeMaximumAge =
    rules.halfPriceChildMinAge !== null
      ? rules.halfPriceChildMinAge - 1
      : rules.freeChildMaxAge;

  if (freeMaximumAge !== null && freeMaximumAge >= 1) {
    options.push({
      adultEquivalent: false,
      label:
        freeMaximumAge === 1
          ? `${formatAge(1)} سال`
          : `${formatAge(1)}–${formatAge(freeMaximumAge)} سال`,
      maximumAge: freeMaximumAge,
      minimumAge: 1,
      value: freeMaximumAge,
    });
  }

  if (
    rules.halfPriceChildMinAge !== null &&
    rules.halfPriceChildMaxAge !== null &&
    rules.halfPriceChildMinAge <= rules.halfPriceChildMaxAge
  ) {
    options.push({
      adultEquivalent: false,
      label:
        rules.halfPriceChildMinAge === rules.halfPriceChildMaxAge
          ? `${formatAge(rules.halfPriceChildMinAge)} سال`
          : `${formatAge(rules.halfPriceChildMinAge)}–${formatAge(rules.halfPriceChildMaxAge)} سال`,
      maximumAge: rules.halfPriceChildMaxAge,
      minimumAge: rules.halfPriceChildMinAge,
      value: rules.halfPriceChildMinAge,
    });
  }

  if (rules.halfPriceChildMaxAge !== null) {
    const adultMinimumAge = rules.halfPriceChildMaxAge + 1;
    options.push({
      adultEquivalent: true,
      label: "بزرگسال",
      maximumAge: null,
      minimumAge: adultMinimumAge,
      value: adultMinimumAge,
    });
  }

  return options;
}

function isChildAgeToggleSelected(value: string, option: ChildAgeToggleOption) {
  const age = Number(value);
  return (
    Number.isFinite(age) &&
    age >= option.minimumAge &&
    (option.maximumAge === null || age <= option.maximumAge)
  );
}

function isAdultEquivalentChildAge(
  value: string | number,
  rules: EffectiveReservationRules,
) {
  const age = Number(value);
  return (
    Number.isFinite(age) &&
    rules.halfPriceChildMaxAge !== null &&
    age > rules.halfPriceChildMaxAge
  );
}

function todayIsoDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function guestName(guest: GuestResponse) {
  return (
    guest.fullName ||
    `${guest.firstName ?? ""} ${guest.lastName ?? ""}`.trim() ||
    "-"
  );
}

function roomOptionDescription(room: AvailableRoomResponse) {
  if (room.isTemporary) return "اتاق فعلی";
  return room.bookingMode === "OnRequest" ? "نیازمند تایید" : "رزرو فوری";
}

function normalizeAvailableRoom(
  room: AvailableRoomApiResponse,
): AvailableRoomResponse | null {
  const roomId = room.roomId ?? room.id;
  const roomName = room.roomName ?? room.name;
  const baseCapacity = room.baseCapacity ?? room.capacity;
  const extraGuestAllowed =
    room.extraGuestAllowed ?? room.allowExtraGuest ?? false;

  if (
    !roomId ||
    !roomName?.trim() ||
    baseCapacity === undefined ||
    !room.roomTypeId ||
    !room.bookingMode
  ) {
    return null;
  }

  return {
    roomId,
    roomName: roomName.trim(),
    roomTypeId: room.roomTypeId,
    baseCapacity,
    bookingMode: room.bookingMode,
    extraGuestAllowed,
    maxExtraGuests: room.maxExtraGuests ?? 0,
  };
}

function isCapacityConflict(error: unknown) {
  if (error instanceof ApiRequestError && error.status === 409) return true;
  if (!(error instanceof Error)) return false;

  const message = error.message.toLocaleLowerCase("en-US");
  return (
    message.includes("availability changed") ||
    message.includes("not enough capacity") ||
    message.includes("capacity lost")
  );
}

function buildGuestPayload(guest: GuestDraft) {
  return {
    firstName: guest.firstName.trim() || null,
    lastName: guest.lastName.trim() || null,
    mobile: guest.mobile.trim() || null,
    email: guest.email.trim() || null,
    nationalCode: guest.nationalCode.trim() || null,
    passportNumber: guest.passportNumber.trim() || null,
    nationality: guest.nationality.trim() || null,
  };
}

export function ManualReservationDialog({
  context,
  fixedPropertyId,
  mode = "create",
  onCreated,
  onOpenChange,
  open: controlledOpen,
  reservation,
  onReviewCreatedReservation,
  canReviewCreatedReservation,
  canRecordReceivedPayment,
  canNegotiatePrice,
}: ManualReservationDialogProps) {
  const currencyLabel = useSiteCurrencyLabel(mode === "edit" ? reservation?.currencyLabel : undefined);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ReservationDraft>({
    ...initialDraft,
    propertyId: fixedPropertyId?.toString() ?? "",
  });
  const [properties, setProperties] = useState<PropertyResponse[]>([]);
  const [rooms, setRooms] = useState<AvailableRoomResponse[]>([]);
  const [manualOptions, setManualOptions] = useState<ManualRoomTypeOption[]>([]);
  const [excludedOptions, setExcludedOptions] = useState<ManualAvailability["excluded"]>([]);
  const [guests, setGuests] = useState<GuestResponse[]>([]);
  const [guestDraft, setGuestDraft] = useState<GuestDraft>(emptyGuestDraft);
  const [guestDialogOpen, setGuestDialogOpen] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<ManualBookingCreateResponse | null>(null);
  const [recordReceived, setRecordReceived] = useState(false);
  const [receiptMethod, setReceiptMethod] = useState("BankTransfer");
  const [receiptReference, setReceiptReference] = useState("");
  const receivedSubmission = useRef<{ fingerprint: string; key: string; date: string } | null>(null);
  const [priceReviewVersion, setPriceReviewVersion] = useState(0);
  const [cancellationPolicies, setCancellationPolicies] = useState<CancellationPolicyOption[]>([]);
  const [cancellationPolicyId, setCancellationPolicyId] = useState("");
  const [policiesLoading, setPoliciesLoading] = useState(false);
  const [policiesError, setPoliciesError] = useState("");
  const [policiesReload, setPoliciesReload] = useState(0);
  const canReviewCreated = (item: ManualBookingCreateResponse["reservations"][number]) => Boolean(
    onReviewCreatedReservation && item.propertyId && canReviewCreatedReservation?.(item.propertyId) &&
    item.status === "PendingApproval" && item.allowedStatusTransitions?.includes("ApprovedAwaitingPayment"));
  const [pricePreview, setPricePreview] =
    useState<ReservationPricePreviewResponse | null>(null);
  const [pricePreviewLoading, setPricePreviewLoading] = useState(false);
  const [pricePreviewError, setPricePreviewError] = useState("");
  const [negotiatedDraft, setNegotiatedDraft] = useState<{ key: string; values: Record<number, { amount: string; reason: string; confirmed: boolean }> }>({ key: "", values: {} });
  const [negotiatedEditors, setNegotiatedEditors] = useState<{ key: string; units: number[] }>({ key: "", units: [] });
  const [occupancyDraft, setOccupancyDraft] = useState<{ key: string; groups: Record<number, true> }>({ key: "", groups: {} });
  const [occupancyConsent, setOccupancyConsent] = useState({ key: "", reason: "", coordinated: false, safe: false });
  const [occupancyResult, setOccupancyResult] = useState<{ key: string; context: string; value: OccupancyEvaluation } | null>(null);
  const [effectiveRules, setEffectiveRules] =
    useState<EffectiveReservationRules | null>(null);
  const [wizardRules, setWizardRules] = useState<EffectiveReservationRules[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesError, setRulesError] = useState("");
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityLoaded, setAvailabilityLoaded] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [submissionError, setSubmissionError] = useState("");
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const successHeadingRef = useRef<HTMLSpanElement>(null);
  const [availabilityReloadKey, setAvailabilityReloadKey] = useState(0);
  const [selectedStatus, setSelectedStatus] =
    useState<ReservationTableStatus>("Pending");
  const [savingGuest, setSavingGuest] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const pricePreviewRequestId = useRef(0);
  const pricePreviewInputsRef = useRef("");
  const availabilityAbortRef = useRef<AbortController | null>(null);
  const availabilityRequestId = useRef(0);
  const eligibilityRequestKey = useRef("");
  const [eligibilityResultKey, setEligibilityResultKey] = useState("");
  const [eligibilityRefreshing, setEligibilityRefreshing] = useState(false);
  const [eligibilityError, setEligibilityError] = useState("");
  const rulesAbortRef = useRef<AbortController | null>(null);
  const pricePreviewAbortRef = useRef<AbortController | null>(null);
  const guestSearchAbortRef = useRef<AbortController | null>(null);
  const pendingRoomCapacityResetRef = useRef<string | null>(null);
  const submissionInFlightRef = useRef(false);
  const dialogInitializationKeyRef = useRef<string | null>(null);
  const reservationRef = useRef(reservation);
  reservationRef.current = reservation;
  const isEditMode = mode === "edit";
  const isWizard = !isEditMode && context === "admin";
  const wizardAvailabilityReady = !isWizard || availabilityLoaded;
  const previewStageActive = !isWizard || wizardStep !== 1;
  const showStay = !isEditMode && (!isWizard || wizardStep === 1);
  const showRooms = !isEditMode && (!isWizard || wizardStep === 2);
  const showReview = !isWizard || wizardStep === 3;
  const dialogOpen = isEditMode ? Boolean(controlledOpen) : open;
  const reservationIdentity =
    reservation?.reservationId ??
    reservation?.id ??
    reservation?.reservationNumber ??
    "new";
  const isTerminalReadOnly =
    isEditMode &&
    reservation?.status !== undefined &&
    [
      "Cancelled",
      "Rejected",
      "PaymentExpired",
      "CapacityLost",
      "Completed",
    ].includes(reservation.status);
  const isLockedEdit = isEditMode;

  function setDialogOpen(nextOpen: boolean) {
    if (!nextOpen && isWizard) invalidateWizardAvailability();
    if (isEditMode) {
      onOpenChange?.(nextOpen);
      return;
    }

    setOpen(nextOpen);
  }

  const selectedPropertyId = Number(draft.propertyId);
  const selectedCancellationPolicy = cancellationPolicies.find(policy => String(policy.id) === cancellationPolicyId);
  useEffect(() => { setCancellationPolicyId(""); }, [selectedPropertyId, dialogOpen]);
  useEffect(() => {
    if (!dialogOpen || !isWizard || wizardStep !== 3 || !selectedPropertyId) return;
    const controller = new AbortController();
    setPoliciesLoading(true);
    setPoliciesError("");
    apiRequest<CancellationPolicyOption[]>(`/admin/reservations/cancellation-policies?propertyId=${selectedPropertyId}`, { signal: controller.signal })
      .then(items => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(items)) throw new Error("پاسخ شرایط لغو معتبر نیست.");
        setCancellationPolicies(items);
      })
      .catch(error => {
        if (!controller.signal.aborted) setPoliciesError(error instanceof Error ? error.message : "دریافت شرایط لغو انجام نشد.");
      })
      .finally(() => { if (!controller.signal.aborted) setPoliciesLoading(false); });
    return () => controller.abort();
  }, [dialogOpen, isWizard, wizardStep, selectedPropertyId, policiesReload]);
  const selectedGuest = guests.find(
    (guest) => guest.id.toString() === draft.guestId,
  );
  const selectableRooms = useMemo(() => {
    if (
      !isEditMode ||
      !reservation?.roomId ||
      !reservation.roomName?.trim() ||
      !reservation.roomTypeId ||
      rooms.some((room) => room.roomId === reservation.roomId)
    ) {
      return rooms;
    }

    const knownBaseCapacity =
      reservation.roomBaseCapacity ??
      reservation.baseCapacity ??
      (effectiveRules?.roomTypeId === reservation.roomTypeId
        ? effectiveRules.baseCapacity
        : 0);

    return [
      {
        roomId: reservation.roomId,
        roomName: reservation.roomName.trim(),
        roomTypeId: reservation.roomTypeId,
        baseCapacity: knownBaseCapacity,
        bookingMode: "Instant" as const,
        extraGuestAllowed: effectiveRules?.extraGuestAllowed ?? false,
        maxExtraGuests: effectiveRules?.maxExtraGuests ?? 0,
        isTemporary: true,
      },
      ...rooms,
    ];
  }, [effectiveRules, isEditMode, reservation, rooms]);
  const selectedTypeOptions = isWizard ? manualOptions.filter(option =>
    option.inventoryMode === "TypeBasedInventory" && toNonNegativeInt(draft.typeQuantities[option.roomTypeId] ?? "0") > 0) : [];
  const typeSelections = selectedTypeOptions.map(option => ({ roomTypeId: option.roomTypeId,
    quantity: toNonNegativeInt(draft.typeQuantities[option.roomTypeId]) }));
  const typeSelectionsKey = JSON.stringify(typeSelections);
  const selectedRoomNames = draft.roomIds
    .map(
      (id) =>
        selectableRooms.find((room) => room.roomId.toString() === id)?.roomName,
    )
    .filter(Boolean).concat(selectedTypeOptions.flatMap(option =>
      Array.from({ length: Math.min(100, toNonNegativeInt(draft.typeQuantities[option.roomTypeId])) },
        (_, index) => `${option.name} — واحد ${toPersianDigits(index + 1)}`)));
  const confirmationRoomNames =
    selectedRoomNames.length > 0
      ? selectedRoomNames
      : reservation?.roomName
        ? [reservation.roomName]
        : [];
  const nightsCount = daysBetween(draft.checkInDate, draft.checkOutDate);
  const selectedRoomCount = draft.roomIds.length + typeSelections.reduce((sum, selection) => sum + selection.quantity, 0);

  const requestedRoomCount = toPositiveInt(draft.requestedRooms, 1);
  const eligibilityCriteriaKey = JSON.stringify([draft.propertyId, draft.checkInDate, draft.checkOutDate,
    draft.guestType, draft.adults, draft.children, draft.childAges, requestedRoomCount,
    [...draft.roomIds].sort(), Object.entries(draft.typeQuantities).filter(([, quantity]) => Number(quantity) > 0)
      .sort(([a], [b]) => Number(a) - Number(b))]);
  const eligibilityCriteriaRef = useRef(eligibilityCriteriaKey);
  eligibilityCriteriaRef.current = eligibilityCriteriaKey;
  const eligibilityCurrent = eligibilityResultKey === eligibilityCriteriaKey;
  function optionEligibility(option?: ManualRoomTypeOption) {
    return eligibilityCurrent ? option?.eligibility?.status ?? "Undetermined" : "Undetermined";
  }
  const eligibilityRank = { Normal: 0, Exceptional: 1, Undetermined: 2, Invalid: 3 };
  const sortedTypeOptions = manualOptions.filter(option => option.inventoryMode === "TypeBasedInventory")
    .map((option, index) => ({ option, index })).sort((a, b) =>
      eligibilityRank[a.option.eligibility?.status ?? "Undetermined"] - eligibilityRank[b.option.eligibility?.status ?? "Undetermined"] || a.index - b.index)
    .map(({ option }) => option);
  function eligibilityMessage(option?: ManualRoomTypeOption) {
    const status = optionEligibility(option);
    if (status === "Normal") return requestedRoomCount > 1 ? "در ترکیب مناسب قابل تخصیص است." : "ظرفیت عادی مناسب است.";
    if (status === "Exceptional") return "امکان تخصیص استثنایی؛ انتخاب صریح و تأیید لازم است.";
    if (status === "Invalid") {
      if (option?.eligibility?.reasons.includes("OverridePermissionRequired")) return "نیازمند مجوز استثنای ظرفیت است.";
      if (option?.eligibility?.reasons.includes("RequestedRoomCountExceeded")) return "ابتدا یکی از انتخاب‌های فعلی را حذف کنید.";
      if (option?.eligibility?.reasons.includes("ActualAdultRequiredPerUnit")) return "برای هر اتاق حداقل یک بزرگسال لازم است.";
      return "با معیارها و انتخاب فعلی قابل تخصیص نیست.";
    }
    return "تناسب ترکیب هنوز قطعی نیست؛ امکان انتخاب و بررسی وجود دارد.";
  }
  function eligibilityNotice(option?: ManualRoomTypeOption) {
    const status = optionEligibility(option);
    const color = status === "Exceptional" ? "!text-warning" : status === "Invalid" ? "!text-destructive"
      : status === "Normal" ? "!text-[var(--theme-success)]" : "!text-muted-foreground";
    const label = status === "Normal" ? "تخصیص عادی" : status === "Exceptional" ? "تخصیص استثنایی" : status === "Invalid" ? "تخصیص نامعتبر" : "تخصیص نامشخص";
    return <div className="shrink-0" data-room-eligibility={status}><KoochInfoHint openOnHoverFocus floating popoverRole="tooltip"
      ariaLabel={`وضعیت تخصیص ${option?.name ?? "اتاق"}: ${label}`} triggerClassName={color}
      content={eligibilityMessage(option)} icon={<KoochIcon name={status === "Normal" ? "success" : status === "Undetermined" ? "info" : "warning"}
        className="!h-4 !w-4" style={{ backgroundColor: `var(${status === "Normal" ? "--theme-success" : status === "Exceptional" ? "--theme-warning" : status === "Invalid" ? "--destructive" : "--muted-foreground"})` }} aria-label={label} />} /></div>;
  }
  const selectedTypeIdsKey = [...new Set([
    ...draft.roomIds.map(id => selectableRooms.find(room => String(room.roomId) === id)?.roomTypeId),
    ...typeSelections.map(selection => selection.roomTypeId),
  ].filter((id): id is number => id !== undefined))].join(",");
  const selectedRoomBaseAdults = effectiveRules
    ? effectiveRules.baseCapacity * selectedRoomCount
    : 1;
  const selectedRoomMaxAdults = effectiveRules?.extraGuestAllowed
    ? selectedRoomBaseAdults + effectiveRules.maxExtraGuests * selectedRoomCount
    : selectedRoomBaseAdults;
  const maxDeclaredChildren = effectiveRules
    ? effectiveRules.maxDeclaredChildren * selectedRoomCount
    : 0;
  const adultEquivalentChildren = effectiveRules
    ? normalizeChildAges(
        draft.childAges,
        toNonNegativeInt(draft.children),
      ).filter((age) => isAdultEquivalentChildAge(age, effectiveRules)).length
    : 0;
  const maximumSelectableAdults = Math.max(
    1,
    selectedRoomMaxAdults - adultEquivalentChildren,
  );
  const remainingAdultEquivalentChildCapacity = Math.max(
    0,
    selectedRoomMaxAdults -
      toPositiveInt(draft.adults, 1) -
      adultEquivalentChildren,
  );
  const selectedRoomIdsKey = draft.roomIds.join(",");
  const childAgesKey = draft.childAges.join(",");
  const hasValidDateRange = nightsCount > 0;
  const hasOnRequest = selectedTypeOptions.some(option => option.bookingMode === "OnRequest") || draft.roomIds.some(
    (id) =>
      selectableRooms.find((room) => room.roomId.toString() === id)
        ?.bookingMode === "OnRequest",
  );
  const hasInstant = selectedTypeOptions.some(option => option.bookingMode === "Instant") || draft.roomIds.some(
    id => selectableRooms.find(room => String(room.roomId) === id)?.bookingMode === "Instant");
  const defaultCreateStatus: ReservationTableStatus = hasOnRequest
    ? "PendingApproval"
    : "Pending";
  const createStatusOptions: ReservationTableStatus[] = hasOnRequest
    ? ["PendingApproval"]
    : ["Pending"];
  const editStatusOptions =
    isEditMode && reservation
      ? [
          reservation.status,
          ...(reservation.allowedStatusTransitions ?? []).filter(
            (status) => status !== "Cancelled",
          ),
        ].filter(
          (status, index, statuses) => statuses.indexOf(status) === index,
        )
      : [];
  const statusSelectionOptions = isEditMode
    ? editStatusOptions
    : createStatusOptions;
  const displayedStatus = selectedStatus;
  const previewCurrencyLabel = currencyLabel;
  const childRuleSummary = effectiveRules
    ? buildChildRuleSummary(effectiveRules, previewCurrencyLabel)
    : null;
  const availableChildAgeToggles = effectiveRules
    ? childAgeToggleOptions(effectiveRules)
    : [];
  const existingManualAdjustment = reservation?.manualAdjustment ?? 0;
  const adultRoomError = isWizard && Number(draft.adults) < requestedRoomCount
    ? "تعداد بزرگسالان نباید کمتر از تعداد اتاق‌ها باشد."
    : undefined;
  const stayInputChecks = [
    { valid: Boolean(selectedPropertyId), hint: "اقامتگاه را انتخاب کنید." },
    { valid: Boolean(draft.guestId), hint: "مهمان را انتخاب کنید." },
    { valid: hasValidDateRange, hint: "تاریخ ورود و خروج را انتخاب کنید." },
    { valid: /^\d+$/.test(draft.requestedRooms) && Number(draft.requestedRooms) >= 1 && requestedRoomCount <= 100, hint: "تعداد اتاق‌ها را مشخص کنید." },
    { valid: /^\d+$/.test(draft.adults) && Number(draft.adults) >= 1 && Number(draft.adults) <= 100, hint: "تعداد بزرگسالان را مشخص کنید." },
    { valid: !adultRoomError, hint: adultRoomError },
    { valid: /^\d+$/.test(draft.children) && Number(draft.children) <= 100, hint: "تعداد کودکان را مشخص کنید." },
    { valid: draft.childAges.length === Number(draft.children) && draft.childAges.every(age => /^\d+$/.test(age) && Number(age) <= 17), hint: "سن هر کودک را در انتخابگر مهمانان وارد کنید." },
  ];
  const stayInputHint = stayInputChecks.find(check => !check.valid)?.hint;
  const stayInputsValid = !stayInputHint;
  const roomPrices = pricePreview
    ? selectedRoomCount === 1 && !pricePreview.occupancyEvaluation ? [pricePreview] : pricePreview.roomPrices ?? []
    : [];
  const negotiatedContext = JSON.stringify([selectedPropertyId, draft.guestId, draft.checkInDate, draft.checkOutDate,
    draft.roomIds, typeSelections, draft.adults, draft.children, draft.childAges, draft.guestType, roomPrices]);
  const negotiatedValues = negotiatedDraft.key === negotiatedContext ? negotiatedDraft.values : {};
  const negotiatedEditorUnits = negotiatedEditors.key === negotiatedContext ? negotiatedEditors.units : [];
  const negotiatedEnabled = isWizard && Boolean(canNegotiatePrice?.(selectedPropertyId));
  const negotiatedEntries = Object.entries(negotiatedValues).filter(([, value]) => value.amount !== "");
  const validNegotiatedAmount = (value: string) => /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 9999999999999999.99;
  const negotiatedValid = negotiatedEntries.length === 0 || (negotiatedEnabled && negotiatedEntries.every(([index, value]) =>
    Number(index) < roomPrices.length && validNegotiatedAmount(value.amount) && value.reason.trim().length > 0 && value.reason.trim().length <= 100 && value.confirmed));
  const finalRoomAmounts = roomPrices.map((price, index) => validNegotiatedAmount(negotiatedValues[index]?.amount ?? "")
    ? Number(negotiatedValues[index].amount) : price.finalAmount);
  const confirmationTotal = isWizard && pricePreview ? Math.round(finalRoomAmounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100
    : pricePreview ? pricePreview.finalAmount + existingManualAdjustment : reservation?.finalAmount ?? reservation?.totalPrice ?? null;
  const reviewUnits = [...draft.roomIds.map(id => ({ roomId: Number(id), roomTypeId: rooms.find(room => String(room.roomId) === id)?.roomTypeId ?? 0 })),
    ...typeSelections.flatMap(item => Array.from({ length: item.quantity }, () => ({ roomId: null as number | null, roomTypeId: item.roomTypeId })))];
  const reviewRoomGroups = [...new Set(reviewUnits.map(unit => unit.roomTypeId))].map(id => ({
    id, name: manualOptions.find(option => option.roomTypeId === id)?.name ?? selectedRoomNames[reviewUnits.findIndex(unit => unit.roomTypeId === id)],
    indexes: reviewUnits.flatMap((unit, index) => unit.roomTypeId === id ? [index] : []),
  }));
  const occupancyContext = JSON.stringify([selectedPropertyId, draft.checkInDate, draft.checkOutDate, draft.guestId,
    draft.adults, draft.childAges, draft.guestType, reviewUnits]);
  const occupancyEnabled = isWizard;
  const occupancyGroups = occupancyDraft.key === occupancyContext ? occupancyDraft.groups : {};
  const selectedOccupancyGroupIds = Object.keys(occupancyGroups).map(Number);
  const allocationShapeKey = JSON.stringify([occupancyContext, selectedOccupancyGroupIds]);
  const occupancyEvaluation = occupancyEnabled && occupancyResult?.key === allocationShapeKey ? occupancyResult.value : null;
  const canOverrideOccupancy = occupancyResult?.context === occupancyContext && occupancyResult.value.canOverrideOccupancy === true;
  const explicitAllocations = pricePreview?.occupancyEvaluation?.allocations ?? [];
  const exceptionalUnits = occupancyEvaluation?.units.filter(unit => unit.status === "Exceptional") ?? [];
  const occupancyConsentKey = JSON.stringify([allocationShapeKey, exceptionalUnits.map(unit => {
    const allocation = occupancyEvaluation?.allocations?.find(item => item.selectedRoomIndex === unit.selectedRoomIndex);
    return [unit, allocation?.adults, allocation?.childAges];
  })]);
  const sharedOccupancyConsent = occupancyConsent.key === occupancyConsentKey ? occupancyConsent
    : { ...occupancyConsent, coordinated: false, safe: false };
  useEffect(() => {
    setOccupancyConsent(previous => previous.key === occupancyConsentKey ? previous
      : { ...previous, key: occupancyConsentKey, coordinated: false, safe: false });
  }, [occupancyConsentKey]);
  const groupSelections = selectedOccupancyGroupIds.map(roomTypeId => ({ roomTypeId }));
  const occupancyAccepted = !occupancyEnabled || Boolean(occupancyEvaluation &&
    occupancyEvaluation.units.length === selectedRoomCount && occupancyEvaluation.status !== "Invalid" &&
    exceptionalUnits.every(unit => occupancyGroups[unit.roomTypeId]));
  const evaluateOccupancyOnly = occupancyEnabled;
  const groupSelectionsKey = JSON.stringify(groupSelections);
  const occupancySubmitReady = !occupancyEnabled || Boolean(occupancyAccepted &&
    explicitAllocations.length === selectedRoomCount && (exceptionalUnits.length === 0 ||
      sharedOccupancyConsent.reason.trim().length > 0 && sharedOccupancyConsent.reason.trim().length <= 100 &&
      sharedOccupancyConsent.coordinated && sharedOccupancyConsent.safe));
  function updateOccupancyGroup(roomTypeId: number, enabled: boolean) {
    setPricePreview(null);
    setOccupancyDraft(previous => {
      const groups = previous.key === occupancyContext ? { ...previous.groups } : {};
      if (!enabled) delete groups[roomTypeId];
      else groups[roomTypeId] = true;
      return { key: occupancyContext, groups };
    });
  }
  function updateOccupancyConsent(patch: Partial<{ reason: string; coordinated: boolean; safe: boolean }>) {
    setOccupancyConsent({ ...sharedOccupancyConsent, ...patch, key: occupancyConsentKey });
  }
  function pricePreviewRequest(reviewConsent = false) {
    return {
      status: selectedStatus, propertyId: selectedPropertyId, roomTypeId: Number(draft.roomTypeId),
      checkInDate: draft.checkInDate, checkOutDate: draft.checkOutDate,
      adults: toPositiveInt(draft.adults, 1), children: toNonNegativeInt(draft.children),
      childAges: childAgesPayload(draft.childAges, toNonNegativeInt(draft.children)),
      roomCount: selectedRoomCount, guestType: draft.guestType,
      ...(isWizard ? { forManualCreation: true, roomIds: draft.roomIds.map(Number), roomTypeSelections: typeSelections } : {}),
      ...(occupancyEnabled ? { occupancyGroups: groupSelections.map(group => reviewConsent ? { ...group,
        reason: sharedOccupancyConsent.reason, ownerGuestSafetyConfirmed: sharedOccupancyConsent.coordinated && sharedOccupancyConsent.safe } : group),
        evaluateOccupancyOnly: reviewConsent ? false : evaluateOccupancyOnly } : {}),
    };
  }
  function roomOccupancy(indices: number[]) {
    if (!indices.length || selectedRoomCount !== requestedRoomCount) return null;
    const roomTypeId = reviewUnits[indices[0]].roomTypeId;
    if (reviewUnits.findIndex(unit => unit.roomTypeId === roomTypeId) !== indices[0]) return null;
    const units = occupancyEvaluation?.units.filter(unit => unit.roomTypeId === roomTypeId) ?? [];
    const exceptional = units.some(unit => unit.status === "Exceptional");
    const invalid = units.some(unit => unit.status === "Invalid");
    const value = occupancyGroups[roomTypeId];
    const showOverride = canOverrideOccupancy &&
      occupancyResult?.value.overrideContributingRoomTypeIds?.includes(roomTypeId);
    if (!showOverride && !exceptional && !invalid) return null;
    const exceptionalCount = units.every(unit => unit.additionalAdultEquivalentGuests != null)
      ? units.reduce((sum, unit) => sum + unit.additionalAdultEquivalentGuests!, 0) : null;
    const exceptionalPrices = pricePreview?.roomPrices?.filter((_, index) => units.some(unit =>
      unit.selectedRoomIndex === index && unit.status === "Exceptional"));
    const surcharge = exceptionalPrices?.every(price => price.exceptionalGuestAmount != null)
      ? exceptionalPrices.reduce((sum, price) => sum + price.exceptionalGuestAmount!, 0) : null;
    const name = manualOptions.find(option => option.roomTypeId === roomTypeId)?.name ?? selectedRoomNames[indices[0]];
    return <div className={`grid gap-2 rounded-lg border p-2 ${exceptional ? "border-warning" : invalid ? "border-destructive" : "border-border"}`}>
      {showOverride && <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={Boolean(value)} disabled={submitting}
          aria-label={`اختصاص نفر اضافه بر ظرفیت اتاق — ${name}`}
          onChange={event => updateOccupancyGroup(roomTypeId, event.target.checked)} />اختصاص نفر اضافه بر ظرفیت اتاق
      </label>}
      {occupancyEvaluation && (exceptional || invalid) && <p className={`flex items-center gap-1 text-xs ${exceptional ? "text-warning" : "text-destructive"}`}>
        {(exceptional || invalid) && <KoochIcon name="warning" className="!h-4 !w-4" style={{ backgroundColor: exceptional ? "var(--theme-warning)" : "var(--destructive)" }} />}
        {exceptional ? `${exceptionalCount == null ? "نامشخص" : toPersianDigits(exceptionalCount)} مهمان استثنایی؛ هزینه: ${surcharge == null ? "—" : formatCurrency(surcharge, { currencyLabel: previewCurrencyLabel })}`
          : invalid ? "تخصیص این نوع اتاق نامعتبر است." : "تخصیص عادی"}
      </p>}
    </div>;
  }
  function updateNegotiated(index: number, patch: Partial<{ amount: string; reason: string; confirmed: boolean }>) {
    const previous = negotiatedValues[index] ?? { amount: "", reason: "", confirmed: false };
    setNegotiatedDraft({ key: negotiatedContext, values: { ...negotiatedValues,
      [index]: { ...previous, confirmed: false, ...patch } } });
  }
  const selectionsValid = draft.roomIds.every(id => rooms.some(room => String(room.roomId) === id)) &&
    Object.entries(draft.typeQuantities).every(([id, quantity]) => /^\d+$/.test(quantity) &&
      (Number(quantity) === 0 || selectedTypeOptions.some(option => String(option.roomTypeId) === id && Number(quantity) <= option.availableCount)));
  const roomsReady = Boolean(availabilityLoaded && !loadingRooms && !availabilityError &&
    selectedRoomCount === requestedRoomCount && selectionsValid && occupancyAccepted &&
    effectiveRules && !rulesLoading && !rulesError && pricePreview && !pricePreviewLoading && !pricePreviewError &&
    roomPrices.length === selectedRoomCount && roomPrices.every(price => price.currency === pricePreview.currency) &&
    Math.abs(roomPrices.reduce((sum, price) => sum + price.finalAmount, 0) - pricePreview.finalAmount) < 0.01);
  const canReceiveFull = Boolean(isWizard && roomsReady && !hasOnRequest &&
    canRecordReceivedPayment?.(selectedPropertyId) && finalRoomAmounts.every(amount => amount > 0));
  const willRecordReceived = recordReceived && canReceiveFull;

  useEffect(() => { if (!canReceiveFull) setRecordReceived(false); }, [canReceiveFull]);

  function goToStep(step: 1 | 2 | 3) {
    if (step === 1) {
      pricePreviewAbortRef.current?.abort();
      pricePreviewRequestId.current += 1;
      setPricePreview(null);
      setPricePreviewError("");
      setPricePreviewLoading(false);
    }
    setWizardStep(step);
    setSubmissionError("");
  }

  function invalidateWizardAvailability() {
    eligibilityRequestKey.current = "";
    setEligibilityResultKey("");
    setEligibilityRefreshing(false);
    setEligibilityError("");
    availabilityRequestId.current += 1;
    availabilityAbortRef.current?.abort();
    rulesAbortRef.current?.abort();
    pricePreviewAbortRef.current?.abort();
    pricePreviewRequestId.current += 1;
    setRooms([]);
    setManualOptions([]);
    setExcludedOptions([]);
    setLoadingRooms(false);
    setAvailabilityLoaded(false);
    setAvailabilityError("");
    setEffectiveRules(null);
    setRulesLoading(false);
    setRulesError("");
    setPricePreview(null);
    setPricePreviewLoading(false);
    setPricePreviewError("");
  }

  async function checkWizardAvailability(refresh = false) {
    if (!isWizard || !dialogOpen || !stayInputsValid || (!refresh && loadingRooms)) return;
    const requestKey = eligibilityCriteriaKey;
    if (eligibilityRequestKey.current === requestKey) return;
    if (!refresh) invalidateWizardAvailability();
    availabilityAbortRef.current?.abort();
    const requestId = ++availabilityRequestId.current;
    eligibilityRequestKey.current = requestKey;
    const controller = new AbortController();
    availabilityAbortRef.current = controller;
    const params = new URLSearchParams({
      propertyId: draft.propertyId,
      checkInDate: draft.checkInDate,
      checkOutDate: draft.checkOutDate,
      forCreation: "true",
      guestType: draft.guestType,
      adults: String(toPositiveInt(draft.adults, 1)),
      children: String(toNonNegativeInt(draft.children)),
      requestedRoomCount: String(requestedRoomCount),
    });
    childAgesPayload(draft.childAges, toNonNegativeInt(draft.children)).forEach(age => params.append("childAges", String(age)));
    draft.roomIds.forEach(id => params.append("roomIds", id));
    Object.entries(draft.typeQuantities).filter(([, quantity]) => Number(quantity) > 0).forEach(([id, quantity], index) => {
      params.set(`roomTypeSelections[${index}].roomTypeId`, id);
      params.set(`roomTypeSelections[${index}].quantity`, quantity);
    });
    if (refresh) setEligibilityRefreshing(true); else setLoadingRooms(true);
    setEligibilityError("");
    try {
      const response = await apiRequest<ManualAvailability>(
        `/admin/reservations/available-rooms?${params.toString()}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted || availabilityRequestId.current !== requestId || eligibilityCriteriaRef.current !== requestKey) return;
      if (!Array.isArray(response.options) || !Array.isArray(response.excluded))
        throw new Error("پاسخ فهرست اتاق‌ها معتبر نیست؛ دوباره تلاش کنید.");
      const items = response.options.flatMap(option => option.rooms);
      const availableRooms = items.map(normalizeAvailableRoom)
        .filter((room): room is AvailableRoomResponse => room !== null);
      if (availableRooms.length !== items.length)
        throw new Error("پاسخ فهرست اتاق‌ها معتبر نیست؛ دوباره تلاش کنید.");
      setRooms(current => JSON.stringify(current) === JSON.stringify(availableRooms) ? current : availableRooms);
      setManualOptions(response.options);
      setEligibilityResultKey(requestKey);
      setExcludedOptions(response.excluded);
      setAvailabilityLoaded(true);
      if (!refresh) setDraft(current => {
        const roomIds = current.roomIds.filter(id => availableRooms.some(room => String(room.roomId) === id));
        const typeQuantities = Object.fromEntries(response.options.filter(option => option.inventoryMode === "TypeBasedInventory")
          .map(option => [option.roomTypeId, String(Math.min(toNonNegativeInt(current.typeQuantities[option.roomTypeId] ?? "0"), option.availableCount))]));
        const roomTypeId = availableRooms.find(room => String(room.roomId) === roomIds[0])?.roomTypeId.toString()
          ?? Object.keys(typeQuantities).find(id => Number(typeQuantities[id]) > 0) ?? "";
        return { ...current, roomIds, roomTypeId, typeQuantities };
      });
      if (!refresh && response.options.length > 0) goToStep(2);
    } catch (caught) {
      if (controller.signal.aborted || availabilityRequestId.current !== requestId || eligibilityCriteriaRef.current !== requestKey) return;
      if (refresh) { setEligibilityResultKey(""); setEligibilityError("ارزیابی گزینه‌ها انجام نشد؛ دوباره تلاش کنید."); }
      else setAvailabilityError(caught instanceof Error ? caught.message : "دریافت اتاق‌ها انجام نشد.");
    } finally {
      if (availabilityRequestId.current === requestId) {
        eligibilityRequestKey.current = "";
        setLoadingRooms(false); setEligibilityRefreshing(false);
      }
    }
  }

  useEffect(() => {
    if (!isWizard || !dialogOpen || wizardStep !== 2 || !availabilityLoaded ||
        eligibilityResultKey === eligibilityCriteriaKey) return;
    const timer = window.setTimeout(() => { void checkWizardAvailability(true); }, 150);
    return () => {
      window.clearTimeout(timer);
      if (eligibilityRequestKey.current === eligibilityCriteriaKey) {
        availabilityRequestId.current++;
        availabilityAbortRef.current?.abort();
        eligibilityRequestKey.current = "";
        setEligibilityRefreshing(false);
      }
    };
    // The serialized key includes every request input, but excludes search text and presentation state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWizard, dialogOpen, wizardStep, availabilityLoaded, eligibilityCriteriaKey]);

  useEffect(() => () => {
    availabilityRequestId.current += 1;
    availabilityAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (isWizard && dialogOpen) (createdOrder ? successHeadingRef.current : stepHeadingRef.current)?.focus();
  }, [wizardStep, isWizard, dialogOpen, createdOrder]);
  const editChangeSummary: Array<{
    label: string;
    before: string;
    after: string;
  }> = [];
  if (isEditMode && reservation && draft.notes.trim() !== (reservation.notes ?? "").trim()) {
    editChangeSummary.push({ label: "یادداشت داخلی", before: reservation.notes?.trim() || "—", after: draft.notes.trim() || "—" });
  }
  const propertyOptions = useMemo(
    () =>
      properties.map((property) => ({
        value: property.id,
        label: property.name,
        searchText: property.name,
      })),
    [properties],
  );
  const roomOptions = useMemo(
    () =>
      [...selectableRooms]
        .sort(
          (first, second) =>
            first.baseCapacity - second.baseCapacity ||
            first.roomName.localeCompare(second.roomName, "fa"),
        )
        .map((room) => ({
          value: room.roomId,
          label: toPersianDigits(room.roomName),
          group:
            room.baseCapacity > 0
              ? `ظرفیت ${new Intl.NumberFormat("fa-IR").format(room.baseCapacity)} نفر`
              : "ظرفیت ثبت‌نشده",
          description: (
            <span className="inline-flex w-fit rounded-md bg-primary/10 px-2 py-0.5 text-xs font-bold text-foreground ring-1 ring-inset ring-primary/30">
              {roomOptionDescription(room)}
            </span>
          ),
          searchText: `${room.roomName} ظرفیت ${room.baseCapacity} ${roomOptionDescription(room)}`,
        })),
    [selectableRooms],
  );
  const sortedNamedOptions = roomOptions.map((option, index) => {
    const typeId = rooms.find(room => String(room.roomId) === String(option.value))?.roomTypeId;
    const type = manualOptions.find(item => item.roomTypeId === typeId);
    return { option, type, index };
  }).sort((a, b) => eligibilityRank[a.type?.eligibility?.status ?? "Undetermined"] -
    eligibilityRank[b.type?.eligibility?.status ?? "Undetermined"] || a.index - b.index);
  const stayDateField = showStay && <KoochField
    className={`md:col-span-2 ${isWizard ? styles.stayDates : ""}`}
    label="بازه اقامت"
    required
    requiredMarkAtStart={isWizard}
  >
    <KoochDatePicker
      {...(isWizard ? { combinedField: true, showCombinedFieldLabels: true, fieldSize: "compact" as const } : {})}
      labels={{ start: "ورود", end: "خروج" }}
      mode="range"
      minDate={isEditMode ? undefined : todayIsoDate()}
      openOnDialog
      dialogContentClassName="!h-auto !max-h-[calc(100vh-2rem)] !grid-rows-[auto_minmax(0,auto)_auto]"
      dialogBodyClassName={isWizard ? "!py-3" : "!overflow-visible !py-4"}
      dialogFooterClassName="!py-3 "
      onChange={(value) => {
        if (isLockedEdit) return;
        const nextCheckInDate = value.startDate ?? "";
        const nextCheckOutDate = value.endDate ?? "";
        if (
          nextCheckInDate === draft.checkInDate &&
          nextCheckOutDate === draft.checkOutDate
        ) {
          return;
        }
        if (isWizard) {
          invalidateWizardAvailability();
          setDraft(current => ({ ...current, checkInDate: nextCheckInDate, checkOutDate: nextCheckOutDate }));
          return;
        }
        availabilityAbortRef.current?.abort();
        rulesAbortRef.current?.abort();
        pricePreviewAbortRef.current?.abort();
        setRooms([]);
        setEffectiveRules(null);
        setRulesError("");
        setPricePreview(null);
        setPricePreviewLoading(false);
        pricePreviewRequestId.current += 1;
        setDraft((current) => ({
          ...current,
          checkInDate: nextCheckInDate,
          checkOutDate: nextCheckOutDate,
          roomTypeId: "",
          roomIds: [],
          adults: isWizard ? current.adults : initialDraft.adults,
        }));
      }}
      placeholderEnd={isWizard ? "انتخاب تاریخ" : ""}
      placeholderStart={isWizard ? "انتخاب تاریخ" : ""}
      showFieldLabels
      value={{
        startDate: draft.checkInDate || null,
        endDate: draft.checkOutDate || null,
      }}
    />
    {nightsCount > 0 && (
      <p className="text-xs font-bold text-muted-foreground">
        تعداد شب:{" "}
        {new Intl.NumberFormat("fa-IR").format(nightsCount)}
      </p>
    )}
  </KoochField>;
  const guestTypeField = showStay && !isWizard && <KoochField label="نوع مهمان">
    <KoochSelect
      disabled={isLockedEdit}
      onChange={(event) =>
        { if (isWizard) invalidateWizardAvailability();
          updateDraft("guestType", event.target.value as PricingGuestType); }
      }
      value={draft.guestType}
    >
      <option value="Iranian">ایرانی</option>
      <option value="Foreign">خارجی</option>
    </KoochSelect>
  </KoochField>;
  const currentRoomLabel = isEditMode &&
    draft.propertyId === String(reservation?.propertyId ?? fixedPropertyId ?? "") &&
    draft.roomTypeId === String(reservation?.roomTypeId ?? "")
      ? reservation?.roomName?.trim() || reservation?.roomTypeName?.trim() : "";
  const guestOptions = useMemo(() => {
    const options: KoochSearchableSelectOption[] = guests.map((guest) => {
      const name = guestName(guest);
      const description = guest.mobile
        ? toPersianDigits(guest.mobile)
        : (guest.email ?? "-");

      return {
        value: guest.id,
        label: name,
        description,
        searchText: [
          name,
          guest.mobile,
          guest.email,
          guest.nationalCode,
          guest.passportNumber,
        ]
          .filter(Boolean)
          .join(" "),
      };
    });

    if (
      draft.guestId &&
      !options.some((option) => option.value.toString() === draft.guestId)
    ) {
      options.unshift({
        value: draft.guestId,
        label: draft.guestSearch || `#${draft.guestId}`,
        description: "",
        searchText: draft.guestSearch,
      });
    }

    return options;
  }, [draft.guestId, draft.guestSearch, guests]);
  const guestBasePath = useMemo(() => {
    if (context === "admin") return "/admin/guests";
    return `/owner/properties/${fixedPropertyId}/guests`;
  }, [context, fixedPropertyId]);

  function updateDraft(field: keyof ReservationDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function updateChildren(value: string) {
    const childrenCount = Math.min(
      toNonNegativeInt(value),
      isWizard ? 100 : maxDeclaredChildren,
    );
    setDraft((current) => ({
      ...current,
      children: childrenCount.toString(),
      childAges: normalizeChildAges(current.childAges, childrenCount),
    }));
  }

  function updateChildAge(index: number, value: string) {
    setDraft((current) => {
      const childAges = normalizeChildAges(
        current.childAges,
        toNonNegativeInt(current.children),
      );
      childAges[index] = value;

      return {
        ...current,
        childAges,
      };
    });
  }

  function updateWizardGuests(value: GuestSelectorValue<string>) {
    if (String(value.rooms) === draft.requestedRooms && String(value.adults) === draft.adults &&
        String(value.children) === draft.children && JSON.stringify(value.childAges) === JSON.stringify(draft.childAges)) return;
    pricePreviewAbortRef.current?.abort();
    pricePreviewRequestId.current += 1;
    setPricePreview(null);
    setPricePreviewError("");
    setPricePreviewLoading(false);
    setOccupancyResult(null);
    setOccupancyDraft({ key: "", groups: {} });
    setOccupancyConsent({ key: "", reason: "", coordinated: false, safe: false });
    const roomsChanged = String(value.rooms) !== draft.requestedRooms;
    if (roomsChanged) invalidateWizardAvailability();
    setDraft(current => ({ ...current, requestedRooms: String(value.rooms), adults: String(value.adults),
      children: String(value.children), childAges: value.childAges,
      ...(roomsChanged ? { roomIds: [], roomTypeId: "", typeQuantities: {} } : {}) }));
  }

  function updateSelectedRooms(value: string[]) {
    if (isWizard) {
      if (value.length + typeSelections.reduce((sum, selection) => sum + selection.quantity, 0) > requestedRoomCount) {
        toast.error("تعداد اتاق‌های انتخابی نباید از تعداد درخواستی بیشتر باشد.");
        return;
      }
      pricePreviewAbortRef.current?.abort();
      pricePreviewRequestId.current += 1;
      setPricePreview(null);
      setDraft(current => ({ ...current, roomIds: value,
        roomTypeId: rooms.find(room => String(room.roomId) === value[0])?.roomTypeId.toString()
          ?? String(typeSelections[0]?.roomTypeId ?? "") }));
      return;
    }
    if (
      value.length === draft.roomIds.length &&
      value.every((roomId, index) => roomId === draft.roomIds[index])
    ) {
      return;
    }

    rulesAbortRef.current?.abort();
    pricePreviewAbortRef.current?.abort();
    const selectedRooms = value
      .map((id) =>
        selectableRooms.find((room) => room.roomId.toString() === id),
      )
      .filter((room): room is AvailableRoomResponse => Boolean(room));
    const roomTypeId = selectedRooms[0]?.roomTypeId?.toString() ?? "";
    const roomIds = roomTypeId
      ? selectedRooms
          .filter((room) => room.roomTypeId.toString() === roomTypeId)
          .map((room) => room.roomId.toString())
      : [];
    const roomBaseCapacity = selectedRooms
      .filter((room) => room.roomTypeId.toString() === roomTypeId)
      .reduce((total, room) => total + room.baseCapacity, 0);
    pendingRoomCapacityResetRef.current = isWizard ? null : roomTypeId || null;
    setEffectiveRules(null);
    setRulesError("");
    setPricePreview(null);
    setPricePreviewLoading(roomIds.length > 0);
    pricePreviewRequestId.current += 1;
    setDraft((current) => ({
      ...current,
      roomTypeId,
      roomIds,
      typeQuantities: {},
      adults:
        isWizard ? current.adults : roomIds.length > 0
          ? Math.max(1, roomBaseCapacity).toString()
          : initialDraft.adults,
      children: isWizard ? current.children : initialDraft.children,
      childAges: isWizard ? current.childAges : [],
    }));
  }

  function updateTypeSelection(roomTypeId: string, quantity: string) {
    rulesAbortRef.current?.abort();
    pricePreviewAbortRef.current?.abort();
    pricePreviewRequestId.current += 1;
    setEffectiveRules(null);
    setPricePreview(null);
    setPricePreviewError("");
    setDraft(current => {
      const typeQuantities = { ...current.typeQuantities, [roomTypeId]: quantity };
      return { ...current, typeQuantities,
        roomTypeId: rooms.find(room => String(room.roomId) === current.roomIds[0])?.roomTypeId.toString()
          ?? Object.keys(typeQuantities).find(id => Number(typeQuantities[id]) > 0) ?? "" };
    });
  }

  function updateGuestDraft(field: keyof GuestDraft, value: string) {
    setGuestDraft((current) => ({ ...current, [field]: value }));
  }

  useEffect(() => {
    if (!dialogOpen) {
      dialogInitializationKeyRef.current = null;
      return;
    }

    const initializationKey = [
      context,
      fixedPropertyId ?? "all",
      isEditMode ? "edit" : "create",
      reservationIdentity,
    ].join(":");
    if (dialogInitializationKeyRef.current === initializationKey) return;
    dialogInitializationKeyRef.current = initializationKey;

    setDraft(
      reservationDraft(
        isEditMode ? reservationRef.current : null,
        fixedPropertyId,
      ),
    );
    setGuestDraft(emptyGuestDraft);
    setGuestDialogOpen(false);
    setConfirmCreateOpen(false);
    setWizardStep(1);
    setCreatedOrder(null);
    setRecordReceived(false);
    setNegotiatedDraft({ key: "", values: {} });
    setOccupancyDraft({ key: "", groups: {} });
    setOccupancyConsent({ key: "", reason: "", coordinated: false, safe: false });
    setOccupancyResult(null);
    setReceiptMethod("BankTransfer");
    setReceiptReference("");
    receivedSubmission.current = null;
    setSubmissionError("");
    setAvailabilityError("");
    setAvailabilityLoaded(false);
    setPricePreview(null);
    setPricePreviewLoading(false);
    setPricePreviewError("");
    setEffectiveRules(null);
    setRulesLoading(false);
    setRulesError("");
    setSelectedStatus(
      isEditMode ? (reservationRef.current?.status ?? "Draft") : "Pending",
    );
    pendingRoomCapacityResetRef.current = null;
    submissionInFlightRef.current = false;

    if (context === "admin") {
      apiRequest<PropertyResponse[]>("/admin/properties")
        .then(setProperties)
        .catch(() => setProperties([]));
    } else if (fixedPropertyId) {
      apiRequest<PropertyResponse>(`/owner/properties/${fixedPropertyId}`)
        .then((property) => setProperties([property]))
        .catch(() => setProperties([]));
    }
  }, [context, dialogOpen, fixedPropertyId, isEditMode, reservationIdentity]);

  useEffect(() => {
    if (!dialogOpen || isEditMode) return;

    setSelectedStatus((current) => {
      const isAllowed = hasOnRequest
        ? current === "PendingApproval"
        : current === "Pending";
      return isAllowed ? current : defaultCreateStatus;
    });
  }, [defaultCreateStatus, dialogOpen, hasOnRequest, isEditMode]);

  useEffect(() => {
    rulesAbortRef.current?.abort();
    if (
      !dialogOpen ||
      isLockedEdit ||
      context !== "admin" ||
      !selectedPropertyId ||
      !draft.roomTypeId ||
      !wizardAvailabilityReady ||
      selectedRoomCount <= 0
    ) {
      setEffectiveRules(null);
      setRulesLoading(false);
      setRulesError("");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    rulesAbortRef.current = controller;
    const typeIds = isWizard ? selectedTypeIdsKey.split(",") : [draft.roomTypeId];
    setRulesLoading(true);
    setRulesError("");
    Promise.all(typeIds.map(roomTypeId => apiRequest<EffectiveReservationRules>(
      `/admin/reservations/effective-rules?${new URLSearchParams({ propertyId: selectedPropertyId.toString(), roomTypeId })}`,
      { signal: controller.signal },
    )))
      .then((allRules) => {
        if (cancelled || controller.signal.aborted) return;
        const rules = allRules[0];
        const shouldResetAdults =
          pendingRoomCapacityResetRef.current === draft.roomTypeId;
        pendingRoomCapacityResetRef.current = null;
        setEffectiveRules(rules);
        setWizardRules(allRules);
        if (isWizard) return;
        setDraft((current) => {
          const roomCount = current.roomIds.length;
          const maximumAdults =
            rules.baseCapacity * roomCount +
            (rules.extraGuestAllowed ? rules.maxExtraGuests * roomCount : 0);
          const children = Math.min(
            toNonNegativeInt(current.children),
            rules.maxDeclaredChildren * roomCount,
          );

          return {
            ...current,
            adults: shouldResetAdults
              ? Math.max(1, rules.baseCapacity * roomCount).toString()
              : Math.min(
                  Math.max(1, toPositiveInt(current.adults, 1)),
                  maximumAdults,
                ).toString(),
            children: children.toString(),
            childAges: normalizeChildAges(current.childAges, children),
          };
        });
      })
      .catch((caught: Error) => {
        if (cancelled || controller.signal.aborted) return;
        if (caught.name === "AbortError") return;
        setEffectiveRules(null);
        setRulesError(caught.message || "قوانین رزرو اتاق بارگذاری نشد.");
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted) setRulesLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    context,
    dialogOpen,
    draft.roomTypeId,
    selectedTypeIdsKey,
    isLockedEdit,
    selectedPropertyId,
    selectedRoomCount,
    isWizard,
    wizardAvailabilityReady,
    priceReviewVersion,
  ]);

  useEffect(() => {
    if (isWizard) return;
    availabilityAbortRef.current?.abort();
    if (isLockedEdit) {
      setLoadingRooms(false);
      return;
    }
    if (
      !dialogOpen ||
      !selectedPropertyId ||
      !hasValidDateRange ||
      context !== "admin"
    ) {
      setRooms([]);
      setLoadingRooms(false);
      setAvailabilityLoaded(false);
      setAvailabilityError("");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    availabilityAbortRef.current = controller;
    const params = new URLSearchParams({
      propertyId: selectedPropertyId.toString(),
      checkInDate: draft.checkInDate,
      checkOutDate: draft.checkOutDate,
    });
    const reservationId = reservation?.reservationId ?? reservation?.id;
    if (isEditMode && reservationId) {
      params.set("excludeReservationId", reservationId.toString());
    }

    setLoadingRooms(true);
    setAvailabilityError("");
    setAvailabilityLoaded(false);
    apiRequest<AvailableRoomApiResponse[]>(
      `/admin/reservations/available-rooms?${params.toString()}`,
      { signal: controller.signal },
    )
      .then((items) => {
        if (!cancelled) {
          const availableRooms = items
            .map(normalizeAvailableRoom)
            .filter((room): room is AvailableRoomResponse => room !== null);
          setRooms(availableRooms);
          setAvailabilityLoaded(true);
        }
      })
      .catch((caught: Error) => {
        if (!cancelled) {
          if (caught.name === "AbortError") return;
          setRooms([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRooms(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    draft.checkInDate,
    draft.checkOutDate,
    hasValidDateRange,
    context,
    dialogOpen,
    isLockedEdit,
    isEditMode,
    reservation?.id,
    reservation?.reservationId,
    selectedPropertyId,
    availabilityReloadKey,
    isWizard,
  ]);

  useEffect(() => {
    guestSearchAbortRef.current?.abort();
    if (isEditMode || !dialogOpen || !guestBasePath || draft.guestSearch.trim().length < 2) {
      setGuests([]);
      return;
    }

    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      guestSearchAbortRef.current = controller;
      const query = new URLSearchParams({ query: draft.guestSearch.trim() });
      apiRequest<GuestResponse[]>(`${guestBasePath}?${query.toString()}`, {
        signal: controller.signal,
      })
        .then(setGuests)
        .catch((caught: Error) => {
          if (caught.name !== "AbortError") setGuests([]);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      guestSearchAbortRef.current?.abort();
    };
  }, [dialogOpen, draft.guestSearch, guestBasePath, isEditMode]);

  useEffect(() => {
    pricePreviewAbortRef.current?.abort();
    const requestId = pricePreviewRequestId.current + 1;
    pricePreviewRequestId.current = requestId;

    if (!dialogOpen || context !== "admin" || isLockedEdit || !wizardAvailabilityReady || !previewStageActive) {
      setPricePreview(null);
      setPricePreviewLoading(false);
      setPricePreviewError("");
      return;
    }

    const hasIncompleteChildAges = normalizeChildAges(
      draft.childAges,
      toNonNegativeInt(draft.children),
    ).some((age) => age.trim() === "");
    const hasCompletePricingInputs = Boolean(
      selectedPropertyId &&
      draft.roomTypeId &&
      hasValidDateRange &&
      selectedRoomCount > 0 &&
      (!isWizard || selectionsValid && selectedRoomCount === requestedRoomCount) &&
      !hasIncompleteChildAges,
    );

    if (!hasCompletePricingInputs) {
      setPricePreview(null);
      setPricePreviewLoading(false);
      setPricePreviewError("");
      return;
    }

    if (rulesError) {
      setPricePreview(null);
      setPricePreviewLoading(false);
      setPricePreviewError("");
      return;
    }

    if (loadingRooms || rulesLoading || !effectiveRules) {
      setPricePreviewLoading(true);
      setPricePreviewError("");
      return;
    }

    if (!selectedPropertyId || !draft.roomTypeId) {
      setPricePreviewLoading(false);
      return;
    }

    setPricePreviewError("");
    setPricePreviewLoading(true);
    const controller = new AbortController();
    pricePreviewAbortRef.current = controller;
    const requestBody = JSON.stringify(pricePreviewRequest());
    if (pricePreviewInputsRef.current !== requestBody) setPricePreview(null);
    pricePreviewInputsRef.current = requestBody;

    apiRequest<ReservationPricePreviewResponse>(
      "/admin/reservations/price-preview",
      {
        method: "POST",
        signal: controller.signal,
        body: requestBody,
      },
    )
      .then((preview) => {
        if (pricePreviewRequestId.current === requestId) {
          if (occupancyEnabled && preview.occupancyEvaluation) setOccupancyResult({ key: allocationShapeKey, context: occupancyContext, value: preview.occupancyEvaluation });
          setPricePreview(occupancyEnabled && (!preview.occupancyEvaluation || preview.occupancyEvaluation.status === "Invalid") ? null : preview);
          setPricePreviewError("");
        }
      })
      .catch((caught: Error) => {
        if (pricePreviewRequestId.current === requestId) {
          if (caught.name === "AbortError") return;
          setPricePreview(null);
          setPricePreviewError(
            caught.message || "ترکیب مهمانان با ظرفیت اتاق سازگار نیست.",
          );
        }
      })
      .finally(() => {
        if (pricePreviewRequestId.current === requestId) {
          setPricePreviewLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    context,
    dialogOpen,
    draft.adults,
    childAgesKey,
    draft.checkInDate,
    draft.checkOutDate,
    draft.children,
    draft.guestType,
    draft.guestId,
    draft.roomTypeId,
    effectiveRules,
    hasValidDateRange,
    isLockedEdit,
    loadingRooms,
    selectedPropertyId,
    selectedRoomCount,
    selectedRoomIdsKey,
    typeSelectionsKey,
    selectionsValid,
    requestedRoomCount,
    rulesError,
    rulesLoading,
    isWizard,
    wizardAvailabilityReady,
    previewStageActive,
    occupancyEnabled,
    groupSelectionsKey,
    allocationShapeKey,
    evaluateOccupancyOnly,
    wizardStep,
  ]);

  async function addGuest() {
    if (isEditMode) return;
    if (!guestDraft.firstName.trim() && !guestDraft.lastName.trim()) {
      toast.error("نام یا نام خانوادگی مهمان را وارد کنید.");
      return;
    }

    if (!guestDraft.mobile.trim() && !guestDraft.email.trim()) {
      toast.error("شماره موبایل یا ایمیل مهمان را وارد کنید.");
      return;
    }

    setSavingGuest(true);
    try {
      const guest = await apiRequest<GuestResponse>(guestBasePath, {
        method: "POST",
        body: JSON.stringify(buildGuestPayload(guestDraft)),
      });
      setGuests((current) => [guest, ...current]);
      setDraft((current) => ({
        ...current,
        guestId: guest.id.toString(),
        guestSearch: guestName(guest),
      }));
      setGuestDraft(emptyGuestDraft);
      setGuestDialogOpen(false);
      toast.success("مهمان اضافه شد.");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "مهمان اضافه نشد.",
      );
    } finally {
      setSavingGuest(false);
    }
  }

  function submitReservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isWizard) return; // Step navigation and Enter must never create an order.

    if (submitting || submissionInFlightRef.current) return;

    if (isTerminalReadOnly) {
      toast.error("رزرو نهایی‌شده قابل ویرایش نیست.");
      return;
    }

    if (isLockedEdit) {
      setConfirmCreateOpen(true);
      return;
    }

    if (!selectedPropertyId || (!isEditMode && !draft.guestId)) {
      toast.error("اقامتگاه و مهمان را انتخاب کنید.");
      return;
    }

    if (draft.roomIds.length === 0 || !draft.roomTypeId) {
      toast.error("حداقل یک اتاق را انتخاب کنید.");
      return;
    }

    if (nightsCount <= 0) {
      toast.error("تاریخ خروج باید بعد از تاریخ ورود باشد.");
      return;
    }

    if (
      normalizeChildAges(
        draft.childAges,
        toNonNegativeInt(draft.children),
      ).some((age) => age.trim() === "")
    ) {
      toast.error("سن همه کودکان را وارد کنید.");
      return;
    }

    if (pricePreviewLoading) {
      toast.error("لطفا تا پایان محاسبه قیمت صبر کنید.");
      return;
    }

    if (!pricePreview) {
      toast.error(pricePreviewError || "پیش‌نمایش قیمت آماده نیست.");
      return;
    }

    setConfirmCreateOpen(true);
  }

  async function createReservation() {
    if (isWizard && (!negotiatedValid || !occupancySubmitReady)) return;
    if (isWizard && (wizardStep !== 3 || !stayInputsValid || !roomsReady)) return;
    if (isWizard && (policiesLoading || policiesError || (cancellationPolicyId && !selectedCancellationPolicy))) return;
    if (createdOrder || submissionInFlightRef.current || submitting || pricePreviewLoading)
      return;
    submissionInFlightRef.current = true;
    setSubmitting(true);
    try {
      if (!isEditMode && context !== "admin") {
        throw new Error("ایجاد دستی رزرو فقط برای مدیر مجاز است.");
      }
      const reservationId = reservation?.reservationId ?? reservation?.id;
      const endpoint = isEditMode
        ? `/admin/reservations/${reservationId}`
        : context === "admin"
          ? "/admin/reservations"
          : `/owner/properties/${fixedPropertyId}/reservations`;

      if (isEditMode && !reservationId) {
        throw new Error("Reservation id is missing.");
      }

      if (isEditMode) {
        await apiRequest(endpoint, { method: "PUT", body: JSON.stringify({ notes: draft.notes.trim() || null }) });
        toast.success("یادداشت رزرو به‌روز شد.");
        setConfirmCreateOpen(false);
        setDialogOpen(false);
        await onCreated();
        return;
      }

      let consentReview = pricePreview;
      if (occupancyEnabled && exceptionalUnits.length > 0 && pricePreview) {
        const requestVersion = pricePreviewRequestId.current;
        const reviewed = await apiRequest<ReservationPricePreviewResponse>("/admin/reservations/price-preview", {
          method: "POST", body: JSON.stringify(pricePreviewRequest(true)),
        });
        if (requestVersion !== pricePreviewRequestId.current || !reviewed.occupancyReviewHash ||
            reviewed.occupancyEvaluation?.status === "Invalid" ||
            reviewed.occupancyEvaluation?.allocations?.length !== selectedRoomCount ||
            pricingReviewSignature(reviewed) !== pricingReviewSignature(pricePreview)) {
          setPricePreview(null);
          if (reviewed.occupancyEvaluation) setOccupancyResult({ key: allocationShapeKey, context: occupancyContext, value: reviewed.occupancyEvaluation });
          setPriceReviewVersion(version => version + 1);
          setWizardStep(2);
          setSubmissionError("قیمت، ارز یا تخصیص مهمانان تغییر کرده است؛ پیش از ثبت، بررسی نهایی را دوباره انجام دهید.");
          return;
        }
        consentReview = reviewed;
      }

      const payload = buildReservationMutationPayload({
            ...(isWizard && selectedCancellationPolicy ? {
              cancellationPolicyId: selectedCancellationPolicy.id,
              cancellationPolicyReviewHash: selectedCancellationPolicy.reviewHash,
            } : {}),
            ...(isWizard && hasOnRequest && hasInstant ? {} : { status: selectedStatus }),
            propertyId: selectedPropertyId,
            roomTypeId: Number(draft.roomTypeId),
            roomId: Number(draft.roomIds[0] ?? 0),
            guestId: isEditMode ? reservation?.guestId ?? null : Number(draft.guestId),
            checkInDate: draft.checkInDate,
            checkOutDate: draft.checkOutDate,
            adults: toPositiveInt(draft.adults, 1),
            children: toNonNegativeInt(draft.children),
            childAges: childAgesPayload(
              draft.childAges,
              toNonNegativeInt(draft.children),
            ),
            roomCount: selectedRoomCount,
            roomIds: draft.roomIds.map((id) => Number(id)),
            ...(isWizard ? { roomTypeSelections: typeSelections } : {}),
            guestType: draft.guestType,
            notes: draft.notes.trim() || null,
          });
      if (isWizard && negotiatedEntries.length > 0 && pricePreview) {
        payload.negotiatedPrices = negotiatedEntries.map(([index, value]) => ({ unitIndex: Number(index),
          ...reviewUnits[Number(index)], originalAmount: roomPrices[Number(index)].finalAmount,
          finalAmount: Number(value.amount), currency: pricePreview.currency, reason: value.reason.trim(), confirmed: value.confirmed }));
        payload.reviewedRoomAmounts = roomPrices.map(price => price.finalAmount);
      }
      if (occupancyEnabled && exceptionalUnits.length > 0 && pricePreview) {
        payload.unitGuestAllocations = consentReview?.occupancyEvaluation?.allocations;
        payload.occupancyReviewHash = consentReview?.occupancyReviewHash;
        payload.reviewedRoomAmounts = roomPrices.map(price => price.finalAmount);
      }
      if ((willRecordReceived || negotiatedEntries.length > 0 || occupancyEnabled && exceptionalUnits.length > 0) && pricePreview) {
        const fingerprint = JSON.stringify({ payload, amount: confirmationTotal, currency: pricePreview.currency,
          roomAmounts: roomPrices.map(price => price.finalAmount), method: receiptMethod, reference: receiptReference.trim() });
        if (receivedSubmission.current?.fingerprint !== fingerprint) receivedSubmission.current = {
          fingerprint, key: createUuid(), date: new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
          }).format(new Date()),
        };
        if (!willRecordReceived) payload.idempotencyKey = receivedSubmission.current.key;
        else payload.receivedPayment = { idempotencyKey: receivedSubmission.current.key, confirmedAmount: confirmationTotal!,
          currency: pricePreview.currency, method: receiptMethod, referenceNumber: receiptReference.trim() || null,
          paymentDate: receivedSubmission.current.date };
        payload.reviewedRoomAmounts = roomPrices.map(price => price.finalAmount);
      }
      const result = await apiRequest<ManualBookingCreateResponse>(endpoint, {
        method: isEditMode ? "PUT" : "POST", body: JSON.stringify(payload),
      });

      toast.success(isEditMode ? "رزرو به‌روز شد." : "رزرو اضافه شد.");
      setConfirmCreateOpen(false);
      if (isWizard) {
        setCreatedOrder(result);
        try { await onCreated(); }
        catch { toast.warning("سفارش ثبت شد؛ فهرست رزروها را دوباره دریافت کنید."); }
      } else {
        setDialogOpen(false);
        await onCreated();
      }
    } catch (caught) {
      if (isWizard && caught instanceof Error && caught.message === cancellationPolicyChangedMessage) {
        setPoliciesReload(version => version + 1);
        setSubmissionError(caught.message);
        return;
      }
      if (willRecordReceived && caught instanceof ApiRequestError && caught.status === 409 &&
          typeof caught.body === "object" && caught.body !== null && "code" in caught.body &&
          caught.body.code === "ManualBookingReviewChanged") {
        setPricePreview(null);
        setPriceReviewVersion(version => version + 1);
        setWizardStep(2);
        setSubmissionError(caught.message);
        toast.error(caught.message);
        return;
      }
      if (isCapacityConflict(caught)) {
        availabilityAbortRef.current?.abort();
        rulesAbortRef.current?.abort();
        pricePreviewAbortRef.current?.abort();
        setConfirmCreateOpen(false);
        setRooms([]);
        setEffectiveRules(null);
        setRulesError("");
        setPricePreview(null);
        setPricePreviewLoading(false);
        pricePreviewRequestId.current += 1;
        setDraft((current) => ({
          ...current,
          roomTypeId: "",
          roomIds: [],
        }));
        setAvailabilityReloadKey((current) => current + 1);
        if (isWizard) {
          invalidateWizardAvailability();
          setWizardStep(1);
          setAvailabilityError("ظرفیت اتاق تغییر کرده است. لطفاً دوباره اتاق‌ها را بررسی کنید.");
        }
        toast.error(
          caught instanceof Error
            ? caught.message
            : "ظرفیت اتاق تغییر کرده است. لطفاً دوباره اتاق را انتخاب کنید.",
        );
        return;
      }

      toast.error(
        caught instanceof Error ? caught.message : "ذخیره رزرو انجام نشد.",
      );
      throw caught;
    } finally {
      submissionInFlightRef.current = false;
      setSubmitting(false);
    }
  }

  function roomPolicyDetails(roomTypeId: number | undefined) {
    if (rulesLoading || rulesError) return null;
    const rules = wizardRules.find(item => item.roomTypeId === roomTypeId);
    if (!rules) return null;
    const summary = buildChildRuleSummary(rules, previewCurrencyLabel);
    return <div className="grid gap-1 text-xs leading-5 text-muted-foreground">
      <p>ظرفیت پایه: {rules.baseCapacity != null ? toPersianDigits(rules.baseCapacity) : "نامشخص"} نفر؛ {rules.extraGuestAllowed
        ? `حداکثر ${toPersianDigits(rules.maxExtraGuests)} نفر اضافه` : "این اتاق نفر اضافه نمی‌پذیرد."}</p>
      {Number(draft.children) > 0 && <div>
        <p>حداکثر کودک: {toPersianDigits(rules.maxDeclaredChildren)}؛ {summary.adultText}</p>
        {rules.halfPriceChildMinAge == null && <p>{summary.freeChildText}</p>}
        {(rules.halfPriceChildMinAge == null || rules.halfPriceChildMaxAge == null) && <p>{summary.childPricingText}</p>}
      </div>}
      <details className={disclosureStyles.animated}>
        <summary className="min-h-11 cursor-pointer rounded py-2 font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9">قوانین اتاق</summary>
        <div className="grid gap-1 pt-1">
          <p>{summary.source}</p>
          {(Number(draft.children) === 0 || rules.halfPriceChildMinAge != null) && <p>{summary.freeChildText}</p>}
          {(Number(draft.children) === 0 || rules.halfPriceChildMinAge != null && rules.halfPriceChildMaxAge != null) && <p>{summary.childPricingText}</p>}
          {Number(draft.children) === 0 && <p>{summary.adultText}</p>}
          {rules.extraGuestAllowed && <p>{summary.roomText}</p>}
        </div>
      </details>
    </div>;
  }

  const displayedPreview = selectedRoomCount > 0 ? pricePreview : null;
  const exceptionalPricingDetails = displayedPreview && <>
    {displayedPreview.exceptionalGuestAmount != null && <p className="text-xs text-muted-foreground">
      سهم استثنای ظرفیت از هزینه نفر اضافه: {formatCurrency(displayedPreview.exceptionalGuestAmount, { currencyLabel: previewCurrencyLabel })}
    </p>}
    {displayedPreview.pricingWarnings?.some(warning => warning.code === "MissingExceptionalGuestTariff") &&
      <p role="status" className="flex items-start gap-1.5 rounded-lg border border-warning bg-[var(--theme-warning-soft)] p-2 text-xs text-warning">
        <KoochIcon name="warning" className="!h-4 !w-4" style={{ backgroundColor: "var(--theme-warning)" }} />
        <span>تعرفهٔ نفر اضافهٔ اقامتگاه ثبت نشده است؛ هزینهٔ استثنا برای واحدهای {Array.from(new Set(displayedPreview.pricingWarnings
          .filter(warning => warning.code === "MissingExceptionalGuestTariff" && warning.selectedRoomIndex != null)
          .map(warning => toPersianDigits(warning.selectedRoomIndex! + 1)))).join("، ") || "مربوط"} محاسبه نشده است.</span>
      </p>}
  </>;
  const priceSummary = showRooms && <KoochCard className="grid min-w-0 gap-3" padding="sm" variant="elevated">
    <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-3">
      <h3 className="text-sm font-bold text-foreground">خلاصه قیمت</h3>
      {isWizard && <span role="status" className="min-h-5 text-xs text-muted-foreground">{pricePreviewLoading ? "در حال محاسبه…" : ""}</span>}
    </div>
    {isWizard ? <dl aria-label="ریز قیمت اقامت" aria-busy={pricePreviewLoading}
      className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      {([
        ["تعداد شب", displayedPreview?.nightsCount],
        ["تعداد اتاق", displayedPreview?.roomCount],
        ["قیمت پایه", displayedPreview?.baseAmount],
        ["هزینه کودک", displayedPreview?.childAmount],
        ["هزینه نفر اضافه", displayedPreview?.extraGuestAmount],
        ["تخفیف پروموشن", displayedPreview?.discountAmount],
        ["مبلغ کل", displayedPreview?.finalAmount],
      ] as const).map(([label, value], index) => <div key={label} className="grid min-h-12 min-w-0 content-start gap-1">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={`break-words tabular-nums ${index === 6 ? "font-bold" : "font-medium"}`}>
          {value == null ? "—" : index < 2 ? new Intl.NumberFormat("fa-IR").format(value)
            : formatCurrency(value, { currencyLabel: previewCurrencyLabel })}
        </dd>
      </div>)}
    </dl> : pricePreviewLoading ? <p className="text-sm font-semibold text-muted-foreground">در حال آماده‌سازی و محاسبه قیمت...</p>
      : pricePreview ? <div className={isWizard ? "grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3" : "grid gap-3 text-sm md:grid-cols-3"}>
        <span>تعداد شب: {new Intl.NumberFormat("fa-IR").format(pricePreview.nightsCount)}</span>
        <span>تعداد اتاق: {new Intl.NumberFormat("fa-IR").format(pricePreview.roomCount)}</span>
        <span>قیمت پایه: {formatCurrency(pricePreview.baseAmount, { currencyLabel: previewCurrencyLabel })}</span>
        <span>هزینه کودک: {formatCurrency(pricePreview.childAmount, { currencyLabel: previewCurrencyLabel })}</span>
        <span>هزینه نفر اضافه: {formatCurrency(pricePreview.extraGuestAmount, { currencyLabel: previewCurrencyLabel })}</span>
        <span>تخفیف پروموشن: {formatCurrency(pricePreview.discountAmount, { currencyLabel: previewCurrencyLabel })}</span>
        <span className="font-bold">مبلغ کل: {formatCurrency(pricePreview.finalAmount, { currencyLabel: previewCurrencyLabel })}</span>
      </div> : <p className="text-sm font-semibold text-muted-foreground">برای محاسبه قیمت، تاریخ و اتاق را انتخاب کنید.</p>}
    {exceptionalPricingDetails}
  </KoochCard>;

  return (
    <>
      {!isEditMode && context === "admin" && (
        <KoochButton onClick={() => setDialogOpen(true)}>
          افزودن رزرو
        </KoochButton>
      )}
      <KoochDialog
        footer={
          isWizard && createdOrder ? <KoochButton type="button" onClick={() => setDialogOpen(false)}>بستن</KoochButton>
          : isWizard ? <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {wizardStep === 2 && <div className="grid w-full min-w-0 gap-1 text-sm">
              <p role="status" aria-live="polite" className="font-semibold text-foreground">
                {toPersianDigits(selectedRoomCount)} از {toPersianDigits(requestedRoomCount)} اتاق انتخاب شده
              </p>

            </div>}
            <KoochButton disabled={submitting} onClick={() => wizardStep === 1 ? setDialogOpen(false) : goToStep(wizardStep === 3 ? 2 : 1)} type="button" variant="outline">
              {wizardStep === 1 ? "انصراف" : "بازگشت"}
            </KoochButton>
            {wizardStep === 1 && stayInputHint && stayInputHint !== adultRoomError && !loadingRooms && <p id="manual-stay-hint"
              className="min-w-0 flex-1 text-end text-xs leading-5 text-muted-foreground">{stayInputHint}</p>}
            {wizardStep < 3 ? <KoochButton type="button"
              aria-describedby={wizardStep === 1 && stayInputHint && !loadingRooms
                ? stayInputHint === adultRoomError ? "manual-guest-counts-message" : "manual-stay-hint" : undefined}
              loading={wizardStep === 1 && loadingRooms}
              disabled={wizardStep === 1 ? !stayInputsValid || loadingRooms : !roomsReady}
              onClick={() => wizardStep === 1 ? void checkWizardAvailability() : goToStep(3)}>
              {wizardStep === 1 ? "انتخاب اتاق‌ها" : "بررسی نهایی"}
            </KoochButton> : <KoochButton type="button" loading={submitting}
              disabled={!stayInputsValid || !roomsReady || !negotiatedValid || !occupancySubmitReady || submitting || policiesLoading || !!policiesError || !!cancellationPolicyId && !selectedCancellationPolicy}
              onClick={async () => {
                if (wizardStep !== 3 || !stayInputsValid || !roomsReady) return;
                try { await createReservation(); }
                catch (caught) { setSubmissionError(caught instanceof Error ? caught.message : "ذخیره رزرو انجام نشد."); }
              }}>{willRecordReceived ? "ثبت دریافت کامل و تأیید رزرو" : "ثبت رزرو بدون دریافت وجه"}</KoochButton>}
          </div> : <>
            <KoochButton
              disabled={submitting}
              onClick={() => setDialogOpen(false)}
              type="button"
              variant="outline"
            >
              {isTerminalReadOnly ? "بستن" : "انصراف"}
            </KoochButton>
            {!isTerminalReadOnly && (
              <KoochButton
                form="manual-reservation-form"
                disabled={
                  submitting ||
                  pricePreviewLoading ||
                  rulesLoading ||
                  loadingRooms
                }
                loading={submitting}
                type="submit"
              >
                {isEditMode ? "ذخیره تغییرات" : "ثبت رزرو"}
              </KoochButton>
            )}
          </>
        }
        onOpenChange={next => { if (!submitting) setDialogOpen(next); }}
        open={dialogOpen}
        size={isWizard ? "md" : "lg"}
        className={isWizard ? styles.wizard : undefined}
        bodyClassName={isWizard ? styles.body : undefined}
        footerClassName={isWizard ? styles.footer : undefined}
        closeDisabled={submitting}
        dismissOnEscapeOrBackdrop={!isWizard}
        title={createdOrder ? <span ref={successHeadingRef} tabIndex={-1} role="status"
          className="inline-flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <svg className={styles.savedCheck} viewBox="0 0 52 52" fill="none" aria-hidden="true">
            <circle cx="26" cy="26" r="24" /><path d="m15 27 7 7 15-16" />
          </svg>
          سفارش دستی ثبت شد
        </span> : isEditMode ? "ویرایش رزرو" : "افزودن رزرو"}
      >
        {isWizard && !createdOrder && <NumberedSteps label="مراحل ایجاد رزرو" currentStep={wizardStep}
          labels={["اطلاعات اقامت", "انتخاب اتاق", "بررسی و ثبت"]} />}
        {isWizard && createdOrder ? <section aria-label="سفارش ثبت‌شده" className="grid gap-3" dir="rtl">
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted p-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">شماره سفارش</dt><dd><bdi>{createdOrder.sessionCode}</bdi></dd></div>
            <div><dt className="text-muted-foreground">تعداد رزروها</dt><dd>{toPersianDigits(createdOrder.reservations.length)}</dd></div>
            <div><dt className="text-muted-foreground">مبلغ کل سفارش</dt><dd className="font-bold">{formatCurrency(createdOrder.totalAmount, {
              currencyLabel: createdOrder.currencyLabel?.trim() || currencyLabel,
            })}</dd></div>
          </dl>
          <ul className="divide-y divide-border rounded-lg border border-border" aria-label="رزروهای ایجادشده">
            {createdOrder.reservations.map(item => <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
              <div className="grid min-w-0 flex-1 gap-2">
                <p className="break-words font-semibold">
                  {item.reservationNumber} — {item.roomName || item.roomTypeName}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                <span>{formatCurrency(item.finalAmount, { currencyLabel: createdOrder.currencyLabel?.trim() || currencyLabel })}</span>
                <KoochBadge variant={item.status ? statusVariant(item.status) : "muted"}>
                  {item.status ? statusLabels[item.status] ?? item.status : "وضعیت در پاسخ موجود نیست"}
                </KoochBadge>
                </div>
                <p className="text-xs leading-6 text-muted-foreground">{item.status === "Confirmed"
                  ? "این رزرو تأیید شده است."
                  : item.status === "Pending" && item.canPrepareManualPayment === true
                    ? "جزئیات رزرو را باز کنید، آماده‌سازی برای پرداخت را انجام دهید و پس از دریافت وجه، آن را ثبت کنید."
                    : "جزئیات رزرو را برای بررسی اقدامات در دسترس باز کنید."}</p>
                <Link className="inline-flex min-h-11 w-fit items-center rounded-sm text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`مشاهده جزئیات رزرو ${item.reservationNumber}`}
                  href={`/admin/reservations/${item.id}`} onClick={() => setDialogOpen(false)}>
                  مشاهده جزئیات رزرو
                </Link>
              </div>
              {canReviewCreated(item) &&
                <KoochButton type="button" variant="outline" size="sm" aria-label={`بررسی و تأیید رزرو ${item.reservationNumber}`}
                  onClick={() => { setDialogOpen(false); onReviewCreatedReservation?.(item.id); }}>بررسی و تأیید این رزرو</KoochButton>}
            </li>)}
          </ul>
          {createdOrder.reservations.some(canReviewCreated) && <p className="text-xs text-muted-foreground">تأیید از جزئیات همان رزرو انجام می‌شود؛ این اقدام مربوط به کل سفارش نیست.</p>}
        </section> : <form
          className={isWizard ? "mt-4 grid gap-3" : "grid gap-3"}
          id="manual-reservation-form"
          onSubmit={submitReservation}
        >
          {isWizard && <>
            <h3 className="text-base font-bold outline-none" ref={stepHeadingRef} tabIndex={-1}>
              {["اطلاعات اقامت و مهمانان", "اتاق‌های قابل رزرو", "بررسی و ثبت سفارش"][wizardStep - 1]}
            </h3>
            {submissionError && <KoochAlert title="ثبت سفارش انجام نشد" variant="destructive">{submissionError}</KoochAlert>}
            {wizardStep < 3 && manualOptions.length === 0 && excludedOptions.length > 0 && <KoochAlert title="گزینه‌های غیرقابل رزرو" variant="warning">
              <ul className="grid gap-2">
                {excludedOptions.map(option => <li key={option.roomTypeId}>
                  <strong>{option.name}: </strong>
                  {option.reason === "MissingNightlyPricing"
                    ? `قیمت معتبر برای شب‌های ${option.missingDates.map(toPersianDigits).join("، ")} ثبت نشده است.`
                    : option.reason === "NoEligibleNamedRooms"
                      ? "اتاق نام‌دار فعال و آزاد برای این نوع اتاق موجود نیست."
                      : option.reason === "GuestCapacityExceeded" ? "این نوع اتاق ظرفیت پذیرش یک بزرگسال را ندارد."
                      : "برای بازهٔ انتخاب‌شده موجودی قابل فروش ندارد."}
                </li>)}
              </ul>
            </KoochAlert>}
          </>}
          {showReview && !isEditMode && (!isWizard || (!isTerminalReadOnly && !willRecordReceived && statusSelectionOptions.length > 1)) && <KoochCard className="grid gap-3" padding="sm" variant="muted">
            {!isWizard && <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-muted-foreground">
                  وضعیت رزرو
                </p>
                <div className="mt-2">
                  <KoochBadge variant={statusVariant(willRecordReceived ? "Confirmed" : displayedStatus)}>
                    {statusLabels[willRecordReceived ? "Confirmed" : displayedStatus] ?? displayedStatus}
                  </KoochBadge>
                </div>
              </div>
              {!isEditMode && <p className="max-w-md text-xs font-semibold leading-6 text-muted-foreground">
                {willRecordReceived ? "پس از ثبت رسید دریافت کامل، تمام رزروهای این سفارش تأیید می‌شوند."
                  : "وضعیت پیش‌فرض از نوع رزرو اتاق تعیین می‌شود. فقط وضعیت‌های مجاز ثبت دستی قابل انتخاب هستند."}
              </p>}
            </div>}
            {!isTerminalReadOnly && !willRecordReceived && statusSelectionOptions.length > (isWizard ? 1 : 0) && (
              <div role="group" aria-label="انتخاب وضعیت رزرو" className="flex flex-wrap gap-2 border-t border-border pt-3">
                {statusSelectionOptions.map((status) => (
                  <KoochButton
                    aria-pressed={selectedStatus === status}
                    key={status}
                    onClick={() => setSelectedStatus(status)}
                    size="sm"
                    type="button"
                    variant={selectedStatus === status ? "primary" : "outline"}
                  >
                    {statusLabels[status] ?? status}
                  </KoochButton>
                ))}
              </div>
            )}
          </KoochCard>}

          {isEditMode && (
            <section aria-label="اطلاعات مهمان ثبت‌شده" className="grid gap-2">
              <h3 className="text-sm font-semibold text-foreground">مهمان ثبت‌شده</h3>
              <dl className="grid gap-2 text-sm sm:grid-cols-2 [&>div]:grid [&>div]:gap-1 sm:[&>div]:grid-cols-[auto_1fr] sm:[&>div]:gap-3">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">نام مهمان</dt>
                  <dd className="break-words text-foreground">
                    {reservation?.guestFullName || reservation?.guestName || "—"}
                  </dd>
                </div>
                {reservation?.guestMobile && (
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">موبایل</dt>
                    <dd className="break-words text-foreground">{reservation.guestMobile}</dd>
                  </div>
                )}
                {reservation?.guestEmail && (
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">ایمیل</dt>
                    <dd className="break-words text-foreground">{reservation.guestEmail}</dd>
                  </div>
                )}
                {reservation?.guestNationalCode && (
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">کد ملی</dt>
                    <dd className="break-words text-foreground">{reservation.guestNationalCode}</dd>
                  </div>
                )}
              </dl>

            </section>
          )}

          {isLockedEdit ? (
            <section aria-label="اطلاعات رزرو" className="grid gap-3">
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:gap-2 [&_dt]:text-muted-foreground [&_dd]:min-w-0 [&_dd]:break-words">
                <div><dt>وضعیت</dt><dd><KoochBadge variant={statusVariant(reservation?.status ?? "Pending")}>{statusLabels[reservation?.status ?? "Pending"]}</KoochBadge></dd></div>
                <div><dt>اقامتگاه</dt><dd>{reservation?.propertyName || "—"}</dd></div>
                <div><dt>اتاق</dt><dd>{reservation?.roomName || reservation?.roomTypeName || "—"}</dd></div>
                <div><dt>نوع مهمان</dt><dd>{reservation?.guestType === "Foreign" ? "خارجی" : reservation?.guestType === "Iranian" ? "ایرانی" : "نامشخص"}</dd></div>
                <div><dt>ورود</dt><dd>{reservation?.checkInDate ? displayDateParts(reservation.checkInDate, "jalali").date : "—"}</dd></div>
                <div><dt>خروج</dt><dd>{reservation?.checkOutDate ? displayDateParts(reservation.checkOutDate, "jalali").date : "—"}</dd></div>
                <div><dt>بزرگسالان</dt><dd>{reservation?.adults != null ? toPersianDigits(reservation.adults) : "نامشخص"}</dd></div>
                <div><dt>کودکان</dt><dd>{reservation?.children != null ? toPersianDigits(reservation.children) : "نامشخص"}</dd></div>
                <div><dt>مبلغ نهایی</dt><dd>{formatCurrency(confirmationTotal, { currencyLabel })}</dd></div>
              </dl>
              {isTerminalReadOnly && <KoochAlert title="رزرو نهایی‌شده" variant="warning">این رزرو فقط قابل مشاهده است.</KoochAlert>}
            </section>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {isWizard && showRooms && selectedRoomCount === 0 && <p role="status" className="text-sm text-muted-foreground md:col-span-2">
                  نوع و تعداد واحد یا اتاق‌های نام‌دار را انتخاب کنید؛ قوانین و قیمت پس از انتخاب نمایش داده می‌شوند.
                </p>}
                {showRooms && (!isWizard || selectedRoomCount > 0) && (rulesLoading ? (
                  <KoochCard className="md:col-span-2" padding="sm">
                    <p className="text-sm font-semibold text-muted-foreground">
                      در حال بارگذاری قوانین اتاق...
                    </p>
                  </KoochCard>
                ) : rulesError ? (
                  <KoochAlert
                    className="md:col-span-2"
                    title="خطا در قوانین اتاق"
                    variant="destructive"
                  >
                    {rulesError}
                  </KoochAlert>
                ) : isWizard ? null : childRuleSummary ? (
                  <div className="rounded-lg border border-border bg-muted p-4 text-sm text-foreground md:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold">قانون اعمال‌شده کودک</p>
                      <span className="rounded-md border border-border bg-background px-2 py-1 text-xs font-bold text-muted-foreground">
                        {childRuleSummary.source}
                      </span>
                    </div>
                    <div className="mt-3 grid gap-2 text-xs font-semibold leading-6 text-muted-foreground md:grid-cols-2">
                      <p>{childRuleSummary.freeChildText}</p>
                      <p>{childRuleSummary.childPricingText}</p>
                      <p>{childRuleSummary.adultText}</p>
                      <p>{childRuleSummary.roomText}</p>
                    </div>
                  </div>
                ) : (
                  <KoochCard className="md:col-span-2" padding="sm">
                    <p className="text-sm font-semibold text-muted-foreground">
                      برای نمایش قوانین رزرو، ابتدا اتاق را انتخاب کنید.
                    </p>
                  </KoochCard>
                ))}

                {context === "admin" && showStay && (
                  <KoochField className={isWizard ? "md:col-span-2" : undefined} label="اقامتگاه" required requiredMarkAtStart={isWizard}>
                    <KoochSearchableSelect
                      disabled={isLockedEdit}
                      emptyText="اقامتگاهی پیدا نشد."
                      onChange={(value) => {
                        if (value === draft.propertyId) return;
                        if (isWizard) {
                          invalidateWizardAvailability();
                          setDraft(current => ({ ...current, propertyId: value, roomTypeId: "", roomIds: [], typeQuantities: {} }));
                          return;
                        }
                        availabilityAbortRef.current?.abort();
                        rulesAbortRef.current?.abort();
                        pricePreviewAbortRef.current?.abort();
                        guestSearchAbortRef.current?.abort();
                        setRooms([]);
                        setGuests([]);
                        setEffectiveRules(null);
                        setRulesError("");
                        setPricePreview(null);
                        setPricePreviewLoading(false);
                        pricePreviewRequestId.current += 1;
                        setDraft((current) => ({
                          ...current,
                          propertyId: value,
                          guestId: "",
                          guestSearch: "",
                          checkInDate: "",
                          checkOutDate: "",
                          roomTypeId: "",
                          roomIds: [],
                          adults: initialDraft.adults,
                          children: initialDraft.children,
                          childAges: [],
                        }));
                      }}
                      options={propertyOptions}
                      placeholder="انتخاب اقامتگاه"
                      searchPlaceholder="جستجوی اقامتگاه..."
                      value={draft.propertyId}
                    />
                  </KoochField>
                )}

                {!isEditMode && showStay && (
                  <KoochField className="md:col-span-2" label="مهمان" required requiredMarkAtStart={isWizard}>
                    <div className={isWizard ? styles.guestRow : "grid gap-2 sm:grid-cols-[1fr_auto]"}>
                      <KoochSearchableSelect
                        disabled={isLockedEdit}
                        emptyText={
                          draft.guestSearch.trim().length < 2
                            ? "برای جستجوی مهمان حداقل دو حرف وارد کنید."
                            : "مهمانی پیدا نشد."
                        }
                        onChange={(value) => {
                          updateDraft("guestId", value);
                          const guest = guests.find(
                            (item) => item.id.toString() === value,
                          );
                          if (guest) updateDraft("guestSearch", guestName(guest));
                        }}
                        onSearchChange={(query) =>
                          updateDraft("guestSearch", query)
                        }
                        options={guestOptions}
                        placeholder="انتخاب مهمان"
                        searchPlaceholder="نام، موبایل یا ایمیل"
                        value={draft.guestId}
                      />
                      {context === "admin" && !isLockedEdit && (
                        <KoochButton
                          onClick={() => setGuestDialogOpen(true)}
                          type="button"
                          variant="outline"
                        >
                          افزودن مهمان
                        </KoochButton>
                      )}
                    </div>
                  </KoochField>
                )}

                {!isEditMode && stayDateField}

                {isWizard && showStay && <div className="md:col-span-2" aria-live="polite" aria-busy={loadingRooms}>
                  {loadingRooms ? <p role="status" className="text-sm text-muted-foreground">در حال دریافت اتاق‌های موجود…</p>
                    : availabilityError ? <KoochAlert title="خطا در دریافت اتاق‌ها" variant="destructive">
                      <p>{availabilityError}</p>
                      <KoochButton type="button" size="sm" variant="outline" disabled={!stayInputsValid}
                        onClick={() => void checkWizardAvailability()}>تلاش دوباره برای دریافت اتاق‌ها</KoochButton>
                    </KoochAlert>
                    : availabilityLoaded && manualOptions.length === 0 && excludedOptions.length === 0 ? <p role="status" className="text-sm text-muted-foreground">برای این اقامتگاه در بازهٔ انتخاب‌شده اتاق قابل رزرو نیست.</p> : null}
                </div>}

                {showRooms && <div className={isEditMode ? "grid gap-3" : "grid gap-3 md:col-span-2"} data-edit-room-field={isEditMode || undefined} aria-busy={loadingRooms}>
                  {isWizard && <>
                  <div className={styles.roomColumns}>
                    <section className={styles.availableRooms} aria-label="اتاق‌های موجود">
                    {manualOptions.some(option => option.inventoryMode === "TypeBasedInventory") && <KoochField label="نوع اتاق">
                      <KoochMultiSelect
                        id="manual-room-types"
                        inline
                        options={sortedTypeOptions.map(option => {
                          return { value: String(option.roomTypeId), label: option.name, searchText: option.name,
                            description: <span className="flex flex-wrap gap-x-3 gap-y-1">
                              <span>ظرفیت پایه: {option.baseCapacity != null ? `${toPersianDigits(option.baseCapacity)} نفر` : "نامشخص"}</span>
                              <span>نفر اضافه: {option.maxExtraGuests != null ? `${toPersianDigits(option.maxExtraGuests)} نفر` : "نامشخص"}</span>
                              <span>{toPersianDigits(option.availableCount)} واحد موجود</span>
                            </span>,
                            disabled: !selectedTypeOptions.some(selected => selected.roomTypeId === option.roomTypeId) &&
                              (option.availableCount <= 0 || selectedRoomCount >= requestedRoomCount || optionEligibility(option) === "Invalid"),
                          };
                        })}
                        value={selectedTypeOptions.map(option => String(option.roomTypeId))}
                        onChange={values => {
                          const selected = new Set(values.map(String));
                          for (const option of manualOptions.filter(option => option.inventoryMode === "TypeBasedInventory")) {
                            const id = String(option.roomTypeId);
                            const quantity = toNonNegativeInt(draft.typeQuantities[id] ?? "0");
                            if (!selected.has(id) && quantity > 0) updateTypeSelection(id, "0");
                            else if (selected.has(id) && quantity === 0 && option.availableCount > 0 && selectedRoomCount < requestedRoomCount)
                              updateTypeSelection(id, "1");
                          }
                        }}
                        showBulkActions={false}
                        placeholder="انتخاب نوع اتاق"
                        searchPlaceholder="جستجوی نوع اتاق..."
                        emptyText="نوع اتاقی با این جستجو پیدا نشد."
                        renderInlineOption={item => {
                      const option = manualOptions.find(option => String(option.roomTypeId) === String(item.value))!;
                      const quantity = toNonNegativeInt(draft.typeQuantities[option.roomTypeId] ?? "0");
                      return <div className={styles.roomOption} data-eligibility={optionEligibility(option)}>
                        <div className="grid min-w-0 flex-1 gap-1">
                          <div className="flex min-w-0 items-center gap-1"><p className="break-words text-sm font-semibold text-foreground">{option.name}</p>{eligibilityNotice(option)}</div>
                          <div className="grid gap-0.5 text-xs text-muted-foreground">{item.description}</div>
                        </div>
                        <div role="group" aria-label={`انتخاب ${option.name}`} className={styles.roomControls} dir="ltr">
                          <span>{quantity > 0 &&
                            <KoochButton type="button" size="icon" variant="outline" className={styles.roomControlButton} aria-label={quantity === 1 ? `حذف ${option.name}` : `کاهش تعداد ${option.name}`}
                              onClick={() => {
                                updateTypeSelection(String(option.roomTypeId), String(quantity - 1));
                                if (quantity === 1) window.requestAnimationFrame(() => document.getElementById("manual-room-types")?.focus());
                              }}>
                              {quantity === 1 ? <KoochIcon name="delete" className="!h-4 !w-4" /> : <span aria-hidden="true">−</span>}
                            </KoochButton>}</span>
                          <span className="text-center text-sm font-semibold tabular-nums">{quantity > 0 && <output aria-label={`تعداد در فهرست ${option.name}`} aria-live="polite" aria-atomic="true">{toPersianDigits(quantity)}</output>}</span>
                          <KoochButton type="button" size="icon" variant="outline" className={styles.roomControlButton} data-room-increase aria-label={`افزایش تعداد ${option.name}`}
                            disabled={!availabilityLoaded || loadingRooms || quantity >= option.availableCount || selectedRoomCount >= requestedRoomCount || optionEligibility(option) === "Invalid"}
                            onClick={() => updateTypeSelection(String(option.roomTypeId), String(quantity + 1))}>
                            <span aria-hidden="true">+</span>
                          </KoochButton>
                        </div>
                      </div>;
                        }}
                      />
                    </KoochField>}
                    {rooms.length > 0 && <KoochField label="اتاق" required requiredMarkAtStart={isWizard}>
                      <KoochMultiSelect inline id="manual-named-rooms"
                        disabled={!selectedPropertyId || loadingRooms || Boolean(availabilityError) || !availabilityLoaded}
                        options={sortedNamedOptions.map(({ option, type }) => ({ ...option,
                          disabled: !draft.roomIds.includes(String(option.value)) &&
                            (selectedRoomCount >= requestedRoomCount || optionEligibility(type) === "Invalid") }))}
                        renderInlineOption={(item, checked) => {
                          const type = sortedNamedOptions.find(({ option }) => String(option.value) === String(item.value))?.type;
                          return <div className={styles.roomOption} data-eligibility={optionEligibility(type)}>
                            <div className="grid min-w-0 flex-1 gap-1">
                              <div className="flex min-w-0 items-center gap-1"><span className="break-words text-sm font-semibold">{item.label}</span>{eligibilityNotice(type)}</div>
                              {item.description}
                            </div>
                            <div className={styles.roomControls} dir="ltr">
                            <span>{checked && <KoochButton type="button" size="icon" variant="outline" className={styles.roomControlButton}
                              aria-label={String(item.label)} aria-pressed={true} onClick={() => updateSelectedRooms(draft.roomIds.filter(id => id !== String(item.value)))}>
                              <KoochIcon name="delete" className="!h-4 !w-4" />
                            </KoochButton>}</span>
                            <span className="text-center text-sm font-semibold tabular-nums">{checked && toPersianDigits(1)}</span>
                            {!checked ? <KoochButton type="button" size="icon" variant="outline" className={styles.roomControlButton}
                              aria-label={String(item.label)} aria-pressed={checked} disabled={item.disabled}
                              onClick={() => updateSelectedRooms(checked ? draft.roomIds.filter(id => id !== String(item.value))
                                : [...draft.roomIds, String(item.value)])}>
                              <span aria-hidden="true">+</span>
                            </KoochButton> : <span />}
                            </div>
                          </div>;
                        }}
                        value={draft.roomIds} onChange={value => updateSelectedRooms(value.map(String))}
                        placeholder="انتخاب اتاق‌ها" searchPlaceholder="جستجوی اتاق..." emptyText="اتاقی با این جستجو پیدا نشد." />
                    </KoochField>}
                    </section>
                    <section className={styles.selectedRooms} aria-label="اتاق‌های انتخاب‌شده">
                      <h3 className="text-sm font-bold">اتاق‌های انتخاب‌شده</h3>
                      {selectedRoomCount === 0 && <p className="text-sm text-muted-foreground">هنوز اتاقی انتخاب نشده است.</p>}
                      {selectedTypeOptions.map(option => <div key={option.roomTypeId} className="grid gap-1">
                        <div className={styles.selectedRoom}>
                        <span className="min-w-0 break-words text-sm">{option.name} × <output aria-label={`تعداد ${option.name}`} aria-live="polite">{toPersianDigits(draft.typeQuantities[option.roomTypeId])}</output></span>
                        <KoochButton type="button" size="icon" variant="ghost" aria-label={`حذف انتخاب ${option.name}`}
                          onClick={() => { updateTypeSelection(String(option.roomTypeId), "0"); document.getElementById("manual-room-types")?.focus(); }}>
                          <KoochIcon name="delete" className="!h-4 !w-4" />
                        </KoochButton>
                        </div>
                        {roomPolicyDetails(option.roomTypeId)}
                        {roomOccupancy(reviewUnits.flatMap((unit, index) => unit.roomId === null && unit.roomTypeId === option.roomTypeId ? [index] : []))}
                      </div>)}
                      {draft.roomIds.map(id => <div key={id} className="grid gap-1">
                        <div className={styles.selectedRoom}>
                        <span className="min-w-0 break-words text-sm">{rooms.find(room => String(room.roomId) === id)?.roomName}</span>
                        <KoochButton type="button" size="icon" variant="ghost" aria-label={`حذف انتخاب ${rooms.find(room => String(room.roomId) === id)?.roomName}`}
                          onClick={() => { updateSelectedRooms(draft.roomIds.filter(roomId => roomId !== id)); document.getElementById("manual-named-rooms")?.focus(); }}>
                          <KoochIcon name="delete" className="!h-4 !w-4" />
                        </KoochButton>
                        </div>
                        {roomPolicyDetails(rooms.find(room => String(room.roomId) === id)?.roomTypeId)}
                        {roomOccupancy(reviewUnits.flatMap((unit, index) => unit.roomId === Number(id) ? [index] : []))}
                      </div>)}
                    </section>
                  </div>
                  {eligibilityRefreshing && <p role="status" className="text-xs text-muted-foreground">در حال ارزیابی گزینه‌های اتاق…</p>}
                  {eligibilityError && <div role="alert" className="flex items-center gap-2 text-sm text-destructive">{eligibilityError}
                    <KoochButton type="button" variant="ghost" onClick={() => void checkWizardAvailability(true)}>تلاش دوباره برای ارزیابی</KoochButton></div>}
                  {occupancyEvaluation?.status === "Invalid" && <p role="alert" className="text-sm text-destructive">ترکیب انتخاب‌شده با ظرفیت مهمانان سازگار نیست.</p>}
                  {priceSummary}
                  </>}
                  {!isEditMode && !isWizard && <>
                    {!selectedPropertyId || !hasValidDateRange ? <p role="status" className="text-sm text-muted-foreground">ابتدا اقامتگاه و بازهٔ معتبر اقامت را انتخاب کنید.</p>
                      : loadingRooms ? <p role="status" className="text-sm text-muted-foreground">در حال دریافت اتاق‌های موجود…</p>
                      : availabilityError ? <KoochAlert title="خطا در دریافت اتاق‌ها" variant="destructive">
                        <p>{availabilityError}</p>
                        <KoochButton type="button" size="sm" variant="outline" onClick={() => setAvailabilityReloadKey(value => value + 1)}>تلاش دوباره برای دریافت اتاق‌ها</KoochButton>
                      </KoochAlert>
                      : availabilityLoaded && rooms.length === 0 ? <p role="status" className="text-sm text-muted-foreground">برای این اقامتگاه و بازهٔ اقامت، اتاق قابل رزرو موجود نیست. تاریخ‌ها را تغییر دهید.</p> : null}
                  </>}
                  {!isWizard && <KoochField label="اتاق" required>
                  {!isEditMode ? (
                    <KoochMultiSelect
                      disabled={!selectedPropertyId || loadingRooms || nightsCount <= 0 || Boolean(availabilityError) || !availabilityLoaded || rooms.length === 0}
                      options={roomOptions.filter(option => !draft.roomIds.length ||
                        rooms.find(room => room.roomId.toString() === String(option.value))?.roomTypeId.toString() === draft.roomTypeId)}
                      value={draft.roomIds}
                      onChange={value => updateSelectedRooms(value.map(String))}
                      placeholder="انتخاب اتاق‌ها"
                      searchPlaceholder="جستجوی اتاق..."
                      emptyText="اتاقی با این جستجو پیدا نشد."
                    />
                  ) : (
                  <KoochSearchableSelect
                    disabled={
                      isLockedEdit ||
                      !selectedPropertyId ||
                      loadingRooms ||
                      nightsCount <= 0
                    }
                    emptyText="برای بازه انتخاب‌شده اتاقی موجود نیست."
                    onChange={(value) =>
                      updateSelectedRooms(value ? [value] : [])
                    }
                    options={roomOptions}
                    placeholder={
                      currentRoomLabel || (loadingRooms && hasValidDateRange
                        ? "در حال بارگذاری..."
                        : nightsCount <= 0
                          ? "ابتدا بازه اقامت را انتخاب کنید"
                          : "انتخاب اتاق‌ها")
                    }
                    searchPlaceholder="جستجوی اتاق..."
                    value={draft.roomIds[0] ?? ""}
                  />
                  )}
                  </KoochField>}
                  {!isEditMode && !isWizard && draft.roomIds.length > 0 && <p className="text-xs text-muted-foreground">انتخاب چند اتاق از همین نوع اتاق ممکن است؛ برای تغییر نوع، انتخاب‌ها را پاک کنید.</p>}
                </div>}

                {isEditMode && stayDateField}
                {isWizard && showStay && <div className={`${styles.guestFields} md:col-span-2`}>
                  <KoochField error={adultRoomError}>
                    <GuestSelector id="manual-guest-counts" label="مهمانان و اتاق‌ها" floating requireChildAges defaultChildAge=""
                      maxRooms={100} maxAdults={100} maxChildren={100}
                      controlClassName="h-[52px] w-full px-3 text-right text-xs"
                      value={{ rooms: requestedRoomCount, adults: toPositiveInt(draft.adults, 1),
                        children: toNonNegativeInt(draft.children), childAges: draft.childAges }}
                      onChange={updateWizardGuests} />
                  </KoochField>
                    <KoochField label="نوع مهمان"><KoochSelect className="h-[52px]" value={draft.guestType} onChange={event => {
                      invalidateWizardAvailability(); updateDraft("guestType", event.target.value as PricingGuestType);
                    }}><option value="Iranian">ایرانی</option><option value="Foreign">خارجی</option></KoochSelect></KoochField>
                  {Number(draft.children) > 0 && <p className={`${styles.guestHint} text-xs text-muted-foreground`}>سن واقعی هر کودک لازم است؛ ظرفیت و هزینه در انتخاب اتاق بررسی می‌شود.</p>}
                </div>}
                {showStay && !isWizard && <div data-edit-guest-row={isEditMode || undefined} className={isEditMode ? "grid gap-4 md:col-span-2 md:grid-cols-3" : "contents"}>
                {isEditMode && guestTypeField}
                {showStay && !isWizard && <KoochField
                  helperText={
                    isWizard ? "تعداد بزرگسالان را وارد کنید؛ ظرفیت و ترکیب مهمانان در مرحلهٔ انتخاب اتاق بررسی می‌شود." : effectiveRules?.extraGuestAllowed
                      ? `ظرفیت پایه: ${new Intl.NumberFormat("fa-IR").format(selectedRoomBaseAdults)}؛ حداکثر با نفر اضافه: ${new Intl.NumberFormat("fa-IR").format(selectedRoomMaxAdults)}`
                      : effectiveRules
                        ? "این اتاق نفر اضافه نمی‌پذیرد."
                        : "ابتدا اتاق را انتخاب کنید."
                  }
                  label="بزرگسالان"
                >
                  <KoochInput
                    disabled={!isWizard && (
                      isLockedEdit ||
                      rulesLoading ||
                      Boolean(rulesError) ||
                      !effectiveRules
                    )}
                    max={isWizard ? 100 : maximumSelectableAdults}
                    min={1}
                    onChange={(event) => {
                      if (isWizard) { updateDraft("adults", event.target.value); return; }
                      const nextAdults = Math.max(
                        1,
                        Math.min(
                          toPositiveInt(event.target.value, 1),
                          maximumSelectableAdults,
                        ),
                      );
                      updateDraft("adults", nextAdults.toString());
                    }}
                    type="number"
                    value={draft.adults}
                  />
                </KoochField>}

                {showStay && !isWizard && <KoochField
                  helperText={
                    isWizard ? "سن واقعی هر کودک از صفر تا ۱۷ سال لازم است؛ هزینه بر اساس قوانین اتاق محاسبه می‌شود." : effectiveRules
                      ? `حداکثر ${formatAge(maxDeclaredChildren)} کودک؛ کودک رایگان و نیم‌بها از ظرفیت بزرگسال کم نمی‌کند.`
                      : "پس از بارگذاری قوانین اتاق، شرایط کودک نمایش داده می‌شود."
                  }
                  label="کودکان"
                >
                  <div className="grid gap-3">
                    <KoochInput
                      aria-label={isWizard ? "تعداد کودکان" : undefined}
                      max={isWizard ? 100 : maxDeclaredChildren}
                      min={0}
                      disabled={!isWizard && (
                        isLockedEdit ||
                        rulesLoading ||
                        !effectiveRules ||
                        Boolean(rulesError)
                      )}
                      onChange={(event) => updateChildren(event.target.value)}
                      type="number"
                      value={draft.children}
                    />
                    {toNonNegativeInt(draft.children) > 0 && (
                      <div className="grid gap-2 rounded-lg border border-border bg-muted p-3">
                        <p className="text-xs font-bold text-muted-foreground">
                          سن کودکان
                        </p>
                        <div className="grid gap-3">
                          {normalizeChildAges(
                            draft.childAges,
                            toNonNegativeInt(draft.children),
                          ).map((age, index) => (
                            <div className="grid gap-2" key={index}>
                              <p className="text-xs font-semibold text-foreground">
                                {`کودک ${new Intl.NumberFormat("fa-IR").format(index + 1)}`}
                              </p>
                              {isWizard ? <KoochField label={`سن کودک ${index + 1}`} required requiredMarkAtStart>
                                <KoochInput type="number" min={0} max={17} value={age}
                                  onChange={event => updateChildAge(index, event.target.value)} />
                              </KoochField> : <div
                                aria-label={`رده سنی کودک ${index + 1}`}
                                className="flex flex-wrap gap-2"
                                role="group"
                              >
                                {availableChildAgeToggles.map((option) => {
                                  const currentAgeIsAdultEquivalent =
                                    effectiveRules
                                      ? isAdultEquivalentChildAge(
                                          age,
                                          effectiveRules,
                                        )
                                      : false;
                                  const selected = isChildAgeToggleSelected(
                                    age,
                                    option,
                                  );

                                  return (
                                    <KoochButton
                                      aria-pressed={selected}
                                      className="grow"
                                      disabled={
                                        isLockedEdit ||
                                        rulesLoading ||
                                        !effectiveRules ||
                                        Boolean(rulesError) ||
                                        (option.adultEquivalent &&
                                          !currentAgeIsAdultEquivalent &&
                                          remainingAdultEquivalentChildCapacity ===
                                            0)
                                      }
                                      key={option.value}
                                      onClick={() =>
                                        updateChildAge(
                                          index,
                                          option.value.toString(),
                                        )
                                      }
                                      size="sm"
                                      type="button"
                                      variant={selected ? "primary" : "outline"}
                                    >
                                      {option.label}
                                    </KoochButton>
                                  );
                                })}
                              </div>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </KoochField>}

                {!isEditMode && guestTypeField}
                </div>}
              </div>

              {showRooms && hasOnRequest && (
                <KoochAlert title="نیازمند تایید" variant="warning">
                  این رزرو نیازمند تایید است و فعلاً پرداخت یا کاهش موجودی انجام
                  نمی‌شود.
                </KoochAlert>
              )}

              {showRooms && pricePreviewError && (
                <KoochAlert
                  title={occupancyEnabled ? "ارزیابی تخصیص و قیمت انجام نشد" : "ظرفیت مهمانان نامعتبر است"}
                  variant="destructive"
                >
                  {pricePreviewError}
                </KoochAlert>
              )}

              {!isWizard && priceSummary}
              {isWizard && wizardStep === 2 && pricePreview && !pricePreviewLoading && roomPrices.length !== selectedRoomCount &&
                <KoochAlert title="تفکیک قیمت آماده نیست" variant="warning">نسخهٔ فعلی سرور تفکیک قیمت اتاق‌ها را برنمی‌گرداند. پس از به‌روزرسانی سرور دوباره تلاش کنید.</KoochAlert>}
            </>
          )}

          {isWizard && wizardStep === 3 && <section aria-label="خلاصه سفارش دستی" className="grid gap-3">
            {occupancyEnabled && pricePreviewLoading && <p role="status" className="text-sm text-muted-foreground">در حال بازبینی تخصیص و قیمت…</p>}
            {occupancyEnabled && pricePreviewError && <KoochAlert title="ارزیابی تخصیص و قیمت انجام نشد" variant="destructive">{pricePreviewError}</KoochAlert>}
            <section aria-label="مهمان و اقامت" className="grid gap-2 rounded-lg border border-border p-3">
            <h3 className="text-sm font-semibold">مهمان و اقامت</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">اقامتگاه</dt><dd className="break-words font-semibold">{properties.find(property => property.id === selectedPropertyId)?.name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">مهمان</dt><dd className="break-words">{selectedGuest ? guestName(selectedGuest) : draft.guestSearch}</dd></div>
              <div><dt className="text-xs text-muted-foreground">مهمانان</dt><dd>{toPersianDigits(draft.adults)} بزرگسال، {toPersianDigits(draft.children)} کودک</dd></div>
              <div><dt className="text-xs text-muted-foreground">ورود</dt><dd><time dateTime={draft.checkInDate}>{displayDateParts(draft.checkInDate, "jalali").date}</time></dd></div>
              <div><dt className="text-xs text-muted-foreground">خروج</dt><dd><time dateTime={draft.checkOutDate}>{displayDateParts(draft.checkOutDate, "jalali").date}</time></dd></div>
              <div><dt className="text-xs text-muted-foreground">اتاق‌ها</dt><dd>{toPersianDigits(selectedRoomCount)} واحد</dd></div>
            </dl>
            </section>
            <section aria-label="قیمت و تخصیص اتاق‌ها" className="grid gap-2 rounded-lg border border-border p-3">
            <h3 className="text-sm font-semibold">قیمت و تخصیص اتاق‌ها</h3>
            {exceptionalPricingDetails}
            <ul aria-label="قیمت اتاق‌های انتخاب‌شده" className="divide-y divide-border">
              {reviewRoomGroups.map(group => {
                const units = occupancyEvaluation?.units.filter(unit => unit.roomTypeId === group.id) ?? [];
                const exceptional = units.some(unit => unit.status === "Exceptional");
                const amountReady = group.indexes.every(index => finalRoomAmounts[index] != null);
                return <li key={group.id} className="grid min-w-0 gap-1 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{group.name} × {toPersianDigits(group.indexes.length)}</h3>
                      {group.indexes.some(index => negotiatedValues[index]?.amount) && <KoochBadge variant="muted">نرخ توافقی</KoochBadge>}
                    </div>
                    <div className="flex items-center gap-1">
                      <strong>{amountReady ? formatCurrency(group.indexes.reduce((sum, index) => sum + finalRoomAmounts[index], 0), { currencyLabel }) : "قیمت آماده نیست"}</strong>
                      {negotiatedEnabled && amountReady && <KoochButton type="button" size="icon" variant="ghost" disabled={submitting}
                        aria-label={`ویرایش قیمت ${group.name}`} title={group.indexes.some(index => negotiatedEditorUnits.includes(index)) ? "بستن ویرایش قیمت" : "ویرایش قیمت"}
                        aria-pressed={group.indexes.some(index => negotiatedEditorUnits.includes(index))}
                        className={group.indexes.some(index => negotiatedEditorUnits.includes(index)) ? "border border-primary bg-primary/10" : undefined}
                        aria-expanded={group.indexes.some(index => negotiatedEditorUnits.includes(index))} aria-controls={`manual-price-group-${group.id}`}
                        onClick={() => {
                          const open = !group.indexes.some(index => negotiatedEditorUnits.includes(index));
                          setNegotiatedEditors({ key: negotiatedContext, units: open
                            ? [...new Set([...negotiatedEditorUnits, ...group.indexes])]
                            : negotiatedEditorUnits.filter(index => !group.indexes.includes(index)) });
                        }}>
                        <KoochIcon name="edit" className="!h-4 !w-4" style={{ backgroundColor: "var(--primary)" }} />
                      </KoochButton>}
                    </div>
                  </div>
                  <p className={`flex items-center gap-1 text-xs ${exceptional ? "text-warning" : "text-muted-foreground"}`}>
                    {exceptional && <KoochIcon name="warning" className="!h-4 !w-4" style={{ backgroundColor: "var(--theme-warning)" }} />}
                    {exceptional ? "دارای تخصیص استثنایی؛ نیازمند تأیید مشترک سفارش" : "تخصیص عادی مهمانان"}
                  </p>
                  <details className={disclosureStyles.animated}>
                    <summary className="min-h-11 cursor-pointer rounded py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9">
                      جزئیات واحدهای {group.name}
                    </summary>
                    <div className="grid gap-2 pt-1">
                    {group.indexes.map(index => {
                      const allocation = occupancyEvaluation?.allocations?.find(unit => unit.selectedRoomIndex === index);
                      const evaluation = occupancyEvaluation?.units.find(unit => unit.selectedRoomIndex === index);
                      const name = selectedRoomNames[index];
                      return <div key={index} role="group" aria-label={`واحد ${toPersianDigits(index + 1)}`}
                        className={`grid min-w-0 gap-2 rounded-lg border p-2 ${evaluation?.status === "Exceptional" ? "border-warning" : "border-border"}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>{reviewUnits[index].roomId != null ? name : `واحد ${toPersianDigits(index + 1)}`}</span>
                        </div>
                        {allocation && <p className="text-xs text-muted-foreground">واحد {toPersianDigits(index + 1)}: {toPersianDigits(allocation.adults)} بزرگسال، {toPersianDigits(allocation.childAges.length)} کودک{allocation.childAges.length ? ` (سن: ${allocation.childAges.map(toPersianDigits).join("، ")})` : ""}</p>}
                        {evaluation && <p className="text-xs text-muted-foreground">
                          حدود عادی: {toPersianDigits(evaluation.maxAdults)} بزرگسال پایه، {toPersianDigits(evaluation.allowExtraGuest ? evaluation.maxExtraGuests : 0)} نفر اضافه؛ {toPersianDigits(evaluation.maxChildren)} کودک.
                          {" "}کودک رایگان: {toPersianDigits(evaluation.freeChildren)}؛ با نرخ کودک: {toPersianDigits(evaluation.childRateChildren)}؛ معادل بزرگسال: {toPersianDigits(evaluation.adultEquivalentChildren)}
                        </p>}
                      </div>;
                    })}
                    </div>
                  </details>
                  {negotiatedEnabled && <details className={disclosureStyles.animated}
                    open={group.indexes.some(index => negotiatedEditorUnits.includes(index))}>
                    <summary hidden>ویرایش قیمت {group.name}</summary>
                    <div id={`manual-price-group-${group.id}`} aria-hidden={!group.indexes.some(index => negotiatedEditorUnits.includes(index))}
                      inert={!group.indexes.some(index => negotiatedEditorUnits.includes(index))} className="grid gap-3 border-t border-border pt-2">
                      {group.indexes.map(index => {
                        if (!roomPrices[index]) return null;
                        const unitLabel = `${selectedRoomNames[index]} · واحد ${toPersianDigits(index + 1)}`;
                        const adjustment = negotiatedValues[index];
                        const adjusted = Boolean(adjustment?.amount);
                        return <div key={index} role="group" aria-label={`قیمت واحد ${toPersianDigits(index + 1)}`} className="grid gap-2 sm:grid-cols-2">
                          {group.indexes.length > 1 && <p className="text-xs font-semibold sm:col-span-2">واحد {toPersianDigits(index + 1)}</p>}
                          <dl className="grid content-start gap-1 text-xs"><dt className="text-muted-foreground">قیمت محاسبه‌شده</dt>
                            <dd className="font-semibold tabular-nums">{formatCurrency(roomPrices[index].finalAmount, { currencyLabel })}</dd></dl>
                          <div className="grid content-start gap-1">
                          <KoochField label="مبلغ توافقی"
                            error={adjustment?.amount && !validNegotiatedAmount(adjustment.amount) ? "مبلغ باید مثبت و حداکثر دارای دو رقم اعشار باشد." : undefined}>
                            <KoochAmountInput currencyLabel={currencyLabel} disabled={submitting}
                              value={adjustment?.amount ?? String(roomPrices[index].finalAmount)}
                              onValueChange={amount => updateNegotiated(index, { amount })} />
                          </KoochField>
                            <KoochButton type="button" size="sm" variant="ghost" disabled={submitting || !adjusted}
                              aria-label={`بازگردانی قیمت ${unitLabel}`} onClick={() => {
                                const values = { ...negotiatedValues };
                                delete values[index];
                                setNegotiatedDraft({ key: negotiatedContext, values });
                              }}>
                              <KoochIcon name="reset" className="!h-4 !w-4" />بازگردانی قیمت
                            </KoochButton>
                          </div>
                          {adjusted && <>
                            <KoochField label="دلیل نرخ توافقی" required requiredMarkAtStart>
                              <KoochTextarea rows={2} maxLength={100} disabled={submitting} value={adjustment.reason}
                                onChange={event => updateNegotiated(index, { reason: event.target.value })} />
                            </KoochField>
                            {adjustment.confirmed ? <p role="status">نرخ توافقی تأیید شد.</p>
                              : <KoochConfirmDialog title="تأیید نرخ توافقی" confirmText="تأیید مبلغ توافقی" cancelText="بازگشت" variant="warning"
                                description={`مبلغ نهایی ${unitLabel}: ${formatCurrency(finalRoomAmounts[index], { currencyLabel })}. این مبلغ مبنای دریافت وجه خواهد بود.`}
                                onConfirm={() => updateNegotiated(index, { confirmed: true })}
                                trigger={<KoochButton type="button" size="sm" variant="outline"
                                  disabled={!validNegotiatedAmount(adjustment.amount) || !adjustment.reason.trim()}
                                  aria-label={`تأیید نرخ توافقی ${unitLabel}`}>تأیید نرخ توافقی</KoochButton>} />}
                          </>}
                        </div>;
                      })}
                    </div>
                  </details>}
                </li>;
              })}
            </ul>
            </section>
            {exceptionalUnits.length > 0 && <fieldset className="grid gap-2 rounded-lg border border-warning p-3" disabled={submitting}>
              <legend className="px-1 text-sm font-semibold text-warning">تأیید استثنای ظرفیت سفارش</legend>
              <p className="text-xs text-muted-foreground">این دلیل و تأییدها فقط برای واحدهای دارای تخصیص استثنایی ثبت می‌شوند.</p>
              <KoochField label="دلیل استثنای ظرفیت سفارش" required requiredMarkAtStart>
                <KoochTextarea rows={2} className="!min-h-16" maxLength={100} value={sharedOccupancyConsent.reason}
                  onChange={event => updateOccupancyConsent({ reason: event.target.value })} />
              </KoochField>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sharedOccupancyConsent.coordinated}
                onChange={event => updateOccupancyConsent({ coordinated: event.target.checked })} /><span><span aria-hidden="true" className="me-1 text-destructive">*</span>هماهنگی مالک و مهمان برای تخصیص استثنایی سفارش انجام شده است.</span></label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sharedOccupancyConsent.safe}
                onChange={event => updateOccupancyConsent({ safe: event.target.checked })} /><span><span aria-hidden="true" className="me-1 text-destructive">*</span>قانونی و ایمن بودن اقامت در واحدهای استثنایی را تأیید می‌کنم.</span></label>
            </fieldset>}
            <section aria-label="تنظیمات رزرو" className="grid gap-2 rounded-lg border border-border p-3">
            <h3 className="text-sm font-semibold">تنظیمات رزرو</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid content-start gap-1">
                <KoochField label="شرایط لغو" error={policiesError || undefined}>
                  <KoochSelect value={cancellationPolicyId} disabled={policiesLoading || submitting}
                    onChange={event => setCancellationPolicyId(event.target.value)}>
                    <option value="">بدون شرایط لغو اختصاصی</option>
                    {cancellationPolicies.map(option => <option key={option.id} value={option.id}>{option.policy.name}</option>)}
                  </KoochSelect>
                </KoochField>
                {policiesLoading ? <p role="status" className="text-xs text-muted-foreground">در حال دریافت شرایط لغو...</p>
                  : policiesError ? <KoochButton type="button" size="sm" variant="outline" className="justify-self-start"
                    onClick={() => setPoliciesReload(version => version + 1)}>تلاش دوباره</KoochButton>
                  : cancellationPolicyId && !selectedCancellationPolicy ? <p role="alert" className="text-xs text-destructive">شرایط انتخاب‌شده دیگر در دسترس نیست؛ انتخاب را بررسی کنید.</p>
                  : <details className={disclosureStyles.animated}><summary className="min-h-11 cursor-pointer rounded py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9">مشاهدهٔ شرایط لغو</summary>
                    <ReservationCancellationTerms policy={selectedCancellationPolicy?.policy} captured />
                  </details>}
              </div>
              <KoochField label="یادداشت داخلی"><KoochTextarea rows={2} value={draft.notes} disabled={submitting}
                onChange={event => updateDraft("notes", event.target.value)} /></KoochField>
            </div>
            </section>
            <fieldset className="grid gap-2 border-t border-border pt-3" disabled={submitting} aria-labelledby="manual-mode-label">
              <div className="flex items-center gap-2 text-sm font-semibold"><span id="manual-mode-label">نحوه ثبت رزرو</span>
                <KoochInfoHint ariaLabel="توضیح نحوه ثبت رزرو" floating content={<div className="grid gap-2">
                  <p>ثبت بدون دریافت وجه فقط سفارش و رزروهای آن را ایجاد می‌کند؛ رسید یا پرداختی ثبت نمی‌شود و رزروها تأیید نشده‌اند. آماده‌سازی برای پرداخت، اقدام جداگانه‌ای است. رزروهای درخواستی در انتظار تأیید می‌مانند.</p>
                  <p>ثبت دریافت کامل: وجه کاملِ از قبل دریافت‌شده با یک رسید ثبت و بین رزروها تخصیص داده می‌شود؛ همهٔ رزروهای سفارش تأیید می‌شوند. از مهمان وجهی برداشت نمی‌شود. تاریخ رسید، امروز به وقت ایران است.</p>
                  <p>برای هر اتاق یک رزرو جدا ایجاد می‌شود. ظرفیت و قیمت هنگام ثبت دوباره در سرور بررسی می‌شوند.</p>
                </div>} />
              </div>
              <p className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-2 font-bold"><span>مبلغ کل سفارش</span><span className="text-lg tabular-nums">{confirmationTotal !== null ? formatCurrency(confirmationTotal, { currencyLabel }) : "قیمت آماده نیست"}</span></p>
              <div className="flex flex-wrap gap-x-4">
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="manual-create-payment"
                checked={!willRecordReceived} onChange={() => setRecordReceived(false)} />ثبت رزرو بدون دریافت وجه</label>
              {canReceiveFull && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="manual-create-payment"
                checked={willRecordReceived} onChange={() => setRecordReceived(true)} />ثبت دریافت کامل و تأیید رزرو</label>}
              </div>
              {willRecordReceived && <>
                <div className="grid gap-2 sm:grid-cols-2"><ManualReceiptFields method={receiptMethod} reference={receiptReference}
                  onMethodChange={setReceiptMethod} onReferenceChange={setReceiptReference} disabled={submitting} /></div>
              </>}
            </fieldset>
          </section>}
          {showReview && !isWizard && <KoochField label="یادداشت داخلی">
            <KoochTextarea
              disabled={isTerminalReadOnly}
              onChange={(event) => updateDraft("notes", event.target.value)}
              rows={isWizard ? 2 : 3}
              value={draft.notes}
            />
          </KoochField>}
        </form>}
      </KoochDialog>

      <KoochConfirmDialog
        cancelText="ویرایش"
        confirmText={isEditMode ? "تایید و ذخیره" : "تایید و ایجاد رزرو"}
        loading={submitting}
        onConfirm={createReservation}
        onOpenChange={setConfirmCreateOpen}
        open={confirmCreateOpen}
        title={isEditMode ? "تایید ویرایش رزرو" : "تایید ایجاد رزرو"}
        description="اطلاعات زیر را بررسی کنید. با تایید، رزرو ذخیره می‌شود."
        variant="question"
      >
        <div className="grid gap-4 text-right" dir="rtl">
          {isEditMode && editChangeSummary.length > 0 && (
            <section className="grid gap-2 border-b border-border pb-4">
              <h3 className="text-sm font-bold text-foreground">تغییرات</h3>
              {editChangeSummary.map((change) => (
                <div
                  className="grid gap-1 rounded-md bg-muted px-3 py-2 text-xs"
                  key={change.label}
                >
                  <span className="font-bold text-foreground">
                    {change.label}
                  </span>
                  <span className="text-muted-foreground">
                    قبل: {change.before}
                  </span>
                  <span className="text-foreground">بعد: {change.after}</span>
                </div>
              ))}
            </section>
          )}

          <section className="grid gap-2 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">مهمان</span>
              <span className="font-bold text-foreground">
                {selectedGuest
                  ? guestName(selectedGuest)
                  : draft.guestSearch || "-"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">اتاق</span>
              <span className="font-bold text-foreground">
                {confirmationRoomNames.length > 0
                  ? toPersianDigits(confirmationRoomNames.join("، "))
                  : "-"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">ورود</span>
              <span className="font-bold text-foreground">
                {toPersianDigits(draft.checkInDate || "-")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">خروج</span>
              <span className="font-bold text-foreground">
                {toPersianDigits(draft.checkOutDate || "-")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">وضعیت پس از ذخیره</span>
              <KoochBadge variant={statusVariant(selectedStatus)}>
                {statusLabels[selectedStatus] ?? selectedStatus}
              </KoochBadge>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
              <span className="text-muted-foreground">مبلغ کل</span>
              <span className="font-bold text-foreground">
                {formatCurrency(confirmationTotal, { currencyLabel })}
              </span>
            </div>
          </section>
        </div>
      </KoochConfirmDialog>

      <KoochDialog
        footer={
          <>
            <KoochButton
              disabled={savingGuest}
              onClick={() => setGuestDialogOpen(false)}
              type="button"
              variant="outline"
            >
              انصراف
            </KoochButton>
            <KoochButton loading={savingGuest} onClick={addGuest} type="button">
              ذخیره مهمان
            </KoochButton>
          </>
        }
        onOpenChange={setGuestDialogOpen}
        open={guestDialogOpen && !isEditMode}
        title="افزودن مهمان"
        size="md"
      >
        <div className="grid gap-4" dir="rtl">
          <div className="grid gap-4 md:grid-cols-2">
            <KoochField label="نام">
              <KoochInput
                onChange={(event) =>
                  updateGuestDraft("firstName", event.target.value)
                }
                value={guestDraft.firstName}
              />
            </KoochField>
            <KoochField label="نام خانوادگی">
              <KoochInput
                onChange={(event) =>
                  updateGuestDraft("lastName", event.target.value)
                }
                value={guestDraft.lastName}
              />
            </KoochField>
            <KoochField label="موبایل">
              <KoochInput
                inputMode="tel"
                onChange={(event) =>
                  updateGuestDraft("mobile", event.target.value)
                }
                value={guestDraft.mobile}
              />
            </KoochField>
            <KoochField label="ایمیل">
              <KoochInput
                dir="ltr"
                onChange={(event) =>
                  updateGuestDraft("email", event.target.value)
                }
                type="email"
                value={guestDraft.email}
              />
            </KoochField>
            <KoochField label="کد ملی">
              <KoochInput
                onChange={(event) =>
                  updateGuestDraft("nationalCode", event.target.value)
                }
                value={guestDraft.nationalCode}
              />
            </KoochField>
            <KoochField label="شماره پاسپورت">
              <KoochInput
                dir="ltr"
                onChange={(event) =>
                  updateGuestDraft("passportNumber", event.target.value)
                }
                value={guestDraft.passportNumber}
              />
            </KoochField>
            <KoochField label="ملیت">
              <KoochInput
                onChange={(event) =>
                  updateGuestDraft("nationality", event.target.value)
                }
                value={guestDraft.nationality}
              />
            </KoochField>
          </div>
        </div>
      </KoochDialog>
    </>
  );
}
