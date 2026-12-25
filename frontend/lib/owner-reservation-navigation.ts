export function ownerReservationIntent(params: Pick<URLSearchParams, "getAll">): number | null {
  const values = params.getAll("reservationId");
  if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0])) return null;
  const id = Number(values[0]);
  return Number.isSafeInteger(id) && id <= 2147483647 ? id : null;
}

export function ownerReservationDetailsHref(propertyId: number, reservationId: number, query = "") {
  const params = new URLSearchParams(query);
  params.set("reservationId", String(reservationId));
  return `/owner/properties/${propertyId}/reservations?${params}`;
}
