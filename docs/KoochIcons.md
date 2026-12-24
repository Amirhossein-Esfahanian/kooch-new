# KoochIcons

Status: maintained documentation of the current implementation. Updated: 2026-12-22 (6F-18D1 Light navigation registration).
Paths below are relative to the repository root. This document consolidates the 6F-18 contracts and supersedes duplicated icon API notes in [UI_GUIDELINES.md](UI_GUIDELINES.md).

## Maintenance and source of truth

### Light navigation assets — 6F-18D1 (2026-12-22)

Twenty validated monochrome Light SVGs are registered independently under `navLight…` names and `/svgs/navigation/light/`. The 17 menu meanings follow `_incoming/navigation-icons/config.js` (`KOOCH_PREVIEW_NAV`); `navLightGifts`, `navLightHouseBuilding` and `navLightUserBeardBolt` are the three remaining alternatives listed in `KOOCH_PREVIEW_ICONS.light`, not new menu destinations. All belong to `navigation`, retain their original direction (`mirrorInRtl: false`) and render through the existing registry/gallery without changing production consumers.

The destination already contained exact byte-for-byte copies of all 20 sources at inspection. The existing private staging/import engine reuses those validated assets and adds only new semantic mappings and managed documentation entries: no SVG overwrite, deletion or geometry normalization. Independent staging filenames distinguish this approved batch from legacy same-basename assets; the engine still resolves the exact existing nested asset, checks the complete baseline, requires explicit approval/license acknowledgment and uses its normal write lock. Existing names/mappings remain unchanged, including the separate `/svgs/history.svg` icon. No importer, renderer, gallery or backend behavior is extended.

All 20 files have `viewBox="0 0 640 640"`, pass the existing SVG/mask safety validation, and have distinct byte and normalized-geometry hashes within the batch. None contains embedded license evidence. The supplied README explicitly leaves SVG licensing for the project owner to verify; its bundled font license is not an SVG license. The managed inventory records this reviewed but **unverified** status, not legal clearance or an invented license. Licensing remains unresolved before publication/distribution.

Only `assets/icons/light/*.svg` is registered. Preview HTML, backgrounds, fonts and Regular/Glass sets are not imported. In 6F-18D2 the exact `draw-icons.js` definitions are reused separately for opt-in animation; the source file itself and all production navigation remain unchanged. The gallery reflects the new registry entries automatically; browser visual verification is separate from registry/DOM tests.

Local publication limitation observed during this import: the existing publisher renames its receipt from repository staging, so a review plan on another Windows volume fails with `EXDEV`. The failed attempt rolled back without adding mappings. This batch was applied through the same engine using private CLI review files on the repository volume (under ignored `.kooch-dev-icons/6f-18d1/`); engine/access/stale-plan/locking code was not changed. The default cross-volume web-import limitation is not fixed by this asset-only task.

Verification: **68 distinct focused registry/asset/gallery tests passed, no remaining failures**. After correcting the new test fixture to the existing `size="sm"` API, its 20 Light cases passed again; 35 already-covered cases were intentionally excluded from that rerun. `icons:validate` reports **77 registered icons** and a consistent managed inventory. Direct comparisons confirmed preservation of all 57 legacy mappings and exact source/destination bytes for all 20 Light assets. These are SVG/parser/registry and simulated-DOM checks, not real-browser visual or licensing approval.

### Development gallery folder actions (2026-12-19)

**Local action failure correction (2026-12-19):** installed Next.js rewrites a real `NextRequest.url` from `http://127.0.0.1:3000` (also `[::1]`) to `http://localhost:3000`, while preserving the original Host/Origin and forwarded Host. The former exact comparison with `.url` rejected legitimate same-origin import and folder POSTs with 403. The shared access guard now permits only this known internal hostname normalization with matching ports, while comparing Origin and forwarded Host to the exact browser Host; it does not treat different loopback browser origins as interchangeable. Development-only, strict payload/session ownership, custom header, Fetch Metadata, remote-host and forwarding restrictions remain unchanged. No clipboard, Explorer or asset-resolution change was needed: the shared 403 occurred before those operations.

Verification: two new real-NextRequest regressions first reproduced 403 instead of 200; after correction **74 focused tests passed, 0 failed/skipped** (import access/dialog, folder action, gallery and isolation). Existing clipboard success/error and Explorer-launch fallback are tested with mocks, including process `error` and no copying after an unverified endpoint error. Direct HTTP probes against the existing `http://127.0.0.1:3000` server confirmed metadata POST **200**, folder copy POST **200** with the real `E:\React\kooch\frontend\public\svgs` directory, cross-alias Origin **403**, GET **405**, and missing icon **400**, without restarting or staging/importing an SVG. These are HTTP/source/DOM/process-mock checks, not browser clipboard or visible Explorer verification; actual desktop file selection and browser permissions still need manual verification.

Each card's compact three-dot disclosure offers **کپی آدرس پوشه** and **باز کردن پوشه** without changing card dimensions or existing management controls. Both are disabled when a verified local Windows SVG path is unavailable. Only the semantic name and action (`copy` / `open`) are sent to `POST /dev/icons/folder`; browser paths and commands are never accepted. Copy uses `navigator.clipboard.writeText`, with Persian success/failure messages. Failed Explorer launch falls back to copying the returned verified directory; clipboard failure is reported without an insecure fallback.

`components/dev/icon-asset-location.ts` resolves the current registry mapping within the server's `frontend/public/svgs` tree, validates its lexical path, rejects symlinks/junctions in every ancestor, requires an existing regular file and verifies its canonical path. Missing/invalid paths and unsupported non-Windows environments fail closed. No absolute workstation path is hardcoded in client code. The action revalidates the file rather than trusting page-time metadata.

The route returns **404 outside Development**, loads its handler only in the Development branch, and reuses `iconImportAccess` (loopback Host/Origin, custom header, Fetch Metadata and forwarding checks) and bounded JSON parsing. Opening uses the trusted server Windows `SystemRoot` Explorer executable with separate `/select,` and validated-file arguments, `shell:false`, no PATH lookup or browser arguments. It opens Explorer **on the server's local desktop**, not on a remote browser machine. A successful response means process launch was accepted, not proof that a visible Explorer window appeared. OS desktop/session policy, clipboard secure-context/permissions, filesystem TOCTOU races with non-cooperating local writers and the existing loopback-listener prerequisite remain limitations. No general shell/file-execution API is exposed; import/edit/delete engines still have no process execution.

Verification: **69 focused tests passed, 0 failed/skipped** across gallery, folder actions and existing Development access/isolation regressions (including the rerun after fixing a test mock). These use mocked process execution and filesystem/DOM/access tests; no actual Explorer process is launched by tests. Real desktop opening, file selection and browser clipboard require manual verification. No SVG, registry, shared renderer or production UI changes are part of these actions.

**Every change to icon APIs, registry entries, assets or import workflows must update the affected sections of this document in the same task**, including defaults, intended usage, RTL, security/licensing, compatibility, verification and changelog. Keep proposed work explicitly marked planned until implemented.

`koochIconRegistry` in `frontend/components/KoochIcon.tsx` is the single executable source of truth for semantic names, paths, categories and default RTL mirroring. `KoochIconName` is derived from its keys. The inventory below describes that registry; it is not another mapping for application code. If code and documentation disagree, report and reconcile the discrepancy rather than introducing a second registry.

Purpose and license-review prose live only in the managed inventory in this document. Its optional **License review** column is created by an approved import/edit when evidence is supplied; an absent column or empty cell means **not recorded**, not an inferred license. Existing rows are not backfilled. The registry continues to own executable metadata; private review plans are temporary proposals/receipts, not another live metadata source.

SVG replacements preserve semantic metadata. Replacement-specific asset license evidence is recorded on the local replacement operation, separately from the semantic inventory's existing review note. Do not treat the previous asset's note as a license for new bytes. The local journal is rollback/provenance evidence, not a second registry; current executable mappings still come only from KoochIcon.

## Optional draw animation — 6F-18D2 (2026-12-23)

`KoochIcon` accepts `animation?: "none" | "draw"` (default **none**) and
`animationDuration?: number` (milliseconds, default **640**). Non-finite,
zero or negative durations fall back to 640ms. Existing sizes, direction
overrides, labels, classes, styles and asset mappings are unchanged.

```tsx
<KoochIcon name="navLightDashboard" animation="draw" />
<button type="button" data-kooch-icon-draw-trigger>
  <KoochIcon name="navLightGuests" animation="draw" animationDuration={800} />
  مهمانان
</button>
```

Icon hover or focus-visible activates a single CSS sequence. To activate from
a larger control, explicitly add `data-kooch-icon-draw-trigger` to that control;
its hover and keyboard focus-visible activate descendant opt-in icons. Disabled
or `aria-disabled="true"` designated controls do not activate that parent rule.
Decorative icons remain hidden from assistive technology; the parent supplies
the action name. Icons do not acquire a new tab stop. No consumer is migrated.

`components/icon-draw-definitions.ts` stores the exact 20 supplied Light
artworks and centerline traces from `_incoming/navigation-icons/draw-icons.js`,
separate from the semantic registry. `KoochDrawIcon.tsx` is an internal opt-in
renderer using the existing KoochSvgIcon static mask and shared dimensions.
Static/default and unsupported semantic icons instantiate no SVG animation
layers. Unknown definitions fall back to the original static mask.

Each animated instance receives a React useId-based mask ID. White alpha-mask
traces clip the original artwork, filled with `currentColor`; they do not
replace or reshape it. Original reveal widths, normalized delays/durations,
linear base/overlay fades and cubic-bezier(.36,.08,.28,.98) trace easing are
preserved. Duration scales the complete sequence. CSS runs once per activation,
without loops, timers or JS animation scheduling. Leaving the activating state
restores the resting static icon; reentry can replay it.

`KoochDrawIcon.module.css` enables animation only with supported stroke CSS and
`prefers-reduced-motion: no-preference`. Otherwise the original mask stays
fully visible and the overlay stays hidden. RTL mirroring applies to the whole
instance under the existing policy; all navLight defaults remain unmirrored.
No animation layers carry accessible names or keyboard focus. License status
of the supplied artwork remains unverified as recorded in 6F-18D1.

Verification: **80 focused tests passed, 0 failed/skipped** (draw behavior and
existing registry/assets). A final checksum assertion rerun passed **1 test**,
with 24 already-covered tests deliberately filtered out. TypeScript and
`icons:validate` passed (77 registered, documentation consistent).
Actual browser
animation smoothness, CSS/SVG mask rendering across browsers, theme appearance
and hover/focus replay require browser verification; DOM tests do not establish
those visual properties.

### Asynchronous isolation — 6F-18D3A

`KoochIcon` statically imports only the lightweight client gate
`components/KoochAsyncDrawIcon.tsx`, not the draw renderer or SVG definitions.
Only its supported explicit `animation="draw"` branch mounts that gate. After
client mount, a dynamic import loads KoochDrawIcon and its definitions. A shared
module-level promise deduplicates concurrent and later requests; hover/focus
never fetches a module. Rejections are also cached for the page lifetime, with
no automatic retries. A page reload can retry an unavailable chunk.

SSR and initial hydration render the original KoochSvgIcon mask. Loading and
error fallbacks retain its size, consumer dimensions/styles, RTL policy and
ARIA naming; vertical alignment matches the animated renderer. Unmounted
instances ignore late resolutions. After loading, all original 640ms timing,
CSS-only activation, unique masks and reduced-motion behavior remain unchanged.
The grouped Admin sidebar uses this path; no consumer configuration changes
are needed for asynchronous loading.

Verification: 57 distinct focused tests passed across loading/error isolation,
SSR/hydration, all draw definitions and sidebar integration. The initial run
passed 56 and exposed a synchronous assumption in the mobile-remount test;
after changing that assertion to await the asynchronous renderer, its targeted
rerun passed (27 other sidebar tests intentionally filtered out). TypeScript
and `git diff --check` passed. Source-import
AST checks and mocked module-evaluation counters verify the import boundary;
these are **not production bundle measurements**. No full build or production
network/size measurement was performed. Browser visual/layout verification is
still separate.

### Production verification — 6F-18D6: PENDING

Production bundle measurements are deferred until the development server has
been stopped by an authorized operator and a normal production build can run
safely. No build was attempted for 6F-18D6. Next.js configuration, tsconfig.json,
next-env.d.ts and the running development server must remain unchanged for this
deferral; no implementation changes are required.

Pending checks: identify animation chunks and their raw/compressed sizes,
inspect public/Admin entry and dynamic-load manifests, and confirm the
production `/dev/icons` rejection. Real-browser network loading remains
unverified and must be reported separately from build-manifest evidence.
The import-isolation tests from 6F-18D3A do not establish production bundle sizes
or actual network requests.

## Architecture and responsibilities — implemented

| File / directory | Responsibility |
| --- | --- |
| `frontend/components/KoochIcon.tsx` | Typed semantic registry and facade; resolves a name, default size and direction policy, then delegates to KoochSvgIcon. |
| `frontend/components/KoochAsyncDrawIcon.tsx` | Lightweight client-only loading gate with static SSR/loading/error fallback and a shared dynamic-import promise. |
| `frontend/components/KoochSvgIcon.tsx` | One empty span rendered as a CSS/WebKit mask; shared sizing and accessibility behavior for a known SVG URL. Does not upload, sanitize or inject SVG markup. |
| `frontend/components/KoochSvgIcon.module.css` | Zero-specificity default dimensions and opt-in inherited-direction mirroring. |
| `frontend/components/KoochSvgUploader.tsx` | Controlled staging UI for entity icons; file validation, staged token callback, local preview and remove/restore intent. Not an importer into the static registry. |
| `frontend/public/svgs/` | Canonical static UI SVG directory, served as `/svgs/...`; includes approved assets not yet registered. |
| `frontend/public/svgs/account/` | Existing approved account-navigation SVGs. They remain at their paths; not every asset is a registry entry. |
| `icon-candidates/` | Source candidates retained for inspection; not a public asset directory or runtime registry. |
| `frontend/scripts/icons.mjs` | Node CLI: read-only check/list/validate, review plans and explicitly approved imports. Uses the already installed TypeScript compiler API and jsdom XML DOMParser; no new dependencies. |
| `frontend/scripts/icons.test.mjs` | Focused Node test-runner fixtures in OS temporary directories; never imports the repository's existing candidates. |
| `frontend/app/dev/icons/page.tsx` | Development-only gallery entry, following the existing `/dev/date-picker-test` environment-gated preview pattern; 404 outside development. |
| `frontend/components/dev/IconGallerySurface.tsx` | Registry-driven client preview using the real KoochIcon API and existing controls, with a development import launcher. |
| `frontend/components/dev/icon-gallery-data.ts` | Server-only development read of intended-usage prose from this document's managed inventory; not an alternative registry or HTTP file API. |
| `frontend/components/dev/IconImportDialog.tsx`, `icon-gallery-options.ts` | Upload, validated mask previews, metadata/license review and explicit final confirmation. Shared dev-only category labels and preview sizes; no client import engine. |
| `frontend/app/dev/icons/import/route.ts`, `frontend/components/dev/icon-import-handler.ts` | Development-only Node route, local-origin access checks, bounded JSON transport and private session cookie. No shell execution or request-selected filesystem paths. |
| `frontend/scripts/icon-import-server.mjs` | Private upload staging/session adapter. Delegates SVG inspection, duplicate detection, planning, AST/doc updates and publication to the existing icons.mjs engine. Its .d.mts describes the transport types. |
| `frontend/scripts/icon-edit.mjs`, `icon-references.mjs` | Server-owned metadata plans, bounded TypeScript AST/symbol dependency analysis, stale checks and safe semantic-reference migration. Reuse icons.mjs registry/doc readers and the shared publication transaction. |
| `frontend/components/dev/IconEditDialog.tsx`, `IconMetadataFields.tsx`, `icon-import-client.ts` | On-demand editing, shared import/edit controls and transport, RTL preview, before/after/dependency review and final explicit apply. No client filesystem logic. |
| `frontend/components/dev/IconReplacementDialog.tsx` | Validated side-by-side file review, semantic colors/theme/direction/sizes, usages/shared assets and explicit replacement/rollback confirmation. |
| `frontend/scripts/icon-replacement.mjs`, `icon-replacement-history.mjs` | Replacement/rollback plans reuse SVG inspection, AST registry/document readers and shared publication. Versioned local mapping journal and cooperative revision checks. |
| `frontend/components/dev/IconDeleteDialog.tsx`, `frontend/scripts/icon-delete.mjs` | Separate reviewed semantic removal and optional physical deletion. Reuse dependency analysis, owned staging, confirmation controls and shared publisher; no automatic cleanup. |
| `.kooch-dev-icons/replacements.json` | Git-ignored development-only replacement records; created only by an approved replacement, outside public assets. Never a browser-supplied restoration source. |
| `frontend/components/amenities/AmenitySelectionCard.tsx` | Entity amenity/category icons use KoochSvgIcon for SVG paths; legacy non-SVG values retain their own decorative fallback. |
| `backend/Kooch.Api/Services/Svg/SvgSanitizer.cs` | Server-side strict uploaded-SVG parser/allowlist. Static repository assets do not automatically pass through it. |
| `backend/Kooch.Api/Services/MediaStorage/` | Staging, expiration, namespace/entity-owned immutable files and public media paths; separate from frontend static assets. |
| `backend/Kooch.Api/Controllers/AmenityCategoriesController.cs`, `AmenitiesController.cs`, `BedTypesController.cs` | Authorized staging and entity persistence/finalization of uploaded icons. |

Prefer KoochIcon for a registered UI meaning; use KoochSvgIcon for an existing dynamic/entity SVG URL. Reuse before extending or creating. Neither renderer is an interactive control: use KoochButton or another existing labeled control around decorative icons.

## Development gallery — implemented in 6F-18C4A

Open **`/dev/icons` on the currently running frontend development origin**. Do not assume port 3000; use the existing server's URL. No service restart or additional endpoint is required to use the route once the development server has picked up the files.

### Draw preview — 6F-18D5

The **پیش‌نمایش رسم آیکون** switch is off by default. When enabled, preview
regions request the existing `animation="draw"` API, using a local duration
slider from **200 to 1500ms**, initially **640ms** (10ms steps). Duration is
retained while the switch is off but resets on gallery remount. These settings
are neither persisted nor written to the registry or production defaults.
Copyable examples reflect the current animation request and duration.

Hover the fixed-size preview area or Tab to it to activate drawing. The explicit
`data-kooch-icon-draw-trigger` is on that preview region, not the card/category;
its focus-visible outline uses the existing semantic focus token. Unsupported
icons remain static through KoochIcon's own fallback, without a gallery-specific
support registry or SVG renderer. Original card/grid classes and preview sizes
are preserved. Size, semantic color, theme and RTL/LTR controls remain local.
Async loading/error fallback and reduced-motion behavior come from the shared
icon implementation. All management controls and development access guards
remain unchanged.

Replacement review: `scripts/icon-replacement.mjs` reuses a matching asset or
creates `/svgs/icon-<hash>.svg`, never overwriting the old SVG. The current draw
renderer resolves definitions by the mapped Light asset filename, not semantic
name. A replacement at a new hashed path therefore becomes static, rather than
replaying obsolete artwork; reusing another supported Light asset uses that
asset's definition. No stale-definition mismatch was confirmed in this managed
flow. Automatic generation/migration of drawing definitions for replacement
artwork is **not implemented**. Direct out-of-band overwrites of original files
are outside this immutable replacement workflow and are not runtime hash-checked.

Verification: **15 focused gallery tests passed, 0 failed/skipped**. TypeScript
and `git diff --check` passed. Tests cover defaults/bounds, supported and static
fallback previews, focusable activation, unchanged card/grid classes and sizes,
management controls and folder operations. Browser animation
appearance and actual rendered card stability remain browser-unverified;
simulated DOM checks are not visual verification.

- The standalone page lists all current `koochIconRegistry` entries directly: semantic name, SVG filename, category, documented purpose and default RTL behavior. It renders actual KoochIcon components, not recreated inline SVGs, an alternate renderer or a manually copied asset list. Newly registered names appear with development recompilation/HMR; reload the page to refresh server-read purpose prose when needed.
- Search matches name, filename/path, category and purpose; category filtering intersects the search. Size selection uses the real `xs`, `sm`, `md`, `lg`, `xl` API (12/16/20/24/32px at the standard root). Semantic foreground/primary/muted/success/warning/danger colors reuse project tokens. Light/Dark and RTL/LTR controls affect only the preview scope; they do not change document direction, persisted theme preferences or other screens.
- Each entry shows a selectable component example reflecting current size/color settings, plus a labeled copy button. Clipboard copying uses the existing browser API; unavailable/denied clipboard access reports a manual-copy alternative instead of introducing an insecure fallback. Copying does not modify any file.
- Purpose prose comes from the managed inventory below via a server-only read. A missing purpose is explicitly described as undocumented; a missing/unreadable document displays a warning while preserving all registry icons. This is not a second source of runtime icon metadata. The development process is expected to run with `frontend/` as its working directory, as with the existing npm commands.
- Access is gated by **NODE_ENV === development**, using the same notFound-based approach as the existing development preview. Test/production/other modes get 404 before importing the surface or reading documentation. Imports live inside the development branch; the public shell bypass is also development-only and limited to `/dev/icons`. There are no production navigation links or gallery dependencies on other routes. Root application providers remain unchanged.
- The gallery does **not** import the Node CLI, TypeScript compiler or jsdom into the browser. The Node adapter is loaded server-side only after development/access checks. Import, metadata/rename, replacement/rollback and guarded deletion have separate review flows. There are no permission mutation, automatic cleanup or arbitrary CLI execution actions. Existing CLI commands remain unchanged.

These are environment restrictions, not a new authentication system. As with other development previews, do not expose the development server to untrusted networks. Production bundle emission/tree-shaking was not measured with a full build; production request rejection and deferred loading are verified in focused tests.

### SVG import from the gallery — implemented in 6F-18C4B

1. Choose **افزودن آیکون**, then one or more SVG files. Up to eight nonempty files, each at most 256 KiB, are accepted per batch. Filenames must be lowercase kebab-case `.svg`, at most 100 characters; paths, duplicate names and Windows device names are rejected. The complete JSON transport is capped at 3 MiB, including streamed bodies without Content-Length.
2. The browser sends the original bytes as base64 to `POST /dev/icons/import`, with `action: "stage"`. The server stages them outside public/candidate directories, generates the plan using `createPlan`, and returns only reviewable metadata plus previews of engine-validated SVGs. Previews use KoochSvgIcon masks at 12/16/20/24/32px; uploaded markup is never inserted into the page DOM. Invalid files have no preview.
3. Review validation errors, exact/equivalent existing matches, batch duplicates, filename/semantic conflicts and missing-license warnings. Edit semantic name, category, purpose and RTL setting. Record explicit license review evidence (source, license and usage assessment) and select each approved entry. Existing semantic names cannot be edited or repurposed through this UI; an equivalent existing asset may be reused with a new semantic name. Conflicting filenames cannot be renamed/replaced through the import action.
4. Choose **بررسی نهایی**, review the frozen selection, then **تأیید و واردکردن**. Only this final action sends `action: "apply"`, the opaque server-issued sessionId, approved editable choices and `confirmed: true`. Baseline hashes, target paths and authoritative file bytes stay on the server. No endpoint accepts a shell command, repository path or arbitrary plan path.
5. The adapter calls the same `applyPlan` used by the CLI. All selected inputs are revalidated before publication; root importer locking, baseline rechecking, exclusive asset creation, ordinary-error rollback and receipt-based idempotency remain intact. Registry additions and this document's managed inventory update together. Gallery refresh uses Next router refresh plus development registry recompilation/HMR. Stale or failed plans preserve entered review information, report an error and are not automatically retried; stale plans require reupload/review.

Access checks run before parsing or loading the engine: **NODE_ENV must equal development** (otherwise 404), URL/Host must identify loopback (`localhost`, `127.0.0.1`, `[::1]`), Origin must exactly match that origin, and the custom `X-Kooch-Icon-Import: 1` header is required. Cross-site Fetch Metadata, Forwarded chains and nonlocal/inconsistent Next forwarding values are rejected. Next's own loopback forwarding headers are supported. An HttpOnly, SameSite=Strict cookie binds the random private staging session to its originating browser; apply requires that cookie and explicit confirmation. Responses are no-store. These headers are CSRF/local-origin safeguards, **not authentication of a TCP peer against a malicious native client**. Run the development server bound to loopback; do not expose or proxy this write interface to untrusted networks. The route cannot independently attest the peer socket through the standard Next Request API.

Staging lives in a repository-specific directory under the OS temporary directory, not `icon-candidates/` or public assets. Random sessions expire after 30 minutes; expired inactive sessions are removed on a subsequent staging request. Limits are 16 active sessions per browser and 32 per repository. Symlink/path containment checks and separate exclusive session/apply locks protect adapter state. The browser never supplies restoration/overwrite data. From 6F-18C4C onward, approved license-review notes persist in the managed inventory; older expired private notes cannot be recovered or invented. Retain required legal source/attribution evidence in the approved source or normal project records. Capturing a note is not automated legal verification.

All 57 pre-existing mappings, approved assets, candidate originals, renderer APIs and screen usage are preserved by this task. The engine's existing limitations still apply: conservative path-based SVG support/equivalence, cooperative filesystem locks, no crash-atomic multi-file filesystem transaction, and no protection against a local user deliberately editing private files. A process crash/foreign editor race can require manual recovery; never remove another live importer's lock.

### Metadata editing and safe rename — implemented in 6F-18C4C

- Each registered gallery entry has **ویرایش**. Metadata is loaded only on opening, from authoritative registry/documentation readers. Name, category, purpose, RTL policy and license-review information are editable. Asset path/name, bytes, comments and geometry are read-only and never migrated. Missing license evidence remains blank until a reviewer supplies real information; nonempty purpose/license review is required for a new approved edit.
- RTL preview shows the same validated mask before and after the proposed direction change. **بررسی تغییرات** creates a private server plan; it does not change application sources. Review displays before/after values, affected paths, reference line numbers and snippets, unchanged physical-path references, and blockers. **تأیید و اعمال** sends only sessionId, server reviewHash and explicit confirmation. Going back preserves fields but requires a fresh review after edits. Failures/stale plans preserve the form/review and are not automatically retried; success refreshes the gallery.
- The existing `POST /dev/icons/import` transport accepts `metadata {name}`, `stageEdit {originalName, choice}` and `applyEdit {sessionId, reviewHash, confirmed}` actions in addition to import's unchanged stage/apply. Choice contains only `name`, `category`, `usage`, `mirrorInRtl`, `licenseReview`. No request may supply src, paths, replacement source content, reference edits, baseline hashes or commands. All actions use the existing Development/loopback-origin/CSRF/no-store gate; edit apply additionally requires the same HttpOnly session cookie, ownership, expiry and private apply lock. Outside development the route still returns 404 before loading the engine.
- Rename resolution uses the installed TypeScript compiler API (syntax/symbol analysis, not a build) with the existing relative and `@/*` module paths. Supported forms include direct/aliased/namespace JSX, literal/conditional names, private scalar constants used exclusively in proven icon expressions, registry dot/literal-index access and static destructuring (preserving the consumer's local binding name). Proven names enumerated from the registry follow its keys without rewriting selection logic. Text replacements use AST source spans, not global string replacement. The registry itself is updated with the existing AST/printer approach.
- **Fail closed:** unresolved imports, dynamic/computed values, mutable/exported/shared constants, unknown casts, spread props, escaped/reflected registry/renderer/namespace values, generated JSX, syntax failures, ambiguous strings and unhandled textual/configuration references block rename. Documentation examples/prose are reported for manual migration rather than guessed. Same-name metadata edits do not rewrite or require resolving consumer names. Conservative false positives are intentional; refactor/clarify blockers manually before regenerating a rename plan. This is not a general-purpose TypeScript language-service rename or a promise to migrate runtime/remote/generated data.
- Dependency scope is frontend source/config/tests/scripts, docs, and root Markdown/JSON/YAML files. Build output, node_modules, public assets and tool caches are excluded; physical SVG files are separately snapshotted. Limits: 6,000 text files, 2 MiB per file, 40 MiB total and 10,000 review entries. Unsupported symlinks or exceeded limits reject the plan. References outside this repository scope (including external persisted semantic names) require manual assessment; no application database or remote data is queried/rewritten.
- Plans capture hashes of the complete dependency file set plus SVG assets, registry and documentation. New/deleted/changed dependency files, asset changes, metadata changes and edited review choices invalidate the plan. Before applying, the server reruns the dependency plan and validates its hash/content. `publishIconPlan` in icons.mjs rechecks that state under the **same `.icon-import.lock`** used by CLI imports, stages the complete source/registry/doc write set, and rolls back ordinary publication failures. SVG destinations are forbidden. Receipts make an identical repeated apply a no-op; stale/conflicting operations require a fresh review. The inherited process-crash/non-cooperating-editor limitations remain; this is not a crash-atomic filesystem transaction.

No real registered icon was edited or renamed while implementing/testing 6F-18C4C. Only temporary fixtures exercise write/rollback paths. Existing 57 mappings, all SVG assets/candidates, production screen usage, renderer APIs and production routing remain unchanged until an explicitly approved local edit is applied.

### SVG replacement and rollback — implemented in 6F-18C4D

1. Choose **جایگزینی / بازگردانی** on a registered entry. The current validated asset is loaded on demand, along with availability of an owned prior replacement. Choose one SVG using the same filename/content/size rules and private staging as import. Record nonempty license review evidence (up to 2,000 characters); the engine does not establish legal rights automatically.
2. **بررسی جایگزینی** validates the original bytes using the existing import engine. Raw uploads never enter the DOM or previews. The review shows engine-validated current/replacement masks side by side at 12/16/20/24/32px, semantic colors, scoped Light/Dark and RTL/LTR controls. Both masks retain the selected icon's actual mirroring policy. Preview controls do not change document preferences or registry metadata.
3. Review semantic usages, direct-path references, other mappings sharing the old asset and unresolved/dynamic usages. The existing bounded AST/path scanner is reused with the same scope/limits described above. Unresolved usages are warnings, not rename blockers: no component references are rewritten. Semantic consumers follow the selected mapping; direct `/svgs/...` consumers and other mappings keep the previous asset. External/generated/runtime references outside the scanner's scope are not proven complete and require human assessment.
4. An explicit license/effect confirmation enables **تأیید و اعمال**. The server revalidates the private plan and state under the shared `.icon-import.lock`. Exact-byte identical, validated existing assets can be reused. Otherwise the destination is `/svgs/icon-<full SHA-256>.svg`, exclusively created without overwriting. Geometry-only matching does not discard replacement bytes/license comments. The upload filename does not replace a same-named existing file. Same-current-file replacements are shown as no-change and cannot be applied.
5. Only the chosen registry entry's `src` changes. Semantic name, category, purpose, RTL setting, semantic license metadata, other mappings and component references remain unchanged. The managed inventory updates its path from the same registry. Registry printing can reformat the source as with existing imports/edits. Successful operations retain **every SVG**, including the previous one.
6. To restore, choose **بررسی بازگردانی فایل قبلی**, review both assets/usages and explicitly confirm. The server reads the original mapping exclusively from its local journal, not browser fields. Rollback restores the immediately prior mapping for that icon; it neither deletes the replacement asset nor performs a semantic rename. It is not a general Undo stack/Redo system.

The existing Development-only `POST /dev/icons/import` gains these strict actions:

| Action | Accepted fields beyond action | Result |
| --- | --- | --- |
| `replacementInfo` | `name` | Authoritative current metadata/validated preview, owned rollback availability and known current-asset review note (or null). |
| `stageReplacement` | `name`, `file: {filename, base64}`, `licenseReview` | Owned 30-minute staged review, before/after previews, dependencies, shared assets and opaque reviewHash. No canonical write. |
| `stageRollback` | `name` | Owned restoration review derived from the journal; no canonical write. |
| `applyAsset` | `sessionId`, `reviewHash`, `confirmed: true` | Applies exactly the reviewed server plan, returning operationId and idempotent result. |

All actions reuse the environment/origin/size/transport guards; apply and rollback preparation require the existing HttpOnly owner cookie. Extra fields, filesystem paths, SVG target paths, command strings and browser restoration values are rejected. Outside development the route and service reject before doing work. Successful apply refreshes the gallery. No automatic retry of stale plans occurs; input/review errors remain visible.

**Journal and conflict contract:** `.kooch-dev-icons/replacements.json` stores version 1 records with server operation IDs, hashed owner identity, timestamp, exact before/after mapping/metadata, replacement-specific license review, asset hashes, post-write registry/document hashes, revision and rollback marker. It is not publicly served or committed. It survives refresh/process reload; ownership still requires the originating browser cookie (30-minute inactivity lifetime), and staged reviews separately expire after 30 minutes. Losing that cookie does not grant another session recovery rights. Journal format/security failures fail closed. Limit: 200 operations / 2 MiB; no automatic deletion/pruning or recovery UI is implemented.

Every successful cooperating CLI import, metadata edit, replacement or rollback advances the local revision after the journal exists, under the same root lock and ordinary-error rollback set. Rollback requires the latest unrolled-back record for that semantic name, the original owner, unchanged global revision, exact current metadata, matching registry/document hashes and intact before/after assets. Any intervening successful tool write—even an unrelated edit or change-and-revert—blocks that old rollback rather than guessing safety. A newer replacement can itself be rolled back to its immediate predecessor; this does not reactivate older rollback records. A prepared plan also rejects changed/new/deleted dependencies/assets/docs/staged input. Unchanged successful repeated apply is a no-op.

Publication stages asset, registry, managed document and journal together; ordinary errors restore the tool's writes. Failed unpublished new asset copies can be removed by the existing error cleanup, but successful replacement/rollback never deletes any SVG. This is **not crash-atomic filesystem storage**. Deliberate external edits to the private journal are outside the trust model; a non-cooperating external editor that changes and restores identical bytes cannot be detected from hashes alone. Do not edit files concurrently or expose this local development write interface to untrusted clients. The manual recovery procedure below documents these limits; automated crash/journal/cookie-loss recovery remains unimplemented.

No actual approved asset or any of the 57 real mappings was replaced while implementing/testing this task. All write coverage uses temporary repositories; HTTP/UI tests use mocks. Real-browser masks, comparison contrast/RTL, responsive layout, focus, successful approved operation/HMR and crash recovery remain unverified.

### Guarded deletion — implemented in 6F-18C4E

Each gallery entry offers **بررسی حذف**. Opening creates only a private, owned review plan. It shows detected semantic/path references, other mappings sharing the asset, replacement-history dependencies and unresolved blockers. No reference is rewritten automatically, and no removal happens on opening or cancellation.

**Step 1 — semantic removal:** **حذف نام از رجیستری** opens the shared destructive confirmation. Successful confirmation removes exactly that registry property through the existing AST editor and its managed-document row through updateDocs. The SVG is preserved by default, as are other mappings sharing it. Proven references to the semantic name, ambiguous/unresolved semantic consumers and any replacement record with that name block removal. Direct file references and another name's asset history are displayed but need not block semantic removal, because its physical file remains unchanged. Registry-derived iteration is supported as before, not rewritten into a new list.

**Step 2 — optional physical deletion:** after a successful semantic removal, the same dialog offers **بررسی جداگانهٔ حذف فایل SVG**. This creates a fresh independent review. **حذف فایل SVG** requires a second shared destructive confirmation. Every remaining registry mapping, direct/relative/legacy path reference, unresolved potential asset consumer or before/after replacement-history reference blocks physical deletion. All replacement records count, including stale, superseded or rolled-back records; their files are not treated as disposable merely because Undo is currently unavailable. No history is purged to enable deletion.

| Development transport action | Accepted fields beyond action | Purpose |
| --- | --- | --- |
| `stageDeletion` | `name` | Semantic dependency review; returns owned sessionId, reviewHash, blockers, usages, shared assets and history dependencies. |
| `stageAssetDeletion` | `sessionId` | Reads the file path only from that browser's successful semantic-removal receipt, checks its original asset hash, then creates a fresh physical review. |
| `applyDeletion` | `sessionId`, `reviewHash`, `confirmed: true` | Applies exactly one unblocked, revalidated server plan; cannot substitute a different plan kind or supply restoration/path data. |

No deletion request accepts a browser SVG path, filesystem path or shell command. Apply and physical review require the existing private owner cookie; private sessions expire after 30 minutes as before. Physical review is deliberately limited to a recent successfully removed semantic entry in that same owned session. There is no general orphan browser, post-expiry cleanup or automatic asset deletion.

The existing AST/symbol/path engine is reused in fail-closed deletion mode. In addition to its normal frontend/docs/root-text scope, deletion includes existing backend, gpt, root scripts and static SVG text consumers. Unrelated scopes and source files are read, never rewritten. File/byte/review limits and symlink rejection remain enforced. Asset analysis also recognizes basename/relative paths, decoded JS literals/percent-encoded paths, unresolved JSX resource URLs, dynamic mask/image properties and incomplete SVG-prefix/legacy CSS paths. The selected SVG's own bytes and the managed registry/inventory row are not mistaken for external consumers; other mappings and historical records are checked explicitly.

This analysis is conservative, not a proof over arbitrary programs. Dynamic or generic resource renderers may block a file even if a human knows they cannot load it. It does not execute code, query external databases, recover unknown runtime strings or prove absence of remote/generated references. Do not waive blockers by changing browser data. Unsupported encodings/runtime loaders or resources outside the bounded repository scope require manual assessment; resolving them safely is follow-up work, not permission to force deletion.

Plans hash the expanded dependency set, SVG files, registry, managed document and local replacement journal. New/changed/deleted dependencies invalidate a staged plan. On apply the server rebuilds the plan and verifies reviewHash, then rechecks under the existing `.icon-import.lock` before any write. Every successful cooperating write still advances the replacement journal revision when one exists. Default import/edit/replacement/rollback contracts are unchanged. Identical repeated apply is a no-op; stale or conflicting deletion is not automatically retried.

The shared publisher stages exact old file bytes before an explicitly requested physical unlink. Ordinary publication/receipt failures restore its own deleted file and metadata/revision writes; external recreation prevents unsafe overwrite during recovery. Successful physical deletion is **not user Undo** and has no built-in file recovery. OS/process crashes and non-cooperating filesystem writers retain the documented non-atomic limitations. Preserve normal source-control/backups; never expose this Development-only interface beyond trusted loopback access.

The gallery refreshes after each successful step without automatically opening or applying the next operation. Browser tests here use mocked HTTP; no actual existing icon, SVG or candidate was removed/modified during implementation or verification.

## Security and production isolation — reviewed in 6F-18C4F

This is a trusted **local development tool**, not an authenticated production administration service. It has no application user/role/permission grants. Owner cookies bind private review plans to a browser; they do not prove that a native client is trustworthy. Do not deploy, proxy, tunnel or expose the development server/CLI/private files to untrusted users.

| Boundary | Actual contract and verification |
| --- | --- |
| Page `/dev/icons` | Exact `NODE_ENV === "development"` branch; other modes call notFound before dynamically importing the gallery or reading its document. Unit-tested in production/test/empty modes. Real production HTTP/streaming behavior still needs a production artifact. |
| Endpoint `/dev/icons/import` | GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS all return 404 outside development **before importing the handler**. Only the development branch imports the server-only transport; its duplicate environment guard runs before body parsing/engine loading. Unsupported methods may be rejected by Next itself. |
| Node service | Factory now rejects non-development before filesystem root resolution. Every read/stage/apply method retains its own development guard. The general CLI is separate: an explicitly invoked trusted local CLI is not an HTTP endpoint and is not constrained by Origin/cookies. |
| Network / Origin | URL and browser Host must be approved loopback hosts with matching scheme/port; Origin must match the **exact browser Host**. NextRequest's internal normalization of `127.0.0.1` / `[::1]` to `localhost` is allowed only in the request URL, not as permission for cross-origin browser aliases. Forwarded Host must still match browser Host. Custom header, Fetch Metadata and local consistent forwarding checks apply to **all 12 import actions and folder actions**, before loading implementations. Browser cross-origin/remote-host requests are rejected; forwarding chains are not trusted. |
| Ownership / approval | Opaque server sessions, hashed owners, expiry, private apply locks, strict allowlisted payloads, required explicit approval and server review hashes protect applies. Rollback and physical deletion reviews require the same owned receipt. New staging may establish a new cookie but cannot take ownership of another session. HTTPS adds Secure to HttpOnly/SameSite=Strict cookies. |
| File / command boundary | The server determines roots and plan paths. Requests cannot choose commands, shell arguments, arbitrary roots or target paths. Filenames/bytes/metadata are bounded and validated; unsafe SVG is rejected. Physical deletion uses only an owned successful removal receipt. Manager modules have no shell execution, database client or external fetch integration. Source/AST checks are not a general static security proof. |
| Private storage | Default staging is repository-specific OS-temp storage, not public. Configured staging rejects the repository root, frontend/backend trees (including both public/wwwroot), candidates, docs and replacement journal before mkdir. Existing ancestors are checked for symlinks/junctions before recursive creation; private session/path checks remain. The journal lives at git-ignored repository-root `.kooch-dev-icons/replacements.json`, not in public assets. No read endpoint serves raw plans, owner hashes, journal or arbitrary files. |
| Shared publication | CLI and HTTP writers keep the same exclusive `.icon-import.lock`, per-session apply locks, regenerated reviews and under-lock stale checks. No forced lock breaking or automatic stale retry was introduced. Ordinary-error rollback remains distinct from process-crash recovery. |
| Production source boundary | No manager value imports were found in production layouts/shared components/other client entry points; shared renderer APIs/registry remain independent. Client references to Node modules are erased type-only imports. PublicSiteShell retains only its existing development-only standalone branch; there are no production navigation links or manager startup hooks/timers/API/DB calls. Existing global app providers/SEO requests are unrelated and unchanged. |

### Mandatory loopback launch

The installed Next CLI documents `next dev` without hostname as listening on all interfaces. During this review the existing Node listener was observed on **`::`, port 3000**. The `dev` npm command now defaults to `next dev --hostname 127.0.0.1`; `build` and production `start` are unchanged. This adds no manager startup work or dependency. Existing processes were **not** restarted/rebound, so the observed running listener does not inherit the new default.

For a future user-approved launch, from `frontend/`, use `npm run dev` (or `npm run dev -- --port <existing-port>` to retain a chosen port). Verify the resulting listener is loopback-only before using write actions. Do not override hostname to `0.0.0.0`/`::`, expose a reverse proxy/tunnel, or copy private storage into a served tree. Stopping/restarting the current server is a separate operator action, not performed in this review.

**Important residual boundary:** the standard Next Request object used here does not attest the socket peer. A malicious native client can forge Host/Origin/forwarding headers if the server is reachable. These request checks are browser-origin/CSRF defenses, not IP authentication. Loopback-only binding and trusted local-machine access are required deployment prerequisites, not properties that HTTP header tests prove. A privileged local process can edit files directly; OS ACLs and host security remain operator responsibilities. The optional staging path is internal server configuration, never a request option; another externally served custom directory cannot be discovered automatically by this tool.

### What was not established without a production build/browser

Source boundaries, delayed imports, conditional guards and absence of manager-specific production startup work were inspected/tested. A full production build was deliberately not run. Therefore **production client-chunk exclusion, emitted server artifacts, dead-code elimination, bundle sizes and zero measured runtime overhead are not certified**. The inert 404 route/page still exist as framework routes. An approved build/artifact review should check client-reference/build manifests/chunks, production HTTP 404 responses (including HEAD), absence of private static URLs and absence of manager-related network requests on normal screens. Real browser cookie/origin behavior and proxy/firewall/network reachability also require integration verification. No screen-reader/mobile/browser verification is implied by simulated Request/DOM tests.

## Manual recovery after an interrupted icon operation

There is **no automatic crash-recovery transaction or recovery endpoint**. This procedure is for an authorized local operator; it was reviewed from the existing publisher, private plans/receipts and journal, not executed on live project files.

1. **Pause icon writes, not unrelated services.** Stop using the manager and CLI while investigating. Do not retry apply, remove locks, change review hashes or approve a new plan to hide a partial operation. A `.icon-import.lock`/private `apply.lock` may still belong to a live writer: confirm it has finished before touching any lock. An empty lock has no authoritative PID/lease, and age alone is not proof of abandonment.
2. **Preserve evidence privately.** Back up current affected files, registry, managed document, journal, root `.icon-import-*` staging directory and the relevant OS-temp session (`session.json`, `plan.json`, receipt/locks) outside public folders. Keep hashes, git diff and unrelated user changes. Private staging can contain upload bytes/source snippets; do not publish or paste it into public logs.
3. **Inspect read-only first.** Review `git status`, targeted diffs and `npm run icons:validate`. Compare the server plan's baseline/approved entries, applied receipt (if present), existing assets and journal records. A receipt with matching resulting hashes supports completion; a missing receipt does **not** prove no files were changed. Do not manufacture a receipt or edit baseline/revision hashes to pass stale checks.
4. **Recover only from authoritative evidence.** Old replacement assets normally remain and recorded before/after mappings help identify a fully completed operation. The normal confirmed rollback is for eligible completed replacements, not a way around partial publication. For partially written registry/docs, restore exact affected content from a known pre-operation backup or individually reviewed version-control diff while preserving unrelated edits; never use a broad reset/revert. Plans/baselines are not universal full-content backups: ordinary metadata `before` buffers exist only in process memory, and numeric staged files have no durable recovery manifest. Do not guess their destinations.
5. **Treat deletion/crash gaps explicitly.** For physical deletion the publisher stages old SVG bytes until ordinary cleanup, but an OS/process failure may lose that evidence. Successful physical deletion has no manager Undo. If neither trusted staging nor version control/backup contains the bytes, recovery is unavailable; do not invent an SVG or historical journal state. Retain newly added assets until their use is understood rather than automatically deleting them.
6. **Validate before resuming.** Registry, managed document, assets and local journal must agree; preserve any unsupported/corrupt journal for diagnosis rather than deleting it to bypass rollback protection. Once no writer is live and recovery is explicitly authorized, clear only the exact abandoned lock/staging artifacts that were inspected; never another process's lock or an entire temp/repository tree. Generate fresh reviews. Expired/lost-cookie plans are not reassigned to a new owner; retain evidence and follow manual review instead.

This task did not perform recovery, remove locks/staging, change live files/permissions, or restart a service. Interrupted multi-file publication, external-editor races and cookie/journal-loss recovery remain manual limitations.

## Renderer APIs

`KoochSvgIconProps` extends `HTMLAttributes<HTMLSpanElement>` without `children`. `KoochIconProps` reuses it without `src`, adding required `name`. Both accept native span attributes, events, `className`, `style`, `title`, ARIA attributes and `dir`. Neither exposes a forwarded-ref API or an SVG-element API.

| Prop | Type | Default / actual behavior |
| --- | --- | --- |
| `name` | `KoochIconName` | Required on KoochIcon; only registered keys are supported. |
| `animation` | `"none" \| "draw"` | KoochIcon only; default `none`. Draw is supported for the 20 navLight assets, otherwise static fallback. |
| `animationDuration` | `number` | KoochIcon only; milliseconds, default 640. Invalid/nonpositive values fall back to 640. |
| `src` | `string` | Required on KoochSvgIcon; asset URL used in both `mask` and `WebkitMask`. Not accepted by the semantic facade. |
| `size` | `KoochSvgIconSize` | KoochIcon: `lg`; KoochSvgIcon: `sm`. See sizes below. |
| `mirrorInRtl` | `boolean` | Renderer: false. Facade: explicit prop, then registry metadata, then false. An explicit false disables a registry default. |
| `className` | `string` | Empty by default. Existing sizing/color classes are preserved. |
| `style` | `CSSProperties` | Merged after default mask and size-variable styles; explicit consumer dimensions, colors and other styles remain authoritative. Do not accidentally replace mask properties. |
| `aria-label`, `aria-labelledby` | Native strings | A nonempty label or label reference exposes an image role unless explicitly hidden/overridden. Labelledby must reference a real element supplied by the caller. |
| `aria-hidden`, `role` | Native HTML/ARIA types | Explicit values are honored. Without a name, the default is decorative `aria-hidden=true`; with a name, default role is `img` and aria-hidden is omitted. |
| `title` | `string` | Native tooltip only. It does not by itself make the icon accessible or change the decorative default. |
| Other span attributes | Native HTML attributes | Forwarded unchanged, including IDs, descriptions and data attributes. No built-in keyboard interaction, loading state, validation or image-error fallback. |

### Size contract

| Size | CSS dimension on each axis | Pixels at a 16px root |
| --- | --- | --- |
| `xs` | 0.75rem | 12 |
| `sm` | 1rem | 16 |
| `md` | 1.25rem | 20 |
| `lg` | 1.5rem | 24 |
| `xl` | 2rem | 32 |

The named size sets `--kooch-icon-size`; `:where(.icon)` uses it for width and height with zero selector specificity. There are no competing default `h-*`/`w-*` classes. Legacy `h-*`, `w-*`, `size-*`, important, arbitrary and responsive utilities can override the default per axis. Inline width/height override ordinary size utilities. Do not supply multiple contradictory consumer utilities. Use inline pixel dimensions when an exact non-rem size is required.

KoochIcon still defaults to 24px at the standard root size and KoochSvgIcon to 16px. A parent's smaller icon slot does not constrain an explicitly larger child; set the child's size deliberately rather than relying on clipping.

### Color, themes and assets

Static icons render `inline-block shrink-0 bg-current` with centered, contained, nonrepeating CSS/WebKit masks. Opt-in draw icons keep this static mask inside a sizing/accessibility wrapper and add the reviewed SVG reveal layer described above. CSS `color` determines `currentColor`; use existing semantic classes such as `text-primary`, `text-muted-foreground` or `text-destructive`. Existing inline `backgroundColor` overrides remain supported for static icons. There is no separate `color`, `stroke`, multicolor or theme prop.

The SVG's alpha controls the mask, so existing opacity/duotone geometry is retained, but its original RGB colors are not rendered. This is intentionally a monochrome renderer, unsuitable for preserving multicolor logos. Browser loading of the URL is implicit in CSS; there is no JavaScript fetch, inline SVG insertion, sanitization, URL allowlist, fallback asset or automatic recoloring of external markup. Supply reviewed static URLs or authorized server-provided entity URLs, not arbitrary untrusted strings.

### Accessibility and RTL

- Decorative icons inside already-named buttons should not repeat the control name. For icon-only actions, label the **button**; naming only its decorative child is not a substitute.
- Standalone meaningful icons can use `aria-label` or `aria-labelledby`; explicit role/hidden overrides remain the caller's responsibility. A false aria-hidden without a name does not create an accessible name.
- Icons are non-focusable by default. Do not turn the span into a custom button to add behavior.
- Mirroring uses `.mirrorInRtl:dir(rtl)` and independent CSS `scale: -1 1`, respecting inherited direction and nested LTR regions without replacing consumer transforms. No animation or automatic logical icon placement is added. Modern browser support for `:dir()` and independent scale is required; there is no polyfill.
- All legacy registry names keep false defaults. New `undo`, `redo`, `previous`, `next` have true defaults. Literal `arrowLeft`/`arrowRight`, physical `rotateLeft`/`rotateRight`, external-link geometry and all other entries default to false. Registry direction does not reorder controls.

```tsx
// Decorative icon: the control owns its name and interaction.
<KoochButton aria-label="ویرایش" size="icon">
  <KoochIcon name="edit" size="sm" />
</KoochButton>

// Meaningful standalone status and an existing entity SVG URL.
<KoochIcon name="warning" size="md" className="text-destructive" aria-label="نیازمند بررسی" />
<KoochSvgIcon src={amenity.icon} size="lg" className="text-primary" />

// Logical previous mirrors in RTL; literal physical left does not.
<KoochIcon name="previous" size="sm" />
<KoochIcon name="arrowLeft" size="sm" />
```

### Calendar Undo consumer exception — implemented

`frontend/components/owner/CalendarRecentChanges.tsx`, shared by inventory and pricing, uses:

```tsx
<KoochIcon name="undo" size="sm" mirrorInRtl={false} style={{ width: 16, height: 16 }} />
```

This consumer deliberately retains the original left-facing `arrow-u-turn-up-left.svg` in RTL, overriding the registry's logical-direction default. Its existing hold button sets `style={{ gap: 6 }}`; shared button content inherits that gap and centers icon/text vertically. Existing button dimensions/classes, labels (`بازگردانی` in structured presentation, `بازگشت آخرین تغییر` in compact presentation), 3000ms hold, colors, progress and loading behavior are otherwise unchanged. The earlier oversized icon came from the 24px semantic default inside a 16px hold-icon slot, not competing default size classes. Do not propagate this consumer-specific exception to other icons or the registry.

## Registered inventory — implemented

This managed table is generated from `koochIconRegistry`; do not edit its paths, categories or RTL metadata by hand. Intended-usage prose is preserved when the tool updates it. Static asset registration does not implement a product action or authorize replacing approved screen icons.

<!-- icons:inventory:start -->
| Name | File under /svgs/ | Category | Mirror in RTL | Intended usage | License review |
| --- | --- | --- | --- | --- | --- |
| `calendar` | calendar-2.svg | controls | false | Open calendar. |  |
| `edit` | edit.svg | actions | false | Edit action. |  |
| `reset` | repeat-3.svg | actions | false | Restore initial/default value; not Undo or Refresh. |  |
| `delete` | trash-alt.svg | actions | false | Delete action. |  |
| `listl` | list-l.svg | controls | false | Existing list-view control. |  |
| `editl` | edit-l.svg | actions | false | Existing light edit variant; preserve incumbent usage. |  |
| `deletel` | trash-alt-l.svg | actions | false | Existing light delete variant. |  |
| `capacity` | bed-bunk.svg | status | false | Capacity/accommodation information. |  |
| `price` | tags.svg | status | false | Pricing information. |  |
| `audit` | list.svg | navigation | false | Existing audit/activity destination. |  |
| `suspend` | ban.svg | actions | false | Suspend/block action. |  |
| `view` | eye.svg | actions | false | View/show action. |  |
| `plus` | plus-circle.svg | controls | false | Add/increment. |  |
| `minus` | minus-circle.svg | controls | false | Remove/decrement. |  |
| `notification` | bell-l.svg | navigation | false | Notifications. |  |
| `logout` | left-from-bracket-l.svg | navigation | false | Existing logout geometry; no automatic mirroring. |  |
| `account` | user-circle-l.svg | navigation | false | Account/profile. |  |
| `menu` | sidebar-flip-l.svg | navigation | false | Existing menu/sidebar control. |  |
| `close` | x-l.svg | controls | false | Dismiss control. |  |
| `home` | house-l.svg | navigation | false | Home destination. |  |
| `messages` | message-l.svg | navigation | false | Messages. |  |
| `dark` | moon-cloud-l.svg | controls | false | Existing dark-theme control. |  |
| `light` | sun-alt-l.svg | controls | false | Existing light-theme control. |  |
| `search` | search-l.svg | controls | false | Search control. |  |
| `warning` | alert.svg | status | false | Warning. |  |
| `info` | info.svg | status | false | Information. |  |
| `success` | success.svg | status | false | Existing success indicator. |  |
| `error` | error.svg | status | false | Error indicator. |  |
| `undo` | arrow-u-turn-up-left.svg | actions | true | Reverse a committed operation; RTL default true, with the CalendarRecentChanges exception above. |  |
| `redo` | arrow-u-turn-up-right.svg | actions | true | Reapply a reverted operation only where supported; no Redo feature is added. RTL default true. |  |
| `rotateLeft` | arrow-rotate-left.svg | actions | false | Physical counterclockwise rotation, not Undo. |  |
| `rotateRight` | arrow-rotate-forward.svg | actions | false | Physical clockwise rotation, not Redo/Refresh. |  |
| `previous` | arrow-square-left.svg | navigation | true | Logical previous item/page; RTL default true. |  |
| `next` | arrow-square-right.svg | navigation | true | Logical next item/page; RTL default true. |  |
| `arrowLeft` | long-arrow-left.svg | navigation | false | Literal left direction. |  |
| `arrowRight` | long-arrow-right.svg | navigation | false | Literal right direction. |  |
| `quickAction` | bolt.svg | actions | false | Quick action, not success. |  |
| `selectChecked` | check-square.svg | controls | false | Checked selection indicator; does not replace checkbox semantics. |  |
| `check` | check.svg | status | false | Checked/accepted indicator. |  |
| `complete` | circle-check.svg | status | false | Completed-state indicator; does not replace existing success usage. |  |
| `collapse` | compress.svg | controls | false | Collapse/exit expanded view. |  |
| `expand` | expand-alt.svg | controls | false | Expand/full-size view. |  |
| `copy` | copy.svg | actions | false | Copy content. |  |
| `download` | download.svg | files | false | Download/export file. |  |
| `erase` | eraser.svg | actions | false | Erase content, distinct from Delete/Reset. |  |
| `externalLink` | external-link.svg | navigation | false | External destination; fixed geometry. |  |
| `hide` | eye-slash.svg | actions | false | Hide visibility; pairs with view. |  |
| `clearFilters` | filter-slash.svg | controls | false | Clear filter controls. |  |
| `history` | history.svg | navigation | false | Read history independently of Undo eligibility; existing approved two-path/duotone asset. |  |
| `link` | link.svg | actions | false | Link/copy-link action. |  |
| `lock` | lock-keyhole.svg | actions | false | Lock action. |  |
| `unlock` | lock-open-alt.svg | actions | false | Unlock action. |  |
| `print` | print.svg | files | false | Print document. |  |
| `refresh` | refresh.svg | actions | false | Reload authoritative data, not Undo/Reset. |  |
| `save` | save.svg | files | false | Save/persist content. |  |
| `sort` | sort-up-down.svg | controls | false | Sorting control. |  |
| `upload` | upload.svg | files | false | Upload file. |  |
| `navLightAdministrators` | navigation/light/user-gear.svg | navigation | false | Light navigation: کاربران مدیریتی سامانه (config.js: administrators); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightAmenities` | navigation/light/concierge-bell.svg | navigation | false | Light navigation: مدیریت امکانات (config.js: amenities); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightDashboard` | navigation/light/gauge-high.svg | navigation | false | Light navigation: داشبورد (config.js: dashboard); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightGuests` | navigation/light/user-group-simple.svg | navigation | false | Light navigation: مدیریت مهمان‌ها (config.js: guests); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightProperties` | navigation/light/hotel.svg | navigation | false | Light navigation: مدیریت اقامتگاه‌ها (config.js: properties); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightPropertyMembers` | navigation/light/building-user.svg | navigation | false | Light navigation: اعضای اقامتگاه‌ها (config.js: property-members); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightReviews` | navigation/light/comments-alt.svg | navigation | false | Light navigation: مدیریت نظرات (config.js: reviews); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightSiteSettings` | navigation/light/gear-complex-code.svg | navigation | false | Light navigation: تنظیمات سایت (config.js: site-settings); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightActivity` | navigation/light/history.svg | navigation | false | Light navigation: تاریخچه فعالیت‌ها (config.js: activity); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightBookingSettings` | navigation/light/folder-gear.svg | navigation | false | Light navigation: تنظیمات رزرو (config.js: booking-settings); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightPromotions` | navigation/light/gift-card.svg | navigation | false | Light navigation: پروموشن‌ها (config.js: promotions); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightReports` | navigation/light/pie-chart.svg | navigation | false | Light navigation: گزارش‌ها (config.js: reports); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightReservations` | navigation/light/calendar-circle-user.svg | navigation | false | Light navigation: مدیریت رزروها (config.js: reservations); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightSettlements` | navigation/light/receipt.svg | navigation | false | Light navigation: تسویه‌ها (config.js: settlements); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightTasks` | navigation/light/tasks.svg | navigation | false | Light navigation: کارهای من (config.js: tasks); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightWithdrawals` | navigation/light/money-bill-transfer.svg | navigation | false | Light navigation: درخواست‌های برداشت (config.js: withdrawals); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightGifts` | navigation/light/gifts.svg | navigation | false | Light navigation: gifts alternative from config.js KOOCH_PREVIEW_ICONS.light; no menu destination assigned. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightHouseBuilding` | navigation/light/house-building.svg | navigation | false | Light navigation: property/building alternative from config.js KOOCH_PREVIEW_ICONS.light; no menu destination assigned. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightSettings` | navigation/light/screwdriver-wrench.svg | navigation | false | Light navigation: تنظیمات (config.js: settings); independent alternative, not activated in production. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
| `navLightUserBeardBolt` | navigation/light/user-beard-bolt.svg | navigation | false | Light navigation: user alternative from config.js KOOCH_PREVIEW_ICONS.light; no menu destination assigned. | Reviewed supplied SVG and README: no embedded SVG license or redistribution evidence; licensing UNVERIFIED, not cleared for publication/distribution; font license does not apply. |
<!-- icons:inventory:end -->

Undo, Redo, Refresh, Reset and History intentionally use five distinct assets and meanings. Rotation, clearing and deletion are also separate meanings, not substitutes for those operations.

## KoochSvgUploader API and lifecycle — implemented

The uploader stages entity icons; saving the caller's entity form remains a separate operation. It does not create static files in `frontend/public/svgs/`, register semantic names or create user accounts. It uses existing KoochButton, `apiRequest` and Sonner.

| Prop | Type | Required/default and purpose |
| --- | --- | --- |
| `stagePath` | `string` | Required, existing API-relative staging route. |
| `onStaged` | `(uploadToken: string) => void` | Required; caller stores the token for entity save. |
| `onRemove` | `() => void` | Required; records removal intent in the parent, not immediate server deletion by the uploader. |
| `onRestore` | `() => void` | Optional; undo pending removal when a persisted value exists. |
| `onUploadingChange` | `(uploading: boolean) => void` | Optional; coordinate parent form submission/loading. |
| `disabled` | `boolean` | False; disables file/action controls. |
| `helperText` | `string` | Optional helper/status text. |
| `persistedValue` | `string \| null` | Optional existing preview URL. |
| `pendingUploadToken` | `string \| null` | Optional controlled staged-token state. Clearing it clears the local preview. |
| `removePending` | `boolean` | False; hides the preview and offers restore when supported. |

1. The file input accepts `.svg,image/svg+xml`. Client validation requires a `.svg` filename, MIME empty or exactly `image/svg+xml`, nonempty content and at most **256×1024 bytes**. These checks are UX guards, not the security boundary.
2. The uploader posts multipart `file` to `stagePath`. The response contains `uploadToken`, `assetNamespace`, `expiresAtUtc`; only the token is passed to onStaged. It does not automatically renew expired tokens.
3. Only after successful staging, the UI creates a blob URL from the **original selected file** for the `<img>` preview, not from returned sanitized bytes. Final persisted bytes are the server-sanitized version. Preview object URLs are revoked on replacement, clearing/removal and unmount.
4. Request IDs and a mounted guard ignore superseded or unmounted responses. Removal invalidates the response guard; this is not an HTTP cancellation guarantee. Prior state is not silently persisted on staging failure.
5. The parent owns pending replacement/removal, final entity payload and refresh. Status/errors use a polite live region, generated IDs and a labeled file input; action buttons have visible names. This is not the semantic mask-renderer accessibility API.

Current consumers/routes: the table lists caller `stagePath` values. `apiRequest` sends browser requests to `/api/backend${path}` with the existing authentication headers; corresponding backend controllers are mounted under `/api/amenity-categories`, `/api/amenities` and `/api/bed-types`. The uploader does not construct its own proxy or service.

| Consumer | stagePath | Authorization at staging |
| --- | --- | --- |
| `frontend/components/amenities/AmenityManagement.tsx` category form | `/amenity-categories/svg/stage` | AdminAuthorize plus existing ManageAmenities check. |
| Same component, amenity form | `/amenities/svg/stage` | AdminAuthorize plus existing ManageAmenities check. |
| `frontend/components/admin/BedTypeManagement.tsx` | `/bed-types/svg/stage` | Existing AdminAuthorize endpoint. Do not infer the amenity permission check applies here. |

```tsx
// Parent preserves the existing token/remove fields in its entity-save contract.
<KoochSvgUploader
  stagePath="/amenities/svg/stage"
  persistedValue={existingIconUrl}
  pendingUploadToken={pendingToken}
  removePending={removeIcon}
  onStaged={setPendingToken}
  onRemove={markIconForRemoval}
  onRestore={restoreExistingIcon}
  onUploadingChange={setUploading}
/>
```

### Server security and storage boundaries

- `SvgSanitizer` bounds input to 256KiB, XML depth to 32 and element count to 2048. DTDs are prohibited and XmlResolver is null; document-level processing instructions are rejected.
- Only SVG-namespace `svg`, `g`, `path` elements are allowed. The root must declare the default SVG namespace and a valid finite viewBox; paths require `d`. Dimensions, viewBox coordinates, paint, opacity and path-character values have explicit checks. This is a conservative structural validator, not a proof of arbitrary path geometry correctness.
- Unsafe/unsupported structures are rejected, not silently trusted: scripts, styles, foreignObject, embedded media, animation, external namespaces, event handlers, href/resource references, CSS URLs/imports and non-allowlisted attributes. For example, class/id/transform, gradients, use, circle and rect are not part of this upload allowlist. An approved static export can therefore still require a separately approved compatible upload source; do not broaden the sanitizer implicitly.
- Accepted paints include supported hex/rgb/rgba, none, currentColor and transparent; opacity is bounded. Geometry and valid attributes are reconstructed, not rendered through dangerouslySetInnerHTML. Inert comments **inside the SVG tree** are preserved, including source-license comments. Document-level comments are not included in the returned root serialization; do not treat sanitization as license archival.
- `FileSystemMediaStorage.StageSanitizedSvgAsync` stores sanitized bytes in private `.staging` paths, with a generated GUID token and configurable lifetime (MediaStorageOptions default **24 hours**). The configured storage root must be outside the application web root. Finalization checks token format, expected namespace, existence/consumption and expiry, then moves to an immutable generated filename under the entity. The storage token contract is namespace-bound; storage methods do not accept an actor ID, so do not document actor binding as a storage guarantee. Existing controller authorization remains mandatory.
- Public SVG paths use configurable PublicBasePath (default `/uploads`) and namespace/entity/GUID paths: `amenity-categories`, `amenities`, `bed-types`. Keep these separate from `/svgs/`. The provider validates owned paths and uses create-new/no-overwrite storage patterns. Entity controllers contain their existing transaction/compensating cleanup logic; the frontend uploader does not own it.
- `MediaStorageApplicationBuilderExtensions` serves known SVGs as `image/svg+xml` and GUID-named owned assets with immutable caching. Staging is not one of the public namespace mounts. Files are publicly retrievable assets after publication, not confidential documents; do not put guest identity or other private data in icons. SiteSettings shares MediaStorage but is not this SVG uploader's import workflow.

## Licensing, imported candidates and special renderers

### Candidate import outcome — implemented in 6F-18B

29 source candidates were inspected: all monochrome `#212121`, valid XML/SVG and viewBox; 27 use 640×640 and download/upload use 48×48. 28 non-conflicting files were added to the canonical directory. No exact or normalized structural duplicate was found among candidates or against the original 94 SVG files. Structural/path-token comparison is conservative, not a formal proof for arbitrarily rewritten equivalent paths.

The different candidate `history.svg` was **not imported or renamed** because an approved file already exists at that filename. The registry uses the original two-path/duotone file. Source candidates and existing SVGs were preserved; imported path/comment text was preserved with possible line-ending/final-newline normalization. No existing screens were migrated by the import itself.

**License verification remains unresolved.** None of the 29 candidates includes source/license/attribution metadata. The `nc-icon-wrapper` class and monochrome geometry do not identify a license or prove redistribution rights. Obtain the actual source/download, license terms, redistribution rights and notices before approving production distribution. Do not invent attribution, assume an existing vendor license applies or remove supplied license comments. Security validation and registration are not legal approval; the uploader does not validate licensing either.

### Deliberately separate renderers / compatibility

| Area | Actual behavior and boundary |
| --- | --- |
| `frontend/components/weather/WeatherIcon.tsx` and `.module.css` | Specialized inline SVG driven by weather code; currentColor strokes, semantic weather tones and optional finite animations with reduced-motion handling. Not registry/mask based; do not migrate through a generic import task. |
| Logos / site branding | Keep existing image/branding sources and approved geometry; a monochrome mask cannot preserve multicolor branding. Not an icon-registry replacement target. |
| Uploaded amenity/category/bed-type icons | Entity-owned URL data and strict staging flow, not static registry additions. Existing non-SVG fallback values remain consumer responsibilities. |
| Approved navigation/account/menu assets | Existing paths, dimensions and usage remain supported, including unregistered assets and the account subdirectory. Registration does not authorize replacing them. |
| Legacy local inline SVG/helpers | Some feature components still render local SVG or symbols. They are not globally migrated, deprecated or deleted by 18A/B. Adopt shared icons only through a separately scoped task. |

## Static icon management workflow — IMPLEMENTED in 6F-18C3

Run from `frontend/` with the existing development dependencies installed. No package installation, application server or browser is needed. Paths are anchored to the script's repository, not a configurable remote source. Source is root `icon-candidates/`; destination is `frontend/public/svgs/`.

```powershell
cd E:\React\kooch\frontend
npm run icons:check
npm run icons:list
npm run icons:validate

# Creates a NEW plan only; does not import or approve anything.
npm run icons:import -- --plan ../icon-import-plan.json

# Edit/review the JSON plan, then explicitly apply it.
npm run icons:import -- --plan ../icon-import-plan.json --apply
```

| Command | Behavior |
| --- | --- |
| `icons:check` | Read-only JSON report for candidates: SVG validation, hashes, reusable exact/equivalent assets, candidate duplicates, filename/semantic conflicts and missing-license warnings. Exit 1 for invalid/conflicting candidates; missing license is reported rather than silently treated as a verified license. No plan is written. |
| `icons:import -- --plan <path>` | Creates a reviewable JSON plan with exclusive creation; refuses to overwrite a previous plan. All approvals default false. An existing plan must not be used as the output for regeneration. |
| `icons:import -- --plan <path> --apply` | Imports only explicitly approved entries after full-batch validation and stale checks; reuses existing equivalent assets without changing them. Updates the central registry through TypeScript AST transformation and the managed documentation table. |
| `icons:list` | Read-only JSON of the central registry including src, category and optional RTL metadata. Does not load React components or introduce a second registry. |
| `icons:validate` | Read-only registry parsing/uniqueness/metadata checks, existence and validation of every registered asset, and exact consistency of the managed table. Unregistered legacy assets are not rewritten or globally migrated. |

### Plan review and explicit approval

A plan contains version, source/target/registry/documentation SHA-256 baseline, proposed entries and `approved: false`. Proposed names use existing registry metadata when reusing an already registered asset, otherwise filename-derived camelCase; new categories default to `actions` and RTL to false. These are suggestions, not product decisions. Review each meaning and direction before approval.

Only edit the top-level `approved` and entry fields `approved`, `name`, `category`, `mirrorInRtl`, `usage`, `licenseReview`. Keep source, hashes, target, baseline and any applied receipt intact. Set the top-level approval and each selected entry's approval to true. Unapproved entries, including a conflicting candidate, remain excluded from the operation. For example, inside a generated plan:

```json
{
  "approved": true,
  "name": "reviewedAction",
  "category": "actions",
  "mirrorInRtl": false,
  "usage": "Approved action meaning",
  "licenseReview": "Record actual reviewed source, redistribution terms and required notices here"
}
```

The snippet is an entry-field example, not a complete plan. Each selected entry requires nonempty intended usage and license-review evidence/acknowledgment, even when embedded license text is detected. This records explicit reviewer responsibility; the tool does not verify legal rights. Never use a fabricated license note to approve the unresolved existing candidates.

- Allowed categories are `actions`, `controls`, `navigation`, `status`, `files`. Semantic keys are lower-camelCase ASCII identifiers and case-insensitively unique; filenames must be lowercase kebab-case `.svg`. Source/target/plan symlinks are rejected. Keep plan files outside candidate/public-asset directories and away from registry/documentation paths.
- Do not approve different same-name alternatives; rename neither existing files nor candidates through the tool. A different same-filename candidate is blocked, even if it matches another asset elsewhere. A separate approved source change/task is needed to resolve it. The existing history alternative remains a conflict.
- Proven duplicate content/recognized equivalent geometry reuses the existing asset path. Comments and original files are untouched; copied new assets are byte-for-byte copies, including license comments. Equivalent candidates in the same approved new batch must be reduced to one. New aliases may reference an existing asset only with explicit semantic approval.
- Existing same-name registry metadata cannot be silently changed by an import. Case collisions, duplicate approvals, invalid entries, unexpected target paths and changes to a selected candidate's identity reject the whole batch. Missing/duplicate managed-document markers or inconsistent documentation also block import.
- SHA-256 baselines cover all source/target files plus registry/documentation. Added, deleted or modified files invalidate a plan. Regenerate a fresh plan at a new path and review it again; do not edit baseline hashes to bypass the stale check.
- After success, the plan receives an applied receipt with approval digest and resulting snapshot. Applying the unchanged plan again is a no-op; changed approvals or repository contents require a new plan. No assets are re-imported on a repeated apply.

### Validation and publication guarantees

The static checker is intentionally conservative and separate from the upload sanitizer. It accepts path-based `svg`/`g`/`path` with inert title/desc text and XML comments, valid namespace/viewBox, compatible optional positive dimensions, supported opaque paint/opacity/stroke rules and finite path coordinates. Scripts, DTD/entities, processing instructions, styles/events/resource references, unsupported elements/attributes and invisible masks are rejected. Other geometric elements or elaborate SVG features require a separately reviewed extension, not an automatic conversion that alters geometry. Existing installed jsdom parses XML without enabling scripts or resource loading.

Exact matching uses byte hashes. Geometry matching normalizes numeric tokens, relative coordinates, implicit lineto and H/V segments, ignores class/id/comments and solid RGB differences for mask purposes, and retains viewBox, ordering, paint/opacity, transforms and path commands. It does **not** solve arbitrary equivalence across rewritten curves, transforms, reordered subpaths or floating-point arithmetic. Potential missed equivalence requires human review; no rasterizer or geometry library is installed.

All selected entries and generated metadata are validated **before publication**. An exclusive `.icon-import.lock` serializes importer instances; files are staged in a bounded `.icon-import-*` temporary directory, followed by another snapshot check. New assets use exclusive no-overwrite copies. Registry changes use the installed TypeScript AST/parser/printer, preserving the existing central object and component API rather than a regex replacement or a generated parallel registry. The managed inventory updates from that registry and preserves existing intended-usage prose. The printer may reformat the registry file on a real import; review its diff.

Validation failure writes no public assets, registry changes or documentation changes. Ordinary publication errors roll back the tool's own unchanged new files/metadata. Import/edit/replacement never delete or overwrite pre-existing SVGs; only the separately reviewed 6F-18C4E physical-deletion operation can remove one. Staging and lock files are cleaned up on ordinary completion. A process/OS crash is not a multi-file filesystem transaction: follow the manual recovery procedure above, and never delete another active importer's lock. Non-cooperating external editors can still race filesystem publication; a detected mismatch aborts or requires manual recovery rather than overwriting externally changed rollback data. Do not concurrently edit these files while applying a plan.

Current repository check: the old history alternative is expected to make `icons:check` exit 1; the 28 previously imported candidates resolve as reusable assets, not new imports. No current candidate is automatically licensed, approved or imported by these commands.

## Remaining proposed workflow work — PLANNED, NOT IMPLEMENTED

- Automated source/license provenance verification and attribution enforcement beyond explicit review notes.
- Arbitrary geometric equivalence, visual comparison/diff and a crash-recovery journal spanning all files. Validated size previews are implemented; automated visual-diff approval is not.
- CI integration or consumer migrations. Registration still does not replace existing approved navigation, logos, weather, amenity or screen icons automatically.

## Verification, limitations and changelog

Earlier renderer/upload coverage (not rerun for 6F-18C3):

- `frontend/tests/shared-icons.test.tsx`: defaults/explicit/legacy sizing, mask/color overrides, preserved semantic paths, accessibility and RTL rule contracts.
- `frontend/tests/icon-registry-assets.test.tsx`: registry/categories, SVG validity/dimensions/monochrome safety, source text/geometry preservation, structural duplicates and direction defaults/overrides.
- `frontend/tests/calendar-recent-changes.test.tsx`: both calendar scopes, 16px nonmirrored Undo, 6px gap/centering contracts and existing hold/history behavior.
- `frontend/tests/shared-uploader.test.tsx`: existing shared uploader behavior; `backend/Kooch.Api.Tests/SvgSanitizerTests.cs` and `MediaStorageTests.cs`: existing sanitizer/storage coverage. Their results are not newly claimed here.

Previously completed checks: 18A recorded 32 focused passing tests; 18B recorded 52 distinct passing registry/shared-renderer tests; the Calendar Undo refinement recorded 16 passing affected tests. Corresponding TypeScript/diff checks passed in those tasks. These are historical results from the completed changes, not runs for 18C2.

6F-18C2 verification: documentation/source cross-check and `git diff --check` completed, including a whitespace check of this new document. No tests, TypeScript compilation, build, application/browser verification or security-test execution was performed for this documentation-only task.

Current limitations: no runtime src/name recovery, no mask-loading fallback, no renderer sanitization, no automated legal/provenance verification, no arbitrary geometry proof or crash-atomic multi-file commit, and no global migration of local icons. Simulated DOM and CSS source tests do not establish real-browser dimensions, theme contrast, direction appearance, network/CORS behavior or screen-reader output. Browser/screen-reader verification remains separate and is not claimed by this document.

| Change | Status |
| --- | --- |
| 6F-18A | Shared renderer delegation, explicit named size contract, accessible naming and optional direction mirroring implemented; legacy defaults retained. |
| 6F-18B | 28 candidate imports; 29 semantic additions including existing history reuse; registry categories/default direction metadata; license evidence pending. |
| 6F-18C1 and targeted Undo correction | CalendarRecentChanges adopts undo; consumer explicitly retains left-facing direction, 16px geometry and 6px icon-label gap. |
| 6F-18C2 | Canonical documentation consolidated here; UI_GUIDELINES points here and requires maintenance. Documentation only; no tests/builds executed. |
| 6F-18C3 | Node check/import/list/validate commands, editable approval plans, stale/idempotency guards, TypeScript AST registry updates and managed inventory implemented. Fixture verification is recorded below. |
| 6F-18C4A | Development-only `/dev/icons` gallery, live registry rendering, managed-document purposes, search/category filters, sizes/colors/theme/direction previews and copyable examples. No registry, asset or renderer changes. |
| 6F-18C4B | Local-development staged SVG upload, validated previews, editable new-icon metadata/license review and explicit confirmation through the existing import engine. Existing mappings/assets and CLI remain unchanged. |
| 6F-18C4C | Existing-icon metadata/license editing, before/after + RTL/dependency review and conservative AST semantic renaming through owned server plans and the shared import publication lock. No real icon changes in implementation/tests. |
| 6F-18C4D | Validated immutable-asset replacement, exact selected mapping updates, side-by-side dependency/license review, persisted owned rollback plans and shared-writer revision conflict detection. No actual icon replacement during implementation/tests. |
| 6F-18C4E | Fail-closed semantic removal with SVG retention, separately reviewed/confirmed physical deletion, shared-asset/history protection and shared locked publication. Fixture-only destructive tests; no actual icon deletion. |
| 6F-18C4F | Security/isolation review; delayed endpoint handler load, factory environment guard, private staging ancestor/location checks, loopback-only dev default, source-boundary/access regressions and explicit manual crash recovery. Production build/browser proof remains pending. |

6F-18C3 verification:

```powershell
node --test --test-concurrency=1 scripts/icons.test.mjs
npm run typecheck -- --incremental false
```

29 focused Node fixture tests passed, zero failed/skipped. Fixtures cover unsafe/malformed SVG, license reporting/comment preservation, recognized geometry and exact duplicates, filename/semantic conflicts, explicit approval, batch failure without partial publication, stale source/target/metadata, idempotency, lock isolation, pre-publication races, rollback after metadata writes, CLI flow and documentation consistency. Tests use OS temporary roots only, not the existing 29 candidates. TypeScript passed; diff whitespace checks completed.

Read-only real-repository commands: `icons:list` reported 57 entries; `icons:validate` passed for all 57 and the managed table; `icons:check` reported 28 reusable candidates, one history filename conflict and 29 missing-license warnings (expected exit 1 for that conflict). No import or review-plan creation was executed against the real candidate directory. No browser, broad regression suite or full build was run.

6F-18C4A focused verification: `tests/icon-gallery.test.tsx` covers real registry rendering, search/category filters, all five sizes, semantic token references, scoped Light/Dark/RTL/LTR, clipboard success/failure, automatic new registry entries and missing purpose data. `tests/icon-gallery-access.test.tsx` covers production rejection before loading, server document reading/fallback and development-only standalone shell behavior. Eleven distinct tests passed after correcting the test filesystem mock (named/default exports); the final targeted rerun intentionally excluded two previously passed cases. TypeScript (`npm run typecheck -- --incremental false`) and `git diff --check` passed. Simulated DOM/source checks do not prove computed icon colors, actual mask rendering, responsive viewport fit, clipboard permissions or screen-reader behavior; real-browser verification remains pending. No full build or production-bundle size verification was performed.

6F-18C4B focused verification:

- `node --test --test-reporter=dot --test-concurrency=1 scripts/icon-import-server.test.mjs scripts/icons.test.mjs`: initial 40 tests passed. Targeted reruns covered the added Windows-name guard, localized semantic-name error and unchanged required license validation; 41 distinct Node tests passed in total (29 existing engine + 12 adapter). Only temporary repository/staging fixtures were written. They cover preservation of 57 incumbent mappings, exact bytes/comments, duplicates/conflicts, no partial validation-failure publication, explicit approval/license evidence, stale assets/registry/docs/staging, session ownership/expiry, shared CLI/session locks and idempotency.
- `npm test -- --maxWorkers=1 tests/icon-import-access.test.ts tests/icon-import-dialog.test.tsx tests/icon-gallery.test.tsx tests/icon-gallery-access.test.tsx`: 31 passed and six UI assertions initially failed. The assertions were corrected to account for shared required-label markers, the select's own SVG and dialog entrance visibility (no production assertions removed). All six passed on the focused rerun; an additional multi-file replacement test passed separately. Final distinct frontend coverage: **38 passed, no unresolved failures**. The final single-test run intentionally skipped six already-passed tests. Access cases include non-development 404 before loading, local origins/Next headers, remote/forged origins, private cookies, forbidden fields, request size, safe errors and actual native Node adapter loading. UI coverage includes validated masks, metadata/license review, explicit confirmation, duplicate-click protection, stale error preservation, multiple uploads and gallery refresh.
- `npm run typecheck -- --incremental false`: passed after correcting one test-fixture header type. `npm run icons:validate`: passed, **57 registered**, documentation consistent. Whitespace checks include new files. No real candidate imports, asset changes, registry changes, dependency changes or ASP.NET/API changes were performed.
- On the existing Next development server, a deliberately empty upload request to `/dev/icons/import` returned the expected Persian 400 validation response. This verifies route/native-engine execution without staging or importing a file; it is **not** browser UI/import verification. Real-browser masks, file selection, focus/scroll, Light/Dark, responsive appearance and successful HMR after an actual approved import remain unverified. No full build or production bundle inspection was run. Existing Browserslist age warnings were left unchanged.

6F-18C4C verification (2026-12-18):

```powershell
node --test --test-reporter=dot --test-concurrency=1 scripts/icon-edit.test.mjs scripts/icons.test.mjs scripts/icon-import-server.test.mjs
npm test -- --maxWorkers=1 tests/icon-edit-dialog.test.tsx tests/icon-import-access.test.ts tests/icon-import-dialog.test.tsx tests/icon-gallery.test.tsx tests/icon-gallery-access.test.tsx
npm run typecheck -- --incremental false
npm run icons:validate
git diff --check
```

- Final Node regression run: **66 passed, 0 failed/skipped** (25 editing/dependency/rollback cases, 29 CLI engine cases, 12 import-adapter cases). Write fixtures live in checked OS temporary roots. Coverage includes metadata/license round trips, exact preservation of 57 fixture mappings, aliased/namespace JSX, constants, registry keys/destructuring, registry-derived iteration, unresolved/dynamic/shared/mutable/generated references, conflicts, changed/new dependency files, stale assets/docs, shared locks, pre-publication races, ordinary-error rollback, owned sessions, review hashes, explicit confirmation, duplicate apply and non-development rejection. Initial extraction failures and an invalid uppercase-name test fixture were fixed before this final successful run.
- Frontend: **46 passed, 0 failed/skipped** across the five focused files. Coverage includes on-demand loading, RTL preview before planning, before/after/dependency review, no writes before explicit confirmation, blocked unresolved reviews, duplicate-request protection, stale error preservation, scope changes, gallery refresh, shared import controls/client transport, optional license-column purpose parsing and existing access/preview regressions.
- TypeScript passed; `icons:validate` reports **57 registered**, documentation consistent. Whitespace checks include untracked new files. No real icon/asset/mapping was changed or renamed, and no existing candidate was imported. All implementation write tests used temporary fixtures or mocked HTTP, not the live registry.
- No real-browser or screen-reader verification, approved live edit/rename, full build, production bundle inspection, ASP.NET/backend/database/dependency changes, restart or commit was performed. Existing outdated Browserslist-data warnings remain. Runtime/remote semantic-name contracts and unsupported ambiguous references still require human review; no blanket claim of complete automated dependency migration is made.

6F-18C4D verification (2026-12-18):

```powershell
node --test --test-reporter=spec --test-concurrency=1 scripts/icon-replacement.test.mjs scripts/icons.test.mjs scripts/icon-import-server.test.mjs scripts/icon-edit.test.mjs
npm test -- --maxWorkers=1 tests/icon-replacement-dialog.test.tsx tests/icon-import-access.test.ts tests/icon-import-dialog.test.tsx tests/icon-edit-dialog.test.tsx tests/icon-gallery.test.tsx tests/icon-gallery-access.test.tsx
npm run typecheck -- --incremental false
npm run icons:validate
git diff --check
```

- Node: **84 distinct tests passed, no unresolved failures** (18 replacement/journal/rollback, 66 existing engine/edit/adapter regressions). The combined run passed 83 and found one test-only null-prototype expectation mismatch in the 57-mapping assertion. Correcting the expected comparison without dropping any fields and rerunning just that case passed (1 passed, 0 failed/skipped). Coverage includes exact immutable bytes/license comments, 57-mapping preservation, shared/direct references, exact asset reuse, no-change rejection, owned explicit confirmation, stale dependency/asset/upload/hash, CLI/session locks, metadata change-and-revert revision checks, intervening CLI import, persisted journal reload/corruption, repeated apply, successive replacements and ordinary-error replacement/rollback restoration. All writes used checked OS temporary roots; no real candidate import or registered icon modification occurred.
- Frontend final run: **55 passed, 0 failed/skipped** across the six files above. Eight new replacement dialog cases and the new transport access case cover validated-only side-by-side sizes, semantic color/theme/direction controls, license review, usages/shared assets, explicit replacement/rollback confirmation, pending duplicate suppression, stale errors, scope isolation and on-demand gallery refresh. Existing import/edit/gallery/access regressions remain passing.
- TypeScript passed without incremental output. `icons:validate` passed with **57 registered** and consistent managed inventory. Whitespace checks include new files. Existing registry, SVG assets and candidate originals remain byte-for-byte unchanged in git.
- Simulated DOM tests do not establish actual mask rendering, theme contrast, direction appearance, focus/scroll/mobile fit or successful real-operation HMR. Browser/screen-reader and approved live replacement verification remain pending. No full build, dependency/backend/database changes, service restart or commit. The pre-existing Browserslist age warning remains unchanged.

6F-18C4E verification (2026-12-18):

```powershell
node --test --test-reporter=spec --test-concurrency=1 scripts/icon-delete.test.mjs scripts/icon-replacement.test.mjs scripts/icon-edit.test.mjs scripts/icons.test.mjs scripts/icon-import-server.test.mjs
npm test -- --maxWorkers=1 tests/icon-delete-dialog.test.tsx tests/icon-import-access.test.ts tests/icon-replacement-dialog.test.tsx tests/icon-import-dialog.test.tsx tests/icon-edit-dialog.test.tsx tests/icon-gallery.test.tsx tests/icon-gallery-access.test.tsx
npm run typecheck -- --incremental false
npm run icons:validate
git diff --check
```

- **105 Node tests passed, 0 failed/skipped**: 21 deletion cases and 84 existing import/edit/replacement/rollback regressions. Temporary-fixture coverage includes separate semantic/physical confirmation, byte retention by default, exact semantic/doc removal, duplicate apply, shared mappings, static/dynamic/registry references, relative/escaped/encoded/legacy paths, unresolved images/masks/CSS, backend and SVG consumers, active/rolled-back history dependencies, ownership, stale review/dependencies/assets, root locking, production rejection, corrupt history, under-lock revalidation and ordinary-error restoration of deleted bytes/metadata/shared revision evidence.
- **61 frontend tests passed, 0 failed/skipped** across the seven focused files. New coverage includes on-demand dependency review, shared/history/blocker presentation, two independent confirmations, cancellation without mutation, no automatic physical cleanup, duplicate apply suppression, stale errors without retry, scope changes, gallery refresh and Development/origin/cookie/strict-payload access controls. Existing import/edit/replacement and gallery behavior remains passing.
- TypeScript passed without incremental output. `icons:validate` passed with **57 registered** and consistent managed inventory. Whitespace checks include new files. Git confirms no changes to actual KoochIcon mappings, static SVGs or candidates; fixture tests never delete an actual approved icon.
- Browser layout/focus/confirmation/HMR, screen readers and physical-device verification remain unperformed. No full build, new dependency, ASP.NET/backend/database mutation, service restart or commit. The existing Browserslist age warning is unchanged. Conservative dynamic-dependency blocking, recent owned-session-only physical deletion and filesystem crash/non-cooperating-writer limitations remain as documented above.

6F-18C4F focused verification (2026-12-18):

```powershell
node --test --test-reporter=spec --test-concurrency=1 scripts/icon-import-server.test.mjs
node --test --test-reporter=spec --test-concurrency=1 --test-name-pattern="ownership|session|stale|lock|Development guard|corrupt|publication failure" scripts/icon-edit.test.mjs scripts/icon-replacement.test.mjs scripts/icon-delete.test.mjs
npm test -- --maxWorkers=1 tests/icon-import-access.test.ts tests/icon-gallery-access.test.tsx tests/icon-manager-isolation.test.ts
npm run typecheck -- --incremental false
npm run icons:validate
git diff --check
```

- **64 distinct Node tests passed**: 17 adapter cases plus 47 selected authorization/dependency/lock/stale-plan/corruption/ordinary-recovery cases. No failures or skips. After adding backend/wwwroot to the forbidden staging roots, its affected single test was rerun and passed. Junction/symlink coverage executed successfully on this environment, not skipped. No real icon write, cleanup or recovery was performed.
- **50 frontend security/access/source-boundary tests passed, 0 failed/skipped.** Coverage includes all 12 action transport guards, three non-development modes, seven exported HTTP methods before handler load, missing/null/wrong-port/cross-origin requests, remote hosts/forwarding, secure cookies, extra paths/commands, page filesystem isolation, manager import boundaries, private public-tree exclusion, forbidden execution/database patterns and development-only startup defaults. These use synthetic Requests/DOM/environment stubs and source inspection, not a production server or real browser.
- TypeScript passed after explicitly typing the new test header-fixture list (initial inference included undefined optional properties; no production validation was relaxed). `icons:validate` passed: **57 registered**, managed documentation consistent. Whitespace checks include the new test. Git confirms registry, all static SVGs and candidates unchanged; no dependency/production-start changes.
- Read-only installed-CLI/listener inspection confirmed the prior all-interface development default and existing `::`:3000 listener. The package dev command was hardened without starting/restarting/rebinding that process. Actual loopback-only operation therefore remains an operator prerequisite for the next authorized launch. Header checks alone cannot attest a native client's socket peer.
- No full production build, emitted-bundle inspection, production HTTP/private-URL probe, real-browser/network/proxy test, database access/change, service restart or commit. The security and manual recovery sections above explicitly separate source/unit verification from these remaining integration checks.
