import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getInventoryOperationDetails, getPricingOperationDetails, setToken } from "@/lib/owner-api";

beforeEach(() => setToken("test-token"));
afterEach(() => vi.unstubAllGlobals());
it.each([["inventory", getInventoryOperationDetails], ["pricing", getPricingOperationDetails]] as const)("reads paginated %s details through the existing authenticated client", async (kind, get) => {
  const response = { detailsAvailable: false, items: [], page: 2, pageSize: 25 };
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(response)));
  vi.stubGlobal("fetch", fetch); const signal = new AbortController().signal;
  await expect(get(10, "operation/id", 2, signal)).resolves.toEqual(response);
  expect(fetch.mock.calls[0][0]).toBe(`/api/backend/owner/properties/10/${kind}/operations/operation%2Fid?page=2&pageSize=25`);
  expect(fetch.mock.calls[0][1]).toMatchObject({ signal, headers: { Authorization: "Bearer test-token" } });
  expect(fetch.mock.calls[0][1].body).toBeUndefined();
});
