"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { AdminPropertyPanel } from "@/components/admin/AdminPropertyPanel";
import { RoomManagement } from "@/components/owner/RoomManagement";

const headerLinkClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background";

export default function AdminPropertyRoomsPage() {
  const propertyId = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const session = useAuthSession();
  const params = useSearchParams();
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
      description="ایجاد، ویرایش، فعال‌سازی و مدیریت تصاویر اتاق‌ها"
      propertyId={propertyId}
      sectionLabel="اتاق‌ها"
      showPricingWarnings={false}
      title="مدیریت اتاق‌ها"
    >
      {(property) => (
        <RoomManagement
          compactHeader
          headerAction={
            <Link
              className={headerLinkClass}
              href={`/admin/properties/${propertyId}/pricing`}
            >
              قیمت‌گذاری
            </Link>
          }
          propertyDefaultMealPlanName={property?.defaultMealPlanName}
          propertyId={propertyId}
          settingsNavigation={{ workspace: "admin", session, targetId: params.get("setting"), roomTypeId: params.get("roomTypeId"), field: params.get("field") }}
          onManageRates={roomTypeId => router.push(`/admin/properties/${propertyId}/pricing?roomTypeId=${roomTypeId}`)}
        />
      )}
    </AdminPropertyPanel>
  );
}
