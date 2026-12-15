import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCalendarOperationHistory, latestCalendarOperation, readCalendarOperationHistory,
  recordSuccessfulCalendarOperation, removeLatestCalendarOperation, synchronizeCalendarHistoryUser,
  type CalendarHistoryScope,
} from "@/lib/calendar-operation-history";
import { clearToken, notifySessionRevoked, resetSessionRevocationStateForTests } from "@/lib/auth-session";

const inventory: CalendarHistoryScope = { userId: 1, propertyId: 10, calendarType: "inventory" };
const pricing: CalendarHistoryScope = { userId: 1, propertyId: 10, calendarType: "pricing", guestType: "Iranian" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cells = [{ roomTypeId: 20, date: "2026-12-20" }];
const record = (n: number, scope: CalendarHistoryScope = inventory) => recordSuccessfulCalendarOperation(scope, {
  operationId: id(n), kind: scope.calendarType === "inventory" ? "inventoryUpdate" : "pricingUpdate", affectedCells: cells,
});

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); resetSessionRevocationStateForTests();
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
  synchronizeCalendarHistoryUser(1);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("calendar operation history", () => {
  it("isolates property, calendar type, pricing guest type and user", () => {
    record(1); record(2, pricing);
    const foreign: CalendarHistoryScope = { ...pricing, guestType: "Foreign" };
    record(3, foreign); record(4, { ...inventory, propertyId: 11 });
    expect(latestCalendarOperation(inventory)?.operationId).toBe(id(1));
    expect(latestCalendarOperation(pricing)?.operationId).toBe(id(2));
    expect(latestCalendarOperation(foreign)?.operationId).toBe(id(3));
    expect(latestCalendarOperation({ ...inventory, propertyId: 11 })?.operationId).toBe(id(4));
    expect(readCalendarOperationHistory({ ...inventory, userId: 2 })).toEqual([]);
    expect(record(5, { ...inventory, userId: 2 })).toBe(false);
    expect(latestCalendarOperation(inventory)?.operationId).toBe(id(1));
  });

  it("persists across module reloads, navigation and month changes without a month key", async () => {
    record(1); vi.resetModules();
    const reloaded = await import("@/lib/calendar-operation-history");
    reloaded.synchronizeCalendarHistoryUser(1);
    expect(reloaded.latestCalendarOperation({ ...inventory })?.operationId).toBe(id(1));
    expect(reloaded.readCalendarOperationHistory(inventory)).toEqual(readCalendarOperationHistory(inventory));
  });

  it("keeps at most ten operations newest first per scope", () => {
    for (let n = 1; n <= 12; n++) { vi.advanceTimersByTime(1); expect(record(n)).toBe(true); }
    expect(readCalendarOperationHistory(inventory).map(operation => operation.operationId)).toEqual(
      Array.from({ length: 10 }, (_, index) => id(12 - index)),
    );
    expect(readCalendarOperationHistory(pricing)).toEqual([]);
  });

  it("counts unique actual room/day coordinates, not dates multiplied by rooms", () => {
    const actual = Array.from({ length: 30 }, (_, index) => ({ roomTypeId: 20, date: `2026-12-${String(index + 1).padStart(2, "0")}` }));
    actual.push(...[20, 21, 22, 23].map(roomTypeId => ({ roomTypeId, date: "2026-12-01" })));
    expect(recordSuccessfulCalendarOperation(inventory, { operationId: id(1), kind: "inventoryUpdate", affectedCells: actual })).toBe(true);
    expect(latestCalendarOperation(inventory)?.affectedRoomDayCount).toBe(33);
  });

  it("does not persist restoration values, coordinates, arbitrary text, tokens or review hashes", () => {
    const operation = { operationId: id(1), kind: "inventoryUpdate" as const,
      affectedCells: [{ ...cells[0], basePrice: 999, before: { capacity: 4 } }],
      token: "sensitive", reviewHash: "secret", summary: "guest identity" };
    recordSuccessfulCalendarOperation(inventory, operation);
    const raw = sessionStorage.getItem("kooch:calendar-operation-history:v1")!;
    for (const hidden of ["affectedCells", "roomTypeId", "basePrice", "before", "token", "reviewHash", "summary", "guest identity"])
      expect(raw).not.toContain(hidden);
    expect(latestCalendarOperation(inventory)).toEqual({ operationId: id(1), kind: "inventoryUpdate",
      recordedAt: "2026-12-15T10:00:00.000Z", affectedRoomDayCount: 1 });
  });

  it("expires exactly after thirty minutes; reads and duplicates do not extend expiry", () => {
    record(1); vi.advanceTimersByTime(29 * 60_000);
    expect(record(1)).toBe(false); expect(latestCalendarOperation(inventory)).not.toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(readCalendarOperationHistory(inventory)).toEqual([]);
    expect(record(2)).toBe(true); expect(readCalendarOperationHistory(inventory)).toHaveLength(1);
  });

  it("only successful related writes refresh their scope's inactivity clock", () => {
    record(1); record(2, pricing); vi.advanceTimersByTime(29 * 60_000); record(3);
    vi.advanceTimersByTime(60_000);
    expect(readCalendarOperationHistory(pricing)).toEqual([]);
    expect(readCalendarOperationHistory(inventory)).toHaveLength(2);
  });

  it("pops only the latest operation after a valid confirmed Undo result and refreshes activity", () => {
    record(1); record(2); vi.advanceTimersByTime(29 * 60_000);
    expect(removeLatestCalendarOperation(inventory, { operationId: id(1), undoOperationId: id(90) })).toBe(false);
    expect(removeLatestCalendarOperation(inventory, { operationId: id(2), undoOperationId: id(2) })).toBe(false);
    expect(removeLatestCalendarOperation(inventory, { operationId: id(2), undoOperationId: id(90) })).toBe(true);
    expect(latestCalendarOperation(inventory)?.operationId).toBe(id(1));
    expect(record(2)).toBe(false); // A delayed success callback must not reinsert the just-undone operation.
    expect(removeLatestCalendarOperation(inventory, { operationId: id(2), undoOperationId: id(90) })).toBe(false);
    vi.advanceTimersByTime(60_000); expect(latestCalendarOperation(inventory)?.operationId).toBe(id(1));
    expect(removeLatestCalendarOperation(inventory, { operationId: id(1), undoOperationId: id(91) })).toBe(true);
    expect(latestCalendarOperation(inventory)).toBeNull();
  });

  it("deduplicates UUID case variants without reordering or refreshing activity", () => {
    const operationId = "ABCDEF00-1234-4321-8000-123456789012";
    recordSuccessfulCalendarOperation(inventory, { operationId, kind: "inventoryUpdate", affectedCells: cells });
    vi.advanceTimersByTime(1000);
    expect(recordSuccessfulCalendarOperation(inventory, { operationId: operationId.toLowerCase(), kind: "inventoryUpdate", affectedCells: cells })).toBe(false);
    expect(readCalendarOperationHistory(inventory)).toHaveLength(1);
  });

  it.each([null, undefined, "", "bad", "00000000-0000-0000-0000-000000000000"])("does not record failed/no-op/cancelled IDs: %s", operationId => {
    expect(recordSuccessfulCalendarOperation(inventory, { operationId, kind: "inventoryUpdate", affectedCells: cells })).toBe(false);
    expect(readCalendarOperationHistory(inventory)).toEqual([]);
  });

  it("rejects empty scope, wrong operation kind and empty/invalid affected cells", () => {
    expect(record(1, { ...inventory, propertyId: 0 })).toBe(false);
    expect(recordSuccessfulCalendarOperation(inventory, { operationId: id(1), kind: "pricingCopy", affectedCells: cells })).toBe(false);
    for (const affectedCells of [[], [{ roomTypeId: 0, date: "2026-12-20" }], [{ roomTypeId: 1, date: "invalid" }]])
      expect(recordSuccessfulCalendarOperation(inventory, { operationId: id(1), kind: "inventoryUpdate", affectedCells })).toBe(false);
  });

  it("clears on logout, revocation and account switch, but not same-account synchronization", () => {
    record(1); synchronizeCalendarHistoryUser(1); expect(latestCalendarOperation(inventory)).not.toBeNull();
    clearToken(); expect(latestCalendarOperation(inventory)).toBeNull(); expect(record(2)).toBe(false);
    synchronizeCalendarHistoryUser(1); record(2); notifySessionRevoked(); expect(latestCalendarOperation(inventory)).toBeNull();
    synchronizeCalendarHistoryUser(1); record(3); synchronizeCalendarHistoryUser(2);
    expect(record(4)).toBe(false); expect(readCalendarOperationHistory(inventory)).toEqual([]);
    synchronizeCalendarHistoryUser(1); expect(readCalendarOperationHistory(inventory)).toEqual([]);
    record(5); synchronizeCalendarHistoryUser(null); expect(readCalendarOperationHistory(inventory)).toEqual([]);
  });

  it.each(["{", "null", "[]", '{"version":2}', '{"version":1,"userId":1,"scopes":{"inventory:10":{}}}'])("discards corrupt storage safely: %s", raw => {
    sessionStorage.setItem("kooch:calendar-operation-history:v1", raw);
    expect(readCalendarOperationHistory(inventory)).toEqual([]);
    expect(sessionStorage.getItem("kooch:calendar-operation-history:v1")).toBeNull();
    synchronizeCalendarHistoryUser(1); expect(record(1)).toBe(true);
  });

  it("does not expose mutations of returned objects or arrays as stored history changes", () => {
    record(1); const history = readCalendarOperationHistory(inventory); history[0].affectedRoomDayCount = 100; history.pop();
    expect(latestCalendarOperation(inventory)?.affectedRoomDayCount).toBe(1);
  });

  it("fails safely when storage is unavailable or writes exceed quota", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota"); });
    expect(record(1)).toBe(false); expect(latestCalendarOperation(inventory)).toBeNull();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("Blocked"); });
    expect(() => synchronizeCalendarHistoryUser(2)).not.toThrow();
    expect(() => clearCalendarOperationHistory()).not.toThrow(); expect(readCalendarOperationHistory(inventory)).toEqual([]);
    vi.stubGlobal("sessionStorage", undefined); expect(record(1)).toBe(false);
  });
});
