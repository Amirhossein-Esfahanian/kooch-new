"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { AdminPropertyPanel } from "@/components/admin/AdminPropertyPanel";
import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import { getGuestPricingRulesTarget } from "@/lib/dashboard-settings-catalog";

const headerLinkClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background";

export default function AdminPricingPage() {
  const propertyId = Number(useParams<{ id: string }>().id);
  const searchParams = useSearchParams();
  const rawRoomTypeId = searchParams.get("roomTypeId");
  const settingsTarget = getGuestPricingRulesTarget("admin", searchParams.get("setting"));
  const roomTypeId = rawRoomTypeId && /^\d+$/.test(rawRoomTypeId) && Number.isSafeInteger(Number(rawRoomTypeId)) && Number(rawRoomTypeId) > 0
    ? Number(rawRoomTypeId) : undefined;
  return (
    <AdminPropertyPanel
      actions={
        <Link
          className={headerLinkClass}
          href={`/admin/properties/${propertyId}`}
        >
          بازگشت به ویرایش اقامتگاه
        </Link>
      }
      description="مدیریت قیمت روزانه اتاق‌ها در بستر پنل مدیریت"
      propertyId={propertyId}
      sectionLabel="قیمت‌گذاری"
      showPricingWarnings={false}
      title="قیمت‌گذاری اتاق‌ها"
    >
      <OwnerPricingGrid key={`${propertyId}:${roomTypeId ?? "all"}`} context="admin" propertyId={propertyId} initialRoomTypeId={roomTypeId} settingsTarget={settingsTarget?.id} />
    </AdminPropertyPanel>
  );
}
