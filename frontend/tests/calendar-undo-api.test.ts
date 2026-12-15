import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyInventoryUndo, applyPricingUndo, previewInventoryUndo, previewPricingUndo,
  ApiRequestError, setToken } from "@/lib/owner-api";

const operationId = "12345678-1234-4321-8000-123456789012";
beforeEach(() => { localStorage.clear(); setToken("test-token"); });
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["inventory", previewInventoryUndo, applyInventoryUndo],
  ["pricing", previewPricingUndo, applyPricingUndo],
] as const)("uses the existing %s Undo routes and sends only the reviewHash", async (calendar, preview, apply) => {
  const response = { operationId, propertyId: 10, canUndo: true, cells: [], conflicts: [], reviewHash: "A".repeat(64) };
  const result = { operationId, undoOperationId: "87654321-1234-4321-8000-123456789012" };
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(response)))
    .mockResolvedValueOnce(new Response(JSON.stringify(result)));
  vi.stubGlobal("fetch", fetchMock); const signal = new AbortController().signal;
  await expect(preview(10, operationId, signal)).resolves.toEqual(response);
  await expect(apply(10, operationId, response.reviewHash, signal)).resolves.toEqual(result);
  expect(fetchMock.mock.calls[0][0]).toBe(`/api/backend/owner/properties/10/${calendar}/operations/${operationId}/undo/preview`);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", signal, headers: { Authorization: "Bearer test-token" } });
  expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
  expect(fetchMock.mock.calls[1][0]).toBe(`/api/backend/owner/properties/10/${calendar}/operations/${operationId}/undo`);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ reviewHash: response.reviewHash });
});

it.each([applyInventoryUndo, applyPricingUndo])("preserves structured stale/conflict responses without touching history", async apply => {
  const body = { message: "بررسی مجدد لازم است", code: "PricingUndoReviewChanged", preview: { canUndo: false } };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 409 })));
  const error = await apply(10, operationId, "A".repeat(64)).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(ApiRequestError); expect(error).toMatchObject({ status: 409, body });
});
