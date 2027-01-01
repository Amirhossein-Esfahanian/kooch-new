# Kooch Architecture

Last reviewed: 2026-09-28
Status: Confirmed / living document

## 1. Runtime architecture

```text
Next.js App Router frontend
        ↓ REST / JSON
ASP.NET Core Web API
        ↓
Service layer
        ↓
Entity Framework Core
        ↓
SQL Server
```

## 2. Workspace architecture

Separate surfaces/layouts:

- Public / booking
- `/account` — Guest Workspace
- `/owner` — Property Workspace
- `/admin` — Admin Workspace

Users may switch workspaces without duplicate identities.

## 3. Identity model

There is one canonical `User`.

Guest, Property Owner, Manager, Reception, Accounting staff, and platform Admin are behaviors/access contexts of that User, not separate identity tables.

## 4. Property authorization

```text
User
↓
UserPropertyAccess (membership)
↓
Property role + saved Permission Matrix
↓
Property Workspace capability
```

Platform roles are global only and must not grant Property access by themselves.

Role provides initial/default permissions; saved permissions are authoritative afterward.

## 5. Layering rules

### Backend

- Business logic in Services.
- Controllers remain thin: authorization/validation/mapping/response.
- Entities are persistence models, not UI models.
- Request/response/summary DTOs are separate.
- Important workflows use transactions.
- EF Core migrations are the schema source of truth.

### Frontend

- Presentation, local UI state, server-state/API interaction.
- No duplicated backend business calculations.
- Reuse shared components before feature-specific alternatives.

## 6. Core domain services

Existing domain/service areas include:

- Pricing / calendar pricing
- Promotions
- Booking / reservation workflow
- Commission resolution/calculation
- Payment processing / manual verification
- Voucher issuance/projection
- Settlement management
- Settlement receipt/history queries

`CouponEngine` remains a future extension unless/until implemented.

## 7. Calendar and inventory

### Inventory operation snapshots (6F-17H1A)

`AvailabilityService.OperationAudit.cs` extends the existing inventory audit, without a new table or Undo endpoint. All AvailabilityService write routes (single/upsert/ID, bulk range/cells including confirmed adjustments, and legacy Set) capture authoritative state after ordered RoomTypes locks inside the existing Serializable transaction. `EffectiveAvailabilityService.ClaimingReservations` supplies batched claim identities; checkout remains exclusive and pending manual review does not create an additional claim.

The existing per-cell scalar before/after audit fields remain unchanged. Every audit produced by one write carries `NewValuesJson.InventoryOperationId` (a server-generated GUID). One canonical audit additionally carries `InventoryOperation` version 1: operation/actor/property IDs, capture time, and the complete selected cell scope. Each cell stores exact RoomType/date, explicit previous-record existence, nullable full before record and persisted after record (ID, configured count/status/closure, minimum nights and legacy price values), physical capacity/inventory mode, claimed capacity and claiming reservation IDs/statuses/stay dates/named-room IDs/RowVersions, plus the post-write Availability RowVersion. Unchanged selected cells remain in the canonical scope; a wholly unchanged write produces no operation ID/audit. This metadata is not exposed by existing Owner/Admin audit projections: their scalar allowlists remain unchanged.

Audit objects are prepared using the existing recorder, detached before their first insert, then inserted only after inventory persistence has generated RowVersions. Both saves occur before the SAME transaction commit; no persisted append-only audit is subsequently modified. Failure of audit insertion or commit rolls back inventory and audit together. Existing response shapes gain nullable `inventoryOperationId` (on the property response or each returned cell). It is populated only after an owned transaction successfully commits. An ambient Serializable caller still owns commit/rollback and receives null, never an uncommitted operation ID. Read responses carry no operation ID. InMemory fixtures cannot prove atomicity or real RowVersions; `hasDatabaseRowVersion` is false there.

`beforeViolatesInventoryInvariants` explicitly retains historical configured-below-claims/above-physical/negative states in a confirmed correction. Every cell has `restorationRequiresValidation=true`; no snapshot is a promise of safe restoration. Future Undo must reauthorize, lock, compare versions and claim identities, detect physical-capacity and intervening commitment changes (including changes back to the same value), and enforce current invariants. This foundation does not yet provide a complete commitment/physical-capacity revision ledger, an Undo eligibility checker, or snapshots for physical-room-count operations in RoomTypeService. Historical audits are not backfilled. Pricing is unchanged.

Verification: 18 focused cases passed, zero failed/skipped. These include five real isolated SQL Server cases for pre-commit generated versions, claim identities, commit-gated ID publication, audit-insert failure rollback, caller-owned rollback, and existing ordinary/confirmed-adjustment commit-failure rollback coverage. API Debug compilation succeeded as part of the focused test build with two compiler processors, single MSBuild node and isolated temporary output. Existing ImageSharp Debug licensing, compiler and test-analyzer warnings remain. No application database was written; SQL tests use the existing GUID-named disposable fixture. No schema/migration or pricing change is required.

Calendar-based data is authoritative for day-specific pricing, capacity, and availability.

### Inventory Undo (6F-17H1B)

The existing management controller exposes two focused POST routes:

- `/api/owner/properties/{propertyId}/inventory/operations/{operationId}/undo/preview`
- `/api/owner/properties/{propertyId}/inventory/operations/{operationId}/undo`, body `{ "reviewHash": "..." }`

Preview resolves the committed H1A canonical audit, checks current `CanManageAvailabilityAsync` property permission and original actor ownership (including SuperAdmin), then locks the ordered RoomTypes in Serializable isolation. Its response contains `operationId`, `propertyId`, `canUndo`, restoration cell summaries, structured conflicts and a server-generated review hash when eligible. Apply repeats all checks under those locks and commits restoration plus one compensating audit atomically. No client-supplied values, claim counts, row versions or restoration scope are accepted. Conflicts return HTTP 409 `InventoryUndoConflict`; a changed otherwise-valid preview returns `InventoryUndoReviewChanged` with fresh preview. Apply owns its transaction and publishes `undoOperationId` only after commit; caller-owned transactions are not supported by this new endpoint. Existing write transaction semantics are unchanged.

Concurrency evidence is deliberately stronger than value/count equality:

- Each affected existing Availability must retain its identity, exact post-write values and SQL Server RowVersion, or have a proven revision chain consisting ONLY of server-written compensating Undo audits. Normal edits followed by equal-value edits are not restoration proofs.
- Existing reservation RowVersions are compared against the database-wide monotonically ordered post-write Availability RowVersion. Checks include ended and soft-deleted overlapping reservations, not just current claiming rows; original claiming identities/versions must also still match. This catches transient claims and change-and-revert cases. Reservation stay coordinates are immutable in supported editing paths, and no existing service hard-deletes reservations. Current capacity/invariants continue to use EffectiveAvailabilityService, without another counting implementation.
- Every supported existing physical-capacity update goes through RoomTypeService under the same RoomTypes locks and appends `RoomCapacityChanged` audit containing `TotalInventory`. Audits after the original canonical audit reject Undo even if capacity was subsequently restored. Identity ordering is usable here because relevant capacity writes cannot insert their audits while the original inventory operation holds those locks. Current physical capacity, inventory mode and active state are also checked.

H1A's version-1 JSON has a backward-compatible optional `RowVersion` on before/after record snapshots. New writes capture the before version directly from database columns under lock. A compensating `InventoryUndo` JSON links its original operation/audit, records superseded/restored cells and generated post-restoration versions, and binds each restored revision to the ORIGINAL before version. Reverse-order Undo may follow those decreasing version proofs transitively; unrelated writes, including unaudited inventory edits before a later legitimate Undo, cannot be laundered into that chain. Older H1A snapshots remain usable for individual Undo when other evidence is sufficient, but missing before-version evidence cannot authorize a sequential revision bridge. Nothing is backfilled and no new table, column or migration is introduced. Duplicate Undo is checked again after locking.

Only actually changed cells are restored. Existing record IDs, configured capacity/status, explicit closure and minimum-night override are preserved exactly. A previously absent record is physically removed only when unchanged/proven and without any overlapping reservation (including non-claiming ones); there are no existing Availability foreign-key dependents. Unsafe deletion, inconsistent historical state, changed claims/capacity/inventory or any invariant conflict rejects the ENTIRE operation. Reservations are never mutated. Legacy operations that also changed `Price`/`OriginalPrice` are explicitly unsupported: inventory Undo never partially undoes a mixed pricing operation or touches RoomDailyPrices.

Immutable audit lookup occurs before transaction locking and skips other uncommitted audit inserts (`READPAST, READCOMMITTEDLOCK`). Within the RoomTypes locks, audit provenance uses READCOMMITTEDLOCK rather than property-wide Serializable audit range locks, avoiding unrelated audit-insert lock inversion. Relevant new Undo/capacity records remain serialized by the RoomTypes locks; reservation/inventory state reads and restoration retain Serializable protection.

Limits: Undo is SQL Server-only and fails closed on missing real versions or unsupported snapshots. It conservatively rejects any later overlapping reservation-row update, including non-capacity updates; count equality is not used as a bypass. Guarantees cover the existing application write paths, not privileged out-of-band SQL that changes/reverts physical capacity without its required audit, hard-deletes transient reservations or rewrites history. Introducing such a path requires revision/audit support before Undo can be enabled for it. No frontend/history/Redo or pricing Undo is implemented.

Verification: 29 distinct focused cases ultimately passed (18 new SQL Server Undo cases plus 11 directly affected H1A cases, 21 SQL Server cases in total); zero remaining failures/skips. The combined run initially passed 28 and failed one new fixture because its synthetic reservation number exceeded the existing column length. Only that fixture was corrected and its focused rerun passed; the successful single/bulk test was then strengthened to check exact compensating before/after values and revision evidence and passed again. Coverage includes single/bulk restoration, actual record deletion and unsafe deletion rejection, historical inconsistency, mixed-price rejection, ownership/property/current-permission checks, value round trips, transient claims, physical-capacity round trips through RoomTypeService, proven sequential Undo, stale fingerprints, both Undo/preparation lock orders, duplicate concurrent Undo, and audit-insert/pre-commit rollback. API Debug compilation succeeded within the focused test builds, sequentially with two compiler processors, one MSBuild node and isolated temporary output. Existing ImageSharp/compiler/test-analyzer warnings remain. All SQL writes were limited to the authorized GUID-named disposable fixture, not the application database.

### Pricing operation snapshots and revisions (6F-17H1C)

Both existing RoomDailyPriceService write paths, `BulkUpdateAsync` and `CopyAsync`, now reuse `InventoryWriteScope` without changing inventory code: property-scoped pricing permission, ordered RoomTypes UPDLOCK/HOLDLOCK resources, and Serializable isolation protect authoritative price reads, persistence, history and audit. Active-room checks, UTC-based past-date validation, price bounds, copy source/destination rules and missing-source skipping remain in place. Copy does not acquire a second lock namespace or mix source revisions while another bulk update is running. Locked database reads replace stale tracked copies of targeted prices.

Prices are persisted first, then reread in one batch to capture generated IDs and actual decimal(18,2) values. Existing amount history and its per-RoomType PriceChanged audit are created from those persisted values and inserted together before the SAME transaction commits. Append-only audits are never updated after insertion. A new `RoomDailyPriceResponse.pricingOperationId` is additive and nullable: every returned row links to the overall changed operation only after an owned commit succeeds; reads and wholly unchanged writes return null. An unchanged row in a partly changed batch may carry the batch ID, but is not a changed cell in its snapshot. A caller-owned Serializable transaction receives no published ID. Pricing uses a method savepoint across the two saves so metadata failure rolls back prices even if the caller catches the error and commits; newly tracked operation records are detached on failure. Ambient transactions without savepoint support fail before persistence. Nonrelational fixtures do not establish atomicity.

Each affected room's existing `NewValuesJson` keeps its scalar summary and gains `PricingOperationId` plus `PricingOperation` version 1. The envelope contains the shared server-generated operation ID, actor/property, BulkUpdate/Copy kind, source guest category, total changed-cell/room counts and `revisionKind=AppendOnlyAudit`. Its own cells contain exact RoomType/date/destination guest category, explicit previous-record existence, nullable before and persisted after records (record ID and base price), optional copied source record, `previousRoomAuditId` and `revisionOperationId`. The operation ID is shared across room audit groups; the expected counts and each group's cells permit complete-scope reconstruction. Historical audit data is not backfilled.

Revision evidence is the enclosing append-only audit ID ordered under RoomTypes locks, the operation GUID and exact changed-cell coordinates. The previous room audit watermark is read under those locks, using READCOMMITTEDLOCK on SQL Server to avoid Serializable property-wide audit-range lock inversion. It includes all guest categories, so it is a room history boundary, NOT an assertion that the immediately preceding event edited this exact date/category. A later eligibility check must inspect subsequent audit scopes (and legacy linked history where applicable), not compare current amounts alone. A managed edit A→B→A creates distinct later audit/operation revisions even though amounts match again; no-op writes create neither revision nor extra history. Serializable price-range locking may conservatively make independent rooms wait; nonblocking behavior is not promised.

Record creation at an explicit zero price is preserved separately from missing configuration. Such creation needs a revision audit but creates no fictitious zero-to-zero monetary history; the legacy scalar `ChangedCellCount` remains zero and existing `HasPriceDetails` remains false. Ordinary amount history grouping, exact AuditLogId links, timestamps and existing Admin/Owner allowlisted projections are unchanged; operation metadata is not exposed by those feeds. The only configurable display currency and reservation snapshots are untouched.

Limits: these revisions cover all current application price-write paths, not privileged SQL edits/deletes that bypass audit. RoomDailyPrice still has no database RowVersion; a future unaudited writer must join this protocol or require a schema-level revision before safe Undo can rely on it. Old records have authoritative before values but do not acquire fabricated historical revision evidence. No schema/migration, pricing Undo endpoint, inventory mutation, reservation repricing, financial calculation, frontend or confirmation change is part of this phase.

Verification: the final focused run passed 18 cases, zero failed/skipped: five new in-memory snapshot/revision/scope cases, eight real isolated SQL Server cases, and five existing price history/audit-consumer regressions. SQL coverage includes exact decimal precision before commit, operation publication, stale tracked entities, concurrent bulk/bulk and both bulk/copy lock orders, independent room revision heads, audit/history insertion failure, commit failure, ambient rollback and committing after a caught ambient metadata failure. Two initial new-test issues were corrected: a missing property fixture caused authorization to fail before the intended room-scope assertion, and an independent-room test incorrectly waited for completion before releasing the first Serializable transaction. No production rule was relaxed. API Debug compilation succeeded within the sequential focused test builds with two compiler processors, one MSBuild node and isolated temporary output. Existing ImageSharp licensing/compiler warnings remain; new test analyzer suggestions were corrected and the affected test rerun separately. SQL fixture writes were confined to the existing GUID-named disposable test database; no application database, schema, inventory, reservations, frontend or services were changed.

### Pricing Undo (6F-17H1D)

The existing property pricing controller exposes two POST routes:

- `/api/owner/properties/{propertyId}/pricing/operations/{operationId}/undo/preview`
- `/api/owner/properties/{propertyId}/pricing/operations/{operationId}/undo`, body `{ "reviewHash": "..." }`

Both routes enforce current `CanManagePricingAsync` property permission and original operation ownership, including for SuperAdmin. The server reconstructs the complete H1C operation from all per-room audit groups and verifies version, actor/property, unique room/date/guest-type coordinates and expected total cell/room counts. The browser supplies no prices, record IDs or restoration scope. Preview returns `operationId`, `propertyId`, `canUndo`, exact restoration cell summaries (`restoreRecordExists`, nullable `basePrice`, guest category), structured conflicts and a review hash only when eligible. Apply rejects conflicts with HTTP 409 `PricingUndoConflict`, and a changed otherwise-valid review with `PricingUndoReviewChanged` plus a fresh preview. Malformed hashes are rejected. The hash binds source, actor, property, current records, relevant room audit revisions and current price bounds; it is not an authorization token.

Pricing Undo is SQL Server-only. Immutable source resolution skips unrelated uncommitted audit inserts before locking. Preview and apply reuse ordered RoomTypes UPDLOCK/HOLDLOCK resources and Serializable transactions; revision reads under those locks use READCOMMITTEDLOCK to avoid audit-range/RoomType lock inversion. Apply requires its own transaction and returns a server-generated `undoOperationId` only after successful commit. Every affected cell must still match its original persisted record identity and amount, with no outstanding later pricing revision. A value round trip is NOT sufficient. Each later normal H1C change pushes an exact cell revision onto its audit chain; only a server-written compensating Undo naming that exact original operation/audit and matching its superseded and restored records can unwind it. This supports reverse-order sequential Undo without laundering unrelated edits. Unknown/malformed later pricing audit scopes conservatively block restoration for that room. Duplicate Undo remains rejected even after further edits.

Restoration covers bulk and copy destination cells, independently for Iranian/foreign prices, and only the original operation's actual changes. Previously existing rows retain their IDs and exact prior price (including zero); newly created records are deleted rather than replaced with zero. Copied source prices are not restored. Undo preserves existing UTC past-date restrictions and current configured price bounds, returning conflicts instead of silently adjusting historical values. No inventory or reservation data is read for eligibility or mutated: new reservations alone do not invalidate review, and their saved amounts/pricing snapshots remain unchanged.

Prices, existing `RoomDailyPriceHistory` ranges and one compensating PriceChanged audit per affected room commit atomically. The normal scalar summaries and audit links are preserved; `NewValuesJson.PricingUndo` version 1 records the shared Undo ID, original operation/audit and per-cell superseded/restored records. Absence and zero are distinct in this metadata; existence-only zero changes generate audit but no fictitious zero-to-zero monetary history. Persisted append-only audits are never rewritten. Insert/commit failure rolls back the entire operation and detaches its tracked price/history/audit changes, preventing a caller that catches the failure from later saving an orphaned compensation.

Limits: only complete H1C version-1 operations are supported; historical data is not backfilled. Revision guarantees cover all current application pricing writers, not privileged out-of-band SQL change-and-revert that bypasses append-only audit. There is still no price RowVersion/schema change. Any future writer must join the same locking/audit protocol before being enabled. Unrelated date/category edits in a room do not themselves block Undo, but can conservatively require renewed preview. No frontend/history storage/Redo, inventory Undo changes or reservation repricing is introduced.

Verification: 18 focused real isolated SQL Server cases passed, zero failed/skipped (13 core cases, followed by five additional gap cases only). Coverage includes multi-room bulk and copy restoration, absent versus zero records, exact monetary history/audit links, zero-only existence revisions, sequential and duplicate Undo, managed change-and-revert and anti-laundering checks, one-cell conflict rejecting the whole batch, stale review hashes, original ownership/current permission/property isolation, authorized Owner operations, incomplete source scope, unknown later audit fail-closed behavior, new reservations preserving amounts/versions and inventory, both bulk/Undo lock orders, concurrent duplicate Undo, and audit-insert/pre-commit rollback including record deletion and safe context reuse after failure. An initial new test fixture compile error attempted to append to IReadOnlyList; only that fixture construction was corrected. API Debug compilation succeeded within the focused test builds, with two compiler processors, one MSBuild node and isolated temporary output; existing ImageSharp licensing/compiler/test-analyzer warnings remain. `git diff --check` passed. SQL writes were confined to the authorized GUID-named disposable fixture; no application database, frontend, inventory service, schema or migration was changed.

### Calendar client operation history (6F-17H2)

`frontend/lib/owner-api.ts` exposes the additive nullable `inventoryOperationId` fields on availability/day/property inventory responses and `pricingOperationId` on daily price responses, plus typed inventory/pricing Undo preview/apply methods. They use the existing management routes, `apiRequest` authentication/error handling and optional AbortSignal. Apply sends only `{ reviewHash }`; structured 409 conflict/renewed-review bodies remain available on `ApiRequestError.body`. These methods neither mutate history automatically nor treat an operation ID as authorization.

`frontend/lib/calendar-operation-history.ts` owns one versioned sessionStorage entry, `kooch:calendar-operation-history:v1`. Its accepted `/auth/me` user identity contains independent property/calendar scopes; pricing additionally includes Iranian/Foreign guest type (copy uses the destination type). There is deliberately no month/route dimension: refresh, navigation and month changes retain the same history. Each scope keeps at most ten operations, newest first. Stored operation fields are allowlisted: server operation ID, non-sensitive operation kind (`inventoryUpdate`, `pricingUpdate`, `pricingCopy`), client `recordedAt` ISO timestamp and `affectedRoomDayCount`. No coordinates, before/after values, prices, capacity, guest information, tokens or review hashes are stored. Up to ten recent accepted IDs per scope are retained as bounded duplicate-suppression metadata, including just-undone operations, so a delayed success callback does not immediately reinsert a popped operation. This is not an authoritative or indefinite server idempotency ledger.

Public utility contract:

- `synchronizeCalendarHistoryUser(userId | null)` is called by AuthSessionProvider only for the accepted current response, or no-token startup. Same-user refresh preserves history; another account clears all previous scopes. `clearToken` also calls `clearCalendarOperationHistory`, covering logout, explicit session clearing and canonical session revocation. A stale auth response cannot recreate cleared history. Consumers must wait for the authenticated session identity; neither token claims nor late operation callbacks switch the stored account.
- `recordSuccessfulCalendarOperation(scope, { operationId, kind, affectedCells })` is called ONLY after a successful committed write. Null/empty operation IDs, empty cell scope, kind mismatch and duplicate IDs are not recorded. Supply the original operation's actual changed cells from its authorized server Undo preview, not selected cells or write-response length: H1C write responses may also include unchanged rows. The helper counts unique room-type/date pairs (not dates times rooms) and discards all coordinates/other cell fields before storage.
- `readCalendarOperationHistory(scope)` returns a fresh newest-first list, and `latestCalendarOperation(scope)` returns its first entry or null. Reading/previewing/navigating does not refresh inactivity.
- `removeLatestCalendarOperation(scope, successfulApplyResult)` pops ONLY when the result's original operation ID equals the latest entry and a distinct valid Undo operation ID is present. Call it only after successful server apply, never after preview, cancellation, failure or 409. It reveals the previous operation without recording a compensating operation as a new Undo target (no Redo).

Expiry is per scope, thirty minutes since the last successfully recorded new operation or confirmed Undo removal, checked lazily at access. Duplicate/failed/invalid calls do not extend it; operations in another property/calendar/guest scope do not extend it. Expired scopes are ignored and pruned on the next write, without inventing timestamps. Invalid/unknown-version/corrupt storage is discarded safely. Blocked storage, quota failure and SSR yield unavailable/empty history without throwing or changing a successful backend outcome; there is no persistence fallback to localStorage or an in-memory restoration cache. sessionStorage is per tab; clearing in another tab is observed through that tab's existing session validation, not a new cross-tab authentication subsystem.

Example for a future pricing consumer (NOT integrated into calendar UI in H2): after its write returns a non-null `pricingOperationId`, call `previewPricingUndo(propertyId, id)` to obtain the exact changed-cell scope; verify the preview property/operation against the successful response, then record `{ operationId: id, kind: "pricingUpdate", affectedCells: preview.cells }` with the authenticated user/property/destination-guest scope. Before Undo, always obtain a fresh server preview and use its current hash for apply. After successful apply, pass its result to `removeLatestCalendarOperation`. Browser history, counts and timestamps are display hints only; all ownership, permission, scope, revision and restoration eligibility remain server-authoritative. No calendar UI, Hold Button or automatic write integration is included.

History order is the order of locally observed successful operations, not a fabricated server commit sequence. This utility does not discover operations in other tabs/devices or globally reorder concurrent network responses; the server's revision checks remain authoritative, and future UI integration must handle conflicts rather than treating the local latest item as necessarily eligible.

Verification: 36 distinct focused frontend cases passed, zero failures: 23 history cases, four API contract cases and nine session cases. The initial focused run passed 34 cases; two new provider integration cases then passed separately, with seven already-successful session cases excluded by the test-name filter (not unresolved skipped coverage). Coverage includes property/calendar/guest/user isolation, module reload persistence, ten-entry ordering, exact unique-cell counts, storage allowlisting, per-scope inactivity, confirmed reverse-order removal, duplicates including delayed post-Undo callbacks, logout/revocation/account switching, stale auth responses, corrupt/blocked/quota-limited storage, management paths/payloads/AbortSignal and structured API conflicts. TypeScript passed with `npm run typecheck -- --incremental false`; an initial test-helper scope-inference error was corrected without runtime or assertion changes. `git diff --check` passed. Tests use simulated browser storage/DOM, not real-browser UI verification. No backend, calendar UI, database, schema, dependency or service changes were made.

### Calendar history and hold Undo integration (6F-17H3B)

OwnerInventoryGrid and OwnerPricingGrid share `components/owner/useCalendarOperationHistory.ts` and `CalendarRecentChanges.tsx`, reusing H2 sessionStorage and H3A KoochButton. Inventory ordinary/explicitly adjusted writes, normal/matrix/compact pricing, bulk-pricing room groups and copy register only non-null committed operation IDs. Each successful write obtains an authorized Undo preview for the exact changed-cell count; selected cells and returned row count are never used. Copy records the destination guest category, not the visible source tab. The existing ten-entry/per-user/property/calendar/guest scope and thirty-minute inactivity contract remain unchanged. Reads are polled every fifteen seconds only for expiry/display, never to keep history alive. Metadata read failure warns that the write succeeded but its history could not be read; it does not fabricate counts or turn a committed save into a failed selection clear.

The shared compact header displays the latest three local operations with Persian time/type/unique room-day count. Only the top item has an action: `بازگشت آخرین تغییر`, using a 3000ms hold and the existing reset icon, with `در حال بازگردانی...` while pending. No extra confirmation or Redo exists. A keyed hold control resets if the displayed latest item changes. Completion acquires a synchronous per-grid mutation lock, reads the current latest ID, requests fresh preview and applies exactly once with that preview's hash. Property, operation, pricing guest category, current latest item and a scope generation are checked between stages. Scope changes abort pending Undo requests; generation checking also rejects A→B→A stale responses. There is no automatic stale-hash retry or fallback to an earlier conflicting item.

The same ref lock covers all write admission, including adjustment review and bulk/copy flows, and remains held through successful Undo's authoritative refresh. Month/view/guest controls and compact editing respect busy state. Pricing month reads now have request-generation protection so a delayed refresh cannot replace another property's/month's/category's data. A successful apply pops history then refreshes current price/inventory reads; no restoration values are applied optimistically. A refresh/storage failure after a committed Undo is reported as such, not as an uncommitted Undo, and does not resurrect its entry. Preview/apply failures preserve history and use existing Persian error/toast handling. Existing calendar save-result/selection clearing semantics and inventory/pricing calculations are unchanged.

Bulk pricing with differing room amounts still uses the existing separate backend operations, not a fabricated aggregate transaction. These requests now run sequentially under the local write guard so their history order follows their individual commits; each completed group is recorded even if a later group fails. Other tabs/devices remain protected by backend revisions, not a cross-tab client lock. If navigation aborts an in-flight apply the server may still finish; its eventual response is deliberately not applied to another scope. Storage remains optional and local, and unavailable history cannot reconstruct an unknown authoritative cell count. Header fit/theme/touch behavior still requires real-browser checks.

Verification: 64 distinct focused frontend cases ultimately passed (15 new integration/controller cases plus 49 existing inventory and selection-lifecycle cases), with zero remaining failures. A new bulk-pricing fixture initially clicked before its room-loading-dependent button became enabled; waiting for that existing ready state corrected the fixture without changing production rules or weakening assertions. Its targeted rerun passed; three already-passing nonmatching grid cases were intentionally excluded by that filter. TypeScript (`npm run typecheck -- --incremental false`), final `git diff --check` and the scoped mechanical design scan passed. The existing outdated Browserslist-data warning remains; dependencies were not updated. Tests use simulated DOM/storage/hold timers and mocked management APIs; no backend tests, live writes or real-browser verification are claimed.

The inventory model supports:

- Named physical rooms
- Pooled room-type inventory

Reservation/availability operations must respect the selected inventory model and existing calendar rules.

### Management inventory read contract (6F-17A, 2026-12-13)

Physical capacity, configured daily inventory and remaining sellable inventory are distinct. The approved management editing model is **remaining sellable inventory**, including manual reductions for external bookings without creating an internal reservation. This phase changes the read contract only: existing writes still accept configured capacity; editor adoption and write/concurrency safeguards are deferred.

`AvailabilityService` maps the existing batched `EffectiveAvailabilityService` results into management-only `InventoryDayResponse`. No parallel reservation counting or public DTO expansion is introduced. Existing `inventory.edit` property authorization remains required.

| Response field | Meaning |
| --- | --- |
| `roomTypes[].totalInventory` | Existing physical room capacity; not an automatic daily allocation |
| `days[].availabilityId` | Existing daily record ID; null distinguishes unconfigured dates from explicit zero |
| `days[].configuredCapacity` | Stored daily capacity; zero when no record exists |
| `days[].configuredStatus` | Stored status; Unavailable when no record exists |
| `days[].claimedCapacity` | Existing ApprovedAwaitingPayment, Confirmed and Paid reservation count |
| `days[].remainingCapacity` | Explicit alias of existing `availableCount`: max(0, configured minus claimed) |
| `days[].isClosed` | Explicit persisted sales closure, not inferred from zero remaining |
| `days[].availableCount` / `days[].status` | Unchanged remaining capacity / effective status for compatibility |

Open sold-out inventory has an existing record, positive configured capacity, open configured status, `isClosed=false` and zero remaining. Closed sales, configured zero and missing records are separately observable; positive remaining alone is not permission to sell. Missing dates are never automatically opened. Manual-payment protection retains the existing reservation hold and is not counted again for each receipt. Both TypeBased and NamedRooms reuse the same capacity projection; existing named-room constraints remain in booking availability services.

Read-after-write responses reuse this mapping without changing request payloads, persisted values, write validation, locks, reservation records or editor behavior. Verification: 31 focused backend tests passed, zero failed/skipped; API Debug compilation succeeded as part of the focused test build. TypeScript and git diff --check passed. Tests use isolated EF InMemory stores, not application data; transactional write behavior is outside this read-only contract change.

### Management inventory writes (6F-17B)

All existing management inventory routes (`bulk`, `bulk-cells`, `cell`, PUT by availability ID, and legacy room-type availability POST) use one validated write plan in `AvailabilityService.Writes.cs`. No frontend editor is migrated in this phase.

| Request | Contract |
| --- | --- |
| `availableCount: N` | Legacy **absolute configured capacity**, never interpreted as remaining. Existing default status/zero-closure behavior is retained by route; reductions below active claims now fail |
| `remainingCapacity: N` | New nonnegative remaining sellable amount. Server sets configured capacity to current claimed capacity + N separately per room type/date. Existing closure is preserved unless explicitly changed |
| `isClosed: true` only | Close sales without changing configured capacity, configured booking mode or reservations |
| `isClosed: false` only | Reopen an existing configured day; preserve capacity and recalculate remaining. Optional `status` chooses Available or OnRequest; otherwise preserve OnRequest if present, or use Available |
| `remainingCapacity: N, isClosed: false` | Explicitly set remaining and open sales, including intentional initialization of a missing date |

Both capacity fields together, legacy capacity plus `isClosed`, missing intent, negative values, invalid statuses and conflicting closure/status combinations are rejected through the existing API exception/validation contract with Persian messages. In new mode, `status` may only accompany explicit reopening and must be Available or OnRequest. New-mode zero remaining is sold out, not an instruction to close. Legacy Unavailable still requests configured zero, and is rejected if that would discard active claims; consumers needing safe closure must use `isClosed`.

Missing dates do not open implicitly: a new remaining-capacity allocation without explicit reopening is created closed; closure-only requests for missing records fail. A zero legacy allocation retains its route's existing behavior. Existing configured capacity below claims or above physical capacity, or claims above physical capacity, blocks ordinary mutation with an identified room/date and manual-review message; it is not repaired automatically. Since 6F-17G2, safe configured-capacity corrections can use the explicit bulk review path described below; claims above physical capacity still block all writes. External bookings can be reflected by reducing remaining inventory without creating internal reservations.

Relational writes own a Serializable transaction, or join an existing Serializable caller-owned transaction. They acquire the same SQL Server `RoomTypes WITH (UPDLOCK, HOLDLOCK)` row resources used by reservation creation/preparation, in ascending room-type order, **before** calling the batched EffectiveAvailabilityService or reading daily records. Locks remain transaction-owned through persistence/commit; no separate semaphore/application-lock namespace is introduced. Entire scope is planned/validated before tracked mutation, audit and SaveChanges. Claims are never supplied by the client or counted by another implementation. Existing inventory auditing participates in the same transaction. Caller-owned transaction completion/rollback remains the caller's responsibility. InMemory fixtures validate business behavior only, not lock correctness.

TypeBased and NamedRooms retain existing claim rules and named-room identity exclusion. This does not change physical room-count editing, historic reservations, manual review protection, frontend behavior or public contracts. Physical-count editing safety remains a separate 6F-17D concern.

New explicit closure preserves the stored Available/OnRequest mode; EffectiveAvailabilityService reports Unavailable whenever IsClosed is true, independently of remaining capacity. Reopening therefore retains OnRequest rather than implicitly changing it to instant sales. Legacy Unavailable records still need an explicit reopening mode if OnRequest is intended, since no historical mode is fabricated.

Verification: final sequential run passed 61 focused contract/write/effective-availability/audit tests, including two real isolated SQL Server tests (both inventory/preparation lock orders and injected pre-commit rollback of inventory/closure/audit). Zero failures/skips. API Debug compilation and git diff --check succeeded. One intermediate compiler run crashed in the ASP.NET analyzer with an internal CLR error before test execution; limiting the compiler process to two processors and disabling concurrent compilation resolved it without disabling analyzers or changing project configuration. The SQL fixture creates and deletes only GUID-named local test databases. Production data and services are untouched. Existing compiler/ImageSharp license warnings remain.

### Adjusted bulk inventory review (6F-17B2)

Existing bulk writes remain strict by default. Capacity conflicts do not persist a partially valid subset or silently clamp values. The same planner now prepares proposals for both bulk routes; only an explicit, matching review confirmation permits applying adjusted values. Single-cell writes, legacy `availableCount`, reservations and physical-count editing retain their existing contracts.

Management preview routes (POST, same property authorization and request scope as their write routes):

- `/api/owner/properties/{propertyId}/inventory/bulk/preview` takes `BulkInventoryRequest`.
- `/api/owner/properties/{propertyId}/inventory/bulk-cells/preview` takes `BulkInventoryCellsRequest`.

Preview requires `remainingCapacity`, without legacy `availableCount` or confirmation fields. It performs no SaveChanges or auditing. It returns HTTP 200 with `propertyId`, `requestedRemainingCapacity`, `reviewHash`, all proposed `items`, `conflicts`, `hasConflicts`, and affected-room-type/date/cell plus conflicting-date/cell counts. Date counts are distinct calendar dates; cell counts count room-type/date pairs.

Each item/conflict contains `roomTypeId`, `date`, `physicalCapacity`, `configuredCapacity`, `claimedCapacity`, `currentRemainingCapacity`, `requestedRemainingCapacity`, `maximumRemainingCapacity`, `proposedRemainingCapacity`, `proposedConfiguredCapacity`, `hasInventoryRecord`, current `configuredStatus`/`isClosed`, proposed `proposedStatus`/`proposedIsClosed`, and `isAdjusted`. Calculations happen once in the existing inventory planner, using EffectiveAvailabilityService claims independently for each cell:

```text
maximumRemaining = physicalCapacity - claimedCapacity
proposedRemaining = min(requestedRemaining, maximumRemaining)
proposedConfigured = claimedCapacity + proposedRemaining
```

Negative requests, requested values above **any selected room type's physical capacity**, and claims above physical capacity are rejected as HTTP 400 Persian validation errors, never hidden by a proposal. Since 6F-17G2, safely correctable historical configured-capacity inconsistencies require explicit review rather than blanket rejection. Sales status/closure semantics remain those of 6F-17B: zero is not closure, closed days remain closed unless explicitly reopened, and reservations are untouched.

Apply through the original bulk write URL and original selection/status payload, additionally sending `confirmAdjustedCapacity: true` and `adjustmentReviewHash: preview.reviewHash`. Both confirmation fields are required together; they are valid only with remaining-capacity updates. Client-supplied claim counts or maxima are not accepted as authoritative inputs.

The review fingerprint reuses the manual-booking SHA-256 review convention and includes a purpose/version, actor, property, normalized selected room-type/date pairs, requested value and explicit sales intent, current inventory/physical/claim state, and all proposed results. It is a state-review fingerprint, **not** a permission token. Permissions are checked again on every call. Reordering or duplicating identical selected cells does not alter their normalized scope. There is no new persisted token, table, time-based expiry or cross-currency policy.

An unconfirmed conflicting bulk write returns HTTP 400 `{ message, code: "InventoryCapacityConflict", preview }`. A stale confirmation returns HTTP 409 `{ message, code: "InventoryAdjustmentChanged", preview }`, even if conflicts have since disappeared; the caller must explicitly confirm that fresh preview. A request without conflicts still writes normally without a confirmation step. Current state changes (including another inventory edit or a prior successful write) conservatively invalidate a fingerprint; retries cannot use it to authorize a different proposal.

Preview and confirmed submission reuse the Serializable transaction and ascending RoomTypes UPDLOCK/HOLDLOCK acquisition from 6F-17B. Each submission recalculates and compares the proposal **under those locks**, before any tracked mutation/audit. Scope validation completes before all-or-nothing persistence. Inconsistent current data may make a valid new proposal impossible and is rejected rather than repaired. Frontend review UI remains deferred to 6F-17C.

Verification (6F-17B2): 65 focused InMemory/contract/write/audit tests and three real isolated SQL Server tests passed, zero failed/skipped (68 distinct cases). SQL coverage exercises a confirmed write waiting on competing reservation preparation and then returning a fresh stale preview, adjusted closure serializing ahead of competing preparation, and injected pre-commit rollback of capacity/closure/audit. Tests use the existing authorized local GUID-named SQL fixture, never application data. API Debug compilation and git diff --check passed with limited compiler/test parallelism; existing ImageSharp license/compiler warnings remain. No frontend or transactional correctness is inferred from InMemory alone.

### Simplified management inventory editor (6F-17C)

The existing Admin/Owner inventory grid and compact pricing-calendar inventory editor now initialize from `remainingCapacity`, not configured capacity or effective status. The label is «موجودی باقی‌مانده». Zero and sold-out dates remain editable; unconfigured dates initialize at zero without any write on read/selection. Since 6F-17G2, physical capacity is the request/input ceiling for both single-cell and bulk edits, so a valid request can reach the server's adjustment preview instead of being blocked by a client-side remaining-capacity maximum. Claims and the final remaining ceiling are authoritative server calculations, shown in the confirmation; backend validation/locks remain authoritative.

No separate closure switch is exposed. The redundant Unavailable status action is removed from these editors; Available and OnRequest remain. A positive explicit allocation sends `remainingCapacity` and `isClosed:false`, reopening even previously closed records. Without an explicit booking-mode change, `status` is omitted so the server preserves each day's inquiry mode, including mixed selections. An explicitly changed mode accompanies `isClosed:false`. Zero alone sends only `remainingCapacity:0`, preserves existing mode/closure and never creates a permanent closure; missing dates are not implicitly opened. No frontend configured-capacity calculation, normalization or database cleanup is performed.

Both editors already submit exact selected cells (including range/weekday selections) through `inventory/bulk-cells`; they now use its existing `/preview` before writing. There is no separate range write path to migrate to `inventory/bulk/preview`. Conflict-free previews proceed through the ordinary strict write. Conflicts open the shared `KoochDialog`/table with requested remaining inventory, all affected room/date rows, current claims and proposed permitted remaining inventory. Nothing is silently clamped. Confirmation sends the original request with `confirmAdjustedCapacity` and `adjustmentReviewHash`; cancellation preserves selection and draft without writing.

Raced strict-write conflicts and HTTP 409 `InventoryAdjustmentChanged` use the fresh preview supplied by the server, show a changed-inventory warning and require explicit confirmation again, even if conflicts disappeared. Duplicate submissions are guarded while awaiting preview, review and persistence. The existing read-after-write merge displays server-returned inventory rather than optimistic capacity calculations. Existing large-selection confirmation, calendar dimensions/selection/past restrictions, pricing paths, property authorization and reservation/inventory business rules remain unchanged. `KoochDialog.rootClassName` is an optional stacking override used only here to place the review above the existing floating editor; shared defaults remain unchanged.

Verification: 39 focused frontend tests passed across inventory management, existing grid contracts, pricing settings and calendar presentation (zero failed/skipped). Coverage is simulated DOM, not actual RTL/mobile/light/dark browser verification, which remains required. TypeScript (`--incremental false`) and git diff --check passed. No backend, schema or application database changes are part of 6F-17C.

### Physical capacity safety (6F-17D)

`RoomTypeService.UpdateRoomTypeAsync` protects `TotalInventory` under the same ordered RoomTypes `UPDLOCK,HOLDLOCK` resource as booking/preparation and inventory writes. `InventoryWriteScope` shares the existing Serializable transaction/lock implementation with `AvailabilityService`; no new lock namespace is introduced. Existing Serializable callers own commit/rollback; weaker ambient transactions are rejected. API requests keep the original rooms-management property authorization. A reduction that also changes daily inventory additionally requires the existing `inventory.edit` permission for that property; confirmation never substitutes for permission.

Future means today onward in the existing Iran business timezone; checkout remains exclusive. The existing EffectiveAvailabilityService projects claims in bounded year-sized batches through the last future reservation checkout/configured day. Claims are checked **per date**, not summed across stays. ApprovedAwaitingPayment (including existing pending-manual-review protection), Confirmed and Paid claims retain their existing semantics and are never counted a second time for receipts. Past inventory and all reservations remain untouched.

Reductions below a future day's claims return HTTP 400 `PhysicalCapacityClaimsConflict` with a structured `preview` (`canApply:false`); these cannot be confirmed. Otherwise, future configured allocations above the new ceiling require review: HTTP 400 `PhysicalCapacityAdjustmentRequired` carries property/type IDs, current/requested physical capacity, minimum claimed capacity, review hash and affected date rows (current configured/claimed capacity, permitted configured capacity, stored booking mode/closure and record existence). Only conflicting dates are returned; no missing inventory is created. The existing PUT accepts `confirmAdjustedCapacity:true` with `adjustmentReviewHash`. The SHA-256 review convention binds actor/property/type, original physical capacity, inventory model, named-room count, Iran date, full update intent and affected date proposals. The server rechecks under the lock; a changed proposal returns HTTP 409 `PhysicalCapacityAdjustmentChanged` with fresh review, requiring explicit reconfirmation. If new claims make reduction impossible, it returns the blocking claims conflict instead.

Confirmed changes apply only `min(existing configured capacity, new physical ceiling)` on affected future records. Lower allocations, OnRequest and explicit IsClosed are preserved. Physical capacity, daily adjustments, existing RoomCapacityChanged/InventoryChanged audit records and other existing room edits save atomically. Increasing physical capacity does not grow daily allocations or create dates. Stored inventory mode is preserved rather than silently converting legacy NamedRooms types to TypeBased. A NamedRooms reduction below its active named-room count is rejected; deactivating/reconfiguring named rooms requires its existing separate workflow and is not automated here.

RoomManagement retains its layout. Its existing save shows a shared KoochDialog/table for required adjustments or blocking dates, sends the reviewed original payload only after explicit confirmation, protects against duplicate submits and retains the draft on cancellation/error. Stale proposals require another confirmation. No new endpoint, schema, migration or physical-room deletion is introduced.

Existing separate limitation: legacy `RoomService.CreateRoomAsync` does not enforce a named-room identity count ceiling or share the RoomTypes write guard. This task does not redesign or change that creation workflow; it cannot silently reconcile an existing excess of active named rooms. Daily sellable inventory remains governed by the existing physical-capacity/claims guards.

Verification (sequential, limited parallelism): 70 distinct focused backend cases passed across the write/preview regressions, room update/approval compatibility, physical-capacity rules and real property permissions; eight of these are isolated local SQL Server cases (three new physical-capacity tests and five existing inventory lock/preview/rollback regressions). The new SQL tests verify both preparation/reduction lock orders, fresh confirmation after competing preparation, and injected rollback of physical capacity, daily allocations and audits. Twenty-five room-management frontend tests passed, zero failed/skipped in the final full focused file run. Intermediate fixture failures (named versus pooled booking request, server-stamped receipt creation time, and missing mocked meal plans) were corrected without weakening assertions or production rules. API Debug compilation, frontend TypeScript and git diff --check passed. Existing ImageSharp Debug license/migration/compiler warnings remain. Browser visual verification was not performed. Only GUID-named fixture databases were created/removed; application data and services were untouched.

### On-demand inventory reservation summaries (6F-17E)

`GET /api/owner/properties/{propertyId}/reservations/inventory-claims?roomTypeId={id}&date=YYYY-MM-DD` is an authorized management read in the existing reservation controller/service. The Owner workspace route also supports authorized Admin contexts through the existing membership policy. It requires the same property-scoped `bookings.view` permission as reservation details; inventory permissions alone do not grant this access. Existing SuperAdmin bypass and AdminAssistant platform permission ceilings remain authoritative. Room types must belong to the requested property.

The response contains `propertyId`, `roomTypeId`, `date`, `claimedCapacity`, and `reservations`. Each summary contains only `reservationId`, `reservationNumber`, nullable `guestDisplayName`, `checkInDate`, `checkOutDate`, `claimedQuantity`, and `status`. Names follow the existing immutable traveler snapshot / linked guest projection, never the creating Admin. No contacts, identity documents, financial data, internal notes or reviewer data are returned. Inconsistent cross-property reservation rows fail closed.

`EffectiveAvailabilityService.ClaimingReservations` is the shared query for both effective availability and these summaries: ApprovedAwaitingPayment (including existing manual-review holds), Confirmed and Paid, with checkout-exclusive overlap. Receipt rows are not joined or counted. Each current Reservation represents one room unit; multi-unit/multi-type BookingSession members remain separate, unique reservation summaries, filtered to the selected type/night. TypeBased and NamedRooms use the same claim membership without changing named-room identity restrictions.

The total is derived from the same materialized summary set, not a second raced count. Separately fetched calendar and summary HTTP responses may naturally differ after concurrent writes and should be refreshed together by a future consumer. This endpoint neither expires reservations nor mutates inventory; it deliberately avoids full detail reads that can trigger expiration. No per-cell eager loading, UI integration, new schema or writes are introduced. A single projected reservation query follows the existing permission checks and room-type scope check, with no per-reservation queries. Calendar indicators/popovers remain deferred to 6F-17F.

Verification: 22 distinct focused backend cases passed (11 new summary/real-permission cases and 11 effective-availability regressions); the 11 summary cases were rerun successfully after strengthening named-room and privacy assertions. Two frontend API-client cases passed. Zero failed/skipped. API Debug compilation with isolated output, TypeScript and git diff --check passed, sequentially with limited parallelism. Backend behavior tests use isolated EF InMemory fixtures, not a live SQL Server or HTTP/browser session. Existing ImageSharp Debug licensing and pre-existing compiler/analyzer warnings remain; no application database or service was changed.

### Calendar reservation discovery (6F-17F)

`frontend/components/owner/useInventoryReservations.tsx` is the shared management-calendar integration for OwnerInventoryGrid and OwnerPricingGrid (standard grid, matrix and compact calendar). It reuses the 6F-17E API client, existing effective membership permissions and `canViewOwnerMenuItem`, `useAnchoredPopover` (including dialog-aware fallback portal), localized ReservationStatusBadge and ReservationDetailsDialog. Reservation metadata is requested only when an authorized positive-claim indicator opens, never per calendar cell during loading. One active query and popup are owned by each calendar; changing property/month/date, dismissal or permission loss cancels pending work, and late responses cannot replace a different cell's summaries.

The role-scoped existing reservation detail endpoint is used on reference activation. Only after a successful read does the summary close and the existing details dialog open. No mutation handlers are supplied in this read-only calendar context; Owner access never receives Admin approval/payment/cancellation actions. Closing restores focus with preventScroll and leaves calendar selection intact. No backend authorization, inventory or reservation rules are changed.

Claim mismatch uses server-returned rows/quantities and one background inventory refresh per summary response, without recursively fetching summaries. Inventory refreshes use request-generation guards and do not unmount the calendar during background refresh. Pricing inventory is loaded once per property/month and reused across view modes. Optional sibling-overlay render slots in the existing calendars prevent nested buttons and selection interference; default and guest calendar behavior is unchanged.

Verification: 42 distinct focused frontend cases passed (11 new discovery/details cases and 31 existing pricing/inventory cases), zero failed/skipped in final relevant runs. After the final refresh/focus refinements, 37 affected cases were rerun successfully; the five unchanged grid regressions had already passed. Two initial new-test failures were an ambiguous close-button test query, corrected to target the existing dialog close control. TypeScript, git diff --check and the scoped design detector passed. Tests are simulated DOM with mocked APIs, not real-browser layout or live permission enforcement. Desktop/mobile RTL, Light/Dark, hit areas and actual popup clipping/positioning remain browser-unverified. The independent skill reviewer could not run because of usage limits; the final code review was performed in-thread, not presented as visual approval.

### Reservation dots and combined inventory review (6F-17G1)

Management `InventoryDayResponse.reservationCount` is the count of distinct claiming Reservation IDs for the selected type/night, materialized from the same existing `EffectiveAvailabilityService` claim query. It is not derived from `claimedCapacity`, room quantity or BookingSession membership. The existing model currently persists one room unit per Reservation, so these two values often equal each other; their meanings remain separate. Only a projected ID and an in-memory distinct count are added: no per-cell queries, receipt joins, detail loading, schema or write-algorithm changes. Existing management authorization/public response boundaries remain unchanged. The frontend field is optional only for older cached responses; missing counts never fall back to claimed units.

The existing on-demand trigger now draws up to five 6px primary dots at 3px spacing, plus `+` for overflow, within its existing cell action area. One trigger retains hover/touch/keyboard, summaries, role-scoped read-only details, selection and refresh behavior. Summary quantities continue to display claimed units independently. Differences in either claimed units or distinct record count initiate the existing bounded background refresh.

Git investigation compared pre-6F-17C `ebbd7af` with `d78c6e2` and current `7c49112`. No removed/bypassed protective condition was found in 6F-17C: the confirmed regression is consecutive protective and adjustment dialogs, not missing protection. Original safeguards:

| Existing method / component | Original condition retained |
| --- | --- |
| OwnerInventoryGrid.shouldConfirmBulkApply | More than 14 distinct dates OR more than 3 selection groups |
| OwnerPricingGrid.shouldConfirmCalendarInventory / shouldReviewBulkApply | Same strict `>14` / `>3` thresholds |
| OwnerPricingGrid.confirmPriceApply | Suspicious-price confirmation first, then existing bulk-scope review |
| PricingWarnings.isOutlierPrice / PricingBulkEditDialog.getOutlierMessages | Below 20% of minimum positive reference price OR above 4 times maximum positive reference price; equality does not trigger |
| RoomPricingMatrixEditor.isOutlierValue | Standalone fallback below configured minimum / above configured maximum when no parent confirmation handler exists |
| OwnerPricingGrid.openCopyPricingDialog / confirmCopyPricing | Existing explicit copy confirmation, only with separate foreign pricing enabled |

`requiresBulkCalendarConfirmation` shares only the identical historical scope predicate; pricing validation, reference calculations, warning text and confirmation order remain unchanged. Inventory callers now pass their existing protective callback/warning to `useInventoryAdjustmentReview.save`. A conflict-free preview invokes that callback (which returns immediately for small updates); a conflict preview combines its applicable warning into InventoryAdjustmentReview without invoking a separate protective dialog. Only `preview.conflicts` render as rows, while the full proposal/request and `adjustmentReviewHash` remain unfiltered. No protected write happens before confirmation. Existing busy guards, full selected scope, strict writes, `confirmAdjustedCapacity`, stale HTTP 409 review and backend transactions/locks remain unchanged. Renewed review is still mandatory after a material server proposal change, even if conflicts disappear.

Verification: 23 focused backend cases and 60 distinct focused frontend cases passed; zero final failures. The frontend count includes four strict suspicious-price boundary cases and one existing suspicious-price confirmation regression. A name-filtered run intentionally skipped 32 nonmatching cases (previously covered cases were not needlessly rerun). One initial new test queried the protective dialog as `dialog` rather than its existing `alertdialog` role; the query was corrected and all affected tests passed. API Debug compilation with isolated output, TypeScript, git diff --check and the scoped design detector passed. Existing ImageSharp/compiler warnings remain. Backend fixtures use isolated EF InMemory and frontend tests use simulated DOM/mocked APIs; real-browser RTL, touch, wrapping/hit areas and Light/Dark appearance remain unverified. No application database, service, inventory calculation, locking or transaction logic changed.

### Inventory cell subtraction and corrective review (6F-17G2)

`CalendarRangeGridEditor.toggleCell` checks the effective selected-cell set before adding a range. A selected cell is subtracted through the same `removeDateFromRows` path as column deselection, regardless of its original row/range/single source. Trimming and splitting retain existing selection-group semantics; reselecting adds a single-cell group. The effective set continues to drive counts, confirmation scope, inventory preview/write and pricing payloads. Genuine range/drag overlaps still reject. Calendar dimensions, reservation overlays and scroll containers are unchanged.

A fully booked day (`physical = configured = claimed`, remaining zero) is valid. Existing preview calculations remain `maximumRemaining = physical - claimed`, `proposedRemaining = min(requestedRemaining, maximumRemaining)`, and `proposedConfigured = claimed + proposedRemaining`. Requests within the ceiling need no adjustment review; excess remaining requires explicit confirmation, including a zero proposal. Non-conflicting dates retain the requested value.

Historical configured capacity below claims or above physical capacity can be corrected only through the existing explicit **remaining-capacity bulk preview/confirmation** contract. `InventoryAdjustmentCell.requiresCorrection` makes these cells conflicts even when the requested remaining amount needs no clamp. Preview is read-only; a strict unconfirmed write rejects. Confirmation binds the original/proposed state in `adjustmentReviewHash`, rechecks under ordered RoomTypes locks/Serializable transaction, and audits actual changes atomically. Stale state requires a fresh explicit review. Single/legacy/closure-only writes still reject inconsistent state; claims above physical capacity, negative requests and requests above physical capacity remain errors. No reservation or automatic database repair is performed; inquiry/closure semantics remain unchanged.

Known dated inventory errors return additive `{code, inventory:{propertyId,roomTypeId,roomTypeName,date,physicalCapacity,configuredCapacity,claimedCapacity}}` metadata with ISO dates. `frontend/lib/inventory-errors.ts` formats only recognized codes through existing calendar utilities at the presentation boundary. The shared editor uses its `calendarType`; current management views are Jalali. Physical-capacity conflicts already carry structured preview dates and use the existing localized review table. Requests, hashes, stored dates and audits remain ISO; unrelated error strings are not rewritten.

Read-only Development diagnosis for Property 2 / RoomType 14 (تست دوم), 2026-12-16: physical 3, configured 1, claimed 2, remaining 0, distinct claiming reservations 2, configured Available, effective Unavailable, IsClosed false, no pending-review protected claims. Both claims are Confirmed. Available audit history records configured reductions 3→2→1. The violated invariant is configured < claimed, not equality between claims and physical capacity. These application records were not modified.

Verification (sequential, limited parallelism): 76 distinct focused backend cases passed, including five existing isolated SQL Server inventory/preparation lock, stale-review and rollback cases. API Debug compilation succeeded with isolated output. Seventy-five distinct frontend cases passed, including exact selection sets/scopes, range/drag overlap preservation, protected confirmations, zero proposals in standard/compact calendars, explicit corrective review and Jalali/Gregorian error dates. Twenty-two nonmatching room-management cases were intentionally skipped by the focused name filter; final failures zero. Two intermediate failures were exact exception/result-type expectations after the additive error contract change; assertions now check the specific structured type/code without weakening inventory/audit checks. TypeScript (`--incremental false`) passed. Existing ImageSharp Debug licensing/compiler and outdated Browserslist-data warnings remain; dependencies were not updated. SQL fixture writes were confined to GUID-named temporary databases, which the fixture removes. Application database queries were read-only. Tests use simulated DOM, not browser visual verification; RTL/mobile, selection scroll stability, popup layout and Light/Dark appearance still require real-browser checks.

### Calendar selection lifecycle (6F-17G3A/B)

The representation is unchanged: horizontal calendars store `SelectedRange[]`, the matrix stores coordinate keys, and the compact calendar stores its existing per-room dates/anchor/mode. `frontend/lib/calendar-selection.ts` is a filtering helper, not a second selection engine: it builds the allowed room/date domain from existing inputs, prunes coordinate keys, and trims/splits invalid portions of existing ranges while retaining group provenance. Date adjacency reuses existing local ISO date utilities. It never consults remaining inventory, reservation claims or financial data.

Derived effective selections are filtered synchronously for rendering/counts/payloads, then invalid stored coordinates/groups are removed so they cannot reappear when rows/dates become eligible again. Memo dependencies include current rows, days and the disabled-date predicate. Current calendars navigate disjoint whole months: the new month removes all old coordinates/groups, and returning does not restore them. Same-month refreshes preserve valid coordinates, including refreshed prices/inventory. Compact selection also resets on its existing month boundary and property context.

The existing successful-save resets are retained for single/bulk pricing and inventory, including confirmed adjusted inventory. Pending/declined confirmation, callback cancellation, request failure and valid stale-review/reconfirmation do not clear selection. Scope guards prevent sending an obsolete selection after an awaited confirmation or clearing a new scope with a late successful response. Management consumers cancel invalidated pending inventory reviews using the existing `resolve(false)` path; the preview/adjustment hook, hashes and HTTP 409 protocol are unchanged. Price-copy semantics are not changed.

Historical group semantics remain view-specific: horizontal range provenance/split/merge rules, matrix cell-based groups, compact single-date groups or one range. Counts, G3A room/day text, confirmation and exact item payloads use the same effective scope. No backend, inventory calculation, locking, persistence, permission, reservation indicator or popover changes are included.

Focused simulated-DOM verification: 91 distinct frontend cases passed, with zero final failures. The final handle-specific filtered run passed one new case and intentionally skipped 15 nonmatching cases. Coverage includes delayed success, cancellation/failure/409, confirmed adjusted inventory, month return/refresh, removed rows/dates, no resurrection, exact payload scope, historical groups, 4×30 reference counts, range/drag cleanup, G3A text and existing reservation popover interactions. Intermediate test failures were corrected by matching preview fixtures to their requested calendar dates and awaiting/scoping queries to the active review dialog, without weakening assertions or changing preview behavior. TypeScript (`--incremental false`) passed. The existing outdated Browserslist-data warning remains. No real-browser RTL/mobile/Light/Dark or physical-pointer verification is claimed.

## 8. Financial architecture

### Historical truth

Financial and document history must not be silently recalculated from mutable live configuration.

Current persisted concepts include:

- `ReservationFinancialSnapshot`
- `FinancialEntry` append-only ledger
- `PropertyPayable`
- `Settlement`
- `SettlementItem`
- `SettlementPaymentRecord`
- `ReservationVoucher`

### Commission

Commission is resolved from:

1. enabled Property override for the same commission type, otherwise
2. global commission policy.

Commission base is the actually paid amount. Monetary values use scale 2; rounding follows the current finance policy (`AwayFromZero`).

### Settlement

Settlement timing uses one global policy:

```text
Base = CheckIn | CheckOut
PayableDueDate = BaseDate + SettlementOffsetDays
```

The due date is snapshotted on creation of the payable obligation. Later policy changes are non-retroactive.

Settlement batches:

- belong to one Property
- use one currency
- have public reference `S-XXXXXX`
- may be cancelled before payment, releasing active allocations while keeping history
- may be settled early only through explicit early-settlement intent
- become Paid through a persisted immutable `SettlementPaymentRecord`

### Stable Settlement Receipt sources

- Property name: `SettlementPaymentRecord.PropertyNameSnapshot`
- Reservation reference: `SettlementItem.ReservationNumberSnapshot`
- item due date: persisted `FinancialEntry.PayableDueDate`
- payment facts: `SettlementPaymentRecord`
- amount/currency: persisted Settlement/SettlementItem values

Do not fall back to mutable live Property/Reservation values for historical receipts.

## 9. Public references

- Order: `O-XXXXXX`
- Reservation: `R-XXXXXX`
- Voucher: `V-XXXXXX`
- Settlement: `S-XXXXXX`

Internal numeric primary keys remain internal.

## 10. Shared UI architecture

Use the existing design system and shared primitives:

- KoochButton
- KoochDialog
- KoochConfirmDialog
- KoochAlert
- KoochTable family
- KoochTableFilterDialog
- shared form controls/date controls

All new UI must be RTL-first, responsive, accessible, and theme-aware.

## 11. Reuse rule

```text
Reuse
↓
Extend
↓
Create
```

No broad refactor without a specific architecture decision.

## 12. Future architecture

Wallet core is implemented (6F-20); see [canonical Wallet architecture](../gpt/Kooch_Architecture.md#wallet--معماری-فعلی) for ledger/lots, holds, funding, idempotency, reconciliation and read contracts. Verification evidence and limitations are recorded in [Current State](../gpt/%23%2005_Current_State.md). The repository currently ignores `gpt/`; these local source-of-truth documents must be retained separately unless tracking policy is explicitly changed.

Potential future extensions:

- guest Wallet top-up, administrative adjustments and coupons (not the implemented Wallet core)
- notifications
- refund/reversal/adjustment workflows
- OTA / channel manager
- cloud/local synchronization
- multi-branch expansion

## 13. Dashboard search verification — 6F-19E4 (2026-12-25)

Admin/Owner search combines local navigation/settings with bounded entity lookups. Admin property lookup uses `/api/admin/properties/lookup`; reservation lookup uses `/api/admin/reservations/lookup` or the authorized active Owner property's `/api/owner/properties/{propertyId}/reservations/lookup`. Owner property search stays local to authorized memberships. Network lookups require 3 characters, debounce for 300ms, return at most 5 results, abort superseded work and discard stale responses. Existing shared permission and destination resolvers remain authoritative for navigation; backend authorization remains authoritative for reads.

Typing uses the independent read-only lookup path, not the reservation list/detail paths that can expire unpaid reservations. `ReservationService.LookupAsync` is an `AsNoTracking` projection without expiry, audit, notification or financial processing. Explicit result selection is ordinary navigation: Admin keeps its detail page; Owner uses `reservations?reservationId=...` and the existing authorized detail API/dialog, including its established expiration behavior. Guest/Public do not consume dashboard global search.

### Verification evidence and remaining runtime gap

- Reused successful earlier evidence without rerunning suites: E3B's 73 frontend search tests; E3C's 25 reservation-search and 21 Owner deep-link tests; E2A's 36 property-lookup and E3A's 24 reservation-lookup backend tests. These runs overlap and are not an aggregate test count. Frontend evidence is simulated DOM, not browser E2E; backend tests are not live HTTP/database observations.
- Known unrelated baseline failures remain unchanged: four reservation-settings tests predating D2 and one Owner date-filter test with an ambiguous clear-button selector predating E3C.
- Current runtime check: frontend listens on `127.0.0.1:3000`, unauthenticated `/admin` returns HTTP 200. This does not verify authentication, hydration or search interactions. Backend listens on loopback port 5081; its Development OpenAPI document returns HTTP 200 with 269 paths but **none of the three lookup endpoints above**. The running backend needs an authorized restart with current code before runtime entity-search verification. No restart was performed.
- Browser inventory returned no connected browser or tab. Actual keyboard/focus, Persian input, exact-field navigation, same-page/history navigation, request timing/cancellation and cross-account/property isolation remain **BLOCKED / not browser-verified**. No authenticated operational data was queried, and no reservation list/detail requests or database mutations were made in E4.
- Completion requires a connected browser and non-operational test accounts/data after the backend restart: verify all four result groups, AdminAssistant restrictions, two-property Owner isolation, exact/fallback deep-links, network debounce/abort/stale responses, explicit reservation navigation, and unaffected Guest/Public. Runtime absence of expiration/audit/notifications while typing requires authorized observability in that test environment; source and earlier test evidence must not be presented as live observation.

E4 remains **pending real-browser/runtime completion**, not a fully passed end-to-end verification. No application code changed in this verification pass.

## 14. Cancellation policy model and resolver foundation — 2027-01-01

Status: **model/configuration/resolver implemented; not integrated with active booking or cancellation**.

The approved precedence for the new resolver is **RatePlan > Property default > Global default**.
This is additive groundwork, not a change to existing financial execution or reservation agreements.

### Model and selection contract

| Field/state | Meaning |
| --- | --- |
| `CancellationPolicy.PropertyId` has a value | Property-owned policy; only that property's defaults and rate plans may explicitly select it. |
| `CancellationPolicy.PropertyId == null` | Global policy, managed with Admin `ManageSettings`. No global policy is seeded or hardcoded. |
| `Property.DefaultCancellationPolicyId` | Explicit property default; null lets the new resolver consult the runtime global default. |
| `RatePlan.CancellationPolicySelection == Inherit` | Explicit opt-in to property/global resolution; `CancellationPolicyId` must be null. |
| `RatePlan.CancellationPolicySelection == ExplicitPolicy` | `CancellationPolicyId` is required and must belong to the same property. |
| Legacy null selection + existing policy ID | Preserve the existing explicit RatePlan policy. |
| Legacy null selection + null policy ID | `LegacyNoPolicy`; do not silently reinterpret old nulls as inheritance or free cancellation. |
| A selected policy with `PenaltyPercentage == 0` | Explicit zero-penalty terms, distinct from missing configuration and inheritance. |

Percentages must be within 0–100, with at most two decimal places; free-cancellation days cannot be negative.
Nullable parameters in existing policy metadata remain nullable, not defaulted to zero. `Resolved` means
selection succeeded; it does **not** mean incomplete terms can already produce a financial estimate.
Validation applies to newly inserted/edited rule parameters without backfilling or rewriting historical rows.

`CancellationPolicyResolver` implements `ICancellationPolicyResolver.ResolveAsync(propertyId, ratePlanId?, ct)`.
It uses bounded `AsNoTracking` reads, validates property/RatePlan ownership and selected policy scope,
and returns `Resolved`, `Unconfigured`, or `LegacyNoPolicy`, with source, policy ID and captured-shaped terms.
A deleted, invalid or cross-property explicit reference fails closed; it is not replaced by a lower-priority policy.
This internal application service is not a public authorization boundary: future HTTP callers must first authorize
the property/reservation using existing authentication, membership and permission services.

The global reference uses the existing `SiteSettings` infrastructure under
`reservation.defaultCancellationPolicyId`. Missing, blank or inactive means `Unconfigured`, never zero penalty;
malformed or wrong-scope values are rejected. The generic settings write endpoint cannot bypass the specialized
configuration validation. No setting row is created by migration or startup.

`CancellationPolicyConfigurationService` supplies authorized application-service methods, **not new endpoints**:

- `SavePolicyAsync(actor, propertyId?, policyId?, terms, ct)` creates/updates same-scope metadata.
- `SetPropertyDefaultAsync(actor, propertyId, policyId?, ct)` uses existing property-management permission.
- `SetRatePlanSelectionAsync(actor, propertyId, roomTypeId, ratePlanId, selection, policyId?, ct)` uses existing room-management permission.
- `SetGlobalDefaultAsync(actor, policyId?, ct)` requires Admin workspace role and `ManageSettings`; null unsets the default.

Actors must be supplied from authenticated server context when endpoints are added. The services reuse
`IPropertyAccessService` and `IPermissionService`; platform roles do not replace property membership.
Changing policy scope is not supported through metadata updates.

### Compatibility and migration

`20270101082355_AddCancellationPolicyResolverFoundation` adds two nullable selection/default columns,
widens the existing policy scope FK to nullable, and adds a non-cascading default FK/index and selection check.
It does not seed data, backfill nulls, modify reservation snapshots or execute refunds. It was generated for review,
**not applied**. Down refuses to fabricate a property ID for existing global policies; global rows must be handled
explicitly before rollback. SQL Server application/rollback remains unverified against a database.

Existing `ReservationCancellationPolicy.Capture/Read/ValidateReview`, booking quote/creation paths,
manual policy selection and V2 financial execution are unchanged. The new resolver is registered for reuse but
has no active booking/cancellation consumer. Even explicitly configured inheritance is not activated there yet.
Historical `CapturedAtUtc == null` remains unknown; timestamp + null policy remains captured absence.
Future activation must preserve these distinctions and existing review-hash confirmation contracts.

### Approved future financial direction — not implemented

1. One authoritative, read-only policy-based estimate shared by Guest and Admin workflows, using the
   reservation's historical policy and financial snapshots rather than today's mutable settings.
2. Historical commission applied to the **penalty amount**, not the original reservation gross.
3. Refunds allocated proportionally across the original funding sources.
4. Promotional credit restored to its original lots, preserving provenance, withdrawability and expiration.
5. The external-payment refund portion credited to withdrawable wallet balance.
6. Optional, explicitly requested, linked withdrawal for cash reimbursement; not an automatic second refund.
7. Admin overrides continue through the existing V2 engine and its authorization, locking, idempotency and audit rules.

No part of this future direction is enabled by the model/resolver migration. Deadline/time-zone semantics,
effective cancellation time, penalty basis for partial funding, rounding/remainders, and unavailable historical
terms still require explicit contracts before estimates or execution are connected.

### Verification boundaries

Focused foundation tests cover precedence, legacy nulls, explicit zero, missing/invalid runtime settings,
property/room scope, real authorization selectors, parameter validation, no-tracking reads, snapshot preservation
and migration operations, plus prevention of generic-settings validation bypass: **23 passed, 0 failed, 0 skipped**. The selected existing regression run had
**21 passed, 5 failed, 0 skipped**: two manual snapshot creation cases, two reviewed online snapshot creation cases,
and the no-selected-plan snapshot case fail at availability because their fixtures do not configure the required
daily inventory. Those fixtures and production availability rules were not changed; no separate pre-change
baseline execution was performed. An additional new manual-booking regression with explicitly configured
daily inventory passed and confirms that the existing workflow does not consume the new resolver/default.

API compilation succeeded with existing ImageSharp license, old migration naming, nullable and test-analyzer
warnings. EF reports no pending model changes; the SQL Server migration script was generated and reviewed
without connecting/applying it. These are isolated tests and model/script checks, not live SQL Server or browser verification.
