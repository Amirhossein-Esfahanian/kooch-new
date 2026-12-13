import { afterEach, expect, it, vi } from "vitest";
import { getInventoryReservationSummaries } from "@/lib/owner-api";

afterEach(() => vi.unstubAllGlobals());

it("reads only the requested property/type/date with cancellation support", async () => {
  const response = { propertyId: 10, roomTypeId: 20, date: "2026-08-01", claimedCapacity: 1,
    reservations: [{ reservationId: 4, reservationNumber: "KCH-4", guestDisplayName: "مهمان",
      checkInDate: "2026-08-01", checkOutDate: "2026-08-03", claimedQuantity: 1, status: "Confirmed" }] };
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(response), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  expect(await getInventoryReservationSummaries(10, 20, "2026-08-01", signal)).toEqual(response);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "/api/backend/owner/properties/10/reservations/inventory-claims?roomTypeId=20&date=2026-08-01",
    expect.objectContaining({ signal }));
  expect(fetch.mock.calls[0][1].method).toBeUndefined();
  expect(fetch.mock.calls[0][1].body).toBeUndefined();
});

it("preserves permission failures instead of presenting unauthorized data as an empty list", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "مجاز نیست" }), { status: 403 })));
  await expect(getInventoryReservationSummaries(11, 20, "2026-08-01")).rejects.toMatchObject({ status: 403 });
});
