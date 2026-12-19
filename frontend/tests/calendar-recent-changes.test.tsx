import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CalendarRecentChanges } from "@/components/owner/CalendarRecentChanges";
import { InventoryRecentChangesPanel } from "@/components/owner/InventoryRecentChangesPanel";
import { useCalendarOperationHistory } from "@/components/owner/useCalendarOperationHistory";
import { readCalendarOperationHistory, recordSuccessfulCalendarOperation, synchronizeCalendarHistoryUser } from "@/lib/calendar-operation-history";
import type { InventoryUndoPreview } from "@/lib/owner-api";

const mocks = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn(), pricingPreview: vi.fn(), pricingApply: vi.fn(), refresh: vi.fn(), error: vi.fn() }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: true, loading: false, user: { userId: 7 } }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(),
  previewInventoryUndo: mocks.preview, applyInventoryUndo: mocks.apply, previewPricingUndo: mocks.pricingPreview, applyPricingUndo: mocks.pricingApply }));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scope = { userId: 7, propertyId: 10, calendarType: "inventory" as const };
let operations: ReturnType<typeof useCalendarOperationHistory>;
function Harness({ propertyId = 10, calendarType = "inventory" as "inventory" | "pricing", presentation = "compact" as "compact" | "inventory", panel = false }) {
  operations = useCalendarOperationHistory(propertyId, calendarType, "Iranian", mocks.refresh);
  const context = calendarType === "inventory" ? { propertyId, calendarType } : { propertyId, calendarType, guestType: "Iranian" as const };
  return panel ? <InventoryRecentChangesPanel history={operations} propertyId={propertyId} /> : <CalendarRecentChanges history={operations} context={context} presentation={presentation} />;
}
function preview(propertyId: number, operationId: string): InventoryUndoPreview {
  return { propertyId, operationId, canUndo: true, reviewHash: "A".repeat(64), conflicts: [],
    cells: [{ roomTypeId: 20, date: "2035-04-01", restoreRecordExists: true, configuredCapacity: 1, status: "Available", isClosed: false }] };
}
async function record(n: number) {
  await act(async () => {
    const task = operations.startWrite()!;
    try { await task.record(id(n), "inventoryUpdate"); } finally { task.finish(); }
  });
}
const hold = () => {
  const button = screen.getByRole("button", { name: "بازگشت آخرین تغییر" });
  fireEvent.keyDown(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(3000));
  return button;
};
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear(); synchronizeCalendarHistoryUser(7); vi.useFakeTimers();
  mocks.preview.mockImplementation(async (property, op) => preview(property, op));
  mocks.pricingPreview.mockImplementation(async (property, op) => ({ ...preview(property, op),
    cells: preview(property, op).cells.map(cell => ({ ...cell, guestType: op === id(1) ? "Foreign" : "Iranian" })) }));
  mocks.apply.mockImplementation(async (_property, op) => ({ operationId: op, undoOperationId: id(99) }));
  mocks.pricingApply.mockImplementation(async (_property, op) => ({ operationId: op, undoOperationId: id(99) }));
  mocks.refresh.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

it.each([
  ["inventory", "inventory"], ["pricing", "inventory"], ["inventory", "compact"], ["pricing", "compact"],
] as const)("keeps %s/%s Undo square, icon-only and accessible with its approved 16px icon", async (calendarType, presentation) => {
  render(<Harness calendarType={calendarType} presentation={presentation} />);
  await act(async () => {
    const task = operations.startWrite()!;
    try { await task.record(id(2), calendarType === "inventory" ? "inventoryUpdate" : "pricingUpdate"); }
    finally { task.finish(); }
  });
  const label = presentation === "inventory" ? "بازگردانی" : "بازگشت آخرین تغییر";
  const button = screen.getByRole("button", { name: label });
  const icon = button.querySelector<HTMLElement>('[style*="mask"]')!;
  expect(icon.style.mask).toContain("/svgs/arrow-u-turn-up-left.svg");
  expect(icon.className).not.toContain("mirrorInRtl");
  expect(icon.style.getPropertyValue("--kooch-icon-size")).toBe("1rem");
  expect(icon.style.width).toBe("16px");
  expect(icon.style.height).toBe("16px");
  expect(icon.className).not.toMatch(/\b[hw]-6\b/);
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(button.className).toContain("h-9 w-9 min-w-0");
  expect(button.className).toContain("!p-0");
  expect(button.className).toContain("[@media(pointer:coarse)]:w-11");
  expect(within(button).getByText(label).className).toBe("sr-only");
  expect(button.className).toContain("items-center");
  expect(button.style.gap).toBe("0px");
  const tooltip = document.getElementById(button.getAttribute("aria-describedby")!.split(" ")[0])!;
  expect(tooltip.getAttribute("role")).toBe("tooltip");
  expect(tooltip.textContent).toBe("بازگردانی");
  expect(tooltip.className).toContain("group-hover:visible");
  expect(tooltip.className).toContain("group-focus-within:visible");
  fireEvent.mouseEnter(button.parentElement!);
  act(() => button.focus());
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole("list").className).toContain("text-[11px]");
  expect(screen.getByRole("list").className).toContain("flex-1");
  const buttonCss = readFileSync("components/KoochButton.module.css", "utf8");
  expect(buttonCss).toMatch(/\.content\s*\{[^}]*align-items: center;[^}]*gap: inherit;/);
  expect(button.style.getPropertyValue("--kooch-hold-progress-color")).toBe(presentation === "inventory" ? "var(--primary)" : "");
  mocks.preview.mockClear(); mocks.pricingPreview.mockClear();
  fireEvent.keyDown(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(2999));
  expect(mocks.preview).not.toHaveBeenCalled();
  expect(mocks.pricingPreview).not.toHaveBeenCalled();
  fireEvent.keyUp(button, { key: "Enter" });
});

it("keeps panel motion local, reversible, semantic and reduced-motion aware", () => {
  const css = readFileSync("components/owner/InventoryRecentChangesPanel.module.css", "utf8");
  expect(css).toContain("clip-path: inset(0 100% 0 0)");
  expect(css).toContain('.root[data-open="true"] .panel { clip-path: inset(0)');
  expect(css).toContain("260ms ease");
  expect(css).toContain("position: relative");
  expect(css).toContain("max-width: 22rem");
  expect(css).toContain("width: 1.5rem; height: 1.5rem");
  expect(css).toContain("prefers-reduced-motion: reduce");
  expect(css).toContain("transition: none");
  expect(css).toContain("var(--card)");
  expect(css).toContain("var(--primary)");
});

it.each(["inventory", "pricing"] as const)("keeps the %s icon-only button square while Undo is pending", async calendarType => {
  render(<Harness calendarType={calendarType} presentation="inventory" />);
  await act(async () => {
    const task = operations.startWrite()!;
    try { await task.record(id(2), calendarType === "inventory" ? "inventoryUpdate" : "pricingUpdate"); }
    finally { task.finish(); }
  });
  let respond!: (value: InventoryUndoPreview) => void;
  const pending = new Promise<InventoryUndoPreview>(resolve => { respond = resolve; });
  if (calendarType === "inventory") mocks.preview.mockReturnValueOnce(pending);
  else mocks.pricingPreview.mockReturnValueOnce(pending);
  const button = screen.getByRole("button", { name: "بازگردانی" });
  const classes = button.className;
  fireEvent.keyDown(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByRole("button", { name: "در حال بازگردانی..." })).toBe(button);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(button.className).toBe(classes);
  expect(within(button).getByText("در حال بازگردانی...").className).toBe("sr-only");
  expect(button.querySelector(".animate-spin")).toBeTruthy();
  await act(async () => {
    const result = preview(10, id(2));
    respond(calendarType === "pricing" ? { ...result, cells: result.cells.map(cell => ({ ...cell, guestType: "Iranian" })) } : result);
  });
  expect(calendarType === "inventory" ? mocks.apply : mocks.pricingApply).toHaveBeenCalledOnce();
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("slides inventory history with one morphing trigger, safe hidden controls and Escape/outside dismissal", async () => {
  render(<Harness panel />); await record(1);
  const trigger = screen.getByRole("button", { name: "تغییرات اخیر" });
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  expect(panel.hasAttribute("inert")).toBe(true);
  expect(screen.queryByRole("button", { name: "بازگردانی" })).toBeNull();
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.parentElement?.getAttribute("data-open")).toBe("true");
  expect(screen.getByRole("button", { name: "بستن تغییرات اخیر" })).toBe(trigger);
  expect(screen.getByRole("button", { name: "بازگردانی" })).toBeTruthy();
  expect(panel.hasAttribute("inert")).toBe(false);
  fireEvent.pointerDown(panel);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("list").className).toContain("overflow-y-auto");
  fireEvent.click(trigger);
  expect(trigger.parentElement?.getAttribute("data-open")).toBe("false");
  fireEvent.click(trigger); fireEvent.keyDown(panel, { key: "Escape" });
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger); fireEvent.pointerDown(document.body);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("records authoritative unique cell counts, shows three newest entries and restores history on remount", async () => {
  mocks.preview.mockImplementation(async (property, op) => ({ ...preview(property, op), cells: [...preview(property, op).cells, ...preview(property, op).cells] }));
  const view = render(<Harness />);
  for (let n = 1; n <= 4; n++) { await record(n); act(() => vi.advanceTimersByTime(1000)); }
  const list = screen.getByRole("list"); expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  expect(readCalendarOperationHistory(scope).map(item => item.operationId)).toEqual([id(4), id(3), id(2), id(1)]);
  expect(readCalendarOperationHistory(scope)[0].affectedRoomDayCount).toBe(1);
  view.unmount(); render(<Harness />); expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("keeps all inventory entries in a three-row scroll area with primary hold progress and unchanged Undo", async () => {
  render(<Harness presentation="inventory" />);
  for (let n = 1; n <= 4; n++) { await record(n); act(() => vi.advanceTimersByTime(1000)); }
  const list = screen.getByRole("list", { name: "فهرست تغییرات اخیر" });
  expect(list.className).toContain("max-h-[4.5rem]");
  expect(list.className).toContain("overflow-y-auto");
  expect(list.tabIndex).toBe(0);
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(4);
  expect(rows.map(row => row.querySelector("[aria-label^='ردیف']")?.textContent)).toEqual(["۱", "۲", "۳", "۴"]);
  expect(rows.every(row => row.className.includes("h-6") && row.firstElementChild?.className.includes("grid-cols-"))).toBe(true);
  expect(readCalendarOperationHistory(scope).map(item => item.operationId)).toEqual([id(4), id(3), id(2), id(1)]);
  mocks.preview.mockClear();
  const button = screen.getByRole("button", { name: "بازگردانی" });
  expect(list.querySelector("time")).toBeNull();
  expect(readCalendarOperationHistory(scope)[0].recordedAt).toBeTruthy();
  expect(screen.getByText("هر بازگردانی آخرین تغییر را برمی‌گرداند.")).toBeTruthy();
  expect(button.parentElement?.nextElementSibling?.contains(list)).toBe(true);
  const explanation = screen.getByText("هر بازگردانی آخرین تغییر را برمی‌گرداند.");
  expect(explanation.parentElement?.getAttribute("aria-label")).toBe("تغییرات اخیر تقویم");
  expect(explanation.className).toContain("absolute bottom-0 right-0");
  expect(explanation.className).toContain("text-[10px]");
  expect(explanation.className).toContain("text-muted-foreground");
  expect(explanation.parentElement?.className).toContain("relative");
  expect(explanation.parentElement?.className).toContain("pb-4");
  expect(button.textContent).not.toContain("در حال بازگردانی");
  expect(button.className).toContain("h-9 w-9 min-w-0");
  expect(button.style.getPropertyValue("--kooch-hold-progress-color")).toBe("var(--primary)");
  fireEvent.keyDown(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(2999)); expect(mocks.preview).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(1); });
  expect(mocks.apply).toHaveBeenCalledTimes(1);
  expect(mocks.apply.mock.calls[0][1]).toBe(id(4));
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  expect(within(list).getAllByRole("listitem").map(row => row.querySelector("[aria-label^='ردیف']")?.textContent)).toEqual(["۱", "۲", "۳"]);
});

it("binds hold, preview, apply and refresh to one latest operation and blocks concurrent writes/duplicates", async () => {
  render(<Harness />); await record(1); await record(2); mocks.preview.mockClear();
  let respond!: (value: InventoryUndoPreview) => void;
  mocks.preview.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  const button = screen.getByRole("button", { name: "بازگشت آخرین تغییر" });
  fireEvent.keyDown(button, { key: "Enter" }); act(() => vi.advanceTimersByTime(2999)); expect(mocks.preview).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(button.hasAttribute("disabled")).toBe(true); expect(screen.getByRole("button", { name: "در حال بازگردانی..." })).toBe(button);
  expect(operations.startWrite()).toBeNull(); fireEvent.click(button);
  await act(async () => { respond(preview(10, id(2))); });
  expect(mocks.preview).toHaveBeenCalledTimes(1); expect(mocks.apply).toHaveBeenCalledTimes(1);
  expect(mocks.apply).toHaveBeenCalledWith(10, id(2), "A".repeat(64), expect.any(AbortSignal));
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  expect(readCalendarOperationHistory(scope).map(item => item.operationId)).toEqual([id(1)]);
  await act(async () => { hold(); }); expect(readCalendarOperationHistory(scope)).toEqual([]);
  expect(mocks.apply.mock.calls[1][1]).toBe(id(1));
});

it("does not request Undo after early release and does not skip a conflicting latest operation", async () => {
  render(<Harness />); await record(1); await record(2); mocks.preview.mockClear();
  const button = screen.getByRole("button", { name: "بازگشت آخرین تغییر" }); fireEvent.keyDown(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(1000)); fireEvent.keyUp(button, { key: "Enter" });
  act(() => vi.advanceTimersByTime(3000)); expect(mocks.preview).not.toHaveBeenCalled();
  mocks.preview.mockResolvedValueOnce({ ...preview(10, id(2)), canUndo: false, reviewHash: null, conflicts: [{ message: "موجودی تغییر کرده است." }] });
  await act(async () => { hold(); });
  expect(mocks.error).toHaveBeenCalledWith("موجودی تغییر کرده است."); expect(mocks.apply).not.toHaveBeenCalled();
  expect(readCalendarOperationHistory(scope)).toHaveLength(2); expect(mocks.preview).toHaveBeenCalledTimes(1);
});

it.each(["اطلاعات بررسی تغییر کرده است.", "ارتباط برقرار نشد."])("preserves history and never retries an apply failure: %s", async message => {
  render(<Harness />); await record(1); mocks.preview.mockClear(); mocks.apply.mockRejectedValueOnce(new Error(message));
  await act(async () => { hold(); });
  expect(readCalendarOperationHistory(scope)).toHaveLength(1); expect(mocks.error).toHaveBeenCalledWith(message);
  expect(mocks.preview).toHaveBeenCalledTimes(1); expect(mocks.apply).toHaveBeenCalledTimes(1); expect(mocks.refresh).not.toHaveBeenCalled();
});

it("aborts old-scope preview and rejects late responses even after returning to the original scope", async () => {
  const view = render(<Harness />); await record(1);
  let respond!: (value: InventoryUndoPreview) => void;
  mocks.preview.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; })); hold();
  view.rerender(<Harness propertyId={11} />); expect(screen.queryByRole("list")).toBeNull();
  view.rerender(<Harness propertyId={10} />);
  await act(async () => { respond(preview(10, id(1))); });
  expect(mocks.apply).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled();
  expect(readCalendarOperationHistory(scope)).toHaveLength(1);
});

it("isolates pricing destination history and uses pricing Undo without touching inventory history", async () => {
  render(<Harness calendarType="pricing" />);
  await act(async () => { const task = operations.startWrite()!; await task.record(id(1), "pricingCopy", "Foreign"); task.finish(); });
  expect(screen.queryByRole("list")).toBeNull(); expect(readCalendarOperationHistory({ ...scope, calendarType: "pricing", guestType: "Foreign" })[0].kind).toBe("pricingCopy");
  await act(async () => { const task = operations.startWrite()!; await task.record(id(2), "pricingUpdate"); task.finish(); });
  await act(async () => { hold(); });
  expect(mocks.pricingApply).toHaveBeenCalledWith(10, id(2), "A".repeat(64), expect.any(AbortSignal));
  expect(mocks.apply).not.toHaveBeenCalled();
});

it("does not treat failed metadata reads/no-op IDs as failed writes or fabricate counts", async () => {
  render(<Harness />); mocks.preview.mockRejectedValueOnce(new Error("offline")); await record(1);
  expect(readCalendarOperationHistory(scope)).toEqual([]); expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("تغییر ذخیره شد"));
  mocks.preview.mockClear();
  await act(async () => { const task = operations.startWrite()!; await task.record(null, "inventoryUpdate"); task.finish(); });
  expect(mocks.preview).not.toHaveBeenCalled();
});

it("removes a committed Undo even if the subsequent authoritative refresh fails", async () => {
  render(<Harness />); await record(1); mocks.refresh.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { hold(); }); expect(readCalendarOperationHistory(scope)).toEqual([]);
  expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("بازگردانی انجام شد"));
});

it("does not apply when the latest operation changes while its preview is pending", async () => {
  render(<Harness />); await record(1);
  let respond!: (value: InventoryUndoPreview) => void;
  mocks.preview.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; })); hold();
  recordSuccessfulCalendarOperation(scope, { operationId: id(2), kind: "inventoryUpdate", affectedCells: preview(10, id(2)).cells });
  await act(async () => { respond(preview(10, id(1))); });
  expect(mocks.apply).not.toHaveBeenCalled(); expect(readCalendarOperationHistory(scope)).toHaveLength(2);
});

it("rejects a pricing preview for a different guest type even if its operation and property match", async () => {
  render(<Harness calendarType="pricing" />);
  await act(async () => { const task = operations.startWrite()!; await task.record(id(2), "pricingUpdate"); task.finish(); });
  mocks.pricingPreview.mockResolvedValueOnce({ ...preview(10, id(2)), cells: preview(10, id(2)).cells.map(cell => ({ ...cell, guestType: "Foreign" })) });
  await act(async () => { hold(); }); expect(mocks.pricingApply).not.toHaveBeenCalled();
  expect(readCalendarOperationHistory({ ...scope, calendarType: "pricing", guestType: "Iranian" })).toHaveLength(1);
  expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("نوع مهمان"));
});
