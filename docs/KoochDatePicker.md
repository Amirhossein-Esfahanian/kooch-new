# KoochDatePicker

Status: maintained component contract. Updated: 2026-12-11 (6F-16A).
Baseline: source audit 6F-16R; this document supersedes chat-only component notes.

## Maintenance rule

**Every future date picker change must update the affected sections of this file**, including props, behavior, consumers, limitations, tests, roadmap status and changelog. Do not mark planned or browser-unverified behavior as implemented. Do not change booking rules through a shared UI change.

## Architecture

Paths below are relative to the repository root.

| File | Responsibility |
| --- | --- |
| `frontend/components/KoochDatePicker.tsx` | Discriminated `single` / `range` facade; forwards props, no selection logic |
| `frontend/components/SharedSingleDatePicker.tsx` | Single calendar, draft, popup and commit |
| `frontend/components/SharedDateRangePicker.tsx` | Range calendar, separate/combined triggers, inline/modal selection; exports `DatePickerAccessibilityProps`, date types and `displayDateParts` |
| `frontend/components/DateRangePicker.tsx` | Range alias; same facade props without `mode`; no current application consumer |
| `frontend/components/KoochCompactDateRangePicker.tsx` | Public booking preset over Shared range |
| `frontend/components/KoochDialog.tsx` | Modal semantics, focus trap/restoration, scroll lock; optional `id` connects modal range triggers |
| `frontend/components/KoochFormControls.tsx` | `KoochField` supplies label, help/error IDs, invalid/required semantics |
| `frontend/lib/use-anchored-popover.ts` | Top-layer positioning for single `portal="dialog"` |
| `frontend/hooks/useHolidayCalendarMonths.ts` | Per-instance holiday cache, deduplication, abort and stale-response protection |
| `frontend/lib/holiday-calendar.ts` | Holiday metadata request/validation and visible month ranges |
| `frontend/components/HolidayCalendarDayContent.tsx` | Holiday styles, names, markers and occasion footer |
| `frontend/lib/date-utils.ts` | Local ISO helpers, stay-night calculations; checkout-exclusive helpers |
| `frontend/lib/public-search-dates.ts` | Public-search ISO/order validation outside the picker |
| `frontend/lib/persian-digits.ts` | Shared digit conversion |

Libraries: Day.js 1.11.21 and Jalaliday 3.1.1 in the lockfile, React/ReactDOM portals. Single and range still duplicate month arrays, month generation, conversion and disabled-day helpers. They are not one shared calendar engine. `KoochDateRangePickerProps` is a type, not a separate `KoochDateRangePicker.tsx` implementation.

## Public props

ISO means a Gregorian date-only string `YYYY-MM-DD`, without a time or offset. All final values are controlled by the caller. There is no `defaultValue`.

### Common facade props

| Prop | Type | Default / modes | Meaning and limitations |
| --- | --- | --- | --- |
| `mode` | `"single" \| "range"` | Required | Selects implementation; omitted by direct Shared components / range alias |
| `value` | `string \| null` or `{startDate: string \| null; endDate: string \| null}` | Required | Confirmed ISO value; shape follows mode |
| `onChange` | `(value) => void` | Required | Returns the same value shape on commit, not calendar-local text |
| `calendarType` | `"jalali" \| "gregorian"` | `"jalali"` | Display/navigation calendar; ISO output does not change |
| `disablePastDates` | `boolean` | `false` | Before browser-local today |
| `minDate` | `string` | Unset | Inclusive ISO lower bound |
| `maxDate` | `string` | Unset | Inclusive ISO upper bound; use for future-date restriction |
| `disabledDates` | `string[] \| ((iso: string) => boolean)` | Unset | Disables individual days, not every interior night of a range |
| `confirmText` | `string` | `"تایید"` | Explicit confirmation button text |
| `cancelText` | `string` | `"انصراف"` | Dismiss button text |
| `showGregorianToggle` | `boolean` | `true` | Shows calendar switching |
| `controlClassName` | `string` | Unset | Replaces default trigger sizing classes; not used by combined range |
| `id` | `string` | Generated unique ID | Actual single/combined/start button ID; separate end uses `${id}-end` |
| `aria-label` | `string` | Unset | Explicit trigger name; separate range adds its start/end context |
| `aria-labelledby` | `string` | Unset | Referenced label IDs; separate range appends its own field/value name ID |
| `aria-describedby` | `string` | Unset | Help/error IDs forwarded to each actual trigger |
| `aria-invalid` | `boolean \| "true" \| "false" \| "grammar" \| "spelling"` | Unset | Forwarded unchanged; no new validation rule |
| `aria-required` | `boolean \| "true" \| "false"` | Unset | Semantic required state; not native constraint validation |

Accessibility props apply to both Shared implementations and both range wrappers. Caller-supplied IDs must be unique. For a separate range, reserve the derived `-end`, `-popup` and field-name IDs too. Popup IDs are stable across opening/closing; closed popups may be unmounted.

### Single-only props

| Prop | Type | Default | Meaning |
| --- | --- | --- | --- |
| `label` | `string \| null` | `"تاریخ"` | Internal label associated with actual trigger; use `null` with an external field label |
| `placeholder` | `string` | `"انتخاب تاریخ"` | Empty trigger text |
| `labels` | `{today?,gregorian?,jalali?,title?}`; each `string` | `برو به امروز`, `تقویم میلادی`, `تقویم شمسی`, `انتخاب تاریخ` | Calendar text overrides |
| `size` | `"default" \| "compact"` | `"default"` | Compact trigger 40px, popup 300px and smaller day cells; custom classes can override trigger sizing |
| `autoConfirmOnSelect` | `boolean` | `false` | Commit/close immediately; hides the whole footer including Today |
| `showMonthYearSelectors` | `boolean` | `false` | Existing native select navigation from 6F-15C; not the planned grid panel |
| `triggerIcon` | `ReactNode` | Unset | Optional existing icon; decorative icons should be aria-hidden |
| `portal` | `false \| true \| "dialog"` | `false` | Inline, body portal, or DOM-contained top-layer popup respectively |

### Range-only props

| Prop | Type | Default | Meaning / limitations |
| --- | --- | --- | --- |
| `placeholderStart` | `string` | `"انتخاب تاریخ"` | Empty start text |
| `placeholderEnd` | `string` | `"انتخاب تاریخ"` | Empty end text |
| `labels` | `{start?,end?,today?,gregorian?,jalali?,rangeTitle?}`; each `string` | `تاریخ رفت`, `تاریخ برگشت`, `برو به امروز`, `تقویم میلادی`, `تقویم شمسی`, `انتخاب بازه سفر` | Field/calendar names |
| `labelsAbove` | `boolean` | `false` | Labels above separate fields only |
| `showFieldLabels` | `boolean` | `true` | Internal labels for separate triggers |
| `openOnDialog` | `boolean` | `false` | Shared KoochDialog rather than inline popup |
| `dialogContentClassName` | `string` | `""` | Modal shell override only |
| `dialogBodyClassName` | `string` | `""` | Modal body override only |
| `dialogFooterClassName` | `string` | `""` | Forwarded, but range footer is inside the body; does not style those actions |
| `autoCommit` | `boolean` | `false` | Commit when second day is selected |
| `combinedField` | `boolean` | `false` | One two-segment trigger instead of two triggers |
| `showCombinedFieldLabels` | `boolean` | `false` | Keep segment labels visible after selection |
| `fieldSize` | `"standard" \| "compact"` | `"standard"` | Combined trigger only; minimum 64px / 48px |

Shared range also accepts the following props. They are **not exposed by the facade type**:

| Prop | Type / default | Purpose |
| --- | --- | --- |
| `showFooterActions` | `boolean`, `true` | Confirm, cancel, Today and occasion footer |
| `loadHolidayData` | `boolean`, `true` | Fetch holiday metadata |
| `showOccasions` | `boolean`, `true` | Display footer occasion text; does not disable metadata requests |
| `daySpacing` | `"compact" \| "normal" \| "comfortable"`, `"normal"` | Calendar spacing |

`DateRangePicker` accepts facade range props except `mode`. Compact accepts accessibility props plus `value`, `onChange`, `calendarType`, `disablePastDates`, `minDate`, `maxDate`, `disabledDates`, `daySpacing`, `fieldSize`, `combinedField`. Its defaults: Jalali, past allowed, normal spacing, standard field, combined=true. It forces autoCommit=true, footer=false, holiday loading=true, occasions=false and arrival/departure labels. There are no additional public callbacks for open/close, clear, cancel or visible month/year.

## Accessibility contract (implemented in 6F-16A)

- `KoochField` associates its label with the actual trigger, merges help/error IDs, supplies semantic required/invalid state and preserves explicit accessible names/required overrides.
- Single and combined range use `id` directly. Separate range uses it on start and derives an end ID. Both separate controls receive descriptions and state, and have distinct start/end names.
- Every trigger has `aria-expanded`, `aria-haspopup="dialog"` and `aria-controls`. Modal range controls reference the actual shared dialog, not a second nested dialog.
- Single days reuse range `displayDateParts`: full date/weekday name, optional holiday text, `aria-pressed`, `aria-current="date"` for today and native `disabled`.
- Existing range day names/states and all selection/positioning behavior remain unchanged.
- This is not a full ARIA calendar-grid implementation. Arrow-day navigation, roving tabindex, PageUp/PageDown and complete screen-reader/browser verification remain future work.

```tsx
<KoochField label="تاریخ پرداخت" required error={errors.paymentDate}>
  <KoochDatePicker mode="single" label={null} value={paymentDate}
    onChange={setPaymentDate} size="compact" autoConfirmOnSelect portal="dialog" />
</KoochField>

<DateRangePicker id="stay" aria-label="بازه اقامت"
  value={dates} onChange={setDates} openOnDialog />
```

`aria-required` does not enforce required data on a button. Keep caller/backend validation. Do not replace authorization, capacity checks or pricing validation with a disabled calendar day.

## Capability matrix

Implemented means present in source, not a claim of live browser verification.

| Capability | Single | Range |
| --- | --- | --- |
| Jalali/Gregorian, ISO output, Persian digits, Saturday-first week | Implemented | Implemented |
| Month length/leap calculation | Delegated to libraries; exhaustive boundaries unverified | Same |
| Previous/next month | Implemented | Implemented |
| Direct month/year native selects | Opt-in implemented | Not implemented |
| Approved expandable month/year grid panel | Planned | Planned, independently configurable |
| Immediate selection | Opt-in | Opt-in; Compact preset enabled |
| Explicit confirm/cancel | Default | Default |
| Clear existing value | Caller action only | Caller action only |
| Min/max/custom disabled day | Implemented | Individual days only; interior range validation partial |
| Min/max nights | Not implemented | Not implemented |
| Manual date text input | Not implemented | Not implemented |
| Modal/focus integration | Partial; portal modes differ | KoochDialog mode implemented; inline partial |
| RTL | Implemented, forced | Implemented, forced |
| Configurable LTR/locale | Not implemented | Not implemented |
| Semantic Light/Dark surfaces | Partial; legacy light colors remain | Implemented in source; browser-unverified |
| Keyboard/ARIA | Basic controls and 16A contract implemented; full grid partial | Same |
| Reduced motion | Partial shared-control/dialog coverage | Same |

## Selection, validation and popup rules

- Final value is controlled; open state, visible month and draft are internal. Opening initializes draft from value. External value changes while open do not reliably resynchronize draft.
- Single opens the value's month or today. Range opens startDate's month or today, even when opening the end field.
- Range selection starts a new range when none exists or the draft is complete; an earlier second day reorders endpoints. Same-day ranges are allowed by the component. Stay-specific checkout-after-checkin is caller/backend validation.
- A disabled interior day does not automatically reject a range. Explicit range confirmation checks two non-null dates, not a full fresh range validation. Bounds are inclusive.
- Outside dismissal/cancel does not commit. Single explicit confirmation may return null only for an empty draft; there is no built-in clear action for an existing value.
- Today in single updates draft and month; range Today navigates only. Auto-confirm single and Compact range hide the footer and Today shortcut.
- Native single year selects start at minDate's year or 1, end at maxDate's year or today+100, descending. These are not configurable year-grid bounds. Arrow bounds are enforced only with selectors enabled; range arrows are not bound-limited.
- Single inline is absolute z-50 without collision handling. Body portal is fixed z-80 with resize/scroll positioning. Dialog portal uses the shared native top-layer hook with collision handling and anchor tracking. Range inline has no portal/collision handling; modal uses KoochDialog.
- Range displays two months at >=640px, one below. All calendars remain RTL, including Gregorian mode. Locale switching is not a general internationalization API.
- Ordinary dates use browser-local time; GuestCreateDialog's max birth date and server creation validation use Tehran's day. Do not silently change timezone policy globally.
- Holiday metadata is informational, not room availability. Failure does not block selection. Single always loads metadata when open; range can opt out only through Shared props.

## Existing consumers

Paths are under `frontend/`. Counts exclude implementation wrappers and the gated demo.

| File | Purpose / configured behavior |
| --- | --- |
| `components/AccommodationSearchBox.tsx` | Home/results; Compact, Jalali, disablePastDates; density varies by search variant |
| `components/booking/PropertyBookingPanel.tsx` | Marketplace/Direct; Compact, past disabled, compact spacing; Direct book entry uses separate fields |
| `components/reservations/ManualReservationDialog.tsx` | Stay range, shared modal, min today on create, explicit confirm; wizard combined labels |
| `components/guests/GuestCreateDialog.tsx` | Birth date, immediate commit, native month/year selects, max Tehran today, icon, dialog portal |
| `components/reservations/AdminReservationsWorkspace.tsx` | Six single, compact, immediate date filters |
| `components/reservations/ReservationDetailsDialog.tsx` | Refund date inline and manual receipt date via dialog portal; compact/immediate; separate time fields |
| `components/tasks/AdminTaskCreateDialog.tsx` | Due date, compact body portal, explicit confirm; caller combines local date/time and supplies clear |
| `components/promotions/PromotionWorkspace.tsx` | Admin/Owner range, autoCommit, modal, labels above |
| `components/pricing/PricingBulkEditDialog.tsx` | Owner/Admin bulk-pricing fallback range; inline, past disabled, explicit confirm |
| `app/admin/reports/page.tsx` | Two immediate single filters, start max today, end min start; caller clear |
| `app/admin/activity-history/page.tsx` | Two compact immediate single filters |
| `app/admin/welcome-gifts/page.tsx` | Two compact immediate single dates, body portal |

There are 12 application consumer files / 21 JSX sites at the 16R baseline. `components/dev/DatePickerTestSurface.tsx` has five examples; `app/dev/date-picker-test/page.tsx` returns notFound in production. It can still load holiday metadata outside production.

Native date bypasses: GuestManagement editing birth date; Owner reservation filters. Native datetime-local: Admin withdrawals and settlements. Native time controls remain in checkout, property forms/wizard, tasks and receipt/refund forms; the shared picker does not support time. CalendarRangeGridEditor, RoomPricingMatrixEditor, RoomPricingCalendar, OwnerPricingGrid/OwnerInventoryGrid and PublicRoomTypeCalendarDialog are specialized inventory/pricing grids, not interchangeable form pickers.

## Known limitations and compatibility boundaries

1. Single legacy light-only popup colors, <44px day targets, full keyboard-grid behavior and some reduced-motion coverage remain incomplete.
2. Body portals inside modal forms can fall outside the modal focus scope. Inline popups can clip; actual viewport outcomes remain browser-unverified.
3. Inline single Escape and nonmodal confirm/cancel focus return are not standardized. Nested modal/inline Escape behavior needs browser coverage.
4. Range interior-day validation, changed bounds/value while open, same-day policy and stricter ISO input validation must not be changed globally without per-use-case compatibility tests.
5. `dialogFooterClassName` does not style range's body-contained actions. Combined field ignores `controlClassName`, `labelsAbove` and `showFieldLabels`; use its dedicated props.
6. Native year lists can be long; no year-range prop currently exists. The new panel below is not implemented.
7. Helpers and wrapper APIs still diverge. No native required input, form serialization, time selection, general disabled prop or custom locale/LTR API exists.
8. Holiday coverage/loading/error is not surfaced by the calendar UI; single has no metadata opt-out. Cache is not a global subsystem.

## Tests and verification

| Test file under `frontend/tests/` | Coverage |
| --- | --- |
| `date-picker-accessibility.test.tsx` | 16A label/help/error/required associations, explicit forwarding, unique IDs, wrapper propagation, modal controls and full single-day states |
| `single-date-birth-selection.test.tsx` | Immediate/explicit modes, direct month/year, future bounds in both calendars |
| `guest-create-dialog.test.tsx` | Real birth picker integration and ISO payload; optional state |
| `compact-date-range-picker.test.tsx` | Combined/separate controls, immediate commit, Escape/draft/focus and range names |
| `holiday-date-picker.test.tsx` | Simulated portal geometry, metadata behavior, footer and outside pointer |
| `holiday-calendar.test.ts` | Ranges, year boundary, cache/dedup/abort |
| `admin-task-create-dialog.test.tsx` | Date/time serialization and caller clear |
| `form-control-visual-contract.test.tsx` | Shared CSS contract, not computed visual geometry |

Recorded 6F-16A verification (2026-12-11): 19 tests passed across `date-picker-accessibility.test.tsx` and `single-date-birth-selection.test.tsx`; TypeScript and `git diff --check` finished with exit code 0. No broad suite or full build ran. JSDOM assertions and mocked geometry do not prove browser positioning, screen-reader announcements, native Popover support, contrast or mobile touch behavior. Desktop/mobile RTL and both-theme browser checks remain unverified. Exhaustive leap dates, stale draft/bounds and disabled interior ranges need future focused coverage.

## Approved development roadmap (planned, not implemented by 16A)

Each item requires its own scoped implementation and tests. Listing it here is not permission to change financial, stay or capacity rules.

### Month/year panel

- Expand **inside the existing calendar below its header**; no separate dialog, popover or bottom sheet.
- Month grid and internally scrollable year grid.
- Preselect the currently visible month/year; scroll to that year on opening.
- Configurable year range; respect minDate/maxDate.
- Navigation changes the visible month/year only, never commits a selected date.
- Independently configurable for single and range.
- Disabled for existing reservation date-selection consumers unless separately approved; preserve their current defaults.
- Existing 6F-15C native selects remain the current implementation until an approved opt-in replacement ships.

### Other 6F-16 workstreams

| Workstream | Status / guardrail |
| --- | --- |
| Accessibility contract and permanent documentation | Implemented by 16A; full calendar keyboard/browser work remains planned |
| Shared popup/modal focus, Escape and collision behavior | Planned; opt-in migration and consumer tests, no positioning change in 16A |
| Range commit/revalidation and controlled-draft policy | Planned; separate stay vs promotion/filter requirements; no new global range rule |
| Single semantic theming, touch targets, reduced motion | Planned; preserve guest defaults and current visual design until scoped task |
| Pure calendar helper reuse and leap/boundary tests | Planned; behavior-preserving, not a rewrite of operational calendars |
| Resolve facade gaps / ineffective footer styling API | Planned; migrate consumers without restoring parallel APIs |
| Clear behavior, metadata configuration and other requested extensions | Planned only through explicit scoped approval; no new API in 16A |

General manual date input, configurable locale/LTR and new minimum/maximum stay policies were gaps identified by 16R, not automatic approvals to implement them.

## Changelog

| Task | Change |
| --- | --- |
| 6F-15C | Single opt-in native month/year selects and trigger icon; GuestCreateDialog immediate selection, future-date restriction and server creation guard |
| 6F-16R | Read-only architecture/capability baseline; no implementation |
| 6F-16A | Forwarded accessibility props and KoochField integration, unique range IDs, popup relationships, full single-day names/states; established this document. No selection, validation, positioning, design or business-rule changes |
