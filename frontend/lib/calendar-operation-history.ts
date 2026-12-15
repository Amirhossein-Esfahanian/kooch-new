import type { CalendarUndoResult, PricingGuestType } from "@/lib/owner-api";

export type CalendarHistoryScope = { userId: number; propertyId: number } & (
  | { calendarType: "inventory" }
  | { calendarType: "pricing"; guestType: PricingGuestType }
);
export type CalendarOperationKind = "inventoryUpdate" | "pricingUpdate" | "pricingCopy";
export interface CalendarHistoryOperation {
  operationId: string;
  kind: CalendarOperationKind;
  recordedAt: string;
  affectedRoomDayCount: number;
}
interface ScopeHistory {
  lastSuccessfulAt: number;
  operations: CalendarHistoryOperation[];
  recentOperationIds: string[];
}
interface HistoryStore {
  version: 1;
  userId: number;
  scopes: Record<string, ScopeHistory>;
}

const storageKey = "kooch:calendar-operation-history:v1";
const limit = 10;
const expiryMs = 30 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const positiveId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const validId = (value: unknown): value is string => typeof value === "string" && uuid.test(value) && !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function scopeKey(scope: CalendarHistoryScope) {
  if (!positiveId(scope.userId) || !positiveId(scope.propertyId)) return null;
  if (scope.calendarType === "inventory") return `inventory:${scope.propertyId}`;
  if (scope.calendarType === "pricing" && (scope.guestType === "Iranian" || scope.guestType === "Foreign"))
    return `pricing:${scope.propertyId}:${scope.guestType}`;
  return null;
}

function validKind(kind: unknown, key: string): kind is CalendarOperationKind {
  return key.startsWith("inventory:") ? kind === "inventoryUpdate" : kind === "pricingUpdate" || kind === "pricingCopy";
}

function readStore(): HistoryStore | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== 1 || !positiveId(parsed.userId) || !isObject(parsed.scopes)) throw new Error("Invalid history");
    const scopes: Record<string, ScopeHistory> = {};
    for (const [key, value] of Object.entries(parsed.scopes)) {
      if (!/^(inventory:[1-9]\d*|pricing:[1-9]\d*:(Iranian|Foreign))$/.test(key) || !isObject(value) ||
          typeof value.lastSuccessfulAt !== "number" || !Number.isFinite(value.lastSuccessfulAt) ||
          value.lastSuccessfulAt > Date.now() || !Array.isArray(value.operations) || value.operations.length > limit ||
          !Array.isArray(value.recentOperationIds) || value.recentOperationIds.length > limit) throw new Error("Invalid scope");
      if (Date.now() - value.lastSuccessfulAt >= expiryMs) continue;
      const operations: CalendarHistoryOperation[] = [];
      for (const operation of value.operations) {
        if (!isObject(operation) || !validId(operation.operationId) || !validKind(operation.kind, key) ||
            typeof operation.recordedAt !== "string" || !Number.isFinite(Date.parse(operation.recordedAt)) ||
            Date.parse(operation.recordedAt) > value.lastSuccessfulAt || !positiveId(operation.affectedRoomDayCount)) throw new Error("Invalid operation");
        // Explicit allowlist: never carry restoration values or arbitrary summaries back into storage.
        operations.push({ operationId: operation.operationId.toLowerCase(), kind: operation.kind,
          recordedAt: operation.recordedAt, affectedRoomDayCount: operation.affectedRoomDayCount });
      }
      if (new Set(operations.map(operation => operation.operationId)).size !== operations.length ||
          !value.recentOperationIds.every(validId)) throw new Error("Invalid revisions");
      scopes[key] = { lastSuccessfulAt: value.lastSuccessfulAt, operations,
        recentOperationIds: value.recentOperationIds.map(id => id.toLowerCase()) };
    }
    return { version: 1, userId: parsed.userId, scopes };
  } catch {
    clearCalendarOperationHistory();
    return null;
  }
}

function writeStore(store: HistoryStore) {
  try { sessionStorage.setItem(storageKey, JSON.stringify(store)); return true; }
  catch { return false; } // Storage is optional; never turn a completed server write into a UI failure.
}

export function clearCalendarOperationHistory() {
  try { sessionStorage.removeItem(storageKey); } catch { /* Blocked storage/SSR: history is unavailable. */ }
}

/** Call only with the accepted /auth/me identity, not a token claim or an operation callback. */
export function synchronizeCalendarHistoryUser(userId: number | null) {
  if (!positiveId(userId)) { clearCalendarOperationHistory(); return; }
  const store = readStore();
  if (store?.userId !== userId) {
    clearCalendarOperationHistory();
    writeStore({ version: 1, userId, scopes: {} });
  }
}

export function readCalendarOperationHistory(scope: CalendarHistoryScope): CalendarHistoryOperation[] {
  const key = scopeKey(scope);
  if (!key) return [];
  const store = readStore();
  return store?.userId === scope.userId ? store.scopes[key]?.operations ?? [] : [];
}

export function latestCalendarOperation(scope: CalendarHistoryScope) {
  return readCalendarOperationHistory(scope)[0] ?? null;
}

/** Call after a committed write; affectedCells must be the actual changed cells from its server Undo preview. */
export function recordSuccessfulCalendarOperation(scope: CalendarHistoryScope, operation: {
  operationId: string | null | undefined;
  kind: CalendarOperationKind;
  affectedCells: readonly { roomTypeId: number; date: string }[];
}) {
  const key = scopeKey(scope);
  if (!key || !validId(operation.operationId) || !validKind(operation.kind, key) || !operation.affectedCells.length ||
      operation.affectedCells.some(cell => !positiveId(cell.roomTypeId) || !/^\d{4}-\d{2}-\d{2}$/.test(cell.date))) return false;
  const store = readStore();
  if (store?.userId !== scope.userId) return false; // A late callback cannot recreate a logged-out/other user's history.
  const now = Date.now();
  const history = store.scopes[key] ?? { lastSuccessfulAt: now, operations: [], recentOperationIds: [] };
  const id = operation.operationId.toLowerCase();
  if (history.recentOperationIds.includes(id) || history.operations.some(item => item.operationId === id)) return false;
  history.operations.unshift({ operationId: id, kind: operation.kind, recordedAt: new Date(now).toISOString(),
    affectedRoomDayCount: new Set(operation.affectedCells.map(cell => `${cell.roomTypeId}:${cell.date}`)).size });
  history.operations = history.operations.slice(0, limit);
  history.recentOperationIds = [id, ...history.recentOperationIds].slice(0, limit);
  history.lastSuccessfulAt = now;
  store.scopes[key] = history;
  return writeStore(store);
}

/** Only a successful server apply result may pop the latest entry; never pop on preview, conflict or cancellation. */
export function removeLatestCalendarOperation(scope: CalendarHistoryScope, result: CalendarUndoResult) {
  const key = scopeKey(scope);
  if (!key || !validId(result.operationId) || !validId(result.undoOperationId) ||
      result.operationId.toLowerCase() === result.undoOperationId.toLowerCase()) return false;
  const store = readStore();
  const history = store?.userId === scope.userId ? store.scopes[key] : null;
  if (!store || !history || history.operations[0]?.operationId !== result.operationId.toLowerCase()) return false;
  history.operations.shift();
  history.lastSuccessfulAt = Date.now();
  return writeStore(store);
}
