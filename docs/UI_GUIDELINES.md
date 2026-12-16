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

## Shared SVG icons (6F-18A)

`frontend/components/KoochSvgIcon.tsx` is the shared mask renderer. `KoochIcon.tsx` delegates to it and retains the existing semantic name-to-asset registry. Static paths and approved SVG geometry are unchanged; uploaded facility assets, sanitization, WeatherIcon and logos are separate concerns. No local-icon migration is implied.

| Prop | Contract |
| --- | --- |
| `name` / `src` | `KoochIcon` requires an existing `KoochIconName`; `KoochSvgIcon` requires an asset URL. |
| `size` | Shared `KoochSvgIconSize`: `xs` 0.75rem, `sm` 1rem, `md` 1.25rem, `lg` 1.5rem, `xl` 2rem (12/16/20/24/32px at the default root size). Defaults remain `lg` for KoochIcon, `sm` for KoochSvgIcon. |
| `className`, `style` | Native styling is preserved. Prefer `size` for new callers; existing `h-*`, `w-*`, `size-*`, responsive, arbitrary and important utilities override the zero-specificity CSS default on their respective axes. Inline width/height remain authoritative. Do not mix conflicting consumer size utilities. |
| `mirrorInRtl` | Optional; shared renderer defaults to `false`. All legacy semantic names retain that default. New logical `undo`, `redo`, `previous`, `next` entries opt in through registry metadata; explicit `false` overrides them. CSS `:dir(rtl)` follows inherited direction and respects nested LTR regions; independent `scale` preserves caller transforms. |
| `aria-label`, `aria-labelledby` | A nonempty accessible name automatically exposes `role="img"`. Without either name, the icon is decorative (`aria-hidden=true`). `title` alone remains a tooltip, not an accessible name. Explicit native `role`/`aria-hidden` overrides are preserved; callers remain responsible for a meaningful name on explicitly exposed icons. |
| Other span attributes | Native HTML/ARIA attributes are forwarded by both APIs. The renderer is not an interactive control. |

```tsx
<KoochIcon name="edit" size="sm" /> // Decorative inside a labeled action
<KoochIcon name="logout" size="md" mirrorInRtl aria-label="خروج" />
<KoochSvgIcon src="/svgs/calendar-2.svg" size="lg" className="text-primary" />
```

Both APIs use a single empty span, `bg-current` and CSS/WebKit masks: foreground color inherits semantic Light/Dark text colors, with existing inline background overrides preserved. Original SVG alpha remains part of the mask; this is intentionally monochrome, not a full-color SVG renderer. Defaults use `KoochSvgIcon.module.css` with `--kooch-icon-size`; there are no competing default Tailwind height/width classes. Opt-in mirroring requires browser support for `:dir()` and independent CSS `scale` (modern supported browsers).

Verification: 32 focused tests passed across `shared-icons.test.tsx`, `amenity-selection-card.test.tsx` and `kooch-button-admin-appearance.test.tsx`, with zero failures or skips. Simulated-DOM and CSS-rule checks cover both APIs, default/explicit/legacy sizes, registry paths, masks/color overrides, decorative/labeled semantics and opt-in direction rules. These do not establish actual browser dimensions, computed Light/Dark colors, nested-direction rendering or screen-reader behavior; real-browser checks remain required.

### Canonical registry and candidate import (6F-18B)

`koochIconRegistry` in `frontend/components/KoochIcon.tsx` is the single executable source of truth for semantic names, `src`, category and default RTL mirroring. `KoochIconName` is derived from its keys; do not introduce a second mapping in consumers. Static UI SVGs live in `frontend/public/svgs/`; uploaded facility icons remain separate. Existing screen usage is not migrated by this import.

Inspection of `icon-candidates/`: **29 valid SVGs**, all monochrome `#212121`, no active/external content. 27 have a 640×640 viewBox and intrinsic dimensions, `download.svg` and `upload.svg` use 48×48. The mask renderer handles both without modifying geometry. **28 imported, zero identical candidates reused, one conflicting alternative withheld**: the incoming `history.svg` differs from the approved existing two-path/duotone asset. The new `history` semantic name reuses that existing asset; no file is overwritten, deleted or renamed. No exact duplicate or structurally equivalent geometry was found among the candidates or against the original 94 SVG assets. Comparison covers normalized XML/path tokens, transforms, opacity and paint structure, not a formal proof of equivalence for arbitrarily rewritten paths. Original candidates are unchanged; imported text preserves paths and comments, with only possible line-ending/final-newline normalization.

| Semantic name | Filename under `/svgs/` | Category | Intended usage |
| --- | --- | --- | --- |
| `undo` | `arrow-u-turn-up-left.svg` | actions | Reverse the latest operation; logical RTL mirroring. |
| `redo` | `arrow-u-turn-up-right.svg` | actions | Reapply a reverted operation, only if a workflow supports it; logical RTL mirroring. No Redo feature is added. |
| `rotateLeft` | `arrow-rotate-left.svg` | actions | Physical counterclockwise rotation; never an alias for Undo/Reset. |
| `rotateRight` | `arrow-rotate-forward.svg` | actions | Physical clockwise rotation; never an alias for Redo/Refresh. |
| `previous` | `arrow-square-left.svg` | navigation | Logical previous item/page; mirrored in RTL. |
| `next` | `arrow-square-right.svg` | navigation | Logical next item/page; mirrored in RTL. |
| `arrowLeft` | `long-arrow-left.svg` | navigation | Literal left direction; no automatic mirroring. |
| `arrowRight` | `long-arrow-right.svg` | navigation | Literal right direction; no automatic mirroring. |
| `quickAction` | `bolt.svg` | actions | Quick action, not an automatic success indicator. |
| `selectChecked` | `check-square.svg` | controls | Checked selection state, not a replacement for checkbox semantics. |
| `check` | `check.svg` | status | Check/accepted indicator. |
| `complete` | `circle-check.svg` | status | Completed-state indicator; existing `success` remains unchanged. |
| `collapse` | `compress.svg` | controls | Collapse/exit expanded view. |
| `expand` | `expand-alt.svg` | controls | Expand/full-size view. |
| `copy` | `copy.svg` | actions | Copy content. |
| `download` | `download.svg` | files | Download/export file. |
| `erase` | `eraser.svg` | actions | Erase content, distinct from Delete and Reset. |
| `externalLink` | `external-link.svg` | navigation | External destination; fixed geometry. |
| `hide` | `eye-slash.svg` | actions | Hide visibility; pairs with existing `view`. |
| `clearFilters` | `filter-slash.svg` | controls | Clear filters. |
| `history` | `history.svg` (existing) | navigation | Read operation history, independent of Undo eligibility. |
| `link` | `link.svg` | actions | Link/copy-link action. |
| `lock` | `lock-keyhole.svg` | actions | Lock action. |
| `unlock` | `lock-open-alt.svg` | actions | Unlock action. |
| `print` | `print.svg` | files | Print document. |
| `refresh` | `refresh.svg` | actions | Reload authoritative data, never Undo/Reset. |
| `save` | `save.svg` | files | Save/persist content. |
| `sort` | `sort-up-down.svg` | controls | Sorting control. |
| `upload` | `upload.svg` | files | Upload file. |

Legacy entries also carry categories without changing their paths or direction defaults:

| Category | Existing semantic name → filename; purpose |
| --- | --- |
| actions | `edit` → edit.svg, `editl` → edit-l.svg (edit); `delete` → trash-alt.svg, `deletel` → trash-alt-l.svg (delete); `reset` → repeat-3.svg (restore initial/default state, **not Undo**); `suspend` → ban.svg (suspend); `view` → eye.svg (view). |
| controls | `calendar` → calendar-2.svg; `listl` → list-l.svg; `plus` → plus-circle.svg; `minus` → minus-circle.svg; `dark` → moon-cloud-l.svg; `light` → sun-alt-l.svg; `search` → search-l.svg. Existing calendar/list/quantity/theme/search purposes remain unchanged. |
| navigation | `audit` → list.svg; `notification` → bell-l.svg; `logout` → left-from-bracket-l.svg; `account` → user-circle-l.svg; `menu` → sidebar-flip-l.svg; `home` → house-l.svg; `messages` → message-l.svg. Existing navigation is approved and unchanged. |
| status | `capacity` → bed-bunk.svg; `price` → tags.svg; `warning` → alert.svg; `info` → info.svg; `success` → success.svg; `error` → error.svg. Existing informational meanings remain unchanged. |
| controls | `close` → x-l.svg; dismiss control. |

```tsx
<KoochIcon name="undo" size="sm" /> // Mirrored in inherited RTL; does not add Undo behavior
<KoochIcon name="previous" mirrorInRtl={false} /> // Explicit physical-orientation override
<KoochIcon name="refresh" size="md" /> // Reload, not Reset
```

**License verification pending:** none of the 29 candidates includes a license comment, metadata element, attribution or source/license text. A monochrome export and `nc-icon-wrapper` are not evidence of permission or an identifiable license. Obtain the original download/source, license terms, redistribution rights and required notices before approving production distribution; do not invent attribution, assume an existing vendor license applies, or remove future supplied notices. Registration/import is not a legal approval. The conflicting history alternative remains in `icon-candidates/` pending a separate explicit decision; the approved existing asset is unaffected.

Verification for 6F-18B: 52 distinct focused tests passed (34 registry/asset checks and 18 existing shared-renderer regressions), with zero failures. A final targeted rerun of the source-inspection case also passed; its other 33 already-passed cases were intentionally excluded. Checks cover SVG parsing/viewBox/dimensions/monochrome safety, source preservation, duplicate detection, all 57 registry entries, five distinct operation meanings, legacy mappings and RTL defaults/overrides. No screen replacements, renderer changes, uploader changes or new dependencies are included. Browser/visual verification is not implied by XML or simulated-DOM checks.

## Calendar recent changes and Undo (6F-17H3B)

- Owner inventory and all owner/admin pricing calendar views reuse `CalendarRecentChanges` in their existing header whitespace adjacent to month navigation. There is no new card, history page or toolbar row. Up to three newest entries use compact Persian time/type/room-day summaries; long rows truncate instead of expanding the header. Existing header grid, calendar dimensions and semantic Light/Dark styles remain in place. Browser viewport verification is still required, especially on narrow/mobile layouts.
- History uses the H2 authenticated user/property/calendar scope and pricing guest category. It persists across refresh/navigation/month changes; copy appears under its destination guest category. Compact pricing displays inventory history when its existing inventory editing mode is selected, pricing history otherwise. The original detailed pricing-history action remains separate.
- Only the latest entry can be undone, with KoochButton `activationMode="hold"`, `holdDuration={3000}`, reset icon, label «بازگشت آخرین تغییر» and loading label «در حال بازگردانی...». Holding early/releasing does not send a request. Do not add another confirmation, allow older-row Undo or skip a conflicting latest item.
- Fresh server preview precedes one apply with its current reviewHash. The local mutation guard disables competing writes while Undo is pending. Errors remain localized through existing Sonner handling and preserve history. There is no optimistic restoration, stale-hash auto-retry or Redo. Successful Undo removes its entry and refreshes authoritative calendar data; a failed refresh is reported without claiming the committed Undo failed.
- Recording requires a committed non-null server operation ID and the exact changed-cell scope from server preview. Missing metadata produces a warning, never guessed counts or a rollback of a committed UI save. Existing cancelled/failed save selection behavior, explicit inventory adjustment review, protective thresholds, price warnings and copy confirmation are retained.
- Verification: 64 distinct focused DOM/controller/grid/selection tests passed, zero remaining failures. This does not establish computed header height, physical touch or real-browser RTL/Light/Dark appearance.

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
