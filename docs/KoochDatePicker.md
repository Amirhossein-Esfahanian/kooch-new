# KoochDatePicker

Status: maintained component contract. Updated: 2026-12-13 (6F-16K1G).
Baseline: source audit 6F-16R; this document supersedes chat-only component notes.

## Maintenance rule

**Every future date picker change must update the affected sections of this file**, including props, behavior, consumers, limitations, tests, roadmap status and changelog. Do not mark planned or browser-unverified behavior as implemented. Do not change booking rules through a shared UI change.

## Architecture

Paths below are relative to the repository root.

| File | Responsibility |
| --- | --- |
| `frontend/components/KoochDatePicker.tsx` | Discriminated `single` / `range` facade; forwards props, no selection logic |
| `frontend/components/SharedSingleDatePicker.tsx` | Single calendar, draft, popup and commit |
| `frontend/components/SharedDateRangePicker.tsx` | Range selection/drafts, separate/combined triggers and popup; retains compatibility re-exports of CalendarType and displayDateParts from date-utils |
| `frontend/components/DateRangePicker.tsx` | Range alias; same facade props without `mode`; no current application consumer |
| `frontend/components/KoochCompactDateRangePicker.tsx` | Public booking preset over Shared range |
| `frontend/components/CalendarMonthYearPanel.tsx` | Internal shared native selectors / inline numbered month grid and scrollable year grid; navigation callbacks only, no selection or popup ownership |
| `frontend/components/CalendarRows.tsx` | Shared semantic row/gridcell grouping without replacing CSS grid layout or existing buttons; keeps selection separate from focus |
| `frontend/components/KoochDialog.tsx` | Modal semantics, focus trap/restoration, scroll lock; optional `id` connects modal range triggers; dialog-owned overlay host is included in its focus scope and accessibility ownership |
| `frontend/components/KoochFormControls.tsx` | `KoochField` supplies label, help/error IDs, invalid/required semantics |
| `frontend/components/KoochDatePicker.module.css` | Scoped calendar focus/active/disabled states, transitions, touch sizing and narrow popup layout; does not change global form controls |
| `frontend/components/KoochIcon.tsx` | Existing mask icon registry; calendar key reuses `/svgs/calendar-2.svg` |
| `frontend/lib/use-anchored-popover.ts` | Shared single/range collision positioning, anchor/content tracking, native top-layer / dialog-owned fallback targeting and active-popup dismissal |
| `frontend/hooks/useHolidayCalendarMonths.ts` | Per-instance holiday cache, deduplication, abort and stale-response protection; optional explicit month count matches configured range view |
| `frontend/hooks/useManualDateEntry.ts` | Opt-in text drafts, digit/caret editing, commit deduplication, controlled synchronization and stale-form guards; delegates eligibility/range policies to the existing picker validators |
| `frontend/hooks/useCalendarKeyboard.ts` | Shared day/option roving focus, keyboard navigation, disabled-target checks and local year scrolling; modal initial focus delegates to KoochDialog |
| `frontend/hooks/useShowsTwoCalendarMonths.ts` | Existing >=640px responsive month-count detection extracted from the holiday hook; reused for metadata and visible keyboard targets, one-month fallback without matchMedia |
| `frontend/hooks/useDatePickerPopup.ts` | Shared optional animation presence, reduced-motion subscription, noninteractive exit controls and guarded restoration on rapid reopening; no selection or positioning policy |
| `frontend/lib/holiday-calendar.ts` | Holiday metadata request/validation and visible month ranges |
| `frontend/components/HolidayCalendarDayContent.tsx` | Holiday styles, names, markers and occasion footer |
| `frontend/lib/date-utils.ts` | Shared calendar types/names/conversion/formatting/grid/navigation; existing local ISO/duration helpers, shared day constraints and opt-in range validation |
| `frontend/lib/public-search-dates.ts` | Public-search ISO/order validation outside the picker |
| `frontend/lib/persian-digits.ts` | Shared digit conversion |

Libraries: Day.js 1.11.21 and Jalaliday 3.1.1 in the lockfile, React/ReactDOM portals. Both pickers now use the same pure calendar calculations in date-utils; single/range selection, commit and draft responsibilities remain separate. No parallel calendar utility module or conversion/validation implementation was created. `KoochDateRangePickerProps` is a type, not a separate `KoochDateRangePicker.tsx` implementation.

### Shared calendar calculation contract (6F-16E)

| Utility in `frontend/lib/date-utils.ts` | Contract |
| --- | --- |
| `CalendarType`, `calendarIsoFormat`, `calendarMonthNames`, `calendarWeekdayLabels` | Existing jalali/gregorian keys, Gregorian YYYY-MM-DD values, Persian month names and Saturday-first labels |
| `asCalendarDate`, `toCalendarIsoDate` | Jalaliday/Day.js calendar conversion with existing fa/en display locales; no UTC conversion or selected-date mutation |
| `formatCalendarDate`, `getCalendarDateParts`, `getCalendarMonthTitle` | Existing Persian digit/date formats, full Persian weekday names in both calendars; raw placeholder is supplied by caller |
| `getCalendarMonthLength`, `buildCalendarMonthDays` | Library month/leap rules, Saturday-first leading null cells, sequential dates, trailing null cells through a complete week; no forced six-week grid |
| `shiftCalendarMonth` | Returns the first day of an offset visible month, crossing calendar-specific year boundaries without altering input |
| `getCalendarGridOffset`, `getCalendarKeyboardDate` | Shared visual RTL grid offsets and calendar-aware day/week/month/year movement; short-month/leap clamping affects focus only, not committed dates |
| `getCalendarNavigationBounds` | min/max visible months and year limits; inclusive overlap with bounds, existing fallback year 1 through current calendar year +100; optional today argument supports deterministic tests |
| `isCalendarMonthOutsideBounds` | A month is outside only when it has no overlap with minDate/maxDate; navigation is not proof that every day is selectable |
| `navigateCalendarTo` | Calendar-specific year and zero-based month; resets day before navigation, returns month start and clamps to min/max overlapping month. Does not commit a date or inspect availability |
| `isDateDisabled`, `getDateRangeValidationError`, `getExclusiveRangeLength` | Existing shared eligibility/duration paths retained, not replaced by a navigation validator |
| `formatCalendarInput`, `parseCalendarInput`, `maskCalendarInput` | Fixed-width slash display in both calendars, strict calendar-field/leap round trip to Gregorian ISO, localized digit/separator editing and digit-relative caret mapping |

`frontend/lib/persian-digits.ts` remains the only digit mapping/normalization implementation. Range keeps a thin compatibility adapter that applies that mapping only to ASCII runs in caller-supplied labels: pre-existing literal Arabic digits are left unchanged. Single placeholders remain verbatim; range placeholders localize ASCII digits. Generated date/year text is Persian in both modes. These presentation differences are deliberately preserved, not silently harmonized.

Timezone semantics are unchanged: ordinary picker today/date bounds use browser-local dates; GuestCreateDialog's birth-date maximum and server validation continue to use Tehran's day. Single Today updates draft and visible month; range Today navigates only. Single native month/year navigation uses bounds; range arrows and single legacy arrows remain unbounded under their existing settings. Shared helpers do not impose new navigation rules on consumers. No operational pricing/inventory calendar or production consumer was migrated.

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
| `disabledDates` | `string[] \| ((iso: string) => boolean)` | Unset | Disables endpoints; range interior inspection is separately opt-in |
| `confirmText` | `string` | `"تایید"` | Explicit confirmation button text |
| `cancelText` | `string` | `"انصراف"` | Dismiss button text |
| `showGregorianToggle` | `boolean` | `true` | Shows calendar switching |
| `showTitle` | `boolean` | `true` | Shows the optional descriptive popup title, not the month/year headings or accessible popup name. When both this and showGregorianToggle are false, their entire header row is omitted |
| `showMonthYearSelectors` | `boolean \| "inline"` | `false` | false: existing arrow-only header; true: native selects (existing single API, opt-in range support); inline: clickable month/year header and internal panel |
| `yearRange` | `{past?: number; future?: number; min?: number; max?: number}` | Unset | Optional navigation-year window; nonnegative integer past/future counts around browser-local current calendar year; positive explicit min/max years override the respective count. Intersects minDate/maxDate. Applies when selectors are enabled; never rewrites selected values |
| `controlClassName` | `string` | Unset | Replaces default trigger sizing classes; not used by combined range |
| `showCalendarIcon` | `boolean` | `false` | Existing calendar icon on single/separate range triggers; ignored by combined fields |
| `triggerIcon` | `ReactNode` | Unset | Preserved custom single icon API, also accepted for each separate range trigger; takes precedence over showCalendarIcon; combined icons unchanged |
| `clearable` | `boolean` | `false` | Clear button when a controlled value exists; manual single fields retain an integrated disabled empty-state control and allow discarding dirty text. Range clears both endpoints, including a partial range |
| `manualInput` | `boolean` | `false` | Editable YYYY/MM/DD fields with separate calendar buttons; opt-in single/range, including separate and combined range layouts. Existing button triggers remain the default |
| `popupAnimation` | `"none" \| "anchored"` | `"none"` | Optional shared opening/closing paint for anchored single/range popups; modal openOnDialog continues to use KoochDialog's existing lifecycle |
| `loadHolidayData` | `boolean` | `true` | Load visible-month metadata while open; false aborts pending requests and suppresses stale metadata immediately |
| `highlightHolidays` | `boolean` | `true` | Holiday day color/marker only; does not change loading, disabled dates, weekday ordering or occasion text |
| `showOccasions` | `boolean` | `true` (Compact: `false`) | Show footer occasion text when metadata is loaded and the footer is enabled; does not disable highlighting or requests |
| `id` | `string` | Generated unique ID | Actual single/combined/start button ID; separate end uses `${id}-end` |
| `aria-label` | `string` | Unset | Explicit trigger name; separate range adds its start/end context |
| `aria-labelledby` | `string` | Unset | Referenced label IDs; separate range appends its own field/value name ID |
| `aria-describedby` | `string` | Unset | Help/error IDs forwarded to each actual trigger |
| `aria-invalid` | `boolean \| "true" \| "false" \| "grammar" \| "spelling"` | Unset | Caller state preserved; an invalid open picker draft/attempt additionally sets true |
| `aria-required` | `boolean \| "true" \| "false"` | Unset | Semantic required state; not native constraint validation |

Accessibility props apply to both Shared implementations and both range wrappers. Caller-supplied IDs must be unique. Reserve the derived `-validation` ID for local feedback; for a separate range, also reserve `-end`, `-popup` and field-name IDs. Manual fields use id / id-end on the actual inputs, and id-calendar / id-end-calendar on their separate popup buttons. Popup IDs are stable across opening/closing; closed popups may be unmounted.

### Single-only props

| Prop | Type | Default | Meaning |
| --- | --- | --- | --- |
| `label` | `string \| null` | `"تاریخ"` | Internal label associated with actual trigger; use `null` with an external field label |
| `placeholder` | `string` | `"انتخاب تاریخ"` | Empty trigger text |
| `labels` | `{today?,gregorian?,jalali?,title?}`; each `string` | `برو به امروز`, `تقویم میلادی`, `تقویم شمسی`, `انتخاب تاریخ` | Calendar text overrides |
| `size` | `"default" \| "compact"` | `"default"` | Compact trigger 40px, desktop popup 300px / day cells 32px; touch/narrow calendar expands responsively; custom classes can override trigger sizing |
| `autoConfirmOnSelect` | `boolean` | `false` | Commit/close immediately; hides the whole footer including Today |
| `portal` | `false \| true \| "dialog"` | `false` | Inline; owned overlay portal (body outside a dialog); or native top layer with owned-overlay fallback respectively |

### Range-only props

| Prop | Type | Default | Meaning / limitations |
| --- | --- | --- | --- |
| `placeholderStart` | `string` | `"انتخاب تاریخ"` | Empty start text |
| `placeholderEnd` | `string` | `"انتخاب تاریخ"` | Empty end text |
| `labels` | `{start?,end?,today?,gregorian?,jalali?,rangeTitle?}`; each `string` | `تاریخ رفت`, `تاریخ برگشت`, `برو به امروز`, `تقویم میلادی`, `تقویم شمسی`, `انتخاب بازه سفر` | Field/calendar names |
| `labelsAbove` | `boolean` | `false` | Labels above separate fields only |
| `showFieldLabels` | `boolean` | `true` | Internal labels for separate triggers |
| `size` | `"default" \| "compact"` | `"default"` | Separate triggers only. Compact uses minimum 40px height and form-control padding/type; internal two-line labels can increase height. Combined field keeps fieldSize |
| `visibleMonthCount` | `"auto" \| 1 \| 2` | `"auto"` | auto: existing one mobile / two >=640px; 1: one everywhere; 2: two everywhere (stacked on narrow screens), shared popup scroll constraints retained |
| `openOnDialog` | `boolean` | `false` | Shared KoochDialog rather than inline popup |
| `portal` | `false \| true \| "dialog"` | `false` | Same popup targeting as single; opt-in, ignored when `openOnDialog` is true |
| `dialogContentClassName` | `string` | `""` | Modal shell override only |
| `dialogBodyClassName` | `string` | `""` | Modal body override only |
| `dialogFooterClassName` | `string` | `""` | Forwarded, but range footer is inside the body; does not style those actions |
| `autoCommit` | `boolean` | `false` | Commit when second day is selected |
| `independentEndpoints` | `boolean` | `false` | Edit the opened endpoint without restarting/reordering the entire range; combined trigger starts with start-date editing |
| `rangeClickBehavior` | `"editEndpoint" \| "restartRange"` | `"editEndpoint"` | Default delegates to existing independentEndpoints behavior. restartRange restarts calendar day selection after either field opens, without clearing the committed value |
| `allowSameDay` | `boolean` | `true` | Whether equal endpoints can commit; duration limits can still exclude them |
| `minRangeLength` | `number` | Unset | Nonnegative integer minimum measured in calendar days under `rangeDurationMode` |
| `maxRangeLength` | `number` | Unset | Nonnegative integer maximum; must not be smaller than the minimum |
| `rangeDurationMode` | `"inclusive" \| "exclusive"` | `"exclusive"` | Inclusive counts both endpoints; exclusive counts start through the day before end. Does not relax endpoint eligibility |
| `validateInteriorDates` | `boolean` | `false` | Check every strictly interior date against the same disabled-day constraints before commit |
| `combinedField` | `boolean` | `false` | One two-segment trigger instead of two triggers |
| `showCombinedFieldLabels` | `boolean` | `false` | Keep segment labels visible after selection |
| `fieldSize` | `"standard" \| "compact"` | `"standard"` | Combined trigger only; minimum 64px / 48px |

Shared range also accepts the following props. They are **not exposed by the facade type**:

| Prop | Type / default | Purpose |
| --- | --- | --- |
| `showFooterActions` | `boolean`, `true` | Confirm, cancel, Today and occasion footer |
| `daySpacing` | `"compact" \| "normal" \| "comfortable"`, `"normal"` | Calendar spacing |

`DateRangePicker` accepts facade range props except `mode`. Compact accepts accessibility props plus `value`, `onChange`, `calendarType`, `disablePastDates`, `minDate`, `maxDate`, `disabledDates`, `daySpacing`, `fieldSize`, `combinedField`, `portal`, `size`, `showCalendarIcon`, `triggerIcon`, `showMonthYearSelectors`, `yearRange`, `visibleMonthCount`, `manualInput`, the four clear/holiday options above and all six `DateRangeSelectionOptions`. Its defaults: Jalali, past allowed, normal spacing, standard field, combined=true, portal=false, manualInput=false, clearable=false, loadHolidayData=true, highlightHolidays=true, showOccasions=false. It forces autoCommit=true, footer=false and arrival/departure labels. There are no additional callbacks for open/close, clear, cancel or visible month/year; clearing uses onChange. Reservation consumers retain existing navigation and holiday defaults. Only guest creation birth date adopts inline navigation (16F), clearing/no holiday metadata (16G), and manual input (16H).

## Accessibility contract (implemented in 6F-16A)

- `KoochField` associates its label with the actual trigger, merges help/error IDs, supplies semantic required/invalid state and preserves explicit accessible names/required overrides.
- Single and combined range use `id` directly. Separate range uses it on start and derives an end ID. Both separate controls receive descriptions and state, and have distinct start/end names.
- Every trigger has `aria-expanded`, `aria-haspopup="dialog"` and `aria-controls`. Modal range controls reference the actual shared dialog, not a second nested dialog.
- Single days reuse range `displayDateParts`: full date/weekday name, optional holiday text, `aria-pressed`, `aria-current="date"` for today and native `disabled`.
- Existing range day names/states and selection behavior remain unchanged; popup positioning was standardized separately in 16B.
- Manual inputs reuse KoochInput and KoochField labels/help/errors, aria-invalid and aria-required; native required is enabled for true aria-required. Calendar buttons keep expanded/haspopup/controls semantics and unique IDs. Labels target the inputs, not their calendar icons. Local text errors are outside the popup so they remain visible when closed.
- 16I adds grid/row/columnheader/gridcell semantics, roving day/option buttons and calendar-aware keyboard navigation. Date buttons retain full localized names, pressed/current/disabled states; cells expose selection independently of focus. Real browser/screen-reader certification remains pending.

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
| Direct month/year native selects | true retains existing mode | Opt-in true, shared internal implementation |
| Expandable internal month/year grid | inline opt-in implemented in 16F | Same, independently enabled; either month header can open it |
| Relative/explicit year navigation limits | Opt-in yearRange | Same |
| Visible month count | One | auto default / explicit 1 or 2 in 16F |
| Immediate selection | Opt-in | Opt-in; Compact preset enabled |
| Explicit confirm/cancel | Default | Default |
| Clear existing value | Implemented, opt-in `clearable` | Implemented, opt-in; clears both endpoints |
| Independent holiday loading / highlighting / occasion text | Implemented in 16G; all default true | Same; Compact keeps occasions=false |
| Min/max/custom disabled day | Implemented; rechecked on commit | Implemented; interior validation opt-in |
| Independent endpoint editing | Not applicable | Opt-in implemented in 16C |
| Same-day / min-max calendar-day duration | Not applicable | Opt-in implemented in 16C; inclusive/exclusive semantics, not reservation policy |
| Manual date text input | Opt-in implemented in 16H | Same; complete range validation, no manual endpoint swapping |
| Modal/focus integration | Implemented in 16B; native/fallback browser verification pending | Same; existing KoochDialog mode retained |
| Collision, flip, clamp, height and anchor/content tracking | Implemented via shared hook; simulated DOM verified | Same; range portal is opt-in |
| RTL | Implemented, forced | Implemented, forced |
| Configurable LTR/locale | Not implemented | Not implemented |
| Semantic Light/Dark surfaces | Implemented in 16D; generated CSS/token resolution tested, browser-unverified | Same, with shared scoped calendar states |
| Keyboard/ARIA | 16A associations plus 16I roving grid navigation implemented; browser/screen-reader verification pending | Same, one roving day across visible months |
| Reduced motion | Calendar button/select transitions disabled under reduced motion in 16D; existing shared controls/dialog rules retained | Same |

## Selection, validation and popup rules

- Final value is controlled; open state, visible month and draft are internal. Opening initializes draft from value. Both pickers now synchronize on semantic parent-value changes (the ISO scalar or endpoint scalars), not value-object identity. Equivalent objects/unrelated rerenders preserve draft. Synchronization does not commit or move focus.
- Single opens the value's month or today. Range normally opens startDate's month or today. With independent editing, opening the end field uses its existing endpoint month when available.
- Default range selection still starts a new range when none exists or draft is complete; an earlier second day reorders endpoints. Same-day ranges remain allowed by default. Stay-specific checkout-after-checkin remains caller/backend validation.
- All commits now validate the latest candidate against current endpoint bounds/disabled days and opted-in policies. Invalid or incomplete ranges do not call `onChange` or close the popup. Bounds are inclusive. Interior-day inspection remains off by default.
- Outside dismissal/cancel does not commit. Single explicit confirmation may return null for an empty draft. Opt-in clearing commits null immediately through the existing onChange contract (see 16G below).
- Today in single updates draft and month; range Today navigates only. Auto-confirm single and Compact range hide the footer and Today shortcut.
- Without yearRange, selectors retain descending years from minDate's year or 1 through maxDate's year or today+100. Selector-enabled arrows respect date bounds and configured year limits. Existing selector-disabled reservation arrows retain their behavior. Inline defaults also restrict navigation to the displayed year window; selected values are never clamped automatically.
- Single and nonmodal range now share `useAnchoredPopover`; inline remains absolute, portals fixed. Modal range still uses KoochDialog. See the popup contract below.
- Range displays two months at >=640px, one below. All calendars remain RTL, including Gregorian mode. Locale switching is not a general internationalization API.
- Ordinary dates use browser-local time; GuestCreateDialog's max birth date and server creation validation use Tehran's day. Do not silently change timezone policy globally.
- Holiday metadata is informational, not room availability. Failure does not block selection. Single always loads metadata when open; range can opt out only through Shared props.

### Endpoint editing and validation (6F-16C)

- `independentEndpoints=false` retains the restart/reorder interaction. When enabled, opening start edits the start while retaining a valid end; any invalid resulting range clears the draft end and requires reselection. Opening end preserves start and never reorders it after an invalid end attempt. Missing start is selected first. After start selection, the next day selection targets end. Explicit confirmation is still required unless autoCommit is enabled; with autoCommit a valid retained endpoint can complete the range immediately.
- Duration is a number of calendar days, not elapsed 24-hour payment windows. For 2026-03-10 through 2026-03-12, exclusive length is 2 and inclusive length is 3. Same-day length is 0 exclusive / 1 inclusive; both `allowSameDay` and length limits apply. Invalid limit configuration blocks commit with Persian feedback.
- Endpoint eligibility always applies to both dates, even an exclusive checkout/end. `validateInteriorDates=true` additionally checks strictly interior dates using the same array/predicate, bounds and past-day logic. Inclusive validation therefore covers both endpoints plus all interior dates; exclusive duration does **not** make a disabled checkout selectable. A consumer needing separate checkout eligibility requires a separately approved contract; do not infer availability from this UI option.
- Interior scanning is linear in range length and optional; consumers should set appropriate limits for their use case. No reservation-specific limit is imposed globally. Dates remain Gregorian ISO strings regardless of the visible calendar.
- Explicit and automatic commits use the same `getDateRangeValidationError` path. Rendering and commit share `isDateDisabled` with the single picker. Fresh disabled predicates and current browser-local today are checked again at commit; changed bounds while open invalidate, but do not erase, the draft. Correcting constraints or selecting a valid replacement clears the feedback.
- Invalid drafts/attempts show a Persian inline `role="alert"`, linked through trigger `aria-describedby` and `aria-invalid`, preserving caller-provided help/error associations. Auto-commit presets show feedback even without footer buttons.
- Single-date selection also rechecks eligibility immediately before explicit/immediate commit and synchronizes external scalar changes. Its existing explicit empty/null commit behavior is retained; optional clear behavior is documented below.

```tsx
<KoochDatePicker mode="range" value={dates} onChange={setDates}
  independentEndpoints allowSameDay={false}
  minRangeLength={1} maxRangeLength={30} rangeDurationMode="exclusive"
  validateInteriorDates disabledDates={blockedDates} />

// Promotion/report calendar-day range: both endpoint days count.
<DateRangePicker value={reportDates} onChange={setReportDates}
  rangeDurationMode="inclusive" minRangeLength={1} maxRangeLength={31} />
```

These are API examples, not migrations of booking/business rules. Property/date availability, pricing, capacity and server validation remain authoritative and unchanged.

### Internal month/year navigation (6F-16F)

- `showMonthYearSelectors="inline"` makes the visible month/year header a toggle with aria-expanded/aria-controls. A shared panel appears below the header **instead of** the weekday/day grid, inside the existing popup/dialog. It creates no nested dialog, portal, popover or focus trap.
- Twelve numbered months in a 3×4 right-hand grid and a separately scrollable two/three-column left-hand year grid highlight the currently visible values with aria-pressed. Full month names remain in aria-label and native title tooltips. Opening/choosing a year centers the highlighted year by changing only that grid's scrollTop; ResizeObserver keeps year columns, semantic rows and keyboard offsets synchronized. Explicit month and year activation in either order (including the highlighted options) returns to the chosen month without committing a date. Native mode retains actual select controls.
- Selecting a year preserves the visible month, selecting a month preserves its year, except when date-bound clamping requires the nearest valid boundary month. Months without minDate/maxDate overlap are disabled; partial boundary months remain navigable and existing day constraints apply. Arrows and Today cannot bypass an enabled navigation window. Invalid year windows have no navigable year and show feedback.
- `yearRange.past/future` count calendar years relative to browser-local today, inclusive of the current year. With past=90/future=0 the normal list has 91 years, further intersected with date bounds. Explicit min/max override the corresponding relative side and refer to **active-calendar year numbers**, not Gregorian ISO bounds. Relative counts are preferable when allowing calendar switching. Unset sides retain existing defaults.
- Navigation does not call onChange, modify the controlled value/draft, commit a date or invalidate an existing selection. An out-of-window saved year is shown as a highlighted disabled context item with an explanation; the saved date is not silently rewritten. Navigation-window constraints are not a new server birth/booking validity policy.
- Header toggle or «نمایش روزها» returns to days without committing. In 16I it restores an appropriate day-grid focus in the navigated month. Escape first closes this panel, then dismisses the picker on the next press; it does not dismiss the parent dialog. Existing date confirmation/immediate selection rules are unchanged.
- Inline calendar switching preserves a separate underlying visible-date context, rather than resetting to the selected date. Round trips therefore keep the navigated month. Legacy native/arrow-only modes retain their prior calendar-switch behavior for compatibility.
- Range headers target their own month; choosing the second month shifts the first accordingly and preserves chronological order. At a lower boundary the first month is clamped and the panel targets that first header. An unavoidable trailing month outside the navigation window is displayed disabled, not made bookable. Default auto month count/metadata scope remains responsive; forced counts fetch exactly those visible months.
- Relative navigation years remain browser-local, while GuestCreateDialog's maxDate and backend birth validation retain Tehran-day semantics. No timezone policy is unified. Existing shared semantic colors, focus outlines, touch targets, reduced-motion rules, anchored positioning and content-resize tracking apply to the panel.

```tsx
// GuestCreateDialog: only production migration in 16F.
<KoochDatePicker mode="single" value={birthDate} onChange={setBirthDate}
  showMonthYearSelectors="inline" yearRange={{ past: 90, future: 0 }}
  manualInput clearable loadHolidayData={false} highlightHolidays={false} showOccasions={false}
  maxDate={tehranToday} autoConfirmOnSelect portal="dialog" />

// Optional range navigation; this does not change any booking rule.
<DateRangePicker value={dates} onChange={setDates}
  showMonthYearSelectors="inline" yearRange={{ past: 5, future: 2 }}
  visibleMonthCount={1} minDate={minimumDate} maxDate={maximumDate} />
<DateRangePicker value={dates} onChange={setDates}
  showMonthYearSelectors="inline" visibleMonthCount={2} />
```

### Styling, icons and sizing (6F-16D)

| Part / state | Existing semantic tokens / behavior |
| --- | --- |
| Popup surface, foreground, border | `--popover`, `--popover-foreground`, `--border`; modal range keeps its existing shared dialog surface |
| Header, month navigation, normal days | `--foreground`; secondary weekdays/placeholder use `--muted-foreground`; button surfaces use `--background`, hover `--muted` |
| Today | `--theme-primary` border and `--theme-primary-text` text |
| Selected day / range endpoint | `--theme-primary` fill with `--primary-foreground` contrasting text/holiday marker |
| Range interior | `--theme-primary-soft` background, `--theme-primary-text` foreground/marker |
| Disabled day | Existing muted/opacity behavior; selected, disabled, interior, today, holiday precedence is preserved |
| Unselected holiday / occasion details | `--destructive`; holiday hover uses the Light/Dark-aware `--theme-danger-soft`; selected/disabled marker overrides retained |
| Footer confirm / secondary actions | Primary fill and matching foreground, secondary background/foreground/border; disabled actions reduced opacity |
| Focus / active / motion | Scoped calendar focus outline `--ring`, active border `--theme-primary`, 150ms semantic transitions; reduced motion removes calendar transitions |
| Trigger required / invalid / focus | Existing `.kooch-form-control` and KoochField contract, `--input-radius`, `--control-*`, `--theme-primary`, `--destructive`; no global CSS defaults changed |

- `showCalendarIcon` defaults to false. It uses KoochIcon's calendar mask backed by the existing `calendar-2.svg`. A supplied `triggerIcon` takes precedence; custom decorative icons should remain aria-hidden. For separate ranges, the same icon is rendered on both endpoints. Combined booking triggers keep their existing `calin.svg` / `calout.svg`, dimensions, labels and `fieldSize`.
- Single compact remains 40px high. Separate range compact is minimum 40px; use external labels (`labelsAbove`) or `showFieldLabels=false` when matching a one-line adjacent input. Both use shared form-control styling and 14px value typography. `controlClassName` remains the explicit sizing override and does not apply to combined booking fields.
- On narrow screens (<640px) or coarse pointers, calendar day rows are 44px high, navigation targets 44×44px, and calendar/footer actions have minimum 44px height. Compact single popup expands up to 360px within the existing viewport gutter, while desktop compact remains 300px with 32px day rows. Seven columns stay fluid: on very narrow screens day widths can be below 44px to avoid horizontal scrolling. Native month/year selects shrink within their existing header; this is not the planned internal panel.
- Range retains one visible month below 640px and two at/above 640px by default; 16F allows explicit 1/2 without changing reservation defaults. Month sections can shrink; very narrow footer actions wrap instead of stretching the popup. Existing anchored positioning, maximum height and internal scrolling are unchanged.
- These rules are scoped to calendar content, including modal/portaled content. They do not resize public booking triggers or change global form/button defaults. Real-browser overflow, touch/keyboard focus, contrast and theme checks remain pending.

```tsx
<KoochDatePicker mode="single" size="compact" showCalendarIcon
  value={date} onChange={setDate} />
<DateRangePicker size="compact" labelsAbove showCalendarIcon
  value={dates} onChange={setDates} />
```

### Popup, portal and dismissal contract (6F-16B)

- `portal=false` preserves inline presentation. The shared hook converts viewport coordinates into the absolute offset parent's coordinates. Inline cannot escape arbitrary ancestor overflow: use opt-in portal mode in scrollable forms.
- `portal=true` uses the nearest KoochDialog's owned overlay host, or `document.body` outside a dialog. `portal="dialog"` prefers native manual Popover (top layer, DOM retained beside trigger); missing API or a failed `showPopover()` falls back to the same owned host/body. No parent focus trap is disabled.
- The owned host is a fixed sibling of the dialog content, outside its scrolling/clipping area, with `aria-owns` on the dialog. Its controls are included only in that dialog's focus loop. The host does not intercept pointer events; popup content does.
- Positioning uses a 16px viewport gutter, RTL right alignment with horizontal clamping, automatic vertical flipping and side-specific maximum height. Content scrolls internally. Compact single retains its 72vh / 360px cap and 8px gap; other popup modes retain a 12px gap.
- Scroll/resize listeners, ResizeObserver on popup/anchor ancestors and animation-frame anchor tracking cover content expansion, recentering and layout movement. Side hysteresis avoids needless flipping; expansion flips when the other side can accommodate it. No separate month/year panel is implemented.
- Escape is handled by the active picker first: its expanded month/year panel closes before the popup. The shared primitive has an opt-in inner Escape callback and local event fallback covering asynchronous dialog portal mounting. Explicit cancel, confirm and immediate calendar commit close the picker and return focus to the originating trigger (including a separate range end trigger). Manual blur does not steal focus. Outside pointer dismissal discards calendar drafts without moving focus away from the newly activated control; dirty manual text follows 16H protections. Parent modal-range backdrop handling stays in KoochDialog.
- Calendar drafts reset to the controlled value on dismissal; manual text has the additional 16H stale-form protections below. Confirmation/immediate callbacks remain the commit boundary. This does not change business rules.
- Native top-layer, fallback accessibility ownership, actual focus behavior, mobile keyboards/visual viewport and RTL geometry still require real-browser verification. Mocked DOM rectangles and Popover methods are not browser evidence.

## Existing consumers

Paths are under `frontend/`. Counts exclude implementation wrappers and the gated demo.

| File | Purpose / configured behavior |
| --- | --- |
| `components/AccommodationSearchBox.tsx` | Home/results; Compact, Jalali, disablePastDates; density varies by search variant. reservationDateOptions (16J3), immediate valid-range commit |
| `components/booking/PropertyBookingPanel.tsx` | Marketplace/Direct; Compact, past disabled, compact spacing; Direct book entry uses separate fields. reservationDateOptions (16J3), immediate valid-range commit |
| `components/reservations/ManualReservationDialog.tsx` | Stay range, shared modal, min browser-local today on create, existing edit constraints; explicit confirm and wizard combined labels. reservationDateOptions (16J3) |
| `components/guests/GuestCreateDialog.tsx` | Birth date, manualInput=true, immediate commit, inline panel, past=90/future=0, max Tehran today, existing icon/dialog portal; clearable=true and all three holiday options=false; server validation unchanged |
| `components/guests/GuestManagement.tsx` | Optional editing birth date: same shared `guest-birth-date.tsx` preset as creation (6F-16J1). Saved ISO values, including historical dates outside navigation bounds, remain unchanged until edited. Manual dirty/invalid text blocks stale form submission through the existing picker contract |
| `components/reservations/AdminReservationsWorkspace.tsx` | Six separate compact single filters using dateFilterOptions (16J2); draft-only until Apply. Existing check-in/out/creation query fields, pagination reset and other filters retained; no new bounds |
| `app/owner/properties/[id]/reservations/page.tsx` | Two separate single check-in filters replace native dates (16J2). Standard sizing; draft-only until Apply; property-scoped query, other filters and pagination/reset unchanged; no new bounds |
| `components/reservations/ReservationDetailsDialog.tsx` | Refund/manual receipt single dates use financialDateOptions (16J5), compact/immediate/dialog-aware; existing separate time controls and timestamp contracts retained |
| `app/admin/wallet/withdrawals/page.tsx` | Payment timestamp: separate single date (financialDateOptions) and standard time input; both required, existing local-minute initialization and local → UTC conversion. Existing final review retained |
| `app/admin/settlements/page.tsx` | Payment timestamp: separate single date (financialDateOptions) and standard time input; both required, existing local-minute initialization and local → UTC conversion |
| `components/tasks/AdminTaskCreateDialog.tsx` | Optional compact single date/dialog portal; inline month/year, manual entry, clear/calendar icon, metadata enabled (16J4). Explicit confirmation and occasion defaults retained. Built-in clear resets both date and time through existing callback; local date/time → UTC unchanged |
| `components/promotions/PromotionWorkspace.tsx` | Admin/Owner range, autoCommit, modal, labels above. campaignDateOptions (16J4), independentEndpoints, inclusive duration; same-day campaigns retained. Manual validity checked before leaving the date step |
| `components/pricing/PricingBulkEditDialog.tsx` | Owner/Admin fallback range, dialog portal, past disabled/min local today, explicit confirm. independentEndpoints, same-day/inclusive UI (16J4B); manual/clear/panel off, holidays unchanged. Counts both boundaries and weekday-matching days; converts end once to the existing exclusive callback contract |
| `app/admin/reports/page.tsx` | Two standard single filters using dateFilterOptions (16J2); start max browser-local today, end min start and disabled until start exists. Built-in start clear also clears end; missing end still defaults to today on Apply |
| `app/admin/activity-history/page.tsx` | Two compact single filters using dateFilterOptions (16J2); valid commits auto-apply through existing debounce, invalid text never changes applied filters. Existing Tehran inclusive-day/exclusive-next-day UTC query boundaries retained |
| `app/admin/welcome-gifts/page.tsx` | Two compact immediate single dates/dialog portal; campaignDateOptions (16J4), no clear action. Required start/end, existing ordering validation and payload unchanged |

There are 12 application consumer files / 21 JSX sites at the 16R baseline. `components/dev/DatePickerTestSurface.tsx` has five examples; `app/dev/date-picker-test/page.tsx` returns notFound in production. It can still load holiday metadata outside production.

Native time controls remain in checkout, property forms/wizard, tasks and financial forms; the shared picker does not support time. Admin withdrawal/settlement datetime-local inputs were replaced by coordinated date/time fields in 16J5. CalendarRangeGridEditor, RoomPricingMatrixEditor, RoomPricingCalendar, OwnerPricingGrid/OwnerInventoryGrid and PublicRoomTypeCalendarDialog are specialized inventory/pricing grids, not interchangeable form pickers.

## Known limitations and compatibility boundaries

1. Keyboard-grid interaction is implemented in 16I. Semantic styling/focus rings are reused, but real screen-reader behavior, contrast, very narrow widths and browser rendering remain unverified.
2. Inline popups can still clip under arbitrary ancestor overflow; identified modal consumers use opt-in portals. Actual viewport/native Popover/fallback outcomes remain browser-unverified.
3. Standardized Escape and focus return have simulated DOM coverage only; real browser, screen reader and mobile keyboard coverage is pending.
4. Interior-day and duration policies are opt-in; business-specific consumer adoption still needs review. Range scanning is linear; timezone policy changes and automatic overnight constraint refresh without interaction are not implemented. Manual text input is now opt-in; browser/IME/mobile caret behavior needs real-device verification.
5. `dialogFooterClassName` does not style range's body-contained actions. Combined field ignores `controlClassName`, `labelsAbove` and `showFieldLabels`; use its dedicated props.
6. Year lists are not virtualized; use a focused yearRange for large calendars. Month/year keyboard grids and local focused-year scrolling are implemented in 16I; real-browser scrolling, mobile fit and screen-reader interactions remain unverified.
7. Pure picker calendar helpers are shared, but wrapper APIs and single/range selection responsibilities intentionally remain separate. No native required input, form serialization, time selection, general disabled prop or custom locale/LTR API exists.
8. Holiday coverage/loading/error is not surfaced by the calendar UI. Both pickers now support metadata opt-out; cache remains per-instance, not a global subsystem.

## Tests and verification

| Test file under `frontend/tests/` | Coverage |
| --- | --- |
| `date-picker-keyboard.test.tsx` | Both calendars, RTL arrows/week navigation, leap/month/year boundaries, roving/semantics, constraints, single/range selection, responsive months, month/year grids/local scrolling, modal focus, layered Escape, dialog Tab wrapping and manual-input IME isolation; simulated DOM |
| `date-picker-clearing.test.tsx` | Opt-in/empty states, single/separate/combined/Compact clearing, exactly-once callbacks, accessible non-nested controls, focus/required semantics and stale draft/error removal |
| `date-manual-input-utils.test.ts` | Both calendars/digit sets, strict leap/month boundaries, ISO round trips, automatic separators/caret positions and excess-input rejection |
| `date-picker-manual-input.test.tsx` | Manual single/range lifecycle, paste/editing, constraints, immediate/explicit commit, deduplication, external values, calendar switching and stale-form protection; simulated DOM only |
| `date-picker-accessibility.test.tsx` | 16A label/help/error/required associations, explicit forwarding, unique IDs, wrapper propagation, modal controls and full single-day states |
| `date-picker-popup.test.tsx` | Mocked viewport collision/flip/clamp/height, scroll/resize/layout/content tracking, native/failing/missing Popover, owned focus scope, nested Escape, outside dismissal and confirm/cancel focus |
| `date-picker-selection-contract.test.tsx` | Independent/default editing, same-day/duration modes, interior/endpoint disabled dates, dynamic constraints, semantic controlled synchronization and explicit/automatic commit revalidation in single/range |
| `date-picker-styling.test.tsx` | Actual Tailwind utility generation and Light/Dark variable resolution; semantic day/holiday/range/footer states, icon precedence, sizing overrides, unchanged combined icons, scoped focus/touch/reduced-motion CSS. Not a browser screenshot/computed-layout test |
| `shared-calendar-utils.test.ts` | Gregorian century/leap February and Jalali Esfand boundaries, round trips/ISO preservation, immutable navigation, bound clamping, grid padding/order, digit/formatting and existing inclusive/exclusive duration rules |
| `date-picker-month-year-panel.test.tsx` | Shared panel toggle/highlight/scroll, month/year independence, non-committing navigation, relative/explicit bounds, preserved out-of-window values, both-calendar switching, either range header/counts, native defaults, nested Escape/focus |
| `single-date-birth-selection.test.tsx` | Immediate/explicit modes, direct month/year, future bounds in both calendars |
| `guest-create-dialog.test.tsx` | Real birth picker integration and ISO payload; optional state |
| `compact-date-range-picker.test.tsx` | Combined/separate controls, immediate commit, Escape/draft/focus and range names |
| `holiday-date-picker.test.tsx` | Simulated portal geometry, metadata behavior, footer and outside pointer |
| `holiday-calendar.test.ts` | Ranges, year boundary, cache/dedup/abort |
| `admin-task-create-dialog.test.tsx` | Date/time serialization and caller clear |
| `form-control-visual-contract.test.tsx` | Shared CSS contract, not computed visual geometry |

Recorded 6F-16A verification (2026-12-11): 19 tests passed across `date-picker-accessibility.test.tsx` and `single-date-birth-selection.test.tsx`; TypeScript and `git diff --check` finished with exit code 0. No broad suite or full build ran. JSDOM assertions and mocked geometry do not prove browser positioning, screen-reader announcements, native Popover support, contrast or mobile touch behavior. Desktop/mobile RTL and both-theme browser checks remain unverified. Exhaustive leap dates, stale draft/bounds and disabled interior ranges need future focused coverage.

6F-16B verification (2026-12-11): the initial popup/accessibility/birth/compact-range run passed 49 tests. A subsequent popup/task/welcome-gifts run passed 30 tests and failed two pre-existing time-sensitive welcome-gift status assertions: October 2026 fixtures are now past, but expect active/capacity-reached labels. Campaign status logic was not modified. A separate dialog-aware campaign-date test and all four single/range missing/throwing-Popover fallback cases passed (5 tests). The final focused popup/holiday-popup run passed 21 tests (9 unrelated tests skipped), including immediate-selection and separate end-trigger focus restoration. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` finished with exit code 0. No full build or broad suite was run; counts above include repeated checks, not unique test totals. All popup evidence is simulated DOM, not a real browser.

6F-16C verification (2026-12-11): the final sequential, single-worker run passed 35 focused tests across `date-picker-selection-contract.test.tsx`, `compact-date-range-picker.test.tsx` and `single-date-birth-selection.test.tsx`; 17 unrelated cases were filtered out. This includes all 30 new selection-contract tests and five existing selection/focus/default regressions. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` completed with exit code 0. No campaign fixture tests, broad suites, backend checks or full builds ran. Verification is simulated DOM, not real-browser evidence; browser keyboard/screen-reader checks and consumer-specific adoption remain separate. The existing stale Browserslist metadata warning was not changed.

6F-16D verification (2026-12-11): 21 styling/accessibility tests passed; seven targeted existing compact/combined/holiday tests passed (22 unrelated cases filtered out). The seven styling tests were rerun successfully after the final scoped CSS assertions; these are repeated checks, not seven additional unique tests. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` completed with exit code 0. CSS tests compile actual project Tailwind utilities with PostCSS and resolve the real root/dark variables, alongside scoped CSS rule checks. This is stronger than class-name assertions but is not computed browser layout, contrast, native select or touch verification. Desktop/mobile RTL, both themes, coarse-pointer sizing, popup clipping and focus visibility still need a real-browser pass. No broad suite/full build ran; existing Browserslist metadata warnings were left untouched.

6F-16E verification (2026-12-11): 25 shared-calendar utility tests passed. A separate targeted run across single-date birth selection, compact range, selection contracts and holiday pickers passed 25 tests (40 unrelated cases filtered out). Coverage includes library leap/month boundaries, conversion round trips/ISO preservation, Saturday-first grids, immutable/clamped navigation, bounds/disabled days, inclusive/exclusive duration, unchanged default/independent selections and placeholder localization, and visible-month holiday requests. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` completed with exit code 0. No broad suites, full build or production-consumer changes occurred. These are unit/simulated DOM results, not browser verification or exhaustive validation of every historical year, timezone or library boundary. Existing browser-verification limitations remain; Browserslist metadata was not updated.

6F-16F verification (2026-12-11): 26 targeted birth-form/native/accessibility/popup tests passed (23 unrelated cases filtered out). The final panel/month-count/metadata run passed 20 tests (11 unrelated holiday cases filtered out); two additional targeted Today-limit tests passed (17 other panel cases filtered out). The 19 panel cases were exercised across those runs, not counted again from the earlier preliminary run. Total unique focused cases: 48. A lower-bound clamp defect for navigation from the second range header was found and fixed; stale-header and inclusive metadata-end expectations in new tests were corrected. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` completed with exit code 0. No broad tests/full builds/backend changes occurred. Real browser RTL desktop/mobile, both themes, year scrolling/focus and native/fallback popup resize still require verification. Existing stale Browserslist metadata warnings were not changed.

## Approved development roadmap

Each item requires its own scoped implementation and tests. Listing it here is not permission to change financial, stay or capacity rules.

### Month/year panel — implemented in 6F-16F, browser verification pending

- Expand **inside the existing calendar below its header**; no separate dialog, popover or bottom sheet.
- Month grid and internally scrollable year grid.
- Preselect the currently visible month/year; scroll to that year on opening.
- Configurable year range; respect minDate/maxDate.
- Navigation changes the visible month/year only, never commits a selected date.
- Independently configurable for single and range.
- Disabled for existing reservation date-selection consumers unless separately approved; preserve their current defaults.
- Existing 6F-15C native selects remain available through true. Guest creation birth date alone uses the approved inline replacement; no other production consumer is migrated.

### Other 6F-16 workstreams

| Workstream | Status / guardrail |
| --- | --- |
| Accessibility contract and permanent documentation | Implemented by 16A; shared calendar/grid keyboard work implemented by 16I, real-browser/screen-reader verification remains pending |
| Shared popup/modal focus, Escape and collision behavior | Implemented by 16B with opt-in consumer migration; real browser/native/fallback checks remain pending |
| Range commit/revalidation and controlled-draft policy | Implemented by 16C; consumer-specific adoption separate, no new global stay rule |
| Single semantic theming, touch targets, reduced motion | Implemented by 16D in shared picker scope; browser visual verification remains pending, no public trigger redesign |
| Pure calendar helper reuse and leap/boundary tests | Implemented by 16E in date-utils; selected leap/boundary coverage, not an exhaustive library/calendar certification or operational calendar rewrite |
| Resolve facade gaps / ineffective footer styling API | Planned; migrate consumers without restoring parallel APIs |
| Clear behavior and independent holiday metadata configuration | Implemented in 16G; only GuestCreateDialog migrated |
| Optional manual date entry | Implemented in 16H; only GuestCreateDialog migrated. Native caret, mobile keyboards and screen-reader/browser verification pending |
| Keyboard/focus navigation | Implemented in 16I with no new public configuration or consumer migration; keyboard focus does not change dates or booking rules |
| Optional anchored popup animation | Implemented in 16K1C for single/anchored range; default none, homepage alone enabled. Simulated lifecycle/placement checks only; browser animation verification pending |
| Configurable range field-click behavior and aligned public layout | Implemented in 16K1A; restartRange/comfortable density enabled only on homepage. Actual browser visual verification pending |

Manual entry was explicitly approved in 16H. Configurable locale/LTR and consumer-specific stay policies remain outside this task.

## Changelog

| Task | Change |
| --- | --- |
| 6F-16K1E/F | Hide equivalent internal modal titles at manual reservation/campaign consumers; integrate manual single input calendar/clear adornments; isolate single RTL arrow glyphs; compact side-by-side numbered month/year panel with explicit two-option auto-return and valid chosen-month focus. Native selectors, homepage and booking rules unchanged |
| 6F-16K1G | Refine integrated single-field calendar/clear hover and focus paint with primary/danger theme tokens, inherited icon color and stable input-height action areas; no selection or consumer configuration changes |
| 6F-16K1D | Month headings share their own day-grid panel, independently positioned arrows and explicit centered alignment; titles one typography step smaller, semantic weekday divider. New showTitle plus existing showGregorianToggle exposed through wrappers; homepage alone hides both optional controls |
| 6F-16K1C | Shared opt-in anchored scale/fade/translation, resolved field-based origin, noninteractive exit presence and reduced-motion bypass. Homepage alone opts in; defaults, modal presentation, selection and booking contracts remain unchanged |
| 6F-16K1B | Adjacent range endpoints on the same week row and calendar month receive a 4px background-only seam. Full click targets, centered labels, endpoint theme/radius, compact density and continuous interior highlighting remain unchanged |
| 6F-16K1A | Opt-in restartRange field-click policy; committed dates retained until a valid new range commits. Full-width month-title alignment and identical weekday/day columns; homepage alone opts into restart and existing comfortable density. Compact date dimensions and all booking constraints retained |
| 6F-15C | Single opt-in native month/year selects and trigger icon; GuestCreateDialog immediate selection, future-date restriction and server creation guard |
| 6F-16R | Read-only architecture/capability baseline; no implementation |
| 6F-16A | Forwarded accessibility props and KoochField integration, unique range IDs, popup relationships, full single-day names/states; established this document. No selection, validation, positioning, design or business-rule changes |
| 6F-16B | Reused anchored-popover for both pickers, collision/height/content tracking, dialog-owned fallback portal/focus scope, active Escape and dismissal focus rules; opt-in task/welcome/refund/bulk-pricing migrations. Selection and business rules unchanged; browser verification pending |
| 6F-16C | Opt-in independent endpoints, same-day/duration/interior validation; shared day constraints and fresh commit validation; semantic draft synchronization for both pickers. No consumer/business-rule migration; 16A/B popup and accessibility preserved |
| 6F-16D | Semantic single-picker surfaces/states, shared scoped calendar focus/touch/reduced-motion styling, opt-in shared calendar icon and compact separate-range sizing; existing custom/combined icons and 16A/B/C behavior retained. No new SVG or global form defaults |
| 6F-16E | Consolidated pure calendar conversion, names, ISO/display formatting, grids and navigation in existing date-utils; reused shared digits and existing day/range validation. Preserved compatibility exports, placeholder/timezone/selection differences; no consumer, styling or public prop changes |
| 6F-16F | Shared opt-in inline month/year grid with scoped year scrolling, yearRange limits and range month count. Preserved native true/default false and reservation defaults; birth-date creation alone migrated to inline past=90/future=0. Navigation and date selection remain separate; no backend changes |
| 6F-16G | Opt-in separate clear action for single/separate/combined range; independent holiday loading, visual highlighting and footer occasions exposed through facade/wrappers. Guest birth date alone enables clearing and disables all holiday options. Defaults, validation and booking rules unchanged |
| 6F-16H | Opt-in shared manual date entry with localized masking/strict calendar parsing, existing eligibility/range validation, separate calendar controls, explicit/immediate commits and stale-form protection. Only GuestCreateDialog adopts it; no backend or booking-rule changes |
| 6F-16I | Shared day/month/year roving grids, RTL/calendar-aware movement, focus initialization/restoration, selected/disabled semantics and live month announcements. Layered Escape reuses anchored-popover and KoochDialog focus ownership. Manual caret/IME isolated; no public props, consumer configuration, date-selection or business-rule changes |

## Clearing and holiday presentation (6F-16G)

- `clearable=false` preserves existing trigger sizing/layout. When enabled, a fixed 44px clear-control column is reserved even when empty, avoiding text/icon overlap and appearance-related shifts; 16K1E/F manual single fields instead reserve this space inside the input's border and keep an empty disabled control. The existing close icon is in a separate shared button, never nested in a trigger; Persian names are «پاک کردن تاریخ» / «پاک کردن بازه». Separate range has one clear action for both fields.
- Clearing calls `onChange(null)` or `onChange({startDate:null,endDate:null})` exactly once, discards draft/error/occasion state, closes any open panel and restores focus to the originating trigger (start for a never-opened separate range). It never opens the calendar or submits a surrounding form. Controlled values remain caller-owned; required/invalid attributes and consumer-required validation are not removed or bypassed.
- `loadHolidayData=false` prevents requests, aborts outstanding work and ignores late responses. No stale markers or footer text survive disabling. Existing per-instance cache/deduplication and failure-tolerant selection remain unchanged. No metadata is necessary for date selection or validation.
- `highlightHolidays=false` hides holiday-specific color/markers, not Today, selected, disabled, range or weekday states. Loaded official/weekly classification and accessible date metadata remain factual. `showOccasions=false` hides footer text only; it does not suppress loading or highlighting. Existing single immediate mode and Compact's hidden footer still take precedence over footer presentation. No additional weekend rule is inferred when metadata is absent.
- Public/reservation consumers are not migrated. Birth-date creation is the only changed consumer; saved out-of-window dates, navigation bounds, immediate commit and server validation remain unchanged.

```tsx
<KoochDatePicker mode="single" value={birthDate} onChange={setBirthDate}
  manualInput clearable loadHolidayData={false} highlightHolidays={false} showOccasions={false}
  showMonthYearSelectors="inline" yearRange={{past:90,future:0}}
  maxDate={tehranToday} autoConfirmOnSelect portal="dialog" />
```

Verification (2026-12-11): 24 unique focused cases passed across three sequential targeted runs (15 + 8 + 3 executions; two holiday presentation cases were rerun after adding loaded-state disabling assertions). These cover eight clear/default/draft cases, six holiday configuration/pending-request cases, two birth-date integration cases, and eight existing default selection/holiday/accessibility regressions. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0. Existing Browserslist age and Git LF/CRLF notices were not changed. All interaction checks used simulated DOM; real desktop/mobile RTL, both themes, clear-control fit/touch/focus and native/fallback popup behavior still require browser verification. No backend changes, full build or broad test suite ran.

## Optional manual date entry (6F-16H)

### Input, parsing and validation

- `manualInput=false` leaves the existing button triggers and default selection semantics unchanged. Opt-in replaces date text with KoochInput controls and keeps a separate calendar-icon button. Combined range remains a grouped pair of labeled endpoints (stacked at very narrow widths); separate range retains its responsive two-field layout. No nested interactive elements are used. Calendar/clear controls retain semantic colors and touch sizing; existing custom trigger icons remain supported.
- Editable display is **YYYY/MM/DD** with Persian digits in both calendars. Persian, Arabic and English digits are normalized through `persian-digits.ts`. Eight compact digits and complete pasted dates are masked into the same slash format. Separators are inserted while typing; non-digit separator characters are stripped, not interpreted as another locale's date order. No DD/MM/YYYY, two-digit year or partial-component parsing is supported. Excess digits remain invalid rather than being silently truncated into a valid date.
- `parseCalendarInput` requires a four-digit positive year and two-digit month/day, checks calendar-specific month length, and round-trips the actual calendar fields. Impossible days, non-leap Esfand/February and overflow are rejected, never rolled into another month. Values emitted by onChange are still Gregorian ISO YYYY-MM-DD. Existing Day.js/Jalaliday and browser-local timezone semantics remain unchanged.
- Complete text passes the existing `isDateDisabled` and `getDateRangeValidationError` contracts at commit time, including current minDate/maxDate, past/custom disabled days, same-day policy, inclusive/exclusive min/max duration and optional interior-date checks. Configured `yearRange` also limits newly typed dates; existing controlled dates outside its navigation window are not rewritten. Dynamic constraints are re-read before commit.
- The mask maps caret positions by digit count, supports replacing a selected text segment on paste, and handles Backspace/Delete at generated separators without repeatedly reinserting the same slash. DOM tests cover these mappings, not every mobile keyboard, composition/input-method or browser editing sequence.

### Draft, commit and form safety

- Text is independent of the committed controlled value. Incomplete/invalid text never emits onChange. Clearing text by typing is not implicit date clearing; use the opt-in clear action to emit null/null endpoints. Empty optional fields initially holding null remain valid. Caller-required validation is preserved, and manual inputs mirror true aria-required as native required.
- Single `autoConfirmOnSelect=true` and range `autoCommit=true` commit a valid complete manual value on Enter or blur. Enter prevents implicit parent form submission. An Enter followed by blur emits only once. Blur does not restore focus to the calendar icon or steal it from the next intentionally activated control.
- Explicit mode stages text without emitting onChange. Enter opens the existing calendar to confirm the draft; the existing confirm action validates and commits it. Popup buttons, not typing, continue to choose calendar days. There is no second confirmation system.
- Range text never silently swaps endpoints. Editing an end leaves the start intact. With independentEndpoints=true, editing a start retains a valid end and clears an invalidated draft end. With false, a changed valid start restarts the draft and requires an end, consistent with the existing default calendar interaction. Only a complete valid range emits one callback.
- Semantic external value changes replace pending text and errors; equivalent object recreation does not. Calendar switching converts a valid text draft through its ISO date without committing; incomplete text remains uncommitted and must be corrected or explicitly discarded. Opening the calendar preserves current manual text rather than restoring an old value.
- Escape in a dirty input discards its uncommitted text, stops parent dismissal and leaves the input focused. Active-popup Escape continues through the shared dismissal primitive. Cancel discards drafts; **outside popup dismissal retains dirty manual text** while closing the calendar, preventing a subsequent form click from silently submitting the previous date. Existing calendar-only dismissal behavior is unchanged.
- A dirty manual control exposes Persian custom validity and associated inline feedback after blur/Enter/invalid submit. A scoped capture listener also blocks form submit when text is invalid or valid-but-unconfirmed, including noValidate forms and dispatched submit events. Form owners must still use the normal form/onChange contract and backend validation; directly invoking application submit functions outside DOM form submission is not guarded by this component. There is no automatic ISO name/form serialization.
- Clear actions retain exactly-once callbacks and discard text/calendar drafts and validation; required fields remain required. Moving focus to clear skips immediate blur commit so a discarded draft is not emitted before null; leaving clear without using it retains the normal blur commit policy. Explicit calendar confirmation returns focus to its originating calendar button. Existing positioning, portal/fallback focus scope, year panel and holiday configuration are reused unchanged.

```tsx
// Only migrated production consumer: optional birth date, Tehran maximum retained.
<KoochDatePicker mode="single" manualInput clearable value={birthDate} onChange={setBirthDate}
  autoConfirmOnSelect showMonthYearSelectors="inline" yearRange={{past:90,future:0}}
  maxDate={tehranToday} loadHolidayData={false} highlightHolidays={false} showOccasions={false}
  portal="dialog" />

// Reusable explicit range entry; not enabled on reservation consumers by this task.
<DateRangePicker manualInput combinedField independentEndpoints value={dates} onChange={setDates}
  allowSameDay={false} minRangeLength={1} maxRangeLength={30} rangeDurationMode="exclusive"
  validateInteriorDates disabledDates={unavailableDates} portal="dialog" />
```

Verification (2026-12-11/12): 75 unique focused cases passed across sequential filtered runs: 19 parsing/masking utility cases, 37 manual picker cases, 15 existing accessibility/popup/clearing regressions, and four relevant GuestCreateDialog cases. The initial text-draft regression exposed a dropped trailing slash during deletion/equivalent rerender; it was corrected and the affected case passed. Later checks cover avoiding blur-focus theft, required-after-clear feedback, and one null callback without committing the discarded draft. Runs include repeated cases and are not additive totals. Final TypeScript (`npm run typecheck -- --incremental false`) exited 0; whitespace checks cover tracked changes and the three new hook/test files. Existing Browserslist age and LF/CRLF notices remain unchanged. Real desktop/mobile RTL, Light/Dark, native caret/paste/IME, touch and screen-reader behavior remain browser-unverified. No full build or broad suite ran; no other production consumer, backend validator or booking policy is migrated.

## Guest editing adoption (6F-16J1)

GuestManagement now uses KoochDatePicker instead of a native date input. Creation and editing share `components/guests/guest-birth-date.tsx`; it supplies single mode, immediate selection, inline month/year navigation, past=90/future=0, Tehran today maxDate, manual input, clearable, calendar-2 icon, dialog portal and all holiday options disabled. No picker defaults or other consumers change. `value` remains the saved Gregorian ISO string or null; clearing submits null. Historical values outside navigation bounds are displayed and preserved, not silently clamped.

Changelog: 6F-16J1 — adopt the existing birth-date configuration in guest editing; share the unchanged creation preset. Existing manual-entry form guards prevent dirty, incomplete, impossible and future text from silently submitting the previous date.

Verification (2026-12-12): nine focused GuestManagement cases passed across sequential runs, covering saved/historical dates, unchanged update fields, normalized ISO editing, clearing, four invalid/incomplete/uncommitted cases, and immediate calendar selection/panel dismissal. Two relevant existing creation cases also passed after preset extraction; unrelated cases were filtered out. Initial new panel assertions used the wrong accessible name/pressed attribute and were corrected to match the existing accessibility contract. Backend read-only inspection found future-birth validation in CreateAsync only: GuestUpdateRequest and GuestService.UpdateAsync do not reject future dates. This backend gap is deferred to a separate task; no backend changes were made. Real desktop/mobile RTL, theme and screen-reader checks were not run.

### Server birth-date validation completion (6F-16J1B)

GuestService now shares one `ValidateBirthDate(DateOnly?)` helper between CreateAsync and UpdateAsync. It compares with today's date in `IranSiteTime.BusinessTimeZone` (Tehran): past dates, today and null are valid; future dates throw the existing Persian message `تاریخ تولد نمی‌تواند در آینده باشد.` through the existing ArgumentException → HTTP 400 `{ message }` contract. There is no lower age/year boundary: historical dates outside the frontend navigation window remain valid. Update authorization, duplicate checking, DTOs and all other fields are unchanged. This closes the backend gap recorded in 6F-16J1; no frontend or schema change is required.

Changelog: 6F-16J1B — shared server birth-date validation applied to guest updates as well as creation.

Verification (2026-12-12): eight focused backend cases passed (five update boundary/null cases and three existing creation regressions), with zero failures/skips. Update cases verify persisted unrelated fields and no changes after rejection; a date more than 90 years old remains valid. API compilation succeeded as part of the test run using a separate BaseOutputPath after the first default-output run was blocked by the running API executable. No service was stopped. Existing ImageSharp Debug license and unrelated compiler/analyzer warnings remain. `git diff --check` passed. Tests use the existing isolated InMemory fixture; no application database or HTTP integration test was used.

## Filter and report adoption (6F-16J2)

`lib/date-filter-options.ts` supplies a presentation-only preset: `showMonthYearSelectors="inline"`, `manualInput`, `clearable`, `showCalendarIcon`, `autoConfirmOnSelect` all enabled; `loadHolidayData`, `highlightHolidays`, `showOccasions` disabled. Each consumer retains its own value, callbacks, labels, size and date constraints. No `yearRange` is supplied: no new date-validation year restriction is added. The existing inline panel's finite year grid remains a navigation affordance; valid historical dates outside that grid can be entered manually without clamping their ISO values.

Reservation lists and reports keep separate single fields and existing Apply forms. Existing manual-entry custom validity and form-capture guards block dirty/uncommitted/invalid text from submitting stale filters. Enter commits only the input; blur does not commit twice. Clearing updates the existing draft and still requires Apply. Activity history remains auto-applied: incomplete/invalid text does not emit a filter change, and valid commit/clear follows existing debounce and page reset. No new timezone conversion or date-bound relationship is introduced. Reports preserve their browser-local start maximum and start-dependent end minimum; clearing start clears both endpoints through the existing callback, replacing redundant external clear buttons. Backend filtering/export calculations are untouched.

Changelog: 6F-16J2 — adopt the shared opt-in filter preset across Admin reservations, Owner property reservations, Admin reports and activity history; native Owner date fields removed. Booking/transaction/campaign consumers and picker defaults remain unchanged.

Verification (2026-12-12): six new integration cases with real pickers passed in sequential runs, covering all four consumers, localized manual entry, invalid/stale submission guards, clearing, historical dates, report bounds, property scope, unchanged ISO/Tehran query boundaries and Enter+blur request counts. The three existing focused reservation-filter/report/activity test files passed all 41 cases. TypeScript (`npm run typecheck -- --incremental false`) exited 0. Existing Browserslist age and LF/CRLF notices remain unchanged; no full build or backend tests ran. Tests use simulated DOM; actual browser RTL/mobile/theme/portal rendering and assistive technology remain unverified.

## Reservation range adoption (6F-16J3)

`lib/reservation-date-options.ts` supplies the three reservation consumers above with `showMonthYearSelectors=false`, `manualInput=false`, `clearable=false`, `independentEndpoints=true`, `allowSameDay=false`, `minRangeLength=1`, `rangeDurationMode="exclusive"`, `validateInteriorDates=false`, `visibleMonthCount="auto"`. Holiday loading/highlighting/occasion settings are not overridden: public Compact continues its existing occasions=false behavior; Admin keeps its existing presentation. No new min/max date, year restriction or booking horizon is introduced. Existing browser-local today and Gregorian ISO contracts remain unchanged.

Public Compact selection commits immediately only when both dates form a valid range. Admin modal requires its existing explicit confirmation. Editing checkout retains check-in; editing check-in retains a valid checkout, otherwise clears only the draft checkout and requires a new one. Incomplete/invalid drafts emit no onChange and therefore do not trigger availability or pricing through changed criteria. Cancel/dismiss retains the committed stay. A complete valid retained range can auto-commit on the first edited endpoint; this is intentional independent editing.

Combined-trigger compatibility fix: in independent mode, clicking the existing checkout segment opens checkout editing instead of always restarting at check-in. With focus on the combined button, RTL ArrowLeft opens checkout and ArrowRight opens check-in; Enter/Space keeps the existing check-in entry. No nested interactive elements, new controls or visual layout changes are introduced. Separate Direct fields retain their existing trigger behavior. Non-independent shared consumers are unchanged.

Checkout is exclusive for stay duration: arrival on one day and departure the next is one night. The last occupied night is the day before checkout. No interior disabled-day scan is enabled. None of these three consumers passes nightly availability through disabledDates; server availability/pricing stays authoritative. **Limitation:** the shared disabledDates array/predicate disables either calendar endpoint, including checkout; it cannot represent a stay-night-only restriction or different check-in/check-out rules. Do not feed nightly sold-out dates into it without a separate approved endpoint-aware contract. No such restriction or inventory policy was added here.

Changelog: 6F-16J3 — opt-in reservation selection policy at the three existing consumers, preserving public immediate/Admin explicit confirmation, existing holidays, responsive month count and search/state/request infrastructure; combined endpoint routing corrected only for independent editing.

Verification (2026-12-12): 32 focused cases passed sequentially: 22 across reservation-date-configuration, homepage-search and real Admin stay-control integration; seven selected public-property-booking regressions for Direct/Marketplace controls, criteria transfer, request deduplication, incomplete contexts and stale availability/quote responses; three selected Admin manual-booking regressions for guest/room state preservation and stale response/re-evaluation. New policy tests cover combined/separate independent endpoints, invalidated checkout, same-day rejection/one-night minimum, checkout-exclusive semantics, explicit confirmation and button-only contracts. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0. Existing Browserslist age and LF/CRLF notices remain. These are unit/simulated DOM checks, not real browser/mobile/theme or screen-reader verification. No backend tests, full build, API or inventory changes occurred.

## Campaign, task and bulk-pricing adoption (6F-16J4)

`lib/campaign-date-options.ts` shares inline navigation, manual entry and standard calendar icon, with clearable=false and holiday metadata/highlighting/occasion presentation enabled. PromotionWorkspace retains autoCommit and the existing modal; independent endpoints and inclusive calendar-day duration allow its already-supported same-day campaigns. Welcome gifts retain two separate immediate single-date fields and existing form validation. No new bounds, year limits, timezone conversion, campaign eligibility or permissions are added.

Promotion's dates are mounted only during step two and navigation uses buttons rather than form submission. A local date-area ref reuses the manual controls' existing native validity (`reportValidity`) before Next/Back/direct step navigation or Save, so invalid/uncommitted text cannot disappear and silently leave an old committed range. This adds no parsing or business-rule validator. Welcome gifts and tasks reuse the existing picker form-submit guard. Task manual entry still requires explicit calendar confirmation; clearing also clears the optional time via its existing onChange(null) path, replacing the redundant external clear button. Task UTC serialization is unchanged.

**Historical 16J4 bulk-pricing gap (resolved in 16J4B below):** the picker accepted inclusive/same-day selection, but parent validation rejected equal boundaries and the summary/submission still used exclusive stay semantics. The correction was intentionally deferred from that configuration-only task. Operational calendars and custom renderDateRangeFields consumers were not migrated.

Changelog: 6F-16J4 — campaign preset, task manual/clear configuration, promotion step validity protection, and bulk fallback picker configuration; no backend or pricing calculation changes.

Verification (2026-12-12): 31 unique focused cases ultimately passed across sequential filtered runs. Initial existing task/welcome/promotion run: 23 passed, two failed because October 2026 campaign fixtures were evaluated after their period. Pinning only the test file's Date clock to the fixture execution period corrected both without changing assertions or production status logic. Four subsequent targeted cases passed (two corrected fixtures and two new task manual-input/UTC cases; 17 unrelated cases skipped in that run). Four new real-picker integration cases passed across follow-up runs (promotion same-day/manual validity, welcome ISO payload/invalid text, bulk multi-day/same-day explicit selection and existing same-day submission block). New test setup was corrected for asynchronous dialog mounting, required-label names, localized numeric display and a Jalali month boundary; no production date conversion was altered. Latest filtered integration run: three passed, one already-passed case skipped. TypeScript (`npm run typecheck -- --incremental false`) exited 0; `git diff --check` passed. Existing Browserslist age and LF/CRLF notices remain. These are simulated DOM tests; actual browser/mobile RTL/theme, native manual editing and screen-reader verification remain pending. No full build or backend tests ran.

## Inclusive bulk pricing (6F-16J4B)

PricingBulkEditDialog now treats its state, initialStartDate/initialEndDate and optional renderDateRangeFields callback values as inclusive calendar dates. Identical dates target exactly one day; only end < start is rejected. Labels use start/end rather than stay check-in/out. The single count summary shows weekday-matching days versus total inclusive days; empty weekday selection retains its existing validation. Past starts, room selection, monetary validation and suspicious-price confirmation remain unchanged. No range is silently reordered.

The existing integration contract is preserved: `PricingBulkEditPayload.endDate` is **exclusive**. At payload construction only, the inclusive end is advanced one local calendar day using existing parseLocalIsoDate/addLocalDays/formatLocalIsoDate utilities. The same exclusive boundary feeds the dialog's count through getCheckInCheckoutDates. Weekday counts use existing weekday options and local getDay, matching the integration's weekday names. The payload is retained through suspicious-price confirmation without converting again. OwnerPricingGrid's unchanged getDatesInWeekdays expands [start,end), then sends explicit `{ roomTypeId, date }` items to `/owner/properties/{propertyId}/pricing/bulk-cells`. The HTTP request has no range end to reinterpret: both selected user boundaries appear in those cells when their weekdays match. No backend contract, timezone convention, operational calendar or reservation range was changed.

Changelog: 6F-16J4B — complete inclusive UI validation/counting, weekday-aware count preview, one-time exclusive integration boundary conversion, and regression coverage for same-day through year/leap-month boundaries.

Verification (2026-12-12): 12 focused cases passed, zero failed. Eight new inclusive bulk cases plus two existing real-picker bulk integration cases passed (two unrelated campaign cases skipped); two existing bulk amount/words regressions passed (two unrelated cases skipped). Coverage includes one-day/multi-day selection, month/year and leap-day boundaries, weekday counts matching expanded submitted dates, reversed/past rejection, explicit selection and suspicious-price confirmation without double conversion. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0. Existing Browserslist age and LF/CRLF notices remain. These are unit/simulated DOM and callback-contract tests, not live HTTP/browser verification. No full build or backend tests ran.

## Financial date/time controls (6F-16J5)

`lib/financial-date-options.ts` reuses dateFilterOptions with `clearable=false` and `portal="dialog"`: inline month/year, manual input, standard calendar icon, immediate selection; holiday loading/highlighting/occasions disabled. These options apply only to the four financial forms listed above. No new min/max dates, year limits or timezone policy are introduced. Existing refund submit-time rejection of future timestamps is retained; it is not replaced with a new picker-only restriction.

| Form | Initialization / required state | Unchanged payload contract |
| --- | --- | --- |
| Admin withdrawal paid form | Current browser-local date/time at opening, truncated to minutes as before; date and time required | Compose existing local string, then `new Date(paidAtLocal).toISOString()` once as paidAtUtc. Existing final confirmation remains mandatory |
| Admin settlement paid form | Current browser-local date/time at opening, minute precision as before; date and time required | `new Date(paymentPaidAt).toISOString()` once as paidAtUtc; existing method/reference/note and endpoint unchanged |
| Reservation refund | Local today and local HH:mm, required | Existing `${refundDate}T${refundTime}:00` composition, then toISOString() as refundedAt. Existing future check, idempotency key rotation/retry and execution validation unchanged |
| Reservation manual receipt | Local today, required; time initially empty and optional | paymentDate remains Gregorian ISO date; paymentTime remains the separate entered string or null. No UTC conversion is introduced |

Withdrawal and settlement continue storing their composed local string. Date changes replace only its date segment; time changes replace only its time segment. Standard time inputs use step="any" so supported seconds/fractions are not truncated during editing; existing minute-only initialization is not changed. Receipt/refund time controls retain their original precision/behavior. This is browser-local interpretation, **not** a new Tehran-wide financial policy.

All date controls reuse manual-input custom validity and capture-phase form submission protection. Withdrawal's formerly button-only review area now uses a form and its existing review button submits that form, so dirty/incomplete/uncommitted date text cannot move into final review with a previous timestamp. Failed validation retains text, date/time and all financial fields. Settlement's noValidate form remains protected by the shared capture guard; refund and receipt keep their existing forms and validators. Amounts, authorization, financial actions and confirmation logic are not changed.

Changelog: 6F-16J5 — shared financial date preset; withdrawal/settlement coordinated date and time controls; receipt/refund preset adoption; withdrawal review wired through existing form-validity protection. No new DateTimePicker or backend changes.

## Integrated single-field action polish (6F-16K1G)

No new props or configuration changes. Only manual single-date integrated fields are affected; homepage/range and button-based triggers retain their styling. Calendar hover/focus uses theme-primary and theme-primary-soft; clear uses a 70% theme-danger/muted-foreground idle mix and full theme-danger with theme-danger-soft on hover/focus. Decorative icons explicitly inherit the control color, including custom icons previously carrying a muted utility class. Disabled actions remain muted and do not receive active paint.

Each action retains its 44px inline area and follows the actual input height instead of inheriting a competing fixed button height. Noninteractive pseudo-elements inset the tinted paint by 4px; an inset focus-visible outline replaces the outer button ring only here. This leaves the unified input border visible without clipping overflow, moving the controls, adding separators or changing text padding. Existing birth-date/gender controls already share the same height and label spacing. Guest create/edit layout and address/note textarea sizing are unchanged.

Verification: 96 distinct focused tests passed, zero remaining failures/skips (styling 23, integrated controls 5, manual input 37, clearing 8, guest creation 14, guest editing 9). The first run passed 94 and exposed two stale guest-creation expectations for the display-days button after automatic panel return; these now assert that the panel is closed and retain the actual date-selection, ISO payload and clearing assertions. The guest-creation rerun passed all 14 cases. CSS-contract tests resolve Light/Dark semantic tokens and check inset paint, icon inheritance, focus treatment and fixed geometry; DOM regressions cover accessible actions, manual input, clearing and form payloads. These are simulated DOM/CSS checks, not real-browser visual verification. Desktop/mobile RTL hover, focus contrast, hit-area appearance and birth-date/gender alignment still need actual browser confirmation. No backend, validation, popup behavior or textarea dimensions changed.

TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` passed. Existing Browserslist age and LF/CRLF notices remain; dependencies were not updated.

## Integrated controls and inline month/year refinement (6F-16K1E/F)

No new public picker props. Modal consumers whose KoochDialog already displays the same range title explicitly pass showTitle=false: ManualReservationDialog and PromotionWorkspace. Their dialog headings, close controls, accessible names and calendar-switch settings are unchanged. Other popup/modal consumers retain their own title configuration; merely being inside an unrelated dialog is not a reason to hide a title.

For manualInput single-date fields, the existing KoochInput provides the single border and unchanged control height. Sibling, absolutely positioned controls sit inside its right (calendar) and left (optional clear) edges in RTL; 44px logical text padding prevents overlap. No nested interactive elements or additional field border is introduced. Clear uses a muted semantic danger color when enabled and muted/disabled empty state, staying present for clearable manual fields to avoid layout movement. Dirty typed text can be discarded once even when the committed value is null. Nonmanual single controls and manual range layouts retain their previous structure. Manual parsing, IME/caret editing, native invalid/stale-form protection and onChange contracts remain in the existing hook.

Single previous/next arrows use existing glyphs isolated with dir=ltr to prevent RTL bidi mirroring: the right-side previous arrow visibly points right (›), left-side next points left (‹). Actual month offsets and disabled navigation bounds are unchanged. Range/homepage navigation markup is not migrated.

The shared inline CalendarMonthYearPanel uses RTL side-by-side columns: approximately 40% months/right and 60% years/left. The month column has a minimum for three usable buttons, so it may take slightly more space on narrow popups. All 12 numbered months remain visible in three columns/four rows; names are accessible labels/native tooltips, not repeated visible text. Years independently scroll within four option-row heights; two columns below 200px available year width, three above, with ResizeObserver keeping keyboard/ARIA rows in sync. Active-year centering and locally focused-year scrolling are retained. Desktop options are 36px high; narrow/touch options are 44px, with a matching minimum month-column width. The popup retains its existing viewport safety scroll only when height requires it; no extra panel scroller surrounds the months. Native selector mode is unchanged.

Each inline panel mount starts with month/year preselected visually but neither explicitly activated. A click or keyboard activation of either option (including the highlighted one) counts; after both are explicitly chosen, in either order, navigation resolves through existing date bounds and the panel returns automatically. Reopening or switching the range header starts a new explicit-selection session; calendar switching resets the two flags. A single option never commits a date. The existing display-days action and layered Escape can return earlier without committing. Return focus uses the shared calendar keyboard helper, preferring the prior day number in the chosen month, clamping month length and using existing disabled-day checks to choose an eligible day in that month. This also targets the selected second month in two-month ranges instead of incorrectly focusing the first panel. Existing date selection/confirmation remains the only commit path.

Verification: two sequential focused groups each passed 92 cases (184 distinct cases total): panel/keyboard/integrated-controls/popup/accessibility, then manual-input/clearing/styling/animation. No remaining failures or skips in those full focused files. The strengthened chosen-second-month disabled-date focus case also passed separately (26 already-tested cases filtered out). Existing expectations were updated only for the approved automatic return and two-column keyboard offsets; new fixture fixes use calendar-appropriate Jalali years and await the existing dialog portal mount. Tests cover month-first/year-first/current-option activation, session reset, correct valid-day focus, year scrolling/column resize, both-calendar RTL navigation and bounds, modal accessible naming/close/switch, empty/dirty clear states and actual semantic CSS mappings. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0. All evidence is simulated DOM/CSS contracts; browser inventory is empty, so real RTL sizing, native title tooltips, touch targets, theme appearance and visual scroll behavior remain unverified. No backend, native selector, homepage configuration or booking rule was changed.

## Calendar headers (6F-16K1D)

The existing `showGregorianToggle?: boolean` already controls the calendar switch, so no duplicate showCalendarSwitch prop was added. It still defaults to true. New `showTitle?: boolean` defaults to true and independently hides only the descriptive title. Both Shared pickers, the KoochDatePicker facade, range alias and Compact wrapper accept these props. Both false omits the entire optional header row, including its margin; month/year navigation remains visible. Hiding either control never changes activeCalendar, ISO conversion or the popup's aria-label. The centered modal range retains KoochDialog's existing accessible heading.

Range month/year headings now sit inside each `data-calendar-month-panel`, as a full-width sibling of that month's seven-column day grid. This replaces the separate duplicated title-grid arrangement from 16K1A. Title sizing and centering no longer rely on a separately calculated remaining width: inline-size:100%, display:grid/place-items:center, explicit text-align:center and symmetric inline padding apply within the same panel. Navigation arrows remain outside the month panels, absolutely positioned at logical edges. Their vertical position uses a header-height variable rather than half the full calendar height; 32px compact single/36px default headers, existing 44px comfortable/touch controls are retained. The one/two-month columns and gaps remain the existing responsive configuration.

Text month headings are one existing typography step smaller (base→sm; compact single and inline sm→xs); font weights remain unchanged. Native selector form-control sizing is not redesigned. A 1px `border-block-end: solid var(--border)` immediately below each weekday row spans exactly its grid width in both themes. Day dimensions, grid gaps, endpoint paint, compact density, animation, keyboard policies and booking/selection rules are unchanged.

AccommodationSearchBox exposes `datePickerShowTitle` and `datePickerShowGregorianToggle`, both true by default and separate from its pre-existing search-box showTitle prop. Only the actual public homepage sets both false. Other SearchBox instances and production consumers keep the previous controls/defaults.

```tsx
// Actual homepage instance: existing Jalali default, no optional top row.
<AccommodationSearchBox datePickerShowTitle={false} datePickerShowGregorianToggle={false}
  rangeClickBehavior="restartRange" datePickerDaySpacing="comfortable" popupAnimation="anchored" />
// Reuse existing calendar-switch configuration, not a second alias.
<KoochDatePicker mode="single" showTitle={false} showGregorianToggle
  value={date} onChange={setDate} />
```

Verification: 88 distinct focused cases passed across sequential runs: header 15, styling 19, keyboard 28 and animation 26; zero failures/skips. The final header/styling run passed all 34 cases, including real SearchBox forwarding/default isolation, preserving the active calendar when hiding its switch, shared panel/grid parent structure, logical absolute arrow positioning, hidden-title accessible names and actual semantic divider token resolution in both themes. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0. Structural DOM and actual CSS-declaration checks cannot prove rendered title centering. Browser inventory exposes no available app/browser session; real desktop/mobile RTL, single/two-month title alignment and Light/Dark appearance remain explicitly unverified.

## Optional anchored popup animation (6F-16K1C)

`popupAnimation?: "none" | "anchored"` is forwarded by the facade, range alias and Compact wrapper. Default `none` preserves immediate mount/unmount and the existing trigger interaction. SharedSingleDatePicker and anchored SharedDateRangePicker reuse useDatePickerPopup and scoped CSS keyframes. The centered openOnDialog range presentation keeps KoochDialog's existing lifecycle (no anchored scale is applied to a modal).

Opening uses 220ms scale 0.86→1, opacity 0→1 and a 6px translation toward the trigger at the initial frame; closing reverses that paint over 160ms. Easing has no overshoot. Placement below uses the popup's top edge and an initial -6px translation; above uses the bottom edge and +6px. useAnchoredPopover calculates the horizontal origin from the actual trigger center after viewport clamping. Combined range controls use the clicked start/end segment; separate range/single controls use their own trigger. Origin X clamps to the popup edge when the trigger center is offscreen. Existing top/left placement is not animated; opt-in measurements use offsetWidth/offsetHeight rather than the visually scaled rectangle, so the paint transform cannot feed back into placement. No nested positioning transform or parallel positioning system is introduced.

Logical close updates aria-expanded and commits/discards dates immediately through the unchanged handlers. Only visual presence remains for 160ms. Exit is inert, aria-hidden and pointer-events:none; descendants are disabled/removed from Tab and the existing dialog's focusable-control query. Click/key captures also reject synthetic activation. Logical dismissal listeners are detached immediately without hiding/reopening a native Popover; visual positioning stays mounted until exit ends. Exit does not block outside controls or delay focus restoration, requests or onChange. Reopening cancels the pending removal timer, restores usable controls and prevents a stale restoration frame stealing focus. Timers and media-query subscriptions clean up on dependency changes/unmount. Anchored triggers support click-to-close without committing; default none consumers retain their old trigger behavior.

prefers-reduced-motion disables CSS motion and bypasses exit retention, including preference changes while mounted. Only transform/opacity are animated; dimensions, spacing, surfaces, focus outline, adjacent endpoint paint, calendar navigation and selection policies are unchanged. Final TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` exited 0.

```tsx
// Actual homepage instance only; other AccommodationSearchBox instances default to none.
<AccommodationSearchBox rangeClickBehavior="restartRange" datePickerDaySpacing="comfortable"
  popupAnimation="anchored" />
// Reusable opt-in API (not enabled on other production consumers in this task).
<KoochDatePicker mode="single" popupAnimation="anchored" value={date} onChange={setDate} />
```

Verification (sequential focused runs, overlapping counts must not be added): final animation file 26 passed/0 failed/0 skipped; existing popup 18, restart 11 and styling 19 passed. Targeted manual-entry Enter/blur/Escape run: 7 passed/30 filtered out. Additional explicit/manual-toggle/native/reopen selection: 9 passed/54 filtered out across animation/manual files. A separate native-only check passed, with 23 already-covered cases filtered out. No remaining test failures. A confirmed optional manual+anchored interaction was fixed: Enter requesting explicit review calls the opening path, never the user toggle dismissal. Initial additional-test failures were corrected to assert actual DOM removal on native-popover unmount (rather than a redundant hidePopover call) and cancellation of the specific 160ms timer (rather than unrelated environment timers). Coverage includes immediate/explicit commits, both modes' dismissal paths, inert exiting controls, focus/rapid reopening, reduced motion, native/fallback layering, clamped/above origins and unscaled geometry. Actual browser inventory has no available app/browser session. Direction, smoothness, native top-layer animation and desktop/mobile RTL Light/Dark appearance therefore remain browser-unverified; DOM timers and CSS declarations are not visual verification. No services were started, dependencies installed or production consumers migrated beyond the homepage.

## Adjacent endpoint separation (6F-16K1B)

For two consecutive selected dates with no interior day, SharedDateRangePicker adds two logical 2px paint insets only when the endpoints occupy the same Saturday-first week row and active-calendar month. Friday–Saturday and calendar-month transitions already separate endpoints and receive no extra inset. Month comparisons follow the active Jalali/Gregorian calendar; adjacency reuses getExclusiveRangeLength. A same-day selection, incomplete range or range containing interior dates keeps its existing paint.

The scoped data-adjacent-endpoint styling draws the existing theme-primary background in a noninteractive pseudo-element inheriting the button radius. Only the background is inset: button/cell dimensions, centered day content, hit area, focus outline and the seven-column grid remain unchanged. No global grid gap, new prop, consumer migration or selection rule is introduced. Existing Light/Dark primary tokens and compact/normal/comfortable sizes remain in use.

Verification: 30 distinct focused tests passed (date-picker-styling and date-range-restart), zero failures/skips. The final styling rerun passed all 19 cases after TypeScript identified a test-only sizing prop routed through the wrong facade; the test now uses the actual Compact wrapper for both densities. Coverage includes both calendars, compact/comfortable sizes, same-row adjacency, week/month boundaries, same-day and multi-day selections, real CSS inset/radius/token declarations in both themes and existing commit/dismissal regressions. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` passed. These are simulated DOM and CSS-contract tests; actual browser visual appearance remains unverified.

## Public range field interaction and layout (6F-16K1A)

`rangeClickBehavior?: "editEndpoint" | "restartRange"` is available on SharedDateRangePicker, the range facade/alias and Compact wrapper. Default `editEndpoint` preserves the existing policy: independentEndpoints=true edits the chosen endpoint; false retains legacy restart/reorder behavior. `restartRange` takes precedence for calendar day clicks regardless of independentEndpoints. Manual text-entry policies remain unchanged.

Opening either field copies the committed range into the visible draft without emitting onChange. Month navigation never changes dates. In restart mode, the first valid day replaces only the draft start and clears the draft end; it emits nothing. The second day must complete a valid range through the existing constraints, without swapping reversed endpoints. Immediate mode commits that completed range once; explicit mode waits for confirmation. Confirming an unchanged range emits nothing. Cancel, outside click and Escape discard the uncommitted draft and preserve both parent dates; reopening displays those dates again. Semantic external value changes resynchronize the draft and restart the next calendar selection. No search/availability/pricing request is initiated by opening or starting a draft.

Only `frontend/app/page.tsx` opts in through AccommodationSearchBox. Its new forwarding options default to `rangeClickBehavior="editEndpoint"` and `datePickerDaySpacing="normal"`; results-page and other instances retain their old interaction and density. PropertyBookingPanel, ManualReservationDialog, reports, campaigns and bulk pricing are not migrated.

```tsx
// Actual public homepage instance only
<AccommodationSearchBox rangeClickBehavior="restartRange" datePickerDaySpacing="comfortable" />
// Explicit-confirmation reuse, if requested by a future consumer
<KoochDatePicker mode="range" rangeClickBehavior="restartRange" independentEndpoints
  autoCommit={false} value={dates} onChange={setDates} />
```

Month titles use the same full-width month columns and gaps as their day panels. Navigation arrows are independently positioned at logical edges. Weekday labels and days share repeat(7, minmax(0, 1fr)) columns without horizontal gaps, in the existing RTL order for both calendars. Existing comfortable density is enabled only on the homepage: p-5 popup padding, larger header/week spacing, gap-7 between month panels, and 44px day cells. Compact keeps its existing padding, gaps and 40px desktop/44px touch day sizes. Theme/state colors, icons, responsive month counts and anchored-popup sizing remain unchanged.

Verification: 59 distinct focused tests passed, zero remaining failures/skips: restart (11), default reservation configuration, homepage integration, Compact and actual CSS-rule checks. Initial run exposed two stale test expectations (existing holiday hover token and selection of the wrong existing touch media query); assertions were corrected to target the current semantic token and actual calendar sizing rule, without changing production holiday styling. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` passed. These are simulated DOM/CSS checks, not rendered visual verification. Current browser inventory exposes no available browser or app session; centering, narrow viewport fit and Light/Dark appearance still require real-browser verification. No service was started or restarted.

Verification (2026-12-12): 25 unique focused cases ultimately passed. Final targeted receipt/refund/withdrawal/settlement regression run: 20 passed, 94 unrelated cases filtered out. Explicit Asia/Tehran timezone run: five new initialization, date/time preservation, sub-minute precision, stale-input and UTC/date-boundary cases passed, 36 unrelated cases filtered out. The subprocess timezone was restored and no application configuration changed. An old receipt popup test initially failed because it assumed native Popover attributes and placement inside dialog content; it now verifies the actual dialog-owned overlay (including fallback), viewport flip/clamp, dismissal and asynchronous focus return without weakening those assertions. One new receipt test's optional-time label expectation was corrected. TypeScript (`npm run typecheck -- --incremental false`) and git diff --check exited 0. Existing Browserslist age and LF/CRLF notices remain. All results are simulated DOM; actual browser/mobile RTL, native time precision/editor behavior, themes and assistive technology remain unverified. No backend validation audit or backend tests ran; no new backend gap is asserted from these frontend checks.

## Keyboard navigation and focus (6F-16I)

No new public props or consumer migrations. Existing single/range modes, month counts, native/inline selectors, manualInput, confirmation, clear and holiday options keep their configuration.

| Context/key | Behavior |
| --- | --- |
| Day grid: Tab/Shift+Tab | One enabled roving date button across all visible months; other calendar controls retain their normal Tab order |
| Left / Right | Visual RTL: Left moves to the next chronological day; Right to the previous day |
| Up / Down | Previous / next week, preserving weekday when skipping a disabled target |
| Home / End | First / last eligible day within the Saturday–Friday week, including a month boundary; never skips outside that week |
| PageUp / PageDown | Previous / next active-calendar month, clamping the focused day to month length |
| Shift+PageUp / Shift+PageDown | Previous / next active-calendar year; Jalali Esfand and Gregorian February leap boundaries use shared library utilities |
| Enter / Space on a day | Calls the existing valid-day selection handler once; explicit versus immediate commit and all range policies remain unchanged |
| Inline month/year grids | Separate roving grids (3 month columns, 2/3 year columns matching measured width); visual RTL arrows, vertical rows, Home/End within a row, Enter/Space activate navigation only. Activating both month and year returns to the day grid without committing a date |
| Escape | Close expanded inline month/year panel first; a second press dismisses the picker and restores its originating trigger. Parent dialog remains open |
| Manual text fields | Native arrows/Home/End, caret selection and deletion are not date-grid navigation. Existing 16H Enter/blur/Escape contracts remain; composing IME Enter/Escape do not commit, reset text or close the dialog |

- Opening focuses the valid selected date, an available selected endpoint, today, or the first enabled visible date. If none are available, existing navigation controls remain reachable; disabled dates are never selected. Navigation and focus do not emit onChange or modify selected ranges.
- Day movement reuses `isDateDisabled` and configured year limits; rendering and final selection continue through existing validators. Custom disabled predicates cannot be enumerated: skip searches are bounded to 366 days, or the current week for Home/End. If no eligible target is found, focus stays put; month/year controls and year jumps remain available. No availability/capacity meaning is inferred from focus.
- Focus survives month/year navigation and changing bounds. If the focused day becomes disabled, the visible roving target is recomputed. Month/year changes preserve selected-value immutability; only calendar-day activation follows the existing commit rules.
- One/two-month range layouts share a single day tab stop. The existing responsive breakpoint is shared with metadata loading; hidden second-month dates have tabIndex=-1 and their grid is aria-hidden. Crossing an edge shifts the visible month window while keeping chronological order.
- Month/year panels pre-focus an enabled current-month option, retain visible-month/year pressed/selected indicators and scroll focused year buttons only inside their own year container. Returning via the header, «نمایش روزها» or Escape focuses an appropriate day in the navigated month, not an arbitrary date commit.
- Grids expose rows, weekday column headers, cells and independent selected/disabled states. Buttons retain full localized date/month/year names, selected/pressed state, Today aria-current=date and existing semantic focus styling. A polite live region announces the visible month(s) and year after navigation/calendar switching.
- Modal range initialization passes the chosen day through KoochDialog.initialFocusRef rather than focusing before the dialog records its origin. The existing trap excludes explicitly negative tabindex controls, so roving cells are not mistaken for first/last tab stops. No trap, portal, scroll lock or global dismissal behavior is replaced.
- Anchored-popover consumes the active layer's Escape; a shared local fallback protects the asynchronous portal-mount interval. Input composition is normalized only after compositionEnd and never intercepted as calendar navigation. Pointer selection, popup collision/resize behavior, required/error associations and existing themes are retained.

Verification (2026-12-12): the initial combined keyboard/accessibility/popup/panel run passed 69 of 71 cases. The two failures identified modal origin/focus timing and an old one-Escape expectation; the existing test was updated to assert both Escape layers, and all four targeted nested-Escape/panel checks passed. Subsequent coverage found the asynchronous modal registration window and corrected it with the shared local Escape fallback. The complete keyboard file then passed 25 cases; the final sequential targeted run passed 26 cases across keyboard, popup, manual-input and holiday files (77 unrelated cases filtered out). That final run includes three additional keyboard scenarios, bringing new keyboard coverage to 28 cases; runs contain repeats and counts must not be added as unique totals. Earlier fixture assumptions were also corrected for Esfand 1 (2021-02-19) and absent simulated matchMedia. No unrelated fixture or suite was changed. TypeScript (`npm run typecheck -- --incremental false`) exited 0; `git diff --check` reports no whitespace errors. Existing Browserslist age and LF/CRLF notices remain unchanged. No full build or backend checks ran. All keyboard/focus evidence is simulated DOM; actual browser/assistive-technology announcement ordering, native Tab flow, CSS display:contents row exposure, touch/IME behavior and Light/Dark focus contrast still require desktop/mobile RTL verification.
