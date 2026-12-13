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

- OwnerInventoryGrid and all OwnerPricingGrid views reuse one on-demand reservation layer per calendar. Indicators show **claimed units**, not the number of reservations, only for positive claims and authorized property `Bookings.view`. Existing AdminAssistant platform ceilings and SuperAdmin behavior apply.
- Indicators are sibling controls of the calendar selection buttons, not nested buttons. Optional overlay slots preserve existing calendar dimensions and guest/default consumers. The compact icon/count uses existing KoochButton/KoochIcon and theme tokens.
- Mouse hover, click/touch and keyboard activation open the same viewport-aware popup. A short hover-close delay permits pointer travel into it. Escape returns focus to the originating indicator; outside dismissal preserves the intentionally activated control. The popup scrolls internally for long lists.
- Summaries contain only the existing safe endpoint data: room/date, claimed units, reference, authorized guest name, stay dates, relevant quantity and localized status. Clicking a reference loads the existing role-scoped details endpoint, then opens ReservationDetailsDialog. This calendar entry is read-only: no new mutation callbacks or Admin-only actions are supplied to Owners (or Admins).
- Summary requests are lazy, abortable and guarded against stale responses. A mismatch displays the server summary and triggers one background inventory refresh per response, without optimistic changes or clearing selection. Detail reads also refresh inventory because the existing detail path may process expiry. Calendar DOM/scroll remains mounted during these background refreshes.
- Verification uses simulated DOM tests; actual desktop/mobile RTL, Light/Dark, pointer hit areas, clipping and computed positioning still require browser verification. No browser visual approval is implied.
