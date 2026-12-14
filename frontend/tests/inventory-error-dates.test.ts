import { describe, expect, it } from "vitest";
import { ApiRequestError } from "@/lib/owner-api";
import { formatInventoryError } from "@/lib/inventory-errors";

describe("structured management inventory error dates", () => {
  it.each(["InventoryInconsistentState", "InventoryRequestedAbovePhysical", "InventoryConfiguredAbovePhysical", "InventoryBelowClaims"])("localizes %s without rewriting machine metadata", code => {
    const body = { code, inventory: { date: "2026-12-16", roomTypeName: "تست دوم", physicalCapacity: 3 } };
    const error = new ApiRequestError("original 2026-12-16", 400, body);
    expect(formatInventoryError(error)).toContain("۲۵ آذر ۱۴۰۵");
    expect(formatInventoryError(error)).toContain("تست دوم");
    expect(formatInventoryError(error)).not.toContain("2026-12-16");
    expect(formatInventoryError(error, "gregorian")).toContain("۱۶ دسامبر ۲۰۲۶");
    expect(body.inventory.date).toBe("2026-12-16");
  });
  it("preserves unrelated error text instead of replacing arbitrary ISO-looking strings", () => {
    expect(formatInventoryError(new Error("unrelated 2026-12-16"))).toBe("unrelated 2026-12-16");
    expect(formatInventoryError(new ApiRequestError("other 2026-12-16", 400, { code: "Other" }))).toBe("other 2026-12-16");
  });
});
