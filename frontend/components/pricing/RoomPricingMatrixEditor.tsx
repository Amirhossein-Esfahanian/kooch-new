"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { calendarSelectionDomain, pruneCalendarKeys } from "@/lib/calendar-selection";
import { useCalendarCellInteraction } from "@/lib/use-calendar-cell-interaction";
import {
  CalendarGridDay,
  CalendarRangeApplyPayload,
  CalendarSelectionEditor,
} from "@/components/CalendarRangeGridEditor";
import { KoochConfirmDialog } from "@/components/KoochConfirmDialog";
import { KoochButton } from "@/components/KoochButton";
import { RoomPricingCalendar } from "./RoomPricingCalendar";
import type { AvailabilityStatus } from "@/lib/owner-api";

type PricingMatrixRoom = {
  id: number | string;
  label: string;
  totalInventory?: number;
  isActive?: boolean;
};

function formatPrice(value: number) {
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(
    value,
  );
}

function toPersianNumber(value: string | number) {
  return new Intl.NumberFormat("fa-IR", { useGrouping: false }).format(
    Number(value),
  );
}

function toPersianDigits(value: string | number) {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

export interface RoomPricingMatrixEditorProps<
  RowType extends PricingMatrixRoom,
> {
  rows: RowType[]; // rooms (columns)
  days: CalendarGridDay[]; // rows (days)
  getCellValue: (rowId: RowType["id"], date: string) => any;
  onApplyRange: (payload: CalendarRangeApplyPayload) => Promise<void | boolean> | void | boolean;
  /** Optional confirmation gate before applying the selected pricing cells. */
  confirmApplyRange?: (
    payload: CalendarRangeApplyPayload,
  ) => Promise<boolean> | boolean;
  /** Optional action for copying the selected cells between guest pricing types. */
  onCopyPricing?: (payload: CalendarRangeApplyPayload) => Promise<void> | void;
  pricingCurrencyLabel?: string;
  pricingMinValue?: number;
  pricingMaxValue?: number;
  quickPricePresets?: number[];
  pricingCellSize?: string; // e.g. 'w-20 h-12'
  dayColumnSize?: string; // e.g. 'w-32'
  pricingValueResolver?: (value: any) => { basePrice: number };
  /** Blocks selecting a date, for example past days. */
  disabledDateResolver?: (date: string) => boolean;
  /** Marks holidays for destructive/red date styling. */
  holidayDateResolver?: (date: string) => boolean;
  /** Reads the daily sellable inventory used only for the compact matrix ratio. */
  getInventoryValue?: (
    rowId: RowType["id"],
    date: string,
  ) => { availableCount: number; totalInventory: number } | null;
  /** Keeps the matrix footprint stable while prices are loading. */
  loading?: boolean;
  readonly?: boolean;
  childPrice?: number | null;
  extraGuestPrice?: number | null;
  renderCellOverlay?: (row: RowType, date: string) => ReactNode;
  /** Opt-in inventory editing; pricing consumers keep their existing behavior. */
  inventory?: {
    getValue: (rowId: RowType["id"], date: string) => { remainingCapacity: number; status: AvailabilityStatus };
    statusOptions: { value: AvailabilityStatus; label: string }[];
  };
  layout?: "table" | "calendar";
  calendarStartOffset?: number;
  interactionDisabled?: boolean;
  toolbarEnd?: ReactNode;
  /** Optional shared selection when the host reuses another calendar presentation. */
  selectionState?: { value: Set<string>; onChange: Dispatch<SetStateAction<Set<string>>> };
}

export function RoomPricingMatrixEditor<RowType extends PricingMatrixRoom>({
  rows,
  days,
  getCellValue,
  onApplyRange,
  confirmApplyRange,
  onCopyPricing,
  pricingCurrencyLabel,
  pricingMinValue,
  pricingMaxValue,
  quickPricePresets = [],
  pricingCellSize = "w-[6.5rem] min-w-[6.5rem] max-w-[6.5rem]",
  dayColumnSize = "w-[5.25rem] min-w-[5.25rem] max-w-[5.25rem]",
  pricingValueResolver = (v: any) => ({ basePrice: v?.basePrice ?? 0 }),
  disabledDateResolver,
  holidayDateResolver,
  getInventoryValue,
  loading = false,
  readonly = false,
  renderCellOverlay,
  inventory,
  layout = "table",
  calendarStartOffset = 0,
  interactionDisabled = false,
  toolbarEnd,
  selectionState,
}: RoomPricingMatrixEditorProps<RowType>) {
  const [localSelection, setLocalSelection] = useState(() => new Set<string>());
  const storedSelection = selectionState?.value ?? localSelection;
  const setSelection = selectionState?.onChange ?? setLocalSelection;
  const cellInteraction = useCalendarCellInteraction();
  const [editorValue, setEditorValue] = useState<number | "">("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingValue, setPendingValue] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  const [inventoryStatus, setInventoryStatus] = useState<AvailabilityStatus | "">("");
  const matrixRootRef = useRef<HTMLDivElement | null>(null);
  const matrixViewportRef = useRef<HTMLDivElement | null>(null);
  const [matrixViewportHeight, setMatrixViewportHeight] = useState<
    number | null
  >(null);

  const selectionDomain = useMemo(() => calendarSelectionDomain(rows, days, disabledDateResolver, readonly),
    [rows, days, disabledDateResolver, readonly]);
  const selection = useMemo(() => pruneCalendarKeys(storedSelection, selectionDomain), [storedSelection, selectionDomain]);
  useEffect(() => {
    if (selection !== storedSelection) setSelection(selection);
  }, [selection, storedSelection]);
  const selectionScope = [...selection].sort().join(",");
  const latestSelectionScope = useRef(selectionScope);
  latestSelectionScope.current = selectionScope;
  useEffect(() => { setInventoryStatus(""); }, [selectionScope]);
  const selectedItems = useMemo(() => Array.from(selection), [selection]);
  const selectedCells = useMemo(() => {
    return selectedItems
      .map((key) => {
        const [roomId, date] = key.split("|");
        return {
          roomId: isNaN(Number(roomId)) ? roomId : Number(roomId),
          date,
        };
      })
      .filter((cell) => Boolean(cell.date));
  }, [selectedItems]);

  const selectedDayCount = useMemo(() => {
    return new Set(selectedCells.map((cell) => cell.date)).size;
  }, [selectedCells]);

  const selectedRoomLabels = useMemo(() => {
    const selectedRoomIds = new Set(
      selectedCells.map((cell) => String(cell.roomId)),
    );
    return rows
      .filter((row) => selectedRoomIds.has(String(row.id)))
      .map((row) => row.label);
  }, [rows, selectedCells]);

  const selectedValues = useMemo(() => {
    return selectedCells
      .map((cell) => {
        const value = getCellValue(cell.roomId, cell.date);
        return inventory ? inventory.getValue(cell.roomId, cell.date).remainingCapacity : pricingValueResolver(value)?.basePrice ?? 0;
      })
      .filter((value) => Number.isFinite(value));
  }, [selectedCells, getCellValue, pricingValueResolver, inventory]);

  const hasMixedValues =
    selectedValues.length > 0 && new Set(selectedValues).size > 1;
  const currentPrefillValue =
    selectedValues.length > 0 && !hasMixedValues ? selectedValues[0] : null;

  useEffect(() => {
    if (!selectedValues.length) {
      setEditorValue("");
      return;
    }

    if (!hasMixedValues && currentPrefillValue !== null) {
      setEditorValue(currentPrefillValue);
    } else {
      setEditorValue("");
    }
  }, [currentPrefillValue, hasMixedValues, selectedValues.length]);

  useEffect(() => {
    if (selectedItems.length === 0) {
      setPanelOpen(false);
      setLocalError("");
    }
  }, [selectedItems.length]);

  useLayoutEffect(() => {
    const viewport = matrixViewportRef.current;
    if (!viewport) return;

    let frame = 0;
    const updateHeight = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const rect = viewport.getBoundingClientRect();
        const bottomGap = 16;
        const available = Math.floor(window.innerHeight - rect.top - bottomGap);
        setMatrixViewportHeight(Math.max(300, available));
      });
    };

    updateHeight();
    window.addEventListener("resize", updateHeight);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateHeight)
        : null;
    if (matrixRootRef.current) resizeObserver?.observe(matrixRootRef.current);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateHeight);
      resizeObserver?.disconnect();
    };
  }, [loading, rows.length, days.length, layout]);

  useLayoutEffect(() => {
    if (loading) return;
    const viewport = matrixViewportRef.current;
    if (!viewport) return;

    const frame = window.requestAnimationFrame(() => {
      const todayRow = viewport.querySelector<HTMLElement>(
        '[data-pricing-today="true"]',
      );
      if (!todayRow) return;

      const viewportRect = viewport.getBoundingClientRect();
      const rowRect = todayRow.getBoundingClientRect();
      const stickyHeaderHeight =
        viewport
          .querySelector<HTMLElement>("[data-pricing-matrix-header]")
          ?.getBoundingClientRect().height ?? 44;
      const targetTop = Math.max(
        0,
        viewport.scrollTop +
          rowRect.top -
          viewportRect.top -
          stickyHeaderHeight -
          6,
      );
      viewport.scrollTo({ top: targetTop, behavior: "auto" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [days, loading, rows.length, layout]);

  function keyFor(roomId: number | string, date: string) {
    return `${roomId}|${date}`;
  }

  function toggleCell(roomId: number | string, date: string) {
    if (readonly || (inventory && saving) || interactionDisabled) return;
    if (disabledDateResolver?.(date)) return;
    const k = keyFor(roomId, date);
    setSelection((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  function editCell(roomId: number | string, date: string) {
    if (readonly || saving || loading || interactionDisabled || confirmOpen || !selectionDomain.roomIds.has(String(roomId)) || !selectionDomain.dates.has(date)) return;
    setSelection(new Set([keyFor(roomId, date)]));
    const value = getCellValue(roomId, date);
    setEditorValue(inventory ? inventory.getValue(roomId, date).remainingCapacity : pricingValueResolver(value).basePrice);
    setInventoryStatus("");
    setLocalError("");
    setPanelOpen(true);
  }

  function toggleDayRow(date: string) {
    if (readonly || (inventory && saving) || interactionDisabled) return;
    if (disabledDateResolver?.(date)) return;
    setSelection((s) => {
      const next = new Set(s);
      // check selectable cells for the date across rooms
      const selectableKeys = rows
        .filter((r) => !disabledDateResolver?.(date))
        .map((r) => keyFor(r.id, date));
      const allSelected = selectableKeys.every((k) => s.has(k));
      if (allSelected) {
        for (const k of selectableKeys) next.delete(k);
      } else {
        for (const k of selectableKeys) next.add(k);
      }
      return next;
    });
  }

  function toggleRoomColumn(roomId: number | string) {
    if (readonly || (inventory && saving) || interactionDisabled) return;
    setSelection((s) => {
      const next = new Set(s);
      // only consider selectable dates
      const selectableDates = days.filter(
        (d) => !disabledDateResolver?.(d.date),
      );
      const keys = selectableDates.map((d) => keyFor(roomId, d.date));
      const allSelected = keys.every((k) => s.has(k));
      if (allSelected) {
        for (const k of keys) next.delete(k);
      } else {
        for (const k of keys) next.add(k);
      }
      return next;
    });
  }

  function clearSelections() {
    setSelection(new Set());
    setEditorValue("");
    setLocalError("");
    setInventoryStatus("");
  }

  function buildPayloadForApply(value: number): CalendarRangeApplyPayload {
    const items = selectedItems
      .map((key) => {
        const [roomId, date] = key.split("|");
        return {
          rowId: isNaN(Number(roomId)) ? roomId : Number(roomId),
          date,
        };
      })
      .filter((item) => Boolean(item.date))
      .sort(
        (first, second) =>
          String(first.rowId).localeCompare(String(second.rowId)) ||
          first.date.localeCompare(second.date),
      );

    const dates = items.map((item) => item.date).sort();

    return {
      rowId: items[0]?.rowId ?? rows[0]?.id ?? "",
      startDate: dates[0] ?? days[0]?.date ?? "",
      endDate: dates[dates.length - 1] ?? days[days.length - 1]?.date ?? "",
      value,
      ...(inventory ? { status: inventoryStatus || undefined } : { basePrice: value }),
      items,
      selectionRangeCount: items.length,
    } satisfies CalendarRangeApplyPayload;
  }

  async function applyValue(value: number) {
    if (selectedItems.length === 0 || saving) return;
    const payload = buildPayloadForApply(value);
    setSaving(true);
    setLocalError("");
    try {
      if (confirmApplyRange && !(await confirmApplyRange(payload))) return;
      if (latestSelectionScope.current !== selectionScope) return;
      if (await onApplyRange(payload) === false) return;
      toast.success(
        `${inventory ? "موجودی" : "قیمت"} برای ${toPersianNumber(selectedItems.length)} سلول اعمال شد.`,
      );
      if (latestSelectionScope.current === selectionScope) {
        clearSelections();
        setPanelOpen(false);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : inventory ? "اعمال موجودی با خطا مواجه شد." : "اعمال قیمت با خطا مواجه شد.";
      setLocalError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  function isOutlierValue(value: number) {
    if (typeof pricingMinValue === "number" && value < pricingMinValue) {
      return true;
    }
    if (typeof pricingMaxValue === "number" && value > pricingMaxValue) {
      return true;
    }
    return false;
  }

  async function handleApply(value: number) {
    if (!selectedItems.length || !Number.isFinite(value) || interactionDisabled) return;

    // When the parent supplies the authoritative confirmation flow, use it
    // instead of showing this component's legacy outlier dialog as well.
    if (!inventory && !confirmApplyRange && isOutlierValue(value)) {
      setPendingValue(value);
      setConfirmOpen(true);
      return;
    }

    await applyValue(value);
  }

  async function handleCopyPricing() {
    if (!onCopyPricing || selectedItems.length === 0) return;

    const payload = buildPayloadForApply(
      typeof editorValue === "number"
        ? editorValue
        : (currentPrefillValue ?? 0),
    );

    try {
      setLocalError("");
      await onCopyPricing(payload);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "کپی قیمت‌ها انجام نشد.";
      setLocalError(message);
      toast.error(message);
    }
  }

  return (
    <div ref={matrixRootRef} className="mt-5 w-full min-w-0" dir="rtl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-muted-foreground">
          {selectedItems.length > 0
            ? `${toPersianNumber(selectedDayCount)} روز انتخاب شده`
            : inventory ? "برای ویرایش موجودی، سلول‌هایی را انتخاب کنید." : "برای ویرایش قیمت، سلول‌هایی را انتخاب کنید."}
        </div>
        {toolbarEnd}
      </div>

      {layout === "calendar" ? <RoomPricingCalendar startOffset={calendarStartOffset} valueKind={inventory ? "inventory" : "pricing"}
        renderDayOverlay={(room, date) => {
          const row = rows.find(item => Number(item.id) === room.id);
          return row ? renderCellOverlay?.(row, date) : null;
        }} rooms={rows.map(row => ({
          id: Number(row.id), name: row.label,
          selectAll: {
            selected: selectionDomain.dates.size > 0 && [...selectionDomain.dates].every(date => selection.has(keyFor(row.id, date))),
            disabled: readonly || saving || interactionDisabled,
            onToggle: () => toggleRoomColumn(row.id),
          },
          onDaySelect: date => toggleCell(row.id, date),
          onDayEdit: date => editCell(row.id, date),
          days: days.map(day => {
            const value = inventory?.getValue(row.id, day.date);
            const amount = value?.remainingCapacity ?? pricingValueResolver(getCellValue(row.id, day.date)).basePrice;
            return { date: day.date, dayLabel: day.label, dateLabel: `${day.weekday} ${day.label}`,
              priceLabel: formatPrice(amount), priceAccessibleLabel: formatPrice(amount),
              availableUnits: value?.remainingCapacity ?? 0, totalInventory: row.totalInventory,
              status: value?.status ?? "Available", isPast: Boolean(disabledDateResolver?.(day.date)),
              isDisabled: readonly || saving || loading || interactionDisabled,
              isHoliday: holidayDateResolver?.(day.date) ?? day.weekday.includes("جمعه"),
              isSelected: selection.has(keyFor(row.id, day.date)) };
          }),
        }))} /> : <div className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div
          ref={matrixViewportRef}
          aria-busy={loading}
          className="w-full min-w-0 overflow-auto overscroll-contain"
          style={
            matrixViewportHeight
              ? { height: `${matrixViewportHeight}px` }
              : { height: "min(62vh, 560px)" }
          }
        >
          {loading ? (
            <div className="min-h-full bg-card p-3" role="status">
              <div className="ml-auto w-full max-w-[27rem] overflow-hidden rounded-lg border border-border/70">
                <div className="grid grid-cols-[5.25rem_repeat(3,6.5rem)] border-b border-border bg-muted/70">
                  {Array.from({ length: 4 }, (_, index) => (
                    <div
                      className="h-11 border-l border-border/70 last:border-l-0"
                      key={index}
                    />
                  ))}
                </div>
                {Array.from({ length: 9 }, (_, rowIndex) => (
                  <div
                    className="grid grid-cols-[5.25rem_repeat(3,6.5rem)] border-b border-border/60 last:border-b-0"
                    key={rowIndex}
                  >
                    {Array.from({ length: 4 }, (_, columnIndex) => (
                      <div
                        className={`h-10 border-l border-border/60 last:border-l-0 ${columnIndex === 0 ? "bg-muted/40" : "bg-card"}`}
                        key={columnIndex}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-right text-xs font-medium text-muted-foreground">
                {inventory ? "در حال بارگذاری موجودی…" : "در حال بارگذاری قیمت‌ها…"}
              </p>
            </div>
          ) : (
            <table className="ml-auto w-max min-w-max table-fixed border-separate border-spacing-0 text-right text-xs">
              <thead data-pricing-matrix-header>
                <tr>
                  <th
                    className={`${dayColumnSize} sticky right-0 top-0 z-50 h-11 border-b border-l border-border bg-muted px-1.5 py-1 text-center font-bold shadow-sm`}
                  >
                    روز
                  </th>
                  {rows.map((r) => (
                    <th
                      key={r.id}
                      onClick={() => toggleRoomColumn(r.id)}
                      className={`${pricingCellSize} sticky top-0 z-40 h-11 cursor-pointer border-b border-l border-border bg-card px-1.5 py-1 text-center align-middle shadow-sm transition duration-150 ease-out hover:bg-muted`}
                      title={r.label}
                    >
                      <span className="block truncate text-[11px] font-semibold leading-4 text-foreground">
                        {r.label}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((d) => {
                  const isDisabled = Boolean(disabledDateResolver?.(d.date));
                  const isHoliday =
                    holidayDateResolver?.(d.date) ?? d.weekday.includes("جمعه");
                  return (
                    <tr
                      key={d.date}
                      data-pricing-today={d.isToday ? "true" : undefined}
                      className={d.isToday ? "bg-primary/[0.04]" : undefined}
                    >
                      <th
                        onClick={() => !isDisabled && toggleDayRow(d.date)}
                        className={`${dayColumnSize} sticky right-0 z-30 h-10 border-b border-l border-border px-1 py-0.5 text-center align-middle shadow-sm ${d.isToday ? "bg-primary/[0.08] ring-1 ring-inset ring-primary/50" : isDisabled ? "bg-muted" : "bg-card"} ${isDisabled ? "cursor-not-allowed" : "cursor-pointer hover:bg-muted/70"}`}
                      >
                        <div className="flex items-baseline justify-center gap-1 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-bold leading-4 ${isHoliday ? (isDisabled ? "text-destructive/70" : "text-destructive") : isDisabled ? "text-muted-foreground" : "text-foreground"}`}
                          >
                            {toPersianDigits(d.label)}
                          </span>
                          <span
                            className={`text-[9px] font-medium leading-3 ${isHoliday ? (isDisabled ? "text-destructive/60" : "text-destructive") : isDisabled ? "text-muted-foreground/70" : "text-muted-foreground"}`}
                          >
                            <span className="sm:hidden">
                              {d.weekdayShort ?? d.weekday.slice(0, 1)}
                            </span>
                            <span className="hidden sm:inline">
                              {d.weekday}
                            </span>
                          </span>
                        </div>
                      </th>
                      {rows.map((r) => {
                        const cell = getCellValue(r.id, d.date) ?? {};
                        const basePrice = inventory ? inventory.getValue(r.id, d.date).remainingCapacity : pricingValueResolver(cell)?.basePrice ?? 0;
                        const inventoryValue =
                          getInventoryValue?.(r.id, d.date) ?? null;
                        const k = keyFor(r.id, d.date);
                        const selected = selection.has(k);
                        const disabled = readonly || isDisabled || (Boolean(inventory) && (saving || interactionDisabled));
                        const inventoryLabel =
                          inventoryValue && inventoryValue.totalInventory > 0
                            ? `${toPersianNumber(inventoryValue.availableCount)}/${toPersianNumber(inventoryValue.totalInventory)}`
                            : "—";
                        return (
                          <td
                            key={String(r.id) + "|" + d.date}
                            className={`relative ${pricingCellSize} h-10 border-b border-l border-border p-0 text-center align-middle`}
                          >
                            <button
                              type="button"
                              aria-label={inventory ? `${r.label}، ${d.date}، موجودی باقی‌مانده ${toPersianNumber(basePrice)}` : undefined}
                              aria-pressed={inventory ? selected : undefined}
                              disabled={disabled}
                              {...cellInteraction({ disabled: disabled || saving || loading || interactionDisabled,
                                onSelect: () => toggleCell(r.id, d.date), onEdit: () => editCell(r.id, d.date) })}
                              className={`h-full w-full px-1 py-0.5 text-center transition duration-150 ease-out ${selected ? "bg-primary/15 ring-1 ring-inset ring-primary" : disabled ? "bg-muted text-muted-foreground" : d.isToday ? "bg-primary/[0.04] hover:bg-primary/[0.08]" : "bg-card hover:bg-muted/70"}`}
                            >
                              <div
                                className={`truncate text-[11px] font-bold leading-4 ${disabled ? "text-muted-foreground" : "text-foreground"}`}
                                title={formatPrice(basePrice)}
                              >
                                {formatPrice(basePrice)}
                              </div>
                              {!inventory && <div
                                className="truncate text-[9px] leading-3 text-muted-foreground"
                                title="موجودی روز / ظرفیت کل"
                              >
                                {inventoryLabel}
                              </div>}
                            </button>
                            {renderCellOverlay?.(r, d.date)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>}

      <CalendarSelectionEditor
        error={localError}
        mixedPricingValue={hasMixedValues}
        mode={inventory ? "inventory" : "pricing"}
        remainingInventory={Boolean(inventory)}
        inventoryValue={typeof editorValue === "number" ? editorValue : Number.NaN}
        onInventoryValueChange={value => { setEditorValue(value); setLocalError(""); }}
        inventoryStatus={inventoryStatus}
        onInventoryStatusChange={setInventoryStatus}
        statusOptions={inventory?.statusOptions}
        mixedInventoryValue={hasMixedValues}
        minValue={inventory ? 0 : undefined}
        maxValue={inventory ? rows.find(row => String(row.id) === String(selectedCells[0]?.roomId))?.totalInventory : undefined}
        onCancel={clearSelections}
        onCopyPricing={
          onCopyPricing ? () => void handleCopyPricing() : undefined
        }
        onOpenChange={setPanelOpen}
        onPriceValueChange={(value) => {
          setEditorValue(value);
          setLocalError("");
        }}
        onSave={() => {
          if (typeof editorValue === "number" && Number.isFinite(editorValue)) {
            return handleApply(editorValue);
          }
          setLocalError(inventory ? "موجودی معتبر وارد کنید." : "قیمت معتبر وارد کنید.");
        }}
        open={panelOpen}
        priceValue={typeof editorValue === "number" ? editorValue : Number.NaN}
        pricingCurrencyLabel={pricingCurrencyLabel}
        quickPricePresets={quickPricePresets}
        saving={saving || interactionDisabled}
        selectedCount={selectedItems.length}
        selectedDayCount={selectedDayCount}
        selectedRoomLabels={selectedRoomLabels}
        selectionRangeCount={selectedItems.length}
        valueInputType="number"
        valueLabel={inventory ? "موجودی باقی‌مانده" : "نرخ اتاق"}
      />

      <KoochConfirmDialog
        cancelText="انصراف"
        confirmText="ادامه و اعمال"
        description="قیمت واردشده خارج از بازه‌ی مجاز است. آیا ادامه می‌دهید؟"
        onConfirm={async () => {
          if (pendingValue !== null) {
            await applyValue(pendingValue);
            setPendingValue(null);
            setConfirmOpen(false);
          }
        }}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title="تایید قیمت خارج از محدوده"
        variant="warning"
      />
    </div>
  );
}

export default RoomPricingMatrixEditor;
