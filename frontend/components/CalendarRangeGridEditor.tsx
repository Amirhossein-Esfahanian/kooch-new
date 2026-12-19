"use client";

import {
  PointerEvent,
  ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AvailabilityStatus } from "@/lib/owner-api";
import { formatInventoryError } from "@/lib/inventory-errors";
import { calendarSelectionDomain, pruneCalendarRanges } from "@/lib/calendar-selection";
import { useCalendarCellInteraction } from "@/lib/use-calendar-cell-interaction";
import { toast } from "sonner";
import { QuickPriceSelector } from "@/components/pricing/QuickPriceSelector";
import { KoochAmountInWords } from "@/components/KoochAmountInWords";
import { KoochButton } from "./KoochButton";
import { KoochCard } from "./KoochCard";

export type CalendarGridRow = {
  id: number | string;
  label: string;
  totalInventory?: number;
};

export type CalendarGridDay = {
  date: string;
  label: string;
  weekday: string;
  weekdayShort?: string;
  isToday?: boolean;
};

export type CalendarRangeGridCellState = {
  selected: boolean;
  rangeStart: boolean;
  rangeEnd: boolean;
  inRange: boolean;
  disabled: boolean;
  variant?: "available" | "unavailable" | "reserved" | "onRequest" | "default";
};

export type CalendarRangeApplyPayload = {
  rowId: number | string;
  startDate: string;
  endDate: string;
  value: number;
  status?: AvailabilityStatus;
  basePrice?: number;
  /** All selected cells. Range selections and scattered multi-select both save through this list. */
  items: { rowId: number | string; date: string }[];
  /** Number of visible selection groups/ranges, used by parents for review prompts. */
  selectionRangeCount?: number;
};

type PricingCellValues = {
  basePrice: number;
};

export interface CalendarRangeGridEditorProps<
  Row extends CalendarGridRow,
  Value,
> {
  /** Rows shown in the grid. Inventory passes room types; pricing/discounts can pass their own rows later. */
  rows: Row[];
  /** Visible days. Parent owns Jalali/Gregorian conversion; dates must be Gregorian ISO strings. */
  days: CalendarGridDay[];
  /** Reads the current value for one cell. */
  getCellValue: (rowId: Row["id"], date: string) => Value;
  /** Renders the visible cell content. Keep labels out of cells; the editor owns selection UI. */
  renderCell: (
    row: Row,
    date: string,
    value: Value,
    state: CalendarRangeGridCellState,
  ) => ReactNode;
  /** Sibling controls, never nested in the cell-selection button. */
  renderCellOverlay?: (row: Row, date: string) => ReactNode;
  /** Saves selected cells/range. `items` contains the exact selected cells. */
  onApplyRange: (payload: CalendarRangeApplyPayload) => Promise<void | boolean> | void | boolean;
  /** Optional pricing action for copying selected cells between guest types. */
  onCopyPricing?: (payload: CalendarRangeApplyPayload) => Promise<void> | void;
  /** Optional confirmation gate before saving selected cells/range. */
  confirmApplyRange?: (
    payload: CalendarRangeApplyPayload,
  ) => Promise<boolean> | boolean;
  /** Current editor mode. Inventory uses capacity/status; pricing can reuse this with price fields later. */
  mode: "inventory" | "pricing";
  /** Label for the main value input, for example ظرفیت or قیمت. */
  valueLabel: string;
  /** Input type for the main value field. */
  valueInputType?: "number" | "text";
  /** Minimum valid value for a row. */
  minValueResolver?: (row: Row) => number;
  /** Maximum valid value for a row. */
  maxValueResolver?: (row: Row, selectedDates?: string[]) => number;
  /** Management-only remaining-inventory contract; legacy editors keep their defaults. */
  remainingInventory?: boolean;
  /** Optional status selector, used by inventory. */
  statusOptions?: { value: AvailabilityStatus; label: string }[];
  pricingMinValue?: number;
  pricingMaxValue?: number;
  /** Currency label shown next to pricing inputs, supplied by site settings. */
  pricingCurrencyLabel?: string;
  /** Property-level quick prices shown in pricing mode. */
  quickPricePresets?: number[];
  /** Reads pricing values from the generic cell value when mode is pricing. */
  pricingValueResolver?: (value: Value) => PricingCellValues;
  /** Blocks selecting a date, for example past days. Row/column selection and dragging skip these. */
  disabledDateResolver?: (date: string) => boolean;
  /** Semantic cell state for reusable styling: available, unavailable, reserved, onRequest. */
  cellStateResolver?: (
    row: Row,
    date: string,
    value: Value,
  ) => CalendarRangeGridCellState["variant"];
  /** Error date presentation; parent controls the visible calendar conversion. */
  calendarType?: "jalali" | "gregorian";
  /** Read-only mode disables selection but keeps the grid visible. */
  readonly?: boolean;
  /** Temporarily blocks interactions without discarding the current selection. */
  interactionDisabled?: boolean;
  /** Optional parent error. */
  error?: string;
  /** Optional parent success message. */
  message?: string;
  /** When true, render a denser/smaller top selection-mode control suitable for compact headers. */
  compactSelectionModeControls?: boolean;
  toolbarEnd?: ReactNode;
  /** Optional footer help, visible only while horizontal range selection is active. */
  rangeSelectionHint?: ReactNode;
}

type RangeSelection = {
  rowId: number | string;
  startIndex: number;
  endIndex: number;
};

type SelectedRange = {
  id: string;
  roomTypeId: number | string;
  startDate: string;
  endDate: string;
  mode: SelectionMode;
};

type SelectionMode = "range" | "single";
type DragTarget = { selectionId: string; edge: "start" | "end" } | null;

function toPersianDigits(value: string | number) {
  return String(value)
    .replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)])
    .replace(/[٠-٩]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"["٠١٢٣٤٥٦٧٨٩".indexOf(digit)]);
}

function toEnglishDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function toPersianNumber(value: string | number) {
  return new Intl.NumberFormat("fa-IR", { useGrouping: false }).format(
    Number(value),
  );
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(
    value,
  );
}

function parseNumberInput(value: string) {
  const normalized = toEnglishDigits(value).replace(/[^0-9.-]/g, "");
  if (normalized.trim() === "") return Number.NaN;
  return Number(normalized);
}

function keyOf(rowId: number | string, date: string) {
  return `${rowId}|${date}`;
}

function normalizeRange(range: RangeSelection): RangeSelection {
  return range.startIndex <= range.endIndex
    ? range
    : { ...range, startIndex: range.endIndex, endIndex: range.startIndex };
}

export type CalendarSelectionEditorMode = "inventory" | "pricing";

const selectionEditorTypography = {
  title: "text-base font-bold leading-6",
  summary: "text-xs font-medium leading-4",
  label: "text-[13px] font-bold leading-5",
  value: "text-sm font-bold leading-5",
};

export interface CalendarSelectionEditorProps {
  /** When true, render a denser/smaller selection-mode control suitable for compact headers. */
  compactSelectionModeControls?: boolean;
  mode: CalendarSelectionEditorMode;
  availableModes?: CalendarSelectionEditorMode[];
  onModeChange?: (mode: CalendarSelectionEditorMode) => void;
  selectedCount: number;
  selectedDayCount: number;
  selectedRoomLabels?: string[];
  selectionRangeCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saving?: boolean;
  error?: string;
  message?: string;
  onCancel: () => void;
  onSave: () => Promise<void> | void;
  onCopyPricing?: () => Promise<void> | void;
  pricingCurrencyLabel?: string;
  quickPricePresets?: number[];
  priceValue?: number;
  onPriceValueChange?: (value: number) => void;
  mixedPricingValue?: boolean;
  valueLabel?: string;
  valueInputType?: "number" | "text";
  inventoryValue?: number;
  onInventoryValueChange?: (value: number) => void;
  mixedInventoryValue?: boolean;
  inventoryStatus?: AvailabilityStatus | "";
  onInventoryStatusChange?: (status: AvailabilityStatus) => void;
  mixedInventoryStatus?: boolean;
  statusOptions?: { value: AvailabilityStatus; label: string }[];
  minValue?: number;
  maxValue?: number;
  remainingInventory?: boolean;
}

export function CalendarSelectionEditor({
  mode,
  compactSelectionModeControls = false,
  availableModes = [mode],
  onModeChange,
  selectedCount,
  open,
  onOpenChange,
  saving = false,
  error,
  message,
  onCancel,
  onSave,
  onCopyPricing,
  pricingCurrencyLabel = "",
  quickPricePresets = [],
  priceValue = Number.NaN,
  onPriceValueChange,
  mixedPricingValue = false,
  valueLabel = "ظرفیت",
  valueInputType = "number",
  inventoryValue = Number.NaN,
  onInventoryValueChange,
  mixedInventoryValue = false,
  inventoryStatus = "Available",
  onInventoryStatusChange,
  mixedInventoryStatus = false,
  statusOptions,
  minValue = 0,
  maxValue,
  remainingInventory = false,
}: CalendarSelectionEditorProps) {
  const priceInputId = useId();
  if (selectedCount <= 0) return null;

  const writtenPriceValue =
    Number.isSafeInteger(priceValue) && priceValue >= 0 ? priceValue : null;

  const selectionSummary = `${toPersianNumber(selectedCount)} اتاق/روز انتخاب شده`;

  const inventoryPanelTone =
    mode !== "inventory"
      ? "bg-card text-card-foreground"
      : inventoryStatus === "OnRequest"
        ? "bg-yellow-50 text-amber-950 dark:bg-yellow-100 dark:text-amber-950"
        : inventoryStatus === "Unavailable"
          ? "bg-red-50 text-red-950 dark:bg-red-950/20 dark:text-red-50"
          : "bg-card text-card-foreground";

  function cancelSelection() {
    onCancel();
    onOpenChange(false);
  }

  return (
    <>
      {!open && (
        <div className="fixed bottom-4 left-1/2 z-[80] -translate-x-1/2">
          <div className="flex h-12 items-center gap-3 rounded-full border border-white/40 bg-card/80 py-1 pl-1 pr-4 shadow-lg backdrop-blur-xl">
            <span className="whitespace-nowrap text-sm font-semibold text-foreground">
              {selectionSummary}
            </span>

            <button
              aria-label="بازکردن پنل ویرایش"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm transition hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              onClick={() => onOpenChange(true)}
              title="بازکردن پنل ویرایش"
              type="button"
            >
              <svg
                aria-hidden="true"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
              >
                <path
                  d="M4 20h4l10.5-10.5a2.83 2.83 0 0 0-4-4L4 16v4Z"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
                <path
                  d="m13.5 6.5 4 4"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="2"
                />
              </svg>
            </button>
          </div>
        </div>
      )}

      <div
        aria-hidden={!open}
        className={`fixed inset-x-0 bottom-4 z-[90] mx-auto flex max-w-2xl justify-center px-3 transition-all duration-150 ease-out motion-reduce:transition-opacity motion-reduce:duration-100 ${
          open
            ? "visible translate-y-0 opacity-100"
            : "pointer-events-none invisible translate-y-3 opacity-0"
        }`}
      >
        <KoochCard
          className={`w-full min-w-0 border-border/70 shadow-lg ${inventoryPanelTone}`}
          variant="elevated"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <KoochButton
                onClick={() => onOpenChange(false)}
                size="sm"
                type="button"
                variant="outline"
              >
                -
              </KoochButton>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    className={`${selectionEditorTypography.title} text-foreground`}
                  >
                    {mode === "inventory" ? "ویرایش ظرفیت" : "ویرایش قیمت"}
                  </h3>

                  {availableModes.length > 1 && onModeChange && (
                    <div
                      className="inline-flex rounded-lg border border-border bg-muted p-0.5"
                      role="group"
                      aria-label="نوع ویرایش"
                    >
                      {availableModes.map((editorMode) => (
                        <button
                          aria-pressed={mode === editorMode}
                          className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                            mode === editorMode
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                          disabled={saving}
                          key={editorMode}
                          onClick={() => onModeChange(editorMode)}
                          type="button"
                        >
                          {editorMode === "pricing" ? "قیمت" : "ظرفیت"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <p
                  className={`mt-1 ${selectionEditorTypography.summary} text-muted-foreground`}
                >
                  {selectionSummary}
                </p>
              </div>
            </div>
          </div>

          <div
            className={`mt-4 grid gap-3 ${
              mode === "pricing"
                ? "lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-stretch"
                : ""
            }`}
          >
            <div
              className={`min-w-0 space-y-3 ${
                mode === "pricing" ? "lg:flex lg:flex-col" : ""
              }`}
            >
              {mode === "pricing" ? (
                <div className="rounded-xl border border-border/70 bg-muted/50 p-3 lg:flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-[9rem] flex-1 text-sm font-bold text-foreground sm:flex-none">
                      <label className={selectionEditorTypography.label} htmlFor={priceInputId}>
                        نرخ اتاق
                      </label>
                      <span className="relative mt-1 block">
                        <input
                          id={priceInputId}
                          aria-describedby={
                            writtenPriceValue === null
                              ? undefined
                              : `${priceInputId}-words`
                          }
                          className={`w-full rounded-lg border border-border bg-background py-2 ${selectionEditorTypography.value} text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                            pricingCurrencyLabel ? "pl-16 pr-3" : "px-3"
                          }`}
                          inputMode="numeric"
                          onChange={(event) =>
                            onPriceValueChange?.(
                              parseNumberInput(event.target.value),
                            )
                          }
                          onFocus={(event) => event.currentTarget.select()}
                          type="text"
                          value={
                            Number.isFinite(priceValue)
                              ? formatPrice(priceValue)
                              : ""
                          }
                        />

                        {pricingCurrencyLabel && (
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                            {pricingCurrencyLabel}
                          </span>
                        )}
                      </span>
                      <KoochAmountInWords
                        id={`${priceInputId}-words`}
                        value={writtenPriceValue}
                        currencyLabel={pricingCurrencyLabel}
                        className="mt-1"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/50 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                  <label className="flex min-w-0 flex-col justify-center gap-2 text-sm font-bold text-foreground sm:self-stretch">
                    <span className={selectionEditorTypography.label}>{valueLabel}</span>

                    <input
                      className={`rounded-lg border border-border bg-background px-3 py-2 ${selectionEditorTypography.value} text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
                      disabled={saving || (!remainingInventory && inventoryStatus === "Unavailable")}
                      min={minValue}
                      max={maxValue}
                      inputMode={
                        valueInputType === "number" ? "numeric" : undefined
                      }
                      onChange={(event) =>
                        onInventoryValueChange?.(
                          parseNumberInput(event.target.value),
                        )
                      }
                      type={
                        valueInputType === "number" ? "text" : valueInputType
                      }
                      value={
                        !remainingInventory && inventoryStatus === "Unavailable"
                          ? toPersianNumber(0)
                          : Number.isFinite(inventoryValue)
                            ? toPersianNumber(inventoryValue)
                            : ""
                      }
                    />

                    {mixedInventoryValue && (
                      <span className="text-xs font-semibold text-muted-foreground">
                        ظرفیت روزهای انتخاب‌شده متفاوت است
                      </span>
                    )}
                  </label>

                  {statusOptions && (
                    <div className="grid w-fit shrink-0 gap-2 justify-self-start sm:justify-self-end sm:border-r sm:border-border/70 sm:pr-3">
                      {statusOptions.map((option) => (
                        <button
                          disabled={saving}
                          className={`min-h-9 min-w-36 rounded border px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                            inventoryStatus === option.value
                              ? "border-primary bg-primary text-primary-foreground shadow-sm"
                              : "border-border bg-background text-foreground hover:bg-muted"
                          }`}
                          key={option.value}
                          onClick={() =>
                            onInventoryStatusChange?.(option.value)
                          }
                          type="button"
                        >
                          {option.label}
                        </button>
                      ))}

                      {mixedInventoryStatus && (
                        <span className="max-w-36 text-xs font-semibold text-muted-foreground">
                          وضعیت روزهای انتخاب‌شده متفاوت است
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(error || (mode === "pricing" && message)) && (
                <div className="grid gap-2">
                  {error && (
                    <p className="rounded-lg border border-destructive bg-card p-3 text-sm font-semibold text-destructive">
                      {error}
                    </p>
                  )}

                  {mode === "pricing" && message && (
                    <p className="rounded-lg bg-[var(--theme-primary-soft)] p-3 text-sm font-semibold text-[var(--theme-primary-text)]">
                      {message}
                    </p>
                  )}
                </div>
              )}
            </div>

            {mode === "pricing" && (
              <div className="w-full min-w-0 space-y-3 lg:flex lg:w-[18rem] lg:flex-col">
                <QuickPriceSelector
                  className="lg:flex-1"
                  onSelect={(price) => onPriceValueChange?.(price)}
                  prices={quickPricePresets}
                />

                {mixedPricingValue && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    چند سلول با قیمت‌های متفاوت انتخاب شده‌اند. قیمت جدید برای
                    همه سلول‌های انتخاب‌شده اعمال می‌شود.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-start gap-2 border-t border-border/70 pt-3">
            <KoochButton
              onClick={cancelSelection}
              type="button"
              variant="outline"
            >
              انصراف
            </KoochButton>

            {mode === "pricing" && onCopyPricing && (
              <KoochButton
                disabled={saving}
                onClick={() => void onCopyPricing()}
                type="button"
                variant="outline"
              >
                کپی قیمت‌ها
              </KoochButton>
            )}

            <KoochButton
              disabled={saving}
              onClick={() => void onSave()}
              type="button"
              variant="primary"
            >
              {saving ? "در حال ذخیره..." : "ذخیره"}
            </KoochButton>
          </div>
        </KoochCard>
      </div>
    </>
  );
}

export function CalendarRangeGridEditor<Row extends CalendarGridRow, Value>({
  rows,
  days,
  getCellValue,
  renderCell,
  renderCellOverlay,
  calendarType = "jalali",
  onApplyRange,
  onCopyPricing,
  confirmApplyRange,
  mode,
  compactSelectionModeControls = false,
  valueLabel,
  toolbarEnd,
  rangeSelectionHint,
  valueInputType = "number",
  minValueResolver,
  maxValueResolver,
  remainingInventory = false,
  statusOptions,
  pricingMinValue = 0,
  pricingMaxValue = Number.MAX_SAFE_INTEGER,
  pricingCurrencyLabel = "",
  quickPricePresets = [],
  pricingValueResolver,
  disabledDateResolver,
  cellStateResolver,
  readonly = false,
  interactionDisabled = false,
  error,
  message,
}: CalendarRangeGridEditorProps<Row, Value>) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const cellInteraction = useCalendarCellInteraction();
  const selectionSequence = useRef(0);
  const [storedRanges, setSelectedRanges] = useState<SelectedRange[]>([]);
  const [activeSelectionId, setActiveSelectionId] = useState<string | null>(
    null,
  );
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("range");
  const [isMinimized, setIsMinimized] = useState(true);
  const [value, setValue] = useState<number>(Number.NaN);
  const [status, setStatus] = useState<AvailabilityStatus | "">("Available");
  const [inventoryStatusEdited, setInventoryStatusEdited] = useState(false);
  const saveLock = useRef(false);
  const [mixedInventoryValue, setMixedInventoryValue] = useState(false);
  const [mixedInventoryStatus, setMixedInventoryStatus] = useState(false);
  const [basePrice, setBasePrice] = useState(0);

  const [mixedPricingFields, setMixedPricingFields] = useState({
    basePrice: false,
  });
  const [localError, setLocalError] = useState("");
  const [saving, setSaving] = useState(false);

  const selectionDomain = useMemo(() => calendarSelectionDomain(rows, days, disabledDateResolver, readonly),
    [rows, days, disabledDateResolver, readonly]);
  const selectedRanges = useMemo(() => pruneCalendarRanges(storedRanges, days, selectionDomain),
    [storedRanges, days, selectionDomain]);
  useEffect(() => {
    if (selectedRanges !== storedRanges) setSelectedRanges(selectedRanges);
  }, [selectedRanges, storedRanges]);

  useEffect(() => {
    function endDrag() {
      setDragTarget(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    return () => {
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    function syncMode() {
      const desktop = media.matches;
      setSelectionMode(desktop ? "range" : "single");
    }

    syncMode();
    media.addEventListener("change", syncMode);
    return () => media.removeEventListener("change", syncMode);
  }, []);

  useEffect(() => {
    if (selectionMode !== "single") return;
    setSelectedRanges((current) => {
      if (!current.some((selection) => selection.mode === "range"))
        return current;
      const converted: SelectedRange[] = [];
      current.forEach((selection) => {
        if (selection.mode !== "range") {
          converted.push(selection);
          return;
        }
        const startIndex = days.findIndex(
          (day) => day.date === selection.startDate,
        );
        const endIndex = days.findIndex(
          (day) => day.date === selection.endDate,
        );
        if (startIndex < 0 || endIndex < 0) return;
        rangeKeys(selection.roomTypeId, startIndex, endIndex).forEach((key) => {
          const date = key.slice(key.indexOf("|") + 1);
          converted.push({
            id: makeSelectionId(),
            roomTypeId: selection.roomTypeId,
            startDate: date,
            endDate: date,
            mode: "single",
          });
        });
      });
      return converted;
    });
  }, [days, selectionMode, selectionDomain]);

  const selectedKeys = useMemo(() => {
    const keys = new Set<string>();
    selectedRanges.forEach((range) => {
      const startIndex = days.findIndex((day) => day.date === range.startDate);
      const endIndex = days.findIndex((day) => day.date === range.endDate);
      if (startIndex < 0 || endIndex < 0) return;
      rangeKeys(range.roomTypeId, startIndex, endIndex).forEach((key) =>
        keys.add(key),
      );
    });
    return keys;
  }, [days, selectedRanges, selectionDomain]);
  const selectedItems = useMemo(() => {
    return Array.from(selectedKeys).map((key) => {
      const separator = key.indexOf("|");
      return { rowId: key.slice(0, separator), date: key.slice(separator + 1) };
    });
  }, [selectedKeys]);
  const selectedCount = selectedItems.length;
  const selectionScope = `${[...selectedKeys].sort().join(",")}|${selectedRanges.length}`;
  const latestSelectionScope = useRef(selectionScope);
  latestSelectionScope.current = selectionScope;
  const selectedDayCount = useMemo(
    () => new Set(selectedItems.map((item) => item.date)).size,
    [selectedItems],
  );

  const selectedRoomLabels = useMemo(() => {
    const selectedRoomIds = new Set(
      selectedItems.map((item) => String(item.rowId)),
    );
    return rows
      .filter((row) => selectedRoomIds.has(String(row.id)))
      .map((row) => row.label);
  }, [rows, selectedItems]);

  useEffect(() => {
    if (mode !== "pricing" || selectedItems.length === 0) {
      setMixedPricingFields({
        basePrice: false,
      });
      return;
    }

    const values = selectedItems.map((item) => {
      const cellValue = getCellValue(item.rowId as Row["id"], item.date);
      return pricingValueResolver
        ? pricingValueResolver(cellValue)
        : (cellValue as PricingCellValues);
    });

    function syncField(
      field: keyof PricingCellValues,
      update: (value: number) => void,
    ) {
      const first = values[0]?.[field] ?? 0;
      const mixed = values.some((item) => item[field] !== first);
      update(mixed ? Number.NaN : first);
      return mixed;
    }

    setMixedPricingFields({
      basePrice: syncField("basePrice", setBasePrice),
    });
  }, [getCellValue, mode, pricingValueResolver, selectedItems]);

  useEffect(() => {
    if (mode !== "inventory" || selectedItems.length === 0) {
      setMixedInventoryValue(false);
      setMixedInventoryStatus(false);
      return;
    }

    const values = selectedItems.map((item) => {
      const cellValue = getCellValue(item.rowId as Row["id"], item.date) as {
        availabilityId?: number | null;
        availableCount?: number;
        status?: AvailabilityStatus;
        remainingCapacity?: number;
        configuredStatus?: AvailabilityStatus;
      };
      return {
        availabilityId: cellValue.availabilityId,
        availableCount: remainingInventory ? cellValue.remainingCapacity ?? 0 : cellValue.availableCount,
        status: remainingInventory
          ? cellValue.configuredStatus === "OnRequest" ? "OnRequest" as const : "Available" as const
          : cellValue.status,
      };
    });

    const allCapacityMissing = values.every(
      (item) => item.availabilityId == null,
    );
    const firstCapacity = values[0]?.availableCount ?? 1;
    const capacityMixed =
      !allCapacityMissing &&
      values.some((item) => (item.availableCount ?? 1) !== firstCapacity);
    setMixedInventoryValue(capacityMixed);
    setValue(
      allCapacityMissing ? remainingInventory ? 0 : 1 : capacityMixed ? Number.NaN : firstCapacity,
    );

    const firstStatus = values[0]?.status;
    const statusMixed = values.some((item) => item.status !== firstStatus);
    setMixedInventoryStatus(statusMixed);
    setStatus(statusMixed ? "" : (firstStatus ?? "Available"));
    setInventoryStatusEdited(false);
  }, [getCellValue, mode, remainingInventory, selectedItems]);

  useEffect(() => {
    if (dragTarget && !selectedRanges.some(range => range.id === dragTarget.selectionId)) {
      setDragTarget(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    if (selectedRanges.length === 0) {
      setActiveSelectionId(null);
      setIsMinimized(true);
      setDragTarget(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      return;
    }
    if (!selectedRanges.some((range) => range.id === activeSelectionId)) {
      setActiveSelectionId(selectedRanges[0].id);
    }
  }, [activeSelectionId, selectedRanges, dragTarget]);

  const activeSelection = useMemo(
    () =>
      selectedRanges.find((range) => range.id === activeSelectionId) ??
      selectedRanges[0] ??
      null,
    [activeSelectionId, selectedRanges],
  );
  const activeRange = useMemo<RangeSelection | null>(() => {
    if (!activeSelection) return null;
    const startIndex = days.findIndex(
      (day) => day.date === activeSelection.startDate,
    );
    const endIndex = days.findIndex(
      (day) => day.date === activeSelection.endDate,
    );
    return startIndex < 0 || endIndex < 0
      ? null
      : normalizeRange({
          rowId: activeSelection.roomTypeId,
          startIndex,
          endIndex,
        });
  }, [activeSelection, days]);
  const activeRow = useMemo(
    () =>
      rows.find(
        (row) => activeSelection && row.id === activeSelection.roomTypeId,
      ) ?? null,
    [activeSelection, rows],
  );

  function dayDisabled(dayIndex: number) {
    return !selectionDomain.dates.has(days[dayIndex].date);
  }

  function rangeKeys(
    rowId: Row["id"] | string | number,
    startIndex: number,
    endIndex: number,
  ) {
    if (!selectionDomain.roomIds.has(String(rowId))) return [];
    const start = Math.min(startIndex, endIndex);
    const end = Math.max(startIndex, endIndex);
    return days
      .slice(start, end + 1)
      .filter((day) => selectionDomain.dates.has(day.date))
      .map((day) => keyOf(rowId, day.date));
  }

  function makeSelectionId() {
    selectionSequence.current += 1;
    return `selection-${selectionSequence.current}`;
  }

  function overlapsExistingRange(range: RangeSelection, excludeId?: string) {
    const normalized = normalizeRange(range);
    const startDate = days[normalized.startIndex].date;
    const endDate = days[normalized.endIndex].date;
    return selectedRanges.some(
      (selection) =>
        selection.id !== excludeId &&
        selection.roomTypeId === normalized.rowId &&
        startDate <= selection.endDate &&
        endDate >= selection.startDate,
    );
  }

  function showOverlapError() {
    toast.error("این بازه با بازه انتخاب‌شده قبلی همپوشانی دارد", {
      id: "calendar-range-overlap",
    });
  }

  function mergeAdjacentRanges(range: RangeSelection, excludeId?: string) {
    let normalized = normalizeRange(range);
    const mergedIds = new Set<string>();
    let changed = true;
    while (changed) {
      changed = false;
      for (const selection of selectedRanges) {
        if (
          selection.id === excludeId ||
          mergedIds.has(selection.id) ||
          selection.mode !== "range" ||
          selection.roomTypeId !== normalized.rowId
        )
          continue;
        const start = days.findIndex((day) => day.date === selection.startDate);
        const end = days.findIndex((day) => day.date === selection.endDate);
        if (
          end + 1 === normalized.startIndex ||
          normalized.endIndex + 1 === start
        ) {
          normalized = normalizeRange({
            rowId: normalized.rowId,
            startIndex: Math.min(start, normalized.startIndex),
            endIndex: Math.max(end, normalized.endIndex),
          });
          mergedIds.add(selection.id);
          changed = true;
        }
      }
    }
    return { normalized, mergedIds };
  }

  function addRange(
    range: RangeSelection,
    rangeMode: SelectionMode = selectionMode,
  ) {
    let normalized = normalizeRange(range);
    if (overlapsExistingRange(normalized)) {
      showOverlapError();
      return;
    }
    const mergedIds = new Set<string>();
    if (rangeMode === "range") {
      const merged = mergeAdjacentRanges(normalized);
      normalized = merged.normalized;
      merged.mergedIds.forEach((id) => mergedIds.add(id));
    }
    const id = makeSelectionId();
    setSelectedRanges((current) => [
      ...current.filter((selection) => !mergedIds.has(selection.id)),
      {
        id,
        roomTypeId: normalized.rowId,
        startDate: days[normalized.startIndex].date,
        endDate: days[normalized.endIndex].date,
        mode: rangeMode,
      },
    ]);
    setActiveSelectionId(id);
  }

  function replaceTemporaryOneDayRange(
    selectionId: string,
    range: RangeSelection,
  ) {
    let normalized = normalizeRange(range);
    if (overlapsExistingRange(normalized, selectionId)) {
      showOverlapError();
      return;
    }
    const merged = mergeAdjacentRanges(normalized, selectionId);
    normalized = merged.normalized;
    const id = makeSelectionId();
    setSelectedRanges((current) => [
      ...current.filter(
        (selection) =>
          selection.id !== selectionId && !merged.mergedIds.has(selection.id),
      ),
      {
        id,
        roomTypeId: normalized.rowId,
        startDate: days[normalized.startIndex].date,
        endDate: days[normalized.endIndex].date,
        mode: "range",
      },
    ]);
    setActiveSelectionId(id);
  }

  function updateRange(selectionId: string, range: RangeSelection) {
    let normalized = normalizeRange(range);
    if (overlapsExistingRange(normalized, selectionId)) {
      showOverlapError();
      return;
    }
    const selection = selectedRanges.find((item) => item.id === selectionId);
    const merged =
      selection?.mode === "range"
        ? mergeAdjacentRanges(normalized, selectionId)
        : { normalized, mergedIds: new Set<string>() };
    normalized = merged.normalized;
    setSelectedRanges((current) =>
      current
        .filter((item) => !merged.mergedIds.has(item.id))
        .map((item) =>
          item.id === selectionId
            ? {
                ...item,
                roomTypeId: normalized.rowId,
                startDate: days[normalized.startIndex].date,
                endDate: days[normalized.endIndex].date,
              }
            : item,
        ),
    );
  }

  function removeSelection(selectionId: string) {
    setSelectedRanges((current) =>
      current.filter((selection) => selection.id !== selectionId),
    );
    setActiveSelectionId((current) =>
      current === selectionId ? null : current,
    );
  }

  function clearSelections() {
    setSelectedRanges([]);
    setActiveSelectionId(null);
    setDragTarget(null);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    setIsMinimized(true);
    setLocalError("");
  }

  function changeSelectionMode(nextMode: SelectionMode) {
    if (nextMode === selectionMode) return;
    if (nextMode === "range") clearSelections();
    setSelectionMode(nextMode);
  }

  function removeDateFromRows(rowIds: Set<string>, dayIndex: number) {
    setSelectedRanges((current) =>
      current.flatMap((selection) => {
        if (!rowIds.has(String(selection.roomTypeId))) return [selection];
        const start = days.findIndex((day) => day.date === selection.startDate);
        const end = days.findIndex((day) => day.date === selection.endDate);
        if (dayIndex < start || dayIndex > end) return [selection];
        if (start === end) return [];
        if (dayIndex === start)
          return [{ ...selection, startDate: days[start + 1].date }];
        if (dayIndex === end)
          return [{ ...selection, endDate: days[end - 1].date }];
        return [
          { ...selection, endDate: days[dayIndex - 1].date },
          {
            ...selection,
            id: makeSelectionId(),
            startDate: days[dayIndex + 1].date,
          },
        ];
      }),
    );
  }

  function toggleCell(rowId: Row["id"], dayIndex: number) {
    if (dayDisabled(dayIndex)) return;
    setLocalError("");
    if (selectedKeys.has(keyOf(rowId, days[dayIndex].date))) {
      removeDateFromRows(new Set([String(rowId)]), dayIndex);
      return;
    }
    if (selectionMode === "range") {
      const nextRange = { rowId, startIndex: dayIndex, endIndex: dayIndex };
      const temporaryOneDayRange =
        activeSelection?.mode === "range" &&
        activeSelection.startDate === activeSelection.endDate
          ? activeSelection
          : null;
      if (temporaryOneDayRange)
        replaceTemporaryOneDayRange(temporaryOneDayRange.id, nextRange);
      else addRange(nextRange);
      return;
    }
    addRange({ rowId, startIndex: dayIndex, endIndex: dayIndex }, "single");
  }

  function editCell(rowId: Row["id"], dayIndex: number) {
    if (dayDisabled(dayIndex) || interactionDisabled || saving || saveLock.current) return;
    const id = makeSelectionId();
    const date = days[dayIndex].date;
    setSelectedRanges([{ id, roomTypeId: rowId, startDate: date, endDate: date, mode: selectionMode }]);
    setActiveSelectionId(id);
    setDragTarget(null);
    setLocalError("");
    setIsMinimized(false);
  }

  function toggleRow(row: Row) {
    if (readonly) return;
    setSelectionMode("single");
    const keys = days
      .filter((day) => !disabledDateResolver?.(day.date))
      .map((day) => keyOf(row.id, day.date));
    const allSelected =
      keys.length > 0 && keys.every((key) => selectedKeys.has(key));
    if (allSelected) {
      setSelectedRanges((current) =>
        current.filter((selection) => selection.roomTypeId !== row.id),
      );
    } else if (days.length) {
      const id = makeSelectionId();
      setSelectedRanges((current) => [
        ...current.filter((selection) => selection.roomTypeId !== row.id),
        {
          id,
          roomTypeId: row.id,
          startDate: days[0].date,
          endDate: days[days.length - 1].date,
          mode: "single",
        },
      ]);
      setActiveSelectionId(id);
    }
  }

  function toggleColumn(dayIndex: number) {
    if (dayDisabled(dayIndex)) return;
    setSelectionMode("single");
    const date = days[dayIndex].date;
    const keys = rows.map((row) => keyOf(row.id, date));
    const allSelected =
      keys.length > 0 && keys.every((key) => selectedKeys.has(key));
    if (allSelected)
      removeDateFromRows(new Set(rows.map((row) => String(row.id))), dayIndex);
    else
      rows
        .filter((row) => !selectedKeys.has(keyOf(row.id, date)))
        .forEach((row) =>
          addRange(
            { rowId: row.id, startIndex: dayIndex, endIndex: dayIndex },
            "single",
          ),
        );
  }

  function startHandleDrag(
    selectionId: string,
    edge: "start" | "end",
    event: PointerEvent,
  ) {
    if (selectionMode !== "range") return;
    event.stopPropagation();
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
    setActiveSelectionId(selectionId);
    setDragTarget({ selectionId, edge });
  }

  function extendHandle(rowId: Row["id"], dayIndex: number) {
    if (!dragTarget || dayDisabled(dayIndex)) return;
    const selection = selectedRanges.find(
      (range) => range.id === dragTarget.selectionId,
    );
    if (!selection || selection.roomTypeId !== rowId) return;
    const startIndex = days.findIndex(
      (day) => day.date === selection.startDate,
    );
    const endIndex = days.findIndex((day) => day.date === selection.endDate);
    if (startIndex < 0 || endIndex < 0) return;
    updateRange(
      selection.id,
      dragTarget.edge === "start"
        ? { rowId, startIndex: dayIndex, endIndex }
        : { rowId, startIndex, endIndex: dayIndex },
    );
  }

  function validate() {
    if (selectedItems.length === 0) return "حداقل یک خانه را انتخاب کنید.";
    if (mode === "pricing") {
      const prices = [basePrice];
      if (prices.some((price) => !Number.isFinite(price)))
        return "برای همه نرخ‌ها مقدار معتبر وارد کنید.";
      if (
        prices.some(
          (price) => price < pricingMinValue || price > pricingMaxValue,
        )
      )
        return `مبلغ‌ها باید بین ${formatPrice(pricingMinValue)} و ${formatPrice(pricingMaxValue)} باشند.`;
      return "";
    }
    const selectedRows = new Set(selectedItems.map((item) => item.rowId));
    const rowsToCheck = rows.filter((row) => selectedRows.has(String(row.id)));
    if (mode === "inventory" && !remainingInventory && !status)
      return "وضعیت روزهای انتخاب‌شده را انتخاب کنید.";
    if (
      mode === "inventory" &&
      (remainingInventory || status !== "Unavailable") &&
      !Number.isSafeInteger(value)
    )
      return "برای ظرفیت مقدار معتبر وارد کنید.";
    const effectiveValue = status === "Unavailable" ? 0 : value;

    for (const row of rowsToCheck) {
      const min = minValueResolver?.(row) ?? 0;
      const max = maxValueResolver?.(row, selectedItems.map(item => item.date)) ?? Number.MAX_SAFE_INTEGER;
      if (effectiveValue < min || effectiveValue > max)
        return mode === "inventory"
          ? "ظرفیت وارد شده برای برخی اتاق‌ها معتبر نیست"
          : `${valueLabel} برای برخی ردیف‌ها معتبر نیست.`;
    }
    return "";
  }

  async function applySelection() {
    if (saveLock.current) return;
    const validation = validate();
    if (validation || selectedItems.length === 0) {
      setLocalError(validation);
      if (validation) toast.error(validation, { id: "calendar-save-error" });
      return;
    }

    const sortedItems = selectedItems
      .slice()
      .sort(
        (first, second) =>
          String(first.rowId).localeCompare(String(second.rowId)) ||
          first.date.localeCompare(second.date),
      );
    const payload: CalendarRangeApplyPayload = {
      rowId: sortedItems[0].rowId,
      startDate: sortedItems[0].date,
      endDate: sortedItems[sortedItems.length - 1].date,
      value:
        mode === "pricing" ? basePrice : status === "Unavailable" ? 0 : value,
      status: mode === "inventory" && (!remainingInventory || inventoryStatusEdited) ? status || undefined : undefined,
      basePrice: mode === "pricing" ? basePrice : undefined,
      items: sortedItems,
      selectionRangeCount: selectedRanges.length,
    };

    saveLock.current = true;
    setSaving(true);
    setLocalError("");
    try {
      if (confirmApplyRange && !(await confirmApplyRange(payload))) return;
      if (latestSelectionScope.current !== selectionScope) return;
      if (await onApplyRange(payload) === false) return;
      if (latestSelectionScope.current === selectionScope) clearSelections();
      toast.success(
        mode === "inventory"
          ? "تغییرات ظرفیت ذخیره شد"
          : "تغییرات با موفقیت ذخیره شد",
      );
    } catch (caught) {
      const saveError = formatInventoryError(caught, calendarType);
      setLocalError(saveError);
      toast.error(saveError, { id: "calendar-save-error" });
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  function buildSelectionPayload() {
    const sortedItems = selectedItems
      .slice()
      .sort(
        (first, second) =>
          String(first.rowId).localeCompare(String(second.rowId)) ||
          first.date.localeCompare(second.date),
      );
    return {
      rowId: sortedItems[0].rowId,
      startDate: sortedItems[0].date,
      endDate: sortedItems[sortedItems.length - 1].date,
      value:
        mode === "pricing" ? basePrice : status === "Unavailable" ? 0 : value,
      status: mode === "inventory" ? status || undefined : undefined,
      basePrice: mode === "pricing" ? basePrice : undefined,
      items: sortedItems,
      selectionRangeCount: selectedRanges.length,
    } satisfies CalendarRangeApplyPayload;
  }

  async function copyPricingSelection() {
    if (!onCopyPricing || mode !== "pricing") return;
    if (selectedItems.length === 0) {
      setLocalError("حداقل یک خانه را انتخاب کنید.");
      return;
    }

    setSaving(true);
    setLocalError("");
    try {
      await onCopyPricing(buildSelectionPayload());
    } catch (caught) {
      const saveError =
        caught instanceof Error ? caught.message : "کپی قیمت‌ها انجام نشد.";
      setLocalError(saveError);
      toast.error(saveError, { id: "calendar-copy-error" });
    } finally {
      setSaving(false);
    }
  }

  function selectionLabel(range: SelectedRange) {
    const row = rows.find((item) => item.id === range.roomTypeId);
    const startDay = days.find((day) => day.date === range.startDate);
    const endDay = days.find((day) => day.date === range.endDate);
    const dates =
      range.startDate === range.endDate
        ? toPersianDigits(startDay?.label ?? range.startDate)
        : `${toPersianDigits(startDay?.label ?? range.startDate)}–${toPersianDigits(endDay?.label ?? range.endDate)}`;
    return `${row?.label ?? range.roomTypeId} | ${dates}`;
  }

  return (
    <div className="relative" ref={wrapperRef}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`hidden items-center ${compactSelectionModeControls ? "gap-2 md:flex" : "gap-3 md:flex"}`}
          >
            <span
              className={
                compactSelectionModeControls
                  ? "text-xs font-semibold text-[var(--theme-muted-text)]"
                  : "text-sm font-bold text-[var(--theme-muted-text)]"
              }
            >
              حالت انتخاب:
            </span>
            <div
              className={`inline-flex rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] ${compactSelectionModeControls ? "p-0.5" : "p-1"}`}
            >
              {[
                { value: "range" as const, label: "انتخاب بازه‌ای" },
                { value: "single" as const, label: "انتخاب تکی" },
              ].map((option) => (
                <button
                  className={`rounded-lg ${compactSelectionModeControls ? "px-2 py-1 text-xs font-semibold" : "px-3 py-1.5 text-sm font-bold"} transition ${selectionMode === option.value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                  key={option.value}
                  onClick={() => changeSelectionMode(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <span className="text-xs font-bold text-[var(--theme-muted-text)] md:hidden">
            حالت انتخاب تکی
          </span>
          {selectedRanges.length > 0 && (
            <button
              className="rounded-lg border border-destructive bg-background px-3 py-2 text-xs font-bold text-destructive transition hover:bg-muted"
              onClick={clearSelections}
              type="button"
            >
              پاک کردن انتخاب‌ها
            </button>
          )}
        </div>
        <div className={toolbarEnd ? "flex items-center gap-3" : "contents"}>
        <CalendarSelectionEditor
          error={localError || error}
          inventoryStatus={status}
          inventoryValue={value}
          maxValue={
            activeRow
              ? (maxValueResolver?.(activeRow as Row, selectedItems.map(item => item.date)) ?? undefined)
              : undefined
          }
          message={mode === "pricing" ? message : undefined}
          minValue={activeRow ? (minValueResolver?.(activeRow as Row) ?? 0) : 0}
          mixedInventoryStatus={mixedInventoryStatus}
          mixedInventoryValue={mixedInventoryValue}
          mixedPricingValue={mixedPricingFields.basePrice}
          mode={mode}
          remainingInventory={remainingInventory}
          onCancel={clearSelections}
          onCopyPricing={
            mode === "pricing" && onCopyPricing
              ? copyPricingSelection
              : undefined
          }
          onInventoryStatusChange={(nextStatus) => {
            setStatus(nextStatus);
            setInventoryStatusEdited(true);
            setMixedInventoryStatus(false);
            setMixedInventoryValue(false);
            if (nextStatus === "Unavailable") setValue(0);
          }}
          onInventoryValueChange={(nextValue) => {
            setValue(nextValue);
            setMixedInventoryValue(false);
          }}
          onOpenChange={(open) => setIsMinimized(!open)}
          onPriceValueChange={(nextValue) => {
            setBasePrice(nextValue);
            setMixedPricingFields((current) => ({
              ...current,
              basePrice: false,
            }));
          }}
          onSave={applySelection}
          open={!isMinimized}
          priceValue={basePrice}
          pricingCurrencyLabel={pricingCurrencyLabel}
          quickPricePresets={quickPricePresets}
          saving={saving}
          selectedCount={selectedCount}
          selectedDayCount={selectedDayCount}
          selectedRoomLabels={selectedRoomLabels}
          selectionRangeCount={selectedRanges.length}
          statusOptions={statusOptions}
          valueInputType={valueInputType}
          valueLabel={valueLabel}
        />
        {toolbarEnd}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-max border-collapse bg-card text-sm text-foreground">
          <thead>
            <tr>
              <th className="sticky right-0 z-30 w-20 min-w-20 max-w-20 border border-border bg-card p-1 text-right text-[10px] shadow-sm sm:w-32 sm:min-w-32 sm:max-w-32 sm:p-2 sm:text-xs md:w-[180px] md:min-w-[180px] md:max-w-[180px] md:p-3">
                <span>اتاق / تاریخ</span>
              </th>
              {days.map((day, dayIndex) => {
                const disabled = dayDisabled(dayIndex);
                return (
                  <th
                    className={`w-8 min-w-8 max-w-8 border border-border p-0 text-center sm:min-w-12 md:min-w-[68px] ${disabled ? "bg-muted text-muted-foreground" : "bg-card"} ${day.isToday ? "ring-2 ring-ring" : ""}`}
                    key={day.date}
                  >
                    <button
                      className={`h-full w-full px-0 py-1 sm:px-2 sm:py-2 ${disabled ? "cursor-not-allowed text-muted-foreground" : "hover:bg-muted"}`}
                      disabled={disabled}
                      onClick={() => toggleColumn(dayIndex)}
                      type="button"
                    >
                      <span className="hidden text-[11px] font-semibold text-muted-foreground sm:block">
                        {day.weekday}
                      </span>

                      <span className="block text-[10px] font-medium text-muted-foreground sm:hidden">
                        {day.weekdayShort ?? day.weekday.trim().slice(0, 1)}
                      </span>

                      <span
                        className={`block text-xs font-semibold sm:text-sm md:text-base ${disabled ? "text-muted-foreground" : "text-foreground"}`}
                      >
                        {toPersianDigits(day.label)}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th className="sticky right-0 z-30 w-20 min-w-20 max-w-20 overflow-hidden border border-border bg-card p-0 text-right align-middle shadow-sm sm:w-32 sm:min-w-32 sm:max-w-32 md:w-[180px] md:min-w-[180px] md:max-w-[180px]">
                  <button
                    className="h-full w-full overflow-hidden px-1 py-1.5 text-right hover:bg-muted sm:px-2 sm:py-2 md:px-3"
                    onClick={() => toggleRow(row)}
                    type="button"
                  >
                    <span className="block max-w-full whitespace-normal break-words text-[10px] font-medium leading-4 text-foreground sm:text-xs sm:leading-5 md:text-sm md:font-semibold">
                      {row.label}
                    </span>
                  </button>
                </th>
                {days.map((day, dayIndex) => {
                  const cellValue = getCellValue(row.id, day.date);
                  const disabled = dayDisabled(dayIndex);
                  const selected = selectedKeys.has(keyOf(row.id, day.date));
                  const rangesForCell = selectedRanges.filter((range) => {
                    if (range.roomTypeId !== row.id) return false;
                    const start = days.findIndex(
                      (item) => item.date === range.startDate,
                    );
                    const end = days.findIndex(
                      (item) => item.date === range.endDate,
                    );
                    return (
                      dayIndex >= Math.min(start, end) &&
                      dayIndex <= Math.max(start, end)
                    );
                  });
                  const endingRanges = selectedRanges.filter(
                    (range) =>
                      range.roomTypeId === row.id && range.endDate === day.date,
                  );
                  const startingRanges = selectedRanges.filter(
                    (range) =>
                      range.roomTypeId === row.id &&
                      range.startDate === day.date,
                  );
                  const rangeStart = selectedRanges.some(
                    (range) =>
                      range.roomTypeId === row.id &&
                      range.startDate === day.date,
                  );
                  const rangeEnd = endingRanges.length > 0;
                  const inRange = rangesForCell.some(
                    (range) =>
                      range.startDate !== day.date &&
                      range.endDate !== day.date,
                  );
                  const activeSelected = Boolean(
                    selected &&
                    activeRange?.rowId === row.id &&
                    dayIndex >= activeRange.startIndex &&
                    dayIndex <= activeRange.endIndex,
                  );
                  const state = {
                    selected,
                    rangeStart,
                    rangeEnd,
                    inRange,
                    disabled,
                    variant: cellStateResolver?.(row, day.date, cellValue),
                  };

                  return (
                    <td
                      className={`relative h-8 w-8 min-w-8 max-w-8 select-none border border-border p-0 text-center md:h-11 ${disabled ? "cursor-not-allowed bg-muted text-muted-foreground" : dragTarget ? "cursor-ew-resize" : "cursor-pointer"} ${selected && !disabled ? "bg-primary/15 shadow-inner ring-1 ring-inset ring-primary" : ""}`}
                      data-calendar-selected={selected ? "true" : undefined}
                      data-calendar-active-selected={
                        activeSelected ? "true" : undefined
                      }
                      key={`${row.id}-${day.date}`}
                      onPointerEnter={() => extendHandle(row.id, dayIndex)}
                    >
                      <button
                        className={`h-full w-full text-xs sm:text-sm ${disabled ? "cursor-not-allowed" : dragTarget ? "cursor-ew-resize" : ""}`}
                        disabled={disabled || interactionDisabled || saving}
                        {...cellInteraction({ disabled: disabled || interactionDisabled || saving,
                          onSelect: () => toggleCell(row.id, dayIndex), onEdit: () => editCell(row.id, dayIndex) })}
                        type="button"
                      >
                        {renderCell(row, day.date, cellValue, state)}
                      </button>
                      {renderCellOverlay?.(row, day.date)}
                      {selectionMode === "range" &&
                        startingRanges
                          .filter((range) => range.mode === "range")
                          .map((range) => (
                            <button
                              aria-label="تغییر شروع بازه"
                              className="absolute right-0 top-1/2 z-20 hidden h-[24px] w-[24px] translate-x-1/2 -translate-y-1/2 cursor-ew-resize flex items-center justify-center rounded bg-primary shadow-md ring-2 ring-background md:grid"
                              key={`start-handle-${range.id}`}
                              onPointerDown={(event) =>
                                startHandleDrag(range.id, "start", event)
                              }
                              type="button"
                            >
                              <span className="flex items-center justify-center gap-[3px]">
                                <span className="h-2.5 w-[2px] rounded  bg-white" />
                                <span className="h-2.5 w-[2px] rounded  bg-white" />
                                <span className="h-2.5 w-[2px] rounded bg-white" />
                              </span>
                            </button>
                          ))}
                      {selectionMode === "range" &&
                        endingRanges
                          .filter((range) => range.mode === "range")
                          .map((range) => (
                            <button
                              aria-label="تغییر پایان بازه"
                              className="absolute left-0 top-1/2 z-20 hidden h-[24px] w-[24px] -translate-x-1/2 -translate-y-1/2 cursor-ew-resize flex items-center justify-center rounded bg-primary shadow-md ring-2 ring-background md:grid"
                              key={`end-handle-${range.id}`}
                              onPointerDown={(event) =>
                                startHandleDrag(range.id, "end", event)
                              }
                              type="button"
                            >
                              <span className="flex items-center justify-center gap-[3px]">
                                <span className="h-2.5 w-[2px] rounded  bg-white" />
                                <span className="h-2.5 w-[2px] rounded  bg-white" />
                                <span className="h-2.5 w-[2px] rounded  bg-white" />
                              </span>
                            </button>
                          ))}
                      {selectionMode === "range" &&
                        endingRanges
                          .filter((range) => range.mode === "range")
                          .map((range) => (
                            <button
                              aria-label={`حذف انتخاب ${selectionLabel(range)}`}
                              className="absolute left-1/2 top-0 z-20 grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded border border-destructive bg-background text-[11px] font-bold text-destructive shadow-md hover:bg-muted"
                              key={range.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                removeSelection(range.id);
                              }}
                              type="button"
                            >
                              x
                            </button>
                          ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            هنوز موردی برای نمایش ثبت نشده است.
          </p>
        )}
      </div>
      {selectionMode === "range" && rangeSelectionHint && (
        <p className="mt-2 hidden text-xs text-muted-foreground md:block">{rangeSelectionHint}</p>
      )}
    </div>
  );
}
