# UI Guidelines

-   Theme aware
-   Responsive
-   Sonner
-   Skeleton loading
-   Reusable uploader
-   Reusable datepicker: [KoochDatePicker contract](KoochDatePicker.md)
-   Every future date picker change must update the affected sections of `KoochDatePicker.md`.
-   Wizard forms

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
