"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochBadge } from "@/components/KoochBadge";
import { KoochButton } from "@/components/KoochButton";
import { KoochCard } from "@/components/KoochCard";
import { KoochDialog } from "@/components/KoochDialog";
import {
  KoochField,
  KoochInput,
  KoochSelect,
  KoochTextarea,
} from "@/components/KoochFormControls";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";
import {
  KoochTable,
  KoochTableBody,
  KoochTableCell,
  KoochTableEmpty,
  KoochTableHead,
  KoochTableHeader,
  KoochTableRow,
} from "@/components/KoochTable";
import { PropertyImageManager } from "@/components/owner/PropertyImageManager";
import { RoomTypeRatePlans } from "@/components/owner/RoomTypeRatePlans";
import { AmenitySelectionCard } from "@/components/amenities/AmenitySelectionCard";
import {
  AmenityCategoryResponse,
  AmenityResponse,
  apiRequest,
  ApiRequestError,
  BedTypeResponse,
  bedTypeLabel,
  listPropertyMealPlans,
  MealPlanOptionResponse,
  PropertyImageResponse,
  RoomKindCatalogResponse,
  RoomTypeResponse,
  RoomPhysicalCapacityPreview,
} from "@/lib/owner-api";
import { formatCalendarDate } from "@/lib/date-utils";
import { getRoomSettingTarget } from "@/lib/dashboard-settings-catalog";
import type { NavigationSession } from "@/lib/dashboard-navigation";
import { resolveDashboardSettingDestination } from "@/lib/dashboard-settings-search";
import { getActivePropertyMemberships } from "@/lib/property-menu-permissions";
import destinationStyles from "@/lib/settings-deep-link.module.css";

type RoomTypeDraft = {
  id?: number;
  name: string;
  englishName: string;
  description: string;
  roomKindCode: string;
  defaultMealPlanId: number | null;
  maxAdults: number;
  maxChildren: number;
  allowExtraGuest: boolean;
  maxExtraGuests: number;
  totalInventory: number;
  floorNumber: string;
  stairCount: string;
  hasWindow: boolean | null;
  hasPrivateBathroom: boolean | null;
  notes: string;
  bedConfigurations: { bedTypeId: number; quantity: number }[];
  amenityIds: number[];
  isActive: boolean;
};

const emptyRoomType: RoomTypeDraft = {
  name: "",
  englishName: "",
  description: "",
  roomKindCode: "",
  defaultMealPlanId: null,
  maxAdults: 0,
  maxChildren: 0,
  allowExtraGuest: false,
  maxExtraGuests: 0,
  totalInventory: 0,
  floorNumber: "",
  stairCount: "",
  hasWindow: null,
  hasPrivateBathroom: null,
  notes: "",
  bedConfigurations: [],
  amenityIds: [],
  isActive: false,
};

const steps = ["اطلاعات کلی", "ظرفیت", "امکانات", "تخت‌ها", "تصاویر"] as const;

function nullableNumber(value: string) {
  return value === "" ? null : Number(value);
}

function roomTypeToDraft(roomType: RoomTypeResponse): RoomTypeDraft {
  return {
    id: roomType.id,
    name: roomType.name,
    englishName: roomType.englishName ?? "",
    description: roomType.description,
    roomKindCode: roomType.roomKindCode,
    defaultMealPlanId: roomType.defaultMealPlanId,
    maxAdults: roomType.maxAdults,
    maxChildren: roomType.maxChildren,
    allowExtraGuest: roomType.allowExtraGuest,
    maxExtraGuests: roomType.maxExtraGuests,
    totalInventory: roomType.totalInventory,
    floorNumber:
      roomType.floorNumber == null ? "" : String(roomType.floorNumber),
    stairCount: roomType.stairCount == null ? "" : String(roomType.stairCount),
    hasWindow: roomType.hasWindow,
    hasPrivateBathroom: roomType.hasPrivateBathroom,
    notes: roomType.notes ?? "",
    bedConfigurations: roomType.bedConfigurations.map((bed) => ({
      bedTypeId: bed.bedTypeId,
      quantity: bed.quantity,
    })),
    amenityIds: roomType.amenities.map((amenity) => amenity.amenityId),
    isActive: roomType.isActive,
  };
}

export function RoomManagement({
  compactHeader = false,
  headerAction,
  propertyId,
  propertyDefaultMealPlanName,
  onManageRates,
  settingsNavigation,
}: {
  compactHeader?: boolean;
  headerAction?: ReactNode;
  propertyId: number;
  propertyDefaultMealPlanName?: string | null;
  onManageRates?: (roomTypeId: number) => void;
  settingsNavigation?: {
    workspace: "admin" | "owner";
    session: NavigationSession;
    targetId: string | null;
    roomTypeId: string | null;
    field: string | null;
  };
}) {
  const [roomTypes, setRoomTypes] = useState<RoomTypeResponse[]>([]);
  const [ratePlanRoomType, setRatePlanRoomType] = useState<RoomTypeResponse | null>(null);
  const [images, setImages] = useState<PropertyImageResponse[]>([]);
  const [bedTypes, setBedTypes] = useState<BedTypeResponse[]>([]);
  const [amenities, setAmenities] = useState<AmenityResponse[]>([]);
  const [amenityCategories, setAmenityCategories] = useState<
    AmenityCategoryResponse[]
  >([]);
  const [roomKinds, setRoomKinds] = useState<RoomKindCatalogResponse[]>([]);
  const [mealPlans, setMealPlans] = useState<MealPlanOptionResponse[]>([]);
  const [draft, setDraft] = useState<RoomTypeDraft>(emptyRoomType);
  const [activeStep, setActiveStep] = useState(0);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedRoomProperty, setLoadedRoomProperty] = useState<number | null>(null);
  const roomReadSequence = useRef(0);
  const [navigationNotice, setNavigationNotice] = useState("");
  const [editorElement, setEditorElement] = useState<HTMLDivElement | null>(null);
  const destinationFocus = useRef<HTMLElement | null>(null);
  const handledNavigation = useRef<string | null>(null);
  const [appliedNavigation, setAppliedNavigation] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [physicalReview, setPhysicalReview] = useState<{ preview: RoomPhysicalCapacityPreview; message: string } | null>(null);
  const reviewResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const saveLock = useRef(false);
  const mounted = useRef(true);
  const currentProperty = useRef(propertyId);
  currentProperty.current = propertyId;
  useEffect(() => {
    mounted.current = true;
    setPhysicalReview(null);
    return () => { mounted.current = false; reviewResolver.current?.(false); reviewResolver.current = null; };
  }, [propertyId]);

  function resolvePhysicalReview(confirmed: boolean) {
    reviewResolver.current?.(confirmed);
    reviewResolver.current = null;
    setPhysicalReview(null);
  }

  async function persistRoomType(payload: object): Promise<RoomTypeResponse | null> {
    let confirmation: { confirmAdjustedCapacity?: boolean; adjustmentReviewHash?: string } = {};
    for (;;) {
      if (!mounted.current || currentProperty.current !== propertyId) return null;
      try {
        const saved = await apiRequest<RoomTypeResponse>(draft.id
          ? `/owner/room-types/${draft.id}` : `/owner/properties/${propertyId}/room-types`, {
          method: draft.id ? "PUT" : "POST", body: JSON.stringify({ ...payload, ...confirmation }),
        });
        return mounted.current && currentProperty.current === propertyId ? saved : null;
      } catch (caught) {
        if (!mounted.current || currentProperty.current !== propertyId) return null;
        const body = caught instanceof ApiRequestError ? caught.body as {
          code?: string; preview?: RoomPhysicalCapacityPreview;
        } | null : null;
        if (!body?.preview || !body.code?.startsWith("PhysicalCapacity")) throw caught;
        const preview = body.preview;
        const accepted = await new Promise<boolean>(resolve => {
          reviewResolver.current = resolve;
          setPhysicalReview({ preview, message: caught instanceof Error ? caught.message : "موجودی نیازمند بررسی است." });
        });
        if (!accepted || !preview.canApply) return null;
        confirmation = { confirmAdjustedCapacity: true, adjustmentReviewHash: preview.reviewHash };
      }
    }
  }

  const roomAmenities = useMemo(
    () => amenities.filter((item) => item.scope !== "Property"),
    [amenities],
  );
  const amenityCategoriesById = useMemo(
    () => new Map(amenityCategories.map((category) => [category.id, category])),
    [amenityCategories],
  );

  useEffect(() => {
    let active = true;
    setLoadedRoomProperty(null);
    setRoomTypes([]);
    setLoading(true);
    Promise.all([
      loadRoomTypes(),
      loadImages(),
      apiRequest<BedTypeResponse[]>("/bed-types"),
      apiRequest<AmenityCategoryResponse[]>("/amenity-categories"),
      apiRequest<AmenityResponse[]>("/amenities"),
      apiRequest<RoomKindCatalogResponse[]>("/catalogs/room-kinds"),
      listPropertyMealPlans(propertyId),
    ])
      .then(([, , beds, categories, amenityItems, kinds, mealPlanItems]) => {
        if (!active) return;
        setBedTypes(beds);
        setAmenityCategories(categories);
        setAmenities(amenityItems);
        setRoomKinds(kinds);
        setMealPlans(mealPlanItems);
      })
      .catch((caught: Error) => {
        if (!active) return;
        setError(caught.message);
        toast.error("اطلاعات اتاق‌ها بارگذاری نشد.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId]);

  async function loadRoomTypes() {
    const request = ++roomReadSequence.current;
    const result = await apiRequest<RoomTypeResponse[]>(
      `/owner/properties/${propertyId}/room-types`,
    );
    if (currentProperty.current === propertyId && request === roomReadSequence.current) {
      setRoomTypes(result);
      setLoadedRoomProperty(propertyId);
    }
    return result;
  }

  async function loadImages() {
    const result = await apiRequest<PropertyImageResponse[]>(
      `/owner/properties/${propertyId}/images`,
    );
    if (currentProperty.current === propertyId) setImages(result);
    return result;
  }

  function patchDraft(patch: Partial<RoomTypeDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setError("");
  }

  function openCreateDialog() {
    setDialogMode("create");
    setDraft(emptyRoomType);
    setActiveStep(0);
    setError("");
    setDialogOpen(true);
  }

  function openEditDialog(roomType: RoomTypeResponse, targetStep = 0) {
    setDialogMode("edit");
    setDraft(roomTypeToDraft(roomType));
    setActiveStep(targetStep);
    setError("");
    setDialogOpen(true);
  }

  function closeDialog() {
    if (saving) return;
    setDialogOpen(false);
    setDraft(emptyRoomType);
    setActiveStep(0);
    setError("");
  }

  function validateStep(step: number) {
    if (step === 0) {
      if (!draft.name.trim()) return "نام نوع اتاق الزامی است.";
      if (!roomKinds.some((item) => item.code === draft.roomKindCode)) {
        return "نوع اتاق را انتخاب کنید.";
      }
      if (draft.maxAdults < 1) return "ظرفیت بزرگسال باید حداقل یک نفر باشد.";
      if (draft.maxChildren < 0) return "ظرفیت کودک معتبر نیست.";
      if (draft.totalInventory < 0)
        return "تعداد واحد فیزیکی نمی‌تواند منفی باشد.";
    }
    if (step === 1 && draft.allowExtraGuest && draft.maxExtraGuests < 1) {
      return "حداکثر تعداد نفر اضافه را وارد کنید.";
    }
    return "";
  }

  function toggleAmenity(amenityId: number, checked: boolean) {
    patchDraft({
      amenityIds: checked
        ? [...new Set([...draft.amenityIds, amenityId])]
        : draft.amenityIds.filter((id) => id !== amenityId),
    });
  }

  function bedQuantity(bedTypeId: number) {
    return draft.bedConfigurations
      .filter((bed) => bed.bedTypeId === bedTypeId)
      .reduce((total, bed) => total + Math.max(0, bed.quantity), 0);
  }

  function updateBedQuantity(bedTypeId: number, quantity: number) {
    const nextQuantity = Math.max(0, quantity);
    patchDraft({
      bedConfigurations: [
        ...draft.bedConfigurations.filter((bed) => bed.bedTypeId !== bedTypeId),
        ...(nextQuantity > 0 ? [{ bedTypeId, quantity: nextQuantity }] : []),
      ],
    });
  }

  async function saveRoomType() {
    if (saveLock.current) return null;
    for (let step = 0; step < 4; step += 1) {
      const validationError = validateStep(step);
      if (validationError) {
        toast.error(validationError);
        return null;
      }
    }

    const roomKind = roomKinds.find(
      (item) => item.code === draft.roomKindCode,
    )?.value;
    if (roomKind == null) return null;

    setSaving(true);
    saveLock.current = true;
    setError("");
    try {
      const roomType = await persistRoomType({
            name: draft.name.trim(),
            englishName: draft.englishName.trim() || null,
            description: draft.description.trim(),
            notes: draft.notes.trim() || null,
            floorNumber: nullableNumber(draft.floorNumber),
            stairCount: nullableNumber(draft.stairCount),
            hasWindow: draft.hasWindow,
            hasPrivateBathroom: draft.hasPrivateBathroom,
            roomKind,
            defaultMealPlanId: draft.defaultMealPlanId,
            maxAdults: draft.maxAdults,
            maxChildren: draft.maxChildren,
            allowExtraGuest: draft.allowExtraGuest,
            maxExtraGuests: draft.allowExtraGuest ? draft.maxExtraGuests : 0,
            totalInventory: draft.totalInventory,
            bedConfigurations: bedTypes.flatMap((bedType) => {
              const quantity = bedQuantity(bedType.id);
              return quantity > 0 ? [{ bedTypeId: bedType.id, quantity }] : [];
            }),
            amenityIds: [...new Set(draft.amenityIds)],
            isActive: draft.isActive,
      });
      if (!roomType) return null;
      setDraft(roomTypeToDraft(roomType));
      await Promise.all([loadRoomTypes(), loadImages()]);
      return roomType;
    } catch (caught) {
      const raw = caught instanceof Error ? caught.message : "";
      const message = /already exists|duplicate/i.test(raw)
        ? "نوع اتاقی با این نام قبلاً در این اقامتگاه ثبت شده است."
        : raw || "ثبت نوع اتاق انجام نشد.";
      setError(message);
      toast.error(message);
      return null;
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function goNext() {
    const validationError = validateStep(activeStep);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    const roomType = await saveRoomType();
    if (!roomType) return;
    toast.success("این مرحله ذخیره شد.");
    setActiveStep((current) => Math.min(current + 1, steps.length - 1));
  }

  async function saveAndExit() {
    const validationError = validateStep(activeStep);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    const roomType = await saveRoomType();
    if (!roomType) return;
    toast.success("نوع اتاق با موفقیت ذخیره شد.");
    closeDialog();
  }

  async function goToStep(targetStep: number) {
    if (
      targetStep < 0 ||
      targetStep >= steps.length ||
      targetStep === activeStep ||
      saving
    ) {
      return;
    }

    // Create remains sequential. Direct forward jumps are only available when
    // editing an already-existing room type.
    if (dialogMode === "create" && targetStep > activeStep) return;

    const validationError = validateStep(activeStep);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    const roomType = await saveRoomType();
    if (!roomType) return;

    toast.success("تغییرات ذخیره شد.");
    setActiveStep(targetStep);
  }

  const roomTarget = settingsNavigation && getRoomSettingTarget(settingsNavigation.workspace, settingsNavigation.targetId, settingsNavigation.field);
  const rawRoomId = settingsNavigation?.roomTypeId;
  const requestedRoomId = rawRoomId && /^\d+$/.test(rawRoomId) && Number.isSafeInteger(Number(rawRoomId)) && Number(rawRoomId) > 0 ? Number(rawRoomId) : null;
  const requestedRoom = loadedRoomProperty === propertyId ? roomTypes.find(room => room.id === requestedRoomId && room.propertyId === propertyId) : undefined;
  const member = getActivePropertyMemberships(settingsNavigation?.session.propertyMemberships ?? []).find(item => item.propertyId === propertyId);
  const roomDestination = settingsNavigation && roomTarget && requestedRoom && resolveDashboardSettingDestination(settingsNavigation.workspace, roomTarget.target.id, {
    session: settingsNavigation.session,
    adminProperty: { propertyId, properties: [{ id: propertyId }] },
    ownerProperty: { propertyId, routePropertyIsValid: Boolean(member), activeMemberships: member ? [member] : [], effectivePermissions: member?.effectivePermissions ?? null },
    room: { roomTypeId: requestedRoom.id, roomTypes },
  });
  const roomAuthorized = roomDestination?.editable === true && roomDestination.roomTypeId === requestedRoomId;
  const navigationKey = settingsNavigation?.targetId == null ? null
    : `${settingsNavigation.workspace}:${propertyId}:${settingsNavigation.targetId}:${rawRoomId}:${settingsNavigation.field ?? ""}`;

  useEffect(() => {
    setNavigationNotice("");
    if (!navigationKey) { handledNavigation.current = null; setAppliedNavigation(null); return; }
    if (loading || loadedRoomProperty !== propertyId || handledNavigation.current === navigationKey) return;
    handledNavigation.current = navigationKey;
    setAppliedNavigation(null);
    if (!roomTarget || !requestedRoom || !roomAuthorized) {
      setNavigationNotice("مقصد اتاق در دسترس نیست یا دسترسی لازم وجود ندارد؛ اتاق را از فهرست مجاز انتخاب کنید.");
      return;
    }
    if (saving || (dialogOpen && (dialogMode !== "edit" || draft.id !== requestedRoom.id))) {
      setNavigationNotice("ویرایشگر فعلی حفظ شد؛ ابتدا آن را ذخیره یا لغو کنید، سپس مقصد جدید را باز کنید.");
      return;
    }
    if (dialogOpen) {
      if (activeStep !== roomTarget.step) {
        const dirty = JSON.stringify(draft) !== JSON.stringify(roomTypeToDraft(requestedRoom));
        const validationError = validateStep(activeStep);
        if (dirty || validationError) {
          setNavigationNotice(validationError || "تغییرات ذخیره‌نشده حفظ شد؛ برای تغییر مرحله ابتدا آن‌ها را ذخیره یا لغو کنید.");
          return;
        }
        setActiveStep(roomTarget.step);
      }
    } else openEditDialog(requestedRoom, roomTarget.step);
    setAppliedNavigation(navigationKey);
    // URL navigation is not a form edit: never call goToStep (which persists) or reset an open draft.
  }, [navigationKey, loading, roomAuthorized, loadedRoomProperty]);

  useEffect(() => {
    destinationFocus.current = null;
    if (!dialogOpen || saving || !editorElement || draft.id !== requestedRoom?.id || appliedNavigation !== navigationKey || !roomAuthorized || !roomTarget || activeStep !== roomTarget.step) return;
    const field = editorElement.querySelector<HTMLElement>(`[data-setting-field="${roomTarget.field}"]`);
    const destination = field ?? editorElement.querySelector<HTMLElement>('[data-setting-field="allowExtraGuest"]');
    if (!destination) return;
    setNavigationNotice(field ? "" : "این فیلد تا فعال‌شدن پذیرش نفر اضافه نمایش داده نمی‌شود؛ تنظیمات تغییری نکرده است.");
    destinationFocus.current = destination;
    destination.focus({ preventScroll: true });
    destination.scrollIntoView?.({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    destination.classList.add(destinationStyles.destination);
    return () => { destination.classList.remove(destinationStyles.destination); destinationFocus.current = null; };
  }, [editorElement, dialogOpen, saving, activeStep, appliedNavigation, navigationKey, roomAuthorized, draft.id, draft.allowExtraGuest]);

  async function toggleRoomTypeStatus(roomType: RoomTypeResponse) {
    setSaving(true);
    setError("");
    try {
      await apiRequest<RoomTypeResponse>(`/owner/room-types/${roomType.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: roomType.name,
          englishName: roomType.englishName,
          description: roomType.description,
          roomKind: roomKinds.find(
            (kind) => kind.code === roomType.roomKindCode,
          )?.value,
          maxAdults: roomType.maxAdults,
          maxChildren: roomType.maxChildren,
          allowExtraGuest: roomType.allowExtraGuest,
          maxExtraGuests: roomType.maxExtraGuests,
          totalInventory: roomType.totalInventory,
          defaultMealPlanId: roomType.defaultMealPlanId,
          notes: roomType.notes,
          floorNumber: roomType.floorNumber,
          stairCount: roomType.stairCount,
          hasWindow: roomType.hasWindow,
          hasPrivateBathroom: roomType.hasPrivateBathroom,
          bedConfigurations: roomType.bedConfigurations.map((bed) => ({
            bedTypeId: bed.bedTypeId,
            quantity: bed.quantity,
          })),
          amenityIds: roomType.amenities.map((amenity) => amenity.amenityId),
          isActive: !roomType.isActive,
        }),
      });
      await loadRoomTypes();
      toast.success(
        roomType.isActive ? "نوع اتاق غیرفعال شد." : "نوع اتاق فعال شد.",
      );
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "تغییر وضعیت نوع اتاق انجام نشد.";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  function renderMainStep() {
    return (
      <div className="grid gap-5">
        <div>
          <h3 className="font-bold">اطلاعات کلی</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            نام قابل نمایش، نوع استاندارد و تعداد واحد فیزیکی را مشخص کنید.
          </p>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <KoochField className="content-start" label="نام نوع اتاق" required>
            <KoochInput
              onChange={(event) => patchDraft({ name: event.target.value })}
              value={draft.name}
            />
          </KoochField>
          <KoochField className="content-start" label="نام انگلیسی">
            <KoochInput
              dir="ltr"
              onChange={(event) =>
                patchDraft({ englishName: event.target.value })
              }
              value={draft.englishName}
            />
          </KoochField>
          <KoochField className="content-start" label="نوع استاندارد اتاق" required>
            <KoochSelect
              onChange={(event) =>
                patchDraft({ roomKindCode: event.target.value })
              }
              value={draft.roomKindCode}
            >
              <option value="">انتخاب نوع استاندارد</option>
              {roomKinds.map((kind) => (
                <option key={kind.code} value={kind.code}>
                  {kind.titleFa}
                </option>
              ))}
            </KoochSelect>
          </KoochField>
          <KoochField className="content-start" label="تعداد واحد فیزیکی" required helperText="این تعداد سقف موجودی است؛ ظرفیت قابل فروش هر تاریخ در تقویم تعیین می‌شود.">
            <KoochInput
              data-setting-field="totalInventory"
              min="0"
              onChange={(event) =>
                patchDraft({ totalInventory: Number(event.target.value) })
              }
              type="number"
              value={draft.totalInventory}
            />
          </KoochField>
          <KoochField className="content-start" label="وعده غذایی نرخ استاندارد" helperText="در حالت پیش‌فرض، این نوع اتاق از وعده غذایی تعیین‌شده برای اقامتگاه استفاده می‌کند. انتخاب وعده دیگر، جایگزین آن می‌شود.">
            <KoochSelect
              onChange={(event) =>
                patchDraft({ defaultMealPlanId: nullableNumber(event.target.value) })
              }
              value={draft.defaultMealPlanId == null ? "" : String(draft.defaultMealPlanId)}
            >
              <option value="">
                {propertyDefaultMealPlanName
                  ? `پیش‌فرض اقامتگاه — ${propertyDefaultMealPlanName}`
                  : "استفاده از پیش‌فرض اقامتگاه"}
              </option>
              {mealPlans.map((mealPlan) => (
                <option key={mealPlan.id} value={mealPlan.id}>
                  {mealPlan.name}
                </option>
              ))}
            </KoochSelect>
          </KoochField>
          <KoochField className="content-start" label="ظرفیت بزرگسال" required>
            <KoochInput
              data-setting-field="maxAdults"
              min="1"
              onChange={(event) =>
                patchDraft({ maxAdults: Number(event.target.value) })
              }
              type="number"
              value={draft.maxAdults}
            />
          </KoochField>
          <KoochField className="content-start" label="ظرفیت کودک">
            <KoochInput
              data-setting-field="maxChildren"
              min="0"
              onChange={(event) =>
                patchDraft({ maxChildren: Number(event.target.value) })
              }
              type="number"
              value={draft.maxChildren}
            />
          </KoochField>
          <KoochField className="content-start md:col-span-2" label="توضیحات نوع اتاق">
            <KoochTextarea
              onChange={(event) =>
                patchDraft({ description: event.target.value })
              }
              rows={4}
              value={draft.description}
            />
          </KoochField>
        </div>
      </div>
    );
  }

  function renderFeaturesStep() {
    return (
      <div className="grid gap-5">
        <div>
          <h3 className="font-bold">ویژگی‌های نوع اتاق</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            ویژگی‌های فیزیکی و شرایط پذیرش نفر اضافه را وارد کنید.
          </p>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <KoochField className="content-start" label="طبقه">
            <KoochInput
              onChange={(event) =>
                patchDraft({ floorNumber: event.target.value })
              }
              type="number"
              value={draft.floorNumber}
            />
          </KoochField>
          <KoochField className="content-start" label="تعداد پله">
            <KoochInput
              min="0"
              onChange={(event) =>
                patchDraft({ stairCount: event.target.value })
              }
              type="number"
              value={draft.stairCount}
            />
          </KoochField>
          <KoochField className="content-start" label="وضعیت پنجره">
            <KoochSelect
              onChange={(event) =>
                patchDraft({
                  hasWindow:
                    event.target.value === ""
                      ? null
                      : event.target.value === "true",
                })
              }
              value={draft.hasWindow == null ? "" : String(draft.hasWindow)}
            >
              <option value="">نامشخص</option>
              <option value="true">دارای پنجره</option>
              <option value="false">بدون پنجره</option>
            </KoochSelect>
          </KoochField>
          <KoochField className="content-start" label="سرویس بهداشتی">
            <KoochSelect
              onChange={(event) =>
                patchDraft({
                  hasPrivateBathroom:
                    event.target.value === ""
                      ? null
                      : event.target.value === "true",
                })
              }
              value={
                draft.hasPrivateBathroom == null
                  ? ""
                  : String(draft.hasPrivateBathroom)
              }
            >
              <option value="">نامشخص</option>
              <option value="true">اختصاصی</option>
              <option value="false">مشترک</option>
            </KoochSelect>
          </KoochField>
          <label className="flex min-h-11 items-center gap-2 text-sm font-bold md:self-end">
            <input
              data-setting-field="allowExtraGuest"
              checked={draft.allowExtraGuest}
              onChange={(event) =>
                patchDraft({ allowExtraGuest: event.target.checked })
              }
              type="checkbox"
            />
            پذیرش نفر اضافه
          </label>
          {draft.allowExtraGuest && (
            <KoochField className="content-start" label="حداکثر نفر اضافه">
            <KoochInput
                data-setting-field="maxExtraGuests"
                min="1"
                onChange={(event) =>
                  patchDraft({ maxExtraGuests: Number(event.target.value) })
                }
                type="number"
                value={draft.maxExtraGuests}
              />
          </KoochField>
          )}
          <KoochField className="content-start md:col-span-2" label="یادداشت داخلی">
            <KoochTextarea
              onChange={(event) => patchDraft({ notes: event.target.value })}
              rows={3}
              value={draft.notes}
            />
          </KoochField>
        </div>
      </div>
    );
  }

  function renderAmenitiesStep() {
    return (
      <div className="grid gap-5">
        <div>
          <h3 className="font-bold">امکانات</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            امکانات این نوع اتاق را انتخاب کنید.
          </p>
        </div>
        {roomAmenities.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            امکانی برای انتخاب تعریف نشده است.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {roomAmenities.map((amenity) => (
              <AmenitySelectionCard
                amenity={amenity}
                category={amenityCategoriesById.get(amenity.amenityCategoryId)}
                key={amenity.id}
                onToggle={(selected) => toggleAmenity(amenity.id, selected)}
                selected={draft.amenityIds.includes(amenity.id)}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  function renderBedsStep() {
    return (
      <div className="grid gap-5">
        <div>
          <h3 className="font-bold">تخت‌ها و چیدمان</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            تعداد هر نوع تخت را برای این نوع اتاق مشخص کنید.
          </p>
        </div>
        {bedTypes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            نوع تختی برای انتخاب تعریف نشده است.
          </p>
        ) : (
          <div
            className="grid min-w-0 gap-3 sm:grid-cols-2"
            data-bed-selector-grid
          >
            {bedTypes.map((bedType) => {
              const label = bedTypeLabel(bedType.slug, bedType.name);
              const quantity = bedQuantity(bedType.id);
              return (
                <div
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border bg-background p-3"
                  data-bed-type={bedType.slug}
                  key={bedType.id}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                      {bedType.icon ? (
                        <KoochSvgIcon
                          className="size-5"
                          data-bed-icon="uploaded"
                          size="md"
                          src={bedType.icon}
                        />
                      ) : (
                        <KoochIcon className="size-5" name="capacity" />
                      )}
                    </span>
                    <span className="min-w-0 break-words text-sm font-bold text-foreground">
                      {label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2" dir="ltr">
                    <KoochButton
                      aria-label={`کاهش تعداد ${label}`}
                      className="rounded-full"
                      disabled={quantity === 0}
                      onClick={() =>
                        updateBedQuantity(bedType.id, quantity - 1)
                      }
                      size="icon"
                      variant="outline"
                    >
                      <span aria-hidden="true">−</span>
                    </KoochButton>
                    <output
                      aria-label={`تعداد ${label}: ${quantity}`}
                      className="min-w-7 text-center text-base font-bold tabular-nums text-foreground"
                    >
                      {quantity}
                    </output>
                    <KoochButton
                      aria-label={`افزایش تعداد ${label}`}
                      className="rounded-full"
                      onClick={() =>
                        updateBedQuantity(bedType.id, quantity + 1)
                      }
                      size="icon"
                      variant="outline"
                    >
                      <span aria-hidden="true">+</span>
                    </KoochButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function renderImagesStep() {
    if (!draft.id) {
      return (
        <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
          ابتدا اطلاعات نوع اتاق را ثبت کنید تا بخش تصاویر فعال شود.
        </p>
      );
    }
    return (
      <div className="grid gap-4">
        <div>
          <h3 className="font-bold">تصاویر نوع اتاق</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            این تصاویر در صفحه عمومی همین نوع اتاق نمایش داده می‌شوند.
          </p>
        </div>
        <PropertyImageManager
          fixedRoomTypeId={draft.id}
          images={images}
          onImagesChange={setImages}
          propertyId={propertyId}
        />
      </div>
    );
  }

  const currentStep = [
    renderMainStep,
    renderFeaturesStep,
    renderAmenitiesStep,
    renderBedsStep,
    renderImagesStep,
  ][activeStep];

  return (
    <div className="grid w-full min-w-0 gap-5">
      {!compactHeader && (
        <KoochCard variant="elevated">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-foreground">
                مدیریت نوع‌های اتاق
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                هر نوع اتاق قابل فروش را با نام واقعی، طبقه‌بندی استاندارد و
                تعداد موجودی ثبت کنید.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {headerAction}
              <KoochButton onClick={openCreateDialog}>
                افزودن نوع اتاق
              </KoochButton>
            </div>
          </div>
        </KoochCard>
      )}

      {error && !dialogOpen && (
        <KoochAlert variant="destructive">{error}</KoochAlert>
      )}
      {navigationNotice && !dialogOpen && <KoochAlert variant="warning">{navigationNotice}</KoochAlert>}

      <KoochCard variant="elevated">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className=" text-md font-semibold text-foreground">
            نوع‌های اتاق ثبت‌شده
          </p>
          {compactHeader && (
            <div className="flex flex-wrap items-center gap-2">
              {headerAction}
              <KoochButton onClick={openCreateDialog}>
                افزودن نوع اتاق
              </KoochButton>
            </div>
          )}
        </div>
        {loading ? (
          <p className="mt-5 rounded-lg bg-muted p-4 text-sm text-muted-foreground">
            در حال بارگذاری نوع‌های اتاق...
          </p>
        ) : (
          <div className="mt-5 min-w-0">
            <KoochTable>
              <KoochTableHeader>
                <KoochTableRow>
                  <KoochTableHead>تصویر</KoochTableHead>
                  <KoochTableHead>نام نوع اتاق</KoochTableHead>
                  <KoochTableHead>نوع استاندارد</KoochTableHead>
                  <KoochTableHead>تعداد واحد فیزیکی</KoochTableHead>
                  <KoochTableHead>ظرفیت</KoochTableHead>
                  <KoochTableHead>وضعیت</KoochTableHead>
                  <KoochTableHead>عملیات</KoochTableHead>
                </KoochTableRow>
              </KoochTableHeader>
              <KoochTableBody>
                {roomTypes.map((roomType) => {
                  const kind = roomKinds.find(
                    (item) => item.code === roomType.roomKindCode,
                  );
                  const image = images.find(
                    (item) => item.roomTypeId === roomType.id,
                  );
                  return (
                    <KoochTableRow key={roomType.id}>
                      <KoochTableCell>
                        {image ? (
                          <img
                            alt={
                              image.altText || image.caption || roomType.name
                            }
                            className="h-14 w-20 rounded-lg object-cover"
                            src={image.url}
                          />
                        ) : (
                          <div className="grid h-14 w-20 place-items-center rounded-lg border border-dashed border-border bg-muted text-xs text-muted-foreground">
                            بدون تصویر
                          </div>
                        )}
                      </KoochTableCell>
                      <KoochTableCell className="font-bold">
                        <span className="break-words">{roomType.name}</span>
                      </KoochTableCell>
                      <KoochTableCell>
                        {kind?.titleFa ?? roomType.roomKindCode}
                      </KoochTableCell>
                      <KoochTableCell>
                        <div className="grid gap-1">
                          <span className="font-bold">
                            {roomType.totalInventory}
                          </span>
                          {roomType.totalInventory === 0 && (
                            <span className="text-xs font-bold text-warning-foreground">
                              واحد فیزیکی ثبت نشده است
                            </span>
                          )}
                        </div>
                      </KoochTableCell>
                      <KoochTableCell>
                        {roomType.maxAdults} بزرگسال
                        {roomType.maxChildren > 0
                          ? `، ${roomType.maxChildren} کودک`
                          : ""}
                      </KoochTableCell>
                      <KoochTableCell>
                        <KoochBadge
                          variant={roomType.isActive ? "success" : "muted"}
                        >
                          {roomType.isActive ? "فعال" : "غیرفعال"}
                        </KoochBadge>
                      </KoochTableCell>
                      <KoochTableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <KoochButton
                            onClick={() => openEditDialog(roomType)}
                            size="sm"
                            variant="outline"
                          >
                            ویرایش
                          </KoochButton>
                          {onManageRates && <KoochButton size="sm" variant="outline"
                            leftIcon={<KoochSvgIcon src="/svgs/calendar-2.svg" size="sm" />}
                            onClick={() => onManageRates(roomType.id)}>
                            مدیریت نرخ و موجودی
                          </KoochButton>}
                          <KoochButton
                            onClick={() => setRatePlanRoomType(roomType)}
                            size="sm"
                            variant="outline"
                          >
                            نرخ‌های فروش
                          </KoochButton>
                          <KoochButton
                            disabled={saving}
                            onClick={() => void toggleRoomTypeStatus(roomType)}
                            size="sm"
                            variant="ghost"
                          >
                            {roomType.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}
                          </KoochButton>
                        </div>
                      </KoochTableCell>
                    </KoochTableRow>
                  );
                })}
                {roomTypes.length === 0 && (
                  <KoochTableEmpty colSpan={7}>
                    هنوز نوع اتاقی ثبت نشده است. برای شروع «افزودن نوع اتاق» را
                    انتخاب کنید.
                  </KoochTableEmpty>
                )}
              </KoochTableBody>
            </KoochTable>
          </div>
        )}
      </KoochCard>

      <KoochDialog open={physicalReview !== null} onOpenChange={open => { if (!open) resolvePhysicalReview(false); }}
        title="بررسی کاهش تعداد واحد فیزیکی" size="md" className="!h-auto" rootClassName="!z-[110]"
        footer={<><KoochButton type="button" variant="outline" onClick={() => resolvePhysicalReview(false)}>انصراف</KoochButton>
          {physicalReview?.preview.canApply && <KoochButton type="button" onClick={() => resolvePhysicalReview(true)}>تأیید کاهش و تعدیل موجودی</KoochButton>}</>}>
        {physicalReview && <div className="space-y-3">
          <KoochAlert variant={physicalReview.preview.canApply ? "warning" : "destructive"}>{physicalReview.message}</KoochAlert>
          <p className="text-sm text-foreground">تعداد فیزیکی درخواستی: {physicalReview.preview.requestedPhysicalCapacity.toLocaleString("fa-IR")}؛ حداقل لازم برای تعهدات: {physicalReview.preview.minimumRequiredPhysicalCapacity.toLocaleString("fa-IR")}</p>
          <KoochTable className="!min-w-0"><KoochTableHeader><tr>
            <KoochTableHead>تاریخ</KoochTableHead><KoochTableHead>تنظیم‌شده</KoochTableHead><KoochTableHead>مصرف‌شده</KoochTableHead><KoochTableHead>مجاز پس از کاهش</KoochTableHead>
          </tr></KoochTableHeader><KoochTableBody>{physicalReview.preview.items.map(item => <KoochTableRow key={item.date}>
            <KoochTableCell>{formatCalendarDate(item.date, "jalali", item.date)}</KoochTableCell>
            <KoochTableCell>{item.configuredCapacity.toLocaleString("fa-IR")}</KoochTableCell>
            <KoochTableCell>{item.claimedCapacity.toLocaleString("fa-IR")}</KoochTableCell>
            <KoochTableCell>{item.permittedConfiguredCapacity?.toLocaleString("fa-IR") ?? "غیرمجاز"}</KoochTableCell>
          </KoochTableRow>)}</KoochTableBody></KoochTable>
        </div>}
      </KoochDialog>
      <KoochDialog
        closeButtonClassName="left-4"
        initialFocusRef={destinationFocus}
        closeDisabled={saving}
        description="اطلاعات نوع اتاق قابل فروش را مرحله‌به‌مرحله تکمیل کنید."
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <KoochButton
              disabled={saving || activeStep === 0}
              onClick={() => void goToStep(activeStep - 1)}
              variant="ghost"
            >
              مرحله قبل
            </KoochButton>
            <div className="flex flex-nowrap items-center gap-2">
              <KoochButton
                disabled={saving}
                onClick={closeDialog}
                variant="outline"
              >
                لغو
              </KoochButton>
              <KoochButton
                disabled={saving}
                onClick={() => void saveAndExit()}
                variant="outline"
              >
                ذخیره و خروج
              </KoochButton>
              {activeStep < steps.length - 1 && (
                <KoochButton loading={saving} onClick={() => void goNext()}>
                  ادامه
                </KoochButton>
              )}
            </div>
          </div>
        }
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        open={dialogOpen}
        size="lg"
        title={draft.id ? "ویرایش نوع اتاق" : "افزودن نوع اتاق"}
      >
        <div className="mb-5 grid gap-2 border-b border-border pb-4 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((step, index) => (
            <KoochButton
              className="w-full justify-start whitespace-normal text-right"
              disabled={
                saving ||
                (dialogMode === "create" && index > activeStep) ||
                (index === 4 && !draft.id)
              }
              key={step}
              onClick={() => void goToStep(index)}
              size="sm"
              variant={index === activeStep ? "primary" : "outline"}
            >
              {step}
            </KoochButton>
          ))}
        </div>
        {error && (
          <KoochAlert className="mb-4" variant="destructive">
            {error}
          </KoochAlert>
        )}
        {navigationNotice && <KoochAlert className="mb-4" variant="warning">{navigationNotice}</KoochAlert>}
        <div ref={setEditorElement}>{currentStep()}</div>
      </KoochDialog>
      {ratePlanRoomType && (
        <RoomTypeRatePlans
          key={ratePlanRoomType.id}
          onClose={() => setRatePlanRoomType(null)}
          propertyId={propertyId}
          roomType={ratePlanRoomType}
        />
      )}
    </div>
  );
}
