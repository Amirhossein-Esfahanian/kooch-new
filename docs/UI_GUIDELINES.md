# UI Guidelines

-   Theme aware
-   Responsive
-   Sonner
-   Skeleton loading
-   Reusable uploader
-   Reusable datepicker: [KoochDatePicker contract](KoochDatePicker.md)
-   Every future date picker change must update the affected sections of `KoochDatePicker.md`.
-   Wizard forms

## Shared button hold activation (6F-17H3A)

`frontend/components/KoochButton.tsx` remains the shared button. Existing click mode, appearance context, variants (`primary`, `outline`, `utility`, `charcoal`, `ghost`, `destructive`), sizes, forwarded ref, native attributes and `leftIcon`/`rightIcon` defaults are unchanged. Hold mode reuses `frontend/lib/use-hold-activation.ts` and local `KoochButton.module.css`; it is not a second button or a calendar-specific action.

| Prop | Type | Default / contract |
| --- | --- | --- |
| `activationMode` | `"click" \| "hold"` | `"click"`; only hold mode gates activation and tracks returned Promises. |
| `holdDuration` | `number` (milliseconds) | `3000`; non-finite/non-positive values fall back to 3000, never immediate activation. |
| `progressColor` | CSS color string | Inherits semantic `currentColor`; use a theme variable for overrides. The fill mixes the color with transparency to retain readable foregrounds. |
| `progressDirection` | `"start-to-end" \| "end-to-start"` | `"start-to-end"`; logical direction, right-to-left in RTL and left-to-right in LTR. |
| `icon` | `ReactNode` | Optional main decorative icon; existing `leftIcon`/`rightIcon` remain supported. |
| `holdingIcon` | `ReactNode` | Optional hold-state icon; falls back to `icon`. |
| `loadingIcon` | `ReactNode` | Optional loading icon; falls back to the existing spinner. |
| `iconPosition` | `"start" \| "end"` | `"start"`, logical placement of the state icon. |
| `loadingText` | `ReactNode` | Optional; otherwise retain children while loading. |
| `loading`, `disabled`, `onClick` | Existing props | Controlled loading still works. In hold mode return the async Promise from `onClick` for automatic pending protection. |

```tsx
// Existing buttons do not require migration.
<KoochButton variant="outline" onClick={openDetails}>جزئیات</KoochButton>

// Generic opt-in example; not integrated into a calendar in H3A.
<KoochButton
  activationMode="hold"
  holdDuration={3000}
  variant="outline"
  icon={<KoochIcon name="reset" />}
  holdingIcon={<KoochIcon name="reset" />}
  iconPosition="start"
  progressColor="var(--primary)"
  progressDirection="start-to-end"
  loadingText="در حال اجرا…"
  onClick={async () => {
    try { await existingAction(); }
    catch { toast.error("عملیات انجام نشد؛ دوباره تلاش کنید."); }
  }}
>
  برای اجرا نگه دارید
</KoochButton>
```

- Start with a primary pointer press (mouse, touch or pen), or focused Enter/Space keydown. Repeated keydown and secondary pointers cannot restart the timer. At the threshold the hook invokes one real button click, reusing the existing handler and native form prevention/submit semantics. Ordinary clicks, touch-generated follow-up clicks and keyboard-generated clicks cannot bypass the hold. A completed gesture does not repeat while still held. There is no delayed activation after release, automatic retry or Redo.
- Early release, pointer exit/cancel, blur/window focus loss, hidden document, disable/loading, configuration change and unmount cancel/reset the active hold. Cancelled holds do not execute later. Pointer release outside the button is also handled. Touch scrolling may cancel the gesture normally; the component does not capture pointers or disable page scrolling.
- A returned Promise keeps the hold button disabled and `aria-busy` until it fulfills or rejects. A synchronous ref guard prevents reentrant/duplicate execution before a render. Both outcomes reset the UI; the component does not abort an already-started action or retry it. Callers own business errors/toasts and should handle them inside the returned Promise; the component consumes rejection for UI cleanup, not success reporting. A fire-and-forget callback must use controlled `loading` instead. Standard click-mode async behavior is deliberately unchanged.
- Hold mode reserves one state-icon slot and overlays normal/loading labels in the same intrinsic grid footprint. Visibility, rather than display removal, keeps the maximum label width/height reserved. The progress layer is absolute and does not change hit area, button size or neighboring layout. Existing left/right icon slots remain reserved while loading. For icon-only buttons provide `aria-label`; passed state icons are decorative.
- A unique described-by hint explains the hold duration in Persian and preserves consumer `aria-describedby`. Existing focus-visible treatment, labels, form attributes and appearance scope survive. Keyboard Tab is not intercepted. This timed gesture is not a security/authorization barrier; consumers must retain normal server validation and provide an appropriate alternative workflow where a timed hold is unsuitable for a user.
- The fill uses transform-only animation and logical RTL/LTR origin, with semantic foreground/theme colors in both themes. Under reduced motion the continuous fill and default spinner motion are removed; a static holding tint remains and the required duration does not change. Arbitrary custom loading icons remain the caller's reduced-motion responsibility.

Verification: 26 distinct focused cases passed (17 hold cases and nine existing appearance/default/ref/form/portal regressions), zero remaining failures. The first run passed 25 and failed only the new CSS fixture's non-file URL; correcting that file-read path made its targeted rerun pass, with the other 16 hold cases intentionally excluded because they had already passed. TypeScript passed using `npm run typecheck -- --incremental false`; `git diff --check` passed. Tests verify state/timers, mouse/touch PointerEvents, keyboard, async success/failure, cancellation, duplicate prevention, controlled loading, cleanup, native click prevention and actual CSS token/direction/reduced-motion declarations. These are simulated DOM/timer and source-CSS checks, not proof of computed dimensions, physical touch, Light/Dark contrast or real-browser animation/focus appearance. No production consumer or calendar is migrated in this task.

## Shared icon infrastructure

See [KoochIcons.md](KoochIcons.md) for the canonical implementation contract, props, sizing, colors, accessibility, RTL, registry inventory, SVG upload/security, licensing, compatibility and planned import workflow. The executable source of truth remains `koochIconRegistry` in `frontend/components/KoochIcon.tsx`; do not maintain a second application registry.

**Every icon API, registry, asset or import-workflow change must update the affected sections of `KoochIcons.md` in the same task.** Keep planned capabilities separate from implemented behavior, and do not duplicate the detailed icon contract here.

## Calendar recent changes and Undo (6F-17H3B)

- Owner inventory and all owner/admin pricing calendar views reuse `CalendarRecentChanges` in their existing header whitespace adjacent to month navigation. There is no new card, history page or toolbar row. Up to three newest entries use compact Persian time/type/room-day summaries; long rows truncate instead of expanding the header. Existing header grid, calendar dimensions and semantic Light/Dark styles remain in place. Browser viewport verification is still required, especially on narrow/mobile layouts.
- History uses the H2 authenticated user/property/calendar scope and pricing guest category. It persists across refresh/navigation/month changes; copy appears under its destination guest category. Compact pricing displays inventory history when its existing inventory editing mode is selected, pricing history otherwise. The original detailed pricing-history action remains separate.
- Only the latest entry can be undone, with KoochButton `activationMode="hold"`, `holdDuration={3000}` and the [documented Calendar Undo icon configuration](KoochIcons.md#calendar-undo-consumer-exception--implemented). Existing structured/compact labels and loading text are preserved. Holding early/releasing does not send a request. Do not add another confirmation, allow older-row Undo or skip a conflicting latest item.
- Fresh server preview precedes one apply with its current reviewHash. The local mutation guard disables competing writes while Undo is pending. Errors remain localized through existing Sonner handling and preserve history. There is no optimistic restoration, stale-hash auto-retry or Redo. Successful Undo removes its entry and refreshes authoritative calendar data; a failed refresh is reported without claiming the committed Undo failed.
- Recording requires a committed non-null server operation ID and the exact changed-cell scope from server preview. Missing metadata produces a warning, never guessed counts or a rollback of a committed UI save. Existing cancelled/failed save selection behavior, explicit inventory adjustment review, protective thresholds, price warnings and copy confirmation are retained.
- Verification: 64 distinct focused DOM/controller/grid/selection tests passed, zero remaining failures. This does not establish computed header height, physical touch or real-browser RTL/Light/Dark appearance.

## Shared pricing/inventory calendar (6F-17H4N)

- `RoomPricingCalendar.fieldPriority` is `"pricing"` (default) or `"inventory"`. It changes only the primary/secondary presentation: formatted price in the center on pricing, server `remainingCapacity` in the center on inventory. The other value remains secondary. Existing missing-price dashes, past/zero-capacity semantic styling and reservation overlays remain shared. Unavailable authorized inventory data is a dash, not an invented zero.
- The inventory **calendar view only** reuses `OwnerPricingGrid`'s existing combined controller and `CalendarSelectionEditor` through its `inventoryCalendar` hosting configuration. Default editor mode matches the host; switching price/capacity does not change selected coordinates. The inventory host retains its independent-cell/multi-room selection and its matrix selection bridge through the optional `RoomPricingMatrixEditor.selectionState`. Existing horizontal/matrix editors and their write flows remain separate and unchanged.
- Modes require the matching active property membership `Pricing.edit` / `Inventory.edit`, with existing AdminAssistant platform ceilings and SuperAdmin behavior. The existing read endpoints require these edit permissions too: do not fetch or expose an unauthorized counterpart value/tab. Server authorization remains authoritative; this is not a new permission grant.
- A save dispatches exactly one operation type using the existing pricing handler or remaining-inventory preview/adjustment/confirmation handler. Guest-type pricing, recent-price presets, physical ceilings and protective confirmations retain their existing paths. No combined price-and-inventory write is introduced.
- History/Undo follows the selected operation mode and the existing user/property/calendar/guest-type scope. Recording still requires the server operation ID and authoritative changed-cell count. Opening/switching/cancelling the editor does not write or clear selection. Successful saves clear only their still-current selected scope; errors and cancelled reviews preserve it. Guest-type changes close the editor and invalidate pending price review scope.
- Verification: 70 distinct focused frontend cases passed across targeted runs, with no remaining failures; nonmatching cases in filtered reruns were intentionally skipped. Coverage includes both priorities, default modes, tab switching, cross-save routing/history, permissions/platform ceilings, guest categories, multi-room selection, compatibility fallback and existing adjustment cancellation. Verification is simulated DOM; real-browser RTL/mobile/Light/Dark layout and focus verification remains required, with no visual verification implied.

## Management inventory reservation indicators (6F-17F)

- OwnerInventoryGrid and all OwnerPricingGrid views reuse one on-demand reservation layer per calendar. Since 6F-17G1, indicators show **distinct reservation records**, not claimed units: one 6px primary-colored dot per reservation, with 3px gaps, at most five dots and a small `+` for overflow. Positive claims and authorized property `Bookings.view` are still required. Existing AdminAssistant platform ceilings and SuperAdmin behavior apply. The accessible name states the actual reservation count.
- Indicators remain sibling controls of calendar selection buttons, not nested buttons. The entire dot group is one KoochButton trigger. It occupies the existing compact action area; dots can wrap within that area on narrow cells without growing the calendar. No global grid spacing or guest/default consumer changes are introduced. Older responses without `reservationCount` do not substitute claimed capacity and therefore do not show dots until refreshed.
- Mouse hover, click/touch and keyboard activation open the same viewport-aware popup. A short hover-close delay permits pointer travel into it. Escape returns focus to the originating indicator; outside dismissal preserves the intentionally activated control. The popup scrolls internally for long lists.
- Summaries contain only the existing safe endpoint data: room/date, claimed units, reference, authorized guest name, stay dates, relevant quantity and localized status. Clicking a reference loads the existing role-scoped details endpoint, then opens ReservationDetailsDialog. This calendar entry is read-only: no new mutation callbacks or Admin-only actions are supplied to Owners (or Admins).
- Summary requests are lazy, abortable and guarded against stale responses. A mismatch displays the server summary and triggers one background inventory refresh per response, without optimistic changes or clearing selection. Detail reads also refresh inventory because the existing detail path may process expiry. Calendar DOM/scroll remains mounted during these background refreshes.
- Verification uses simulated DOM tests; actual desktop/mobile RTL, Light/Dark, pointer hit areas, clipping and computed positioning still require browser verification. No browser visual approval is implied.

## Inventory adjustment confirmation (6F-17G1)

- Keep the vertical InventoryAdjustmentReview table. Only `preview.conflicts` are displayed; the original full `items`, review hash and selected scope remain untouched. The compact summary states requested remaining inventory, affected dates/types/cells and conflict count. Non-conflicting cells explicitly retain the original requested value.
- Historical protective thresholds remain **more than 14 distinct dates OR more than 3 selection groups**. Exactly 14 dates / 3 groups alone do not trigger this warning; room/date cell count is not a substitute for distinct date count.
- Preview precedes confirmation: no conflict + no protective condition uses the existing strict update; protective only uses the existing KoochConfirmDialog; conflict uses InventoryAdjustmentReview; both conditions use that same adjustment dialog with the original protective warning included. No second redundant confirmation is displayed.
- Cancellation never writes. Busy guards remain active during preview/confirmation/write. A raced conflict or changed proposal still requires fresh explicit review with the server hash, including when conflicts disappear. Pricing-specific suspicious-price, bulk-scope and copy confirmations are unchanged.

### Targeted selection and correction feedback (6F-17G2)

- Clicking an effective selected cell removes only that cell, even inside a whole-row selection. Reclicking selects it again. Reuse column subtraction's existing trim/split/group-count behavior; do not disable overlap protection or change row/column semantics.
- Selection counts, distinct-day/group warnings and both inventory/pricing payloads use the effective cell set, excluding removed cells. Existing >14 dates / >3 groups, suspicious-price and copy confirmations remain intact.
- Sold out is not an inconsistent state or permanent closure. A zero proposal for a fully booked date is reviewable through the existing vertical conflict-only table; other dates retain their valid requested value.
- Single-cell and bulk inputs share the physical-capacity request ceiling. Do not preempt the server preview with a locally computed remaining ceiling: proposals (including zero) require explicit confirmation and never silently clamp the submitted request.
- Corrective proposals explicitly warn that stored configured capacity is inconsistent, show its prior value and proposed configured capacity, and require the existing review confirmation. No background repair or write on cancellation. Protective warnings remain combined in the same dialog.
- Localize known dated inventory errors using structured ISO metadata and the active calendar, not regex replacement in arbitrary messages. Existing physical-capacity review rows localize every affected date; raw ISO remains in machine contracts/audit/hash only. Current management calendars are Jalali; the shared grid can render Gregorian error dates via its existing calendar configuration.
- Simulated DOM tests do not establish actual RTL, touch, scroll, Light/Dark or popover visual correctness. Those remain real-browser checks.
- Focused verification: 75 distinct frontend cases passed; zero final failures, 22 nonmatching cases intentionally skipped. Existing preview/write, dot/popover, pricing warnings and selection interactions remain covered; TypeScript passed. No calendar layout or theme styles were changed.

### Selection lifecycle (6F-17G3A/B)

- The shared editor uses the existing unique effective cell count: «۳۳ اتاق/روز انتخاب شده», in both expanded and collapsed summaries. Do not multiply room and date counts.
- Clear selection, groups, summary and active handles only after the actual save callback succeeds. Cancellation (`false`), failed requests, pending confirmation and stale HTTP 409 review preserve the valid selection. Price-copy retains its existing separate behavior.
- Month navigation permanently removes previous-month selections; returning does not restore them. Same-month data refreshes and equivalent recreated props preserve valid selections. Do not remount the calendar or reset selection merely on a background refresh.
- Effective cells must belong to current room IDs, current dates and the existing selectable-date predicate. Remove invalid coordinates permanently while preserving unrelated valid cells. Fully booked/zero-remaining cells remain selectable; capacity is not a selection constraint.
- Preserve group provenance and historical counting differences: horizontal groups are stored ranges (invalid interior dates split them without merging independent groups), matrix groups remain selected cells, compact groups remain single-mode date count / one range-mode group. Empty groups cannot influence confirmation.
- If a pending inventory review loses its valid calendar scope, dismiss it through its existing cancellation resolver, without submitting it. Valid fresh 409 reviews are not dismissed. A late save response must not clear a newly changed selection scope.
- Existing thresholds, preview/hash/reconfirmation, capacity calculations, reservation overlays, theme styles and calendar dimensions are unchanged. Verification is simulated DOM, not real-browser visual approval.
- Verification: 91 distinct affected frontend tests passed, zero final failures; the last targeted run intentionally skipped 15 nonmatching tests. TypeScript passed. Actual browser, RTL/mobile/theme and physical drag checks remain unverified.
