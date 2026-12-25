"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { OwnerLayout } from "@/components/dashboard/DashboardLayouts";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { KoochButton } from "@/components/KoochButton";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { dateFilterOptions } from "@/lib/date-filter-options";
import { KoochCard } from "@/components/KoochCard";
import {
  KoochField,
  KoochInput,
  KoochSelect,
} from "@/components/KoochFormControls";
import { KoochPageHeader } from "@/components/KoochPageHeader";
import {
  ReservationTable,
  ReservationTableItem,
  ReservationTableStatus,
} from "@/components/reservations/ReservationTable";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import { useOwnerProperty } from "@/components/owner/OwnerPropertyProvider";
import { apiRequest } from "@/lib/owner-api";
import { canViewOwnerMenuItem } from "@/lib/property-menu-permissions";
import { resolveDashboardNavigationDestination } from "@/lib/dashboard-navigation";
import { ownerReservationDetailsHref, ownerReservationIntent } from "@/lib/owner-reservation-navigation";
import { toast } from "sonner";

type ReservationStatusFilter = "" | ReservationTableStatus;

interface ReservationListQuery {
  status: ReservationStatusFilter;
  checkInFrom: string;
  checkInTo: string;
  guestSearch: string;
}

interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface ReservationPaymentLinkResponse {
  reservationId: number;
  reservationNumber: string;
  paymentLink: string;
  devPaymentLink?: string | null;
  expiresAtUtc: string;
}

const pageSize = 10;

const headerLinkClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background";

const statusOptions: Array<{ value: ReservationStatusFilter; label: string }> = [
  { value: "", label: "همه وضعیت‌ها" },
  { value: "Pending", label: "در انتظار" },
  { value: "PendingApproval", label: "در انتظار تایید" },
  { value: "ApprovedAwaitingPayment", label: "در انتظار پرداخت" },
  { value: "Confirmed", label: "تایید شده" },
  { value: "Paid", label: "پرداخت شده" },
  { value: "Cancelled", label: "لغو شده" },
  { value: "PaymentExpired", label: "مهلت پرداخت گذشته" },
];

const initialFilters: ReservationListQuery = {
  status: "",
  checkInFrom: "",
  checkInTo: "",
  guestSearch: "",
};

function buildReservationsPath(
  propertyId: number,
  filters: ReservationListQuery,
  page: number,
) {
  const params = new URLSearchParams({
    page: page.toString(),
    pageSize: pageSize.toString(),
  });

  if (filters.status) params.set("status", filters.status);
  if (filters.checkInFrom) params.set("checkInFrom", filters.checkInFrom);
  if (filters.checkInTo) params.set("checkInTo", filters.checkInTo);
  if (filters.guestSearch.trim()) {
    params.set("guestSearch", filters.guestSearch.trim());
  }

  return `/owner/properties/${propertyId}/reservations?${params.toString()}`;
}

export default function OwnerReservationsPage() {
  const propertyId = Number(useParams<{ id: string }>().id);
  const session = useAuthSession();
  const { authenticated, loading: sessionLoading, workspaces } = session;
  const ownerProperty = useOwnerProperty();
  const { propertyName, effectivePermissions } = ownerProperty;
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryRef = useRef("");
  queryRef.current = searchParams.toString();
  const hasIntent = searchParams.has("reservationId");
  const intentId = ownerReservationIntent(searchParams);
  const intentKey = JSON.stringify([propertyId, session.user?.userId, searchParams.getAll("reservationId")]);
  const canReadDetails = resolveDashboardNavigationDestination("owner", "/owner/properties/{propertyId}/reservations",
    { session, ownerProperty })?.propertyId === propertyId;
  const [reservations, setReservations] = useState<ReservationTableItem[]>([]);
  const [selectedReservationState, setSelectedReservation] =
    useState<ReservationTableItem | null>(null);
  const [draftFilters, setDraftFilters] =
    useState<ReservationListQuery>(initialFilters);
  const [filters, setFilters] = useState<ReservationListQuery>(initialFilters);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [statusChangingId, setStatusChangingId] = useState<number | null>(null);
  const [paymentLinkSendingId, setPaymentLinkSendingId] = useState<number | null>(
    null,
  );
  const [error, setError] = useState("");
  const [navigationError, setNavigationError] = useState("");
  const selectedRef = useRef(selectedReservationState);
  selectedRef.current = selectedReservationState;
  const detailRequest = useRef<AbortController | null>(null);
  const dismissedIntent = useRef<string | null>(null);
  const dialogScope = useRef<string | null>(null);
  const scope = `${propertyId}:${session.user?.userId}`;
  const clearNavigationIntent = useCallback(() => {
    const params = new URLSearchParams(queryRef.current);
    if (!params.has("reservationId")) return;
    params.delete("reservationId");
    router.replace(`/owner/properties/${propertyId}/reservations${params.size ? `?${params}` : ""}`, { scroll: false });
  }, [propertyId, router]);
  useEffect(() => () => detailRequest.current?.abort(), []);

  useEffect(() => {
    detailRequest.current?.abort();
    if (!hasIntent) {
      dismissedIntent.current = null;
      setSelectedReservation(null);
      setDetailsLoading(false);
      return;
    }
    if (sessionLoading || dismissedIntent.current === intentKey) return;
    if (!canReadDetails) {
      setSelectedReservation(null);
      setDetailsLoading(false);
      setNavigationError("رزرو موردنظر در دسترس نیست یا مجوز مشاهده ندارید.");
      dismissedIntent.current = intentKey;
      clearNavigationIntent();
      return;
    }
    const current = dialogScope.current === scope ? selectedRef.current : null;
    if (current) {
      if ((current.reservationId ?? current.id) !== intentId)
        setNavigationError("پنجره فعلی حفظ شد؛ ابتدا آن را ببندید و سپس رزرو دیگر را انتخاب کنید.");
      else setNavigationError("");
      return;
    }
    if (!intentId) {
      setDetailsLoading(false);
      setNavigationError("شناسه رزرو معتبر نیست.");
      dismissedIntent.current = intentKey;
      clearNavigationIntent();
      return;
    }
    setSelectedReservation(null);
    setNavigationError("");
    setDetailsLoading(true);
    const controller = new AbortController();
    detailRequest.current = controller;
    let active = true;
    // Defer initiation one microtask so StrictMode effect replay cannot duplicate a detail read.
    void Promise.resolve().then(async () => {
      if (!active) return;
      try {
        const details = await apiRequest<ReservationTableItem>(
          `/owner/properties/${propertyId}/reservations/${intentId}`, { signal: controller.signal });
        if (!active || controller.signal.aborted) return;
        if (details.propertyId !== propertyId || (details.reservationId ?? details.id) !== intentId)
          throw new Error("Reservation scope mismatch");
        dialogScope.current = scope;
        setSelectedReservation(details);
      } catch {
        if (!active || controller.signal.aborted) return;
        setNavigationError("رزرو موردنظر در این اقامتگاه در دسترس نیست یا مجوز مشاهده ندارید.");
        dismissedIntent.current = intentKey;
        clearNavigationIntent();
      } finally {
        if (active && !controller.signal.aborted) setDetailsLoading(false);
      }
    });
    return () => { active = false; controller.abort(); };
  }, [hasIntent, intentId, intentKey, scope, propertyId, sessionLoading, canReadDetails, clearNavigationIntent]);

  function closeReservation() {
    detailRequest.current?.abort();
    dismissedIntent.current = intentKey;
    setSelectedReservation(null);
    setDetailsLoading(false);
    setNavigationError("");
    clearNavigationIntent();
  }

  const loadReservations = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await apiRequest<PagedResult<ReservationTableItem>>(
        buildReservationsPath(propertyId, filters, currentPage),
      );
      setReservations(response.items);
      setTotalPages(response.totalPages);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "خطا در دریافت رزروها.");
    } finally {
      setLoading(false);
    }
  }, [currentPage, filters, propertyId]);

  useEffect(() => {
    if (sessionLoading || !authenticated || !workspaces.includes("owner")) return;
    void loadReservations();
  }, [authenticated, loadReservations, sessionLoading, workspaces]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCurrentPage(1);
    setFilters(draftFilters);
  }

  function clearFilters() {
    setDraftFilters(initialFilters);
    setFilters(initialFilters);
    setCurrentPage(1);
  }

  function viewReservation(reservation: ReservationTableItem) {
    const reservationId = reservation.reservationId ?? reservation.id;
    if (!canReadDetails || !reservationId || !Number.isSafeInteger(reservationId) || reservationId <= 0) return;
    router.push(ownerReservationDetailsHref(propertyId, reservationId, queryRef.current), { scroll: false });
  }

  async function refreshReservation(reservation: ReservationTableItem) {
    const reservationId = reservation.reservationId ?? reservation.id;
    if (!canReadDetails || !reservationId) return;
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setDetailsLoading(true);
    setError("");

    try {
      const details = await apiRequest<ReservationTableItem>(
        `/owner/properties/${propertyId}/reservations/${reservationId}`, { signal: controller.signal },
      );
      if (!controller.signal.aborted && details.propertyId === propertyId && (details.reservationId ?? details.id) === reservationId)
        setSelectedReservation(details);
    } catch (caught) {
      if (!controller.signal.aborted) setError(
        caught instanceof Error ? caught.message : "خطا در دریافت جزئیات رزرو.",
      );
    } finally {
      if (!controller.signal.aborted) setDetailsLoading(false);
    }
  }

  async function updateReservationStatus(
    reservation: ReservationTableItem,
    status: ReservationTableStatus,
  ) {
    const reservationId = reservation.reservationId ?? reservation.id;
    if (!reservationId) return;

    setStatusChangingId(reservationId);
    setError("");

    try {
      const isApproval =
        reservation.status === "PendingApproval" &&
        status === "ApprovedAwaitingPayment";
      const updated = await apiRequest<ReservationTableItem>(
        isApproval
          ? `/owner/properties/${propertyId}/reservations/${reservationId}/approve`
          : `/owner/properties/${propertyId}/reservations/${reservationId}/status`,
        {
          method: "PUT",
          ...(isApproval ? {} : { body: JSON.stringify({ status }) }),
        },
      );
      setSelectedReservation((current) => {
        const currentId = current?.reservationId ?? current?.id;
        return currentId === reservationId ? updated : current;
      });
      await loadReservations();
      toast.success("وضعیت رزرو به‌روزرسانی شد.");
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "خطا در به‌روزرسانی وضعیت رزرو.";
      setError(message);
      toast.error(message);
    } finally {
      setStatusChangingId(null);
    }
  }

  async function sendPaymentLink(reservation: ReservationTableItem) {
    const reservationId = reservation.reservationId ?? reservation.id;
    if (!reservationId) return;

    setPaymentLinkSendingId(reservationId);
    setError("");

    try {
      const response = await apiRequest<ReservationPaymentLinkResponse>(
        `/owner/properties/${propertyId}/reservations/${reservationId}/payment-link/send`,
        { method: "POST" },
      );
      await loadReservations();

      const devLink = response.devPaymentLink ?? response.paymentLink;
      if (process.env.NODE_ENV !== "production" && devLink) {
        toast.success("لینک پرداخت ثبت شد.", {
          description: devLink,
        });
      } else {
        toast.success("لینک پرداخت برای مهمان ثبت شد.");
      }
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "خطا در ارسال لینک پرداخت.";
      setError(message);
      toast.error(message);
    } finally {
      setPaymentLinkSendingId(null);
    }
  }

  return (
    <OwnerLayout>
      <main className="mx-auto grid max-w-[1480px] gap-5 p-4 lg:p-6">
        <KoochPageHeader
          actions={
            <div className="flex flex-wrap items-center gap-2">
            <Link
              className={headerLinkClass}
              href={`/owner/properties/${propertyId}/dashboard`}
            >
              بازگشت به داشبورد
            </Link>
            </div>
          }
          description={propertyName ?? "در حال بارگذاری..."}
          eyebrow="اقامتگاه فعال"
          title="رزروها"
        />

        {(error || navigationError) && (
          <KoochCard
            className="border-destructive/30 bg-destructive/10 text-destructive"
            padding="sm"
          >
            <p role="alert" className="text-sm font-semibold">{navigationError || error}</p>
          </KoochCard>
        )}
        {detailsLoading && !selectedReservationState && <p role="status" className="text-sm text-muted-foreground">در حال دریافت جزئیات رزرو...</p>}

        <KoochCard padding="sm" variant="elevated">
          <form
            className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.4fr_auto]"
            onSubmit={applyFilters}
          >
            <KoochField label="وضعیت">
              <KoochSelect
                onChange={(event) =>
                  setDraftFilters((current) => ({
                    ...current,
                    status: event.target.value as ReservationStatusFilter,
                  }))
                }
                value={draftFilters.status}
              >
                {statusOptions.map((option) => (
                  <option key={option.value || "all"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </KoochSelect>
            </KoochField>

            <KoochField label="تاریخ ورود از">
              <KoochDatePicker mode="single" {...dateFilterOptions} label={null}
                onChange={(value) =>
                  setDraftFilters((current) => ({
                    ...current,
                    checkInFrom: value ?? "",
                  }))
                }
                value={draftFilters.checkInFrom || null}
              />
            </KoochField>

            <KoochField label="تاریخ ورود تا">
              <KoochDatePicker mode="single" {...dateFilterOptions} label={null}
                onChange={(value) =>
                  setDraftFilters((current) => ({
                    ...current,
                    checkInTo: value ?? "",
                  }))
                }
                value={draftFilters.checkInTo || null}
              />
            </KoochField>

            <KoochField label="جستجوی مهمان">
              <KoochInput
                onChange={(event) =>
                  setDraftFilters((current) => ({
                    ...current,
                    guestSearch: event.target.value,
                  }))
                }
                placeholder="نام، موبایل یا شماره رزرو"
                value={draftFilters.guestSearch}
              />
            </KoochField>

            <div className="flex items-end gap-2">
              <KoochButton loading={loading} type="submit">
                اعمال
              </KoochButton>
              <KoochButton onClick={clearFilters} type="button" variant="outline">
                پاکسازی
              </KoochButton>
            </div>
          </form>
        </KoochCard>

        <ReservationTable
          context="owner"
          currentPage={currentPage}
          emptyMessage="هنوز رزروی برای این اقامتگاه ثبت نشده است."
          loading={loading}
          onPageChange={setCurrentPage}
          onView={viewReservation}
          reservations={reservations}
          totalPages={totalPages}
        />

        <ReservationDetailsDialog
          ownerActivityPropertyId={propertyId}
          onViewVoucher={canViewOwnerMenuItem(effectivePermissions, "Financial")
            ? (reservation) => {
                const reservationId = reservation.reservationId ?? reservation.id;
                if (reservationId) router.push(`/owner/properties/${propertyId}/reservations/${reservationId}/voucher`);
              }
            : undefined}
          loading={detailsLoading}
          onRefresh={refreshReservation}
          onSendPaymentLink={sendPaymentLink}
          onStatusChange={updateReservationStatus}
          onOpenChange={(open) => {
            if (!open) closeReservation();
          }}
          open={Boolean(selectedReservationState) && canReadDetails && dialogScope.current === scope}
          reservation={canReadDetails && dialogScope.current === scope ? selectedReservationState : null}
        />

        {statusChangingId && (
          <p className="text-xs font-semibold text-muted-foreground">
            در حال به‌روزرسانی وضعیت رزرو...
          </p>
        )}
        {paymentLinkSendingId && (
          <p className="text-xs font-semibold text-muted-foreground">
            در حال ارسال لینک پرداخت...
          </p>
        )}
      </main>
    </OwnerLayout>
  );
}
