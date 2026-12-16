# KoochIcons

Status: maintained documentation of the current implementation. Updated: 2026-12-16 (6F-18C2).
Paths below are relative to the repository root. This document consolidates the 6F-18A/B/C1 contracts and supersedes duplicated icon API notes in [UI_GUIDELINES.md](UI_GUIDELINES.md).

## Maintenance and source of truth

**Every change to icon APIs, registry entries, assets or import workflows must update the affected sections of this document in the same task**, including defaults, intended usage, RTL, security/licensing, compatibility, verification and changelog. Keep proposed work explicitly marked planned until implemented.

`koochIconRegistry` in `frontend/components/KoochIcon.tsx` is the single executable source of truth for semantic names, paths, categories and default RTL mirroring. `KoochIconName` is derived from its keys. The inventory below describes that registry; it is not another mapping for application code. If code and documentation disagree, report and reconcile the discrepancy rather than introducing a second registry.

## Architecture and responsibilities — implemented

| File / directory | Responsibility |
| --- | --- |
| `frontend/components/KoochIcon.tsx` | Typed semantic registry and facade; resolves a name, default size and direction policy, then delegates to KoochSvgIcon. |
| `frontend/components/KoochSvgIcon.tsx` | One empty span rendered as a CSS/WebKit mask; shared sizing and accessibility behavior for a known SVG URL. Does not upload, sanitize or inject SVG markup. |
| `frontend/components/KoochSvgIcon.module.css` | Zero-specificity default dimensions and opt-in inherited-direction mirroring. |
| `frontend/components/KoochSvgUploader.tsx` | Controlled staging UI for entity icons; file validation, staged token callback, local preview and remove/restore intent. Not an importer into the static registry. |
| `frontend/public/svgs/` | Canonical static UI SVG directory, served as `/svgs/...`; includes approved assets not yet registered. |
| `frontend/public/svgs/account/` | Existing approved account-navigation SVGs. They remain at their paths; not every asset is a registry entry. |
| `icon-candidates/` | Source candidates retained for inspection; not a public asset directory or runtime registry. |
| `frontend/components/amenities/AmenitySelectionCard.tsx` | Entity amenity/category icons use KoochSvgIcon for SVG paths; legacy non-SVG values retain their own decorative fallback. |
| `backend/Kooch.Api/Services/Svg/SvgSanitizer.cs` | Server-side strict uploaded-SVG parser/allowlist. Static repository assets do not automatically pass through it. |
| `backend/Kooch.Api/Services/MediaStorage/` | Staging, expiration, namespace/entity-owned immutable files and public media paths; separate from frontend static assets. |
| `backend/Kooch.Api/Controllers/AmenityCategoriesController.cs`, `AmenitiesController.cs`, `BedTypesController.cs` | Authorized staging and entity persistence/finalization of uploaded icons. |

Prefer KoochIcon for a registered UI meaning; use KoochSvgIcon for an existing dynamic/entity SVG URL. Reuse before extending or creating. Neither renderer is an interactive control: use KoochButton or another existing labeled control around decorative icons.

## Renderer APIs

`KoochSvgIconProps` extends `HTMLAttributes<HTMLSpanElement>` without `children`. `KoochIconProps` reuses it without `src`, adding required `name`. Both accept native span attributes, events, `className`, `style`, `title`, ARIA attributes and `dir`. Neither exposes a forwarded-ref API or an SVG-element API.

| Prop | Type | Default / actual behavior |
| --- | --- | --- |
| `name` | `KoochIconName` | Required on KoochIcon; only registered keys are supported. |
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

Both components render `inline-block shrink-0 bg-current` with centered, contained, nonrepeating CSS/WebKit masks. CSS `color` determines `currentColor`; use existing semantic classes such as `text-primary`, `text-muted-foreground` or `text-destructive`. Existing inline `backgroundColor` overrides remain supported. There is no separate `color`, `stroke`, multicolor or theme prop.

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

All filenames below are under `/svgs/`. There are **57 registered names** at this revision. Tables mirror the registry for reference only; importing an icon does not implement the represented product action. Approved existing navigation, account, menu and amenity usage must not be replaced opportunistically.

### Actions

| Name | Filename | Intended usage |
| --- | --- | --- |
| `edit` | edit.svg | Edit action. |
| `editl` | edit-l.svg | Existing light edit variant; preserve incumbent usage. |
| `reset` | repeat-3.svg | Restore initial/default value; not Undo or Refresh. |
| `delete` | trash-alt.svg | Delete action. |
| `deletel` | trash-alt-l.svg | Existing light delete variant. |
| `suspend` | ban.svg | Suspend/block action. |
| `view` | eye.svg | View/show action. |
| `undo` | arrow-u-turn-up-left.svg | Reverse a committed operation; RTL default true, with the CalendarRecentChanges exception above. |
| `redo` | arrow-u-turn-up-right.svg | Reapply a reverted operation only where supported; no Redo feature is added. RTL default true. |
| `rotateLeft` | arrow-rotate-left.svg | Physical counterclockwise rotation, not Undo. |
| `rotateRight` | arrow-rotate-forward.svg | Physical clockwise rotation, not Redo/Refresh. |
| `quickAction` | bolt.svg | Quick action, not success. |
| `copy` | copy.svg | Copy content. |
| `erase` | eraser.svg | Erase content, distinct from Delete/Reset. |
| `hide` | eye-slash.svg | Hide visibility; pairs with view. |
| `link` | link.svg | Link/copy-link action. |
| `lock` | lock-keyhole.svg | Lock action. |
| `unlock` | lock-open-alt.svg | Unlock action. |
| `refresh` | refresh.svg | Reload authoritative data, not Undo/Reset. |

### Controls

| Name | Filename | Intended usage |
| --- | --- | --- |
| `calendar` | calendar-2.svg | Open calendar. |
| `listl` | list-l.svg | Existing list-view control. |
| `plus` | plus-circle.svg | Add/increment. |
| `minus` | minus-circle.svg | Remove/decrement. |
| `close` | x-l.svg | Dismiss control. |
| `dark` | moon-cloud-l.svg | Existing dark-theme control. |
| `light` | sun-alt-l.svg | Existing light-theme control. |
| `search` | search-l.svg | Search control. |
| `selectChecked` | check-square.svg | Checked selection indicator; does not replace checkbox semantics. |
| `collapse` | compress.svg | Collapse/exit expanded view. |
| `expand` | expand-alt.svg | Expand/full-size view. |
| `clearFilters` | filter-slash.svg | Clear filter controls. |
| `sort` | sort-up-down.svg | Sorting control. |

### Navigation

| Name | Filename | Intended usage |
| --- | --- | --- |
| `audit` | list.svg | Existing audit/activity destination. |
| `notification` | bell-l.svg | Notifications. |
| `logout` | left-from-bracket-l.svg | Existing logout geometry; no automatic mirroring. |
| `account` | user-circle-l.svg | Account/profile. |
| `menu` | sidebar-flip-l.svg | Existing menu/sidebar control. |
| `home` | house-l.svg | Home destination. |
| `messages` | message-l.svg | Messages. |
| `previous` | arrow-square-left.svg | Logical previous item/page; RTL default true. |
| `next` | arrow-square-right.svg | Logical next item/page; RTL default true. |
| `arrowLeft` | long-arrow-left.svg | Literal left direction. |
| `arrowRight` | long-arrow-right.svg | Literal right direction. |
| `externalLink` | external-link.svg | External destination; fixed geometry. |
| `history` | history.svg | Read history independently of Undo eligibility; existing approved two-path/duotone asset. |

### Status

| Name | Filename | Intended usage |
| --- | --- | --- |
| `capacity` | bed-bunk.svg | Capacity/accommodation information. |
| `price` | tags.svg | Pricing information. |
| `warning` | alert.svg | Warning. |
| `info` | info.svg | Information. |
| `success` | success.svg | Existing success indicator. |
| `error` | error.svg | Error indicator. |
| `check` | check.svg | Checked/accepted indicator. |
| `complete` | circle-check.svg | Completed-state indicator; does not replace existing success usage. |

### Files

| Name | Filename | Intended usage |
| --- | --- | --- |
| `download` | download.svg | Download/export file. |
| `print` | print.svg | Print document. |
| `save` | save.svg | Save/persist content. |
| `upload` | upload.svg | Upload file. |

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

## Proposed future static icon import workflow — PLANNED, NOT IMPLEMENTED

There is **no automated importer, upload-to-registry tool, generated catalog, license verifier or arbitrary-geometry deduplicator** implemented by 6F-18. The 18B import was a reviewed one-time change. The following is the proposed workflow, not an available command/API:

1. Receive candidates outside the public directory with source provenance and license/notice evidence; preserve the originals.
2. Validate SVG/XML, dimensions, viewBox, monochrome/mask suitability, active/external content and embedded metadata. Keep static review distinct from the stricter entity-upload sanitizer.
3. Compare exact content and normalized geometry against candidates and canonical assets. Reuse proven identical assets; escalate uncertain equivalence or different same-name alternatives. Never overwrite, silently rename, delete or alter approved geometry/notices.
4. Approve filenames, semantic meanings, category and per-name RTL defaults. Keep Undo/Redo/Refresh/Reset/History distinct. Require explicit permission before introducing a genuinely new SVG where the task calls for approval.
5. Add only approved non-conflicting files to `frontend/public/svgs/` and entries to the existing registry. Do not introduce a second renderer, registry or asset source.
6. Update this document's inventory, licensing status, examples and changelog; run focused registry/asset/rendering tests, TypeScript and diff checks as appropriate to the implementation task. Browser verification remains separate. Do not claim CI/import automation exists until delivered.
7. Migrate a production consumer only in an explicitly scoped follow-up; no automatic replacement of approved navigation, logos, weather or amenity assets.

## Verification, limitations and changelog

Existing coverage (not executed again by this documentation task):

- `frontend/tests/shared-icons.test.tsx`: defaults/explicit/legacy sizing, mask/color overrides, preserved semantic paths, accessibility and RTL rule contracts.
- `frontend/tests/icon-registry-assets.test.tsx`: registry/categories, SVG validity/dimensions/monochrome safety, source text/geometry preservation, structural duplicates and direction defaults/overrides.
- `frontend/tests/calendar-recent-changes.test.tsx`: both calendar scopes, 16px nonmirrored Undo, 6px gap/centering contracts and existing hold/history behavior.
- `frontend/tests/shared-uploader.test.tsx`: existing shared uploader behavior; `backend/Kooch.Api.Tests/SvgSanitizerTests.cs` and `MediaStorageTests.cs`: existing sanitizer/storage coverage. Their results are not newly claimed here.

Previously completed checks: 18A recorded 32 focused passing tests; 18B recorded 52 distinct passing registry/shared-renderer tests; the Calendar Undo refinement recorded 16 passing affected tests. Corresponding TypeScript/diff checks passed in those tasks. These are historical results from the completed changes, not runs for 18C2.

6F-18C2 verification: documentation/source cross-check and `git diff --check` completed, including a whitespace check of this new document. No tests, TypeScript compilation, build, application/browser verification or security-test execution was performed for this documentation-only task.

Current limitations: no runtime src/name recovery, no mask-loading fallback, no renderer sanitization, no automated import or license verification, no global migration of local icons. Simulated DOM and CSS source tests do not establish real-browser dimensions, theme contrast, direction appearance, network/CORS behavior or screen-reader output. Browser/screen-reader verification remains separate and is not claimed by this document.

| Change | Status |
| --- | --- |
| 6F-18A | Shared renderer delegation, explicit named size contract, accessible naming and optional direction mirroring implemented; legacy defaults retained. |
| 6F-18B | 28 candidate imports; 29 semantic additions including existing history reuse; registry categories/default direction metadata; license evidence pending. |
| 6F-18C1 and targeted Undo correction | CalendarRecentChanges adopts undo; consumer explicitly retains left-facing direction, 16px geometry and 6px icon-label gap. |
| 6F-18C2 | Canonical documentation consolidated here; UI_GUIDELINES points here and requires maintenance. Documentation only; no tests/builds executed. |
