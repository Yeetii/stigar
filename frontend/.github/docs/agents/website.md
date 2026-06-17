# Website Notes

## Scope

`website/` is a SvelteKit application using the static adapter. It contains the UI, IndexedDB-backed client state, route handling, docs content, and build-time scripts.

## Important Files And Directories

- `website/src/routes/`: SvelteKit routes, including `[[language]]`
- `website/src/lib/components/`: UI components
- `website/src/lib/logic/`: app behavior and state transitions
- `website/src/lib/stores/`: shared reactive state
- `website/src/lib/components/map/`: MapLibre layers, popups, and map interactions
- `website/src/lib/components/export/`: GPX export UI and export helpers
- `website/src/lib/scripts/`: build-time TSX scripts for manifests and sitemap
- `website/src/lib/config.ts` and `website/src/lib/runtime-config.ts`: runtime URL configuration
- `website/src/locales/`: locale JSON files

## Conventions

- Stay within SvelteKit static-site constraints.
- Reuse existing logic modules and components before adding new abstractions.
- Preserve existing Svelte 5 patterns in nearby files. Do not introduce stores, effects, or new abstractions before checking `website/src/lib/logic/` and existing components.
- Respect the current i18n route structure and locale-loading behavior.
- Keep build-time behavior in scripts instead of embedding it in runtime components.
- Follow the existing Prettier and ESLint style instead of hand-formatting.
- Treat locale JSON and translated docs as Crowdin-managed unless the task is explicitly about localization.

## Commands

```bash
pnpm --dir website lint
pnpm --dir website test
pnpm --dir website build
pnpm --dir website dev
```

Use `pnpm --dir website lint` for most website edits. Add targeted Vitest runs when tests cover the touched behavior. Use `pnpm --dir website build` for route, config, static output, i18n, SEO, or build-script changes.

## Traps

- Do not assume SSR or server persistence.
- `pnpm --dir website check` is useful locally but not a normal CI gate here.
- Translation files and translated docs are usually Crowdin-managed.
- Route and locale changes can affect SEO metadata and `hreflang` generation.
- Browser-only APIs must stay out of code paths that run during static generation.
- Build-time scripts should remain deterministic and not depend on local dev-server state.

## When Editing State Or Data Flow

- Check `website/src/lib/logic/` before introducing new stores.
- Be careful with IndexedDB schema assumptions.
- Normalize or migrate existing `settings` and IndexedDB data when changing persisted shapes.
- Keep undo/redo and patch-based flows intact if touching file-state logic.
- Check whether changes affect import, export, undo/redo, selection, and map rendering together; these flows are often coupled.

## File Tree And Library

The file browser is no longer just a GPX file tree. It now combines:

- regular GPX files from `fileStateCollection`
- library folders
- saved paths
- standalone POIs stored as library locations

Primary files for this area:

- `website/src/lib/logic/library.ts`
- `website/src/lib/components/file-list/LibraryTree.svelte`
- `website/src/lib/components/file-list/LibraryTreeNode.svelte`
- `website/src/lib/components/file-list/FileListNodeLabel.svelte`
- `website/src/lib/components/file-list/library-selection.ts`
- `website/src/lib/components/file-list/library-dnd.ts`

### Library Data Model

`library.ts` persists the library through `settings.libraryData` and currently uses version `2`.

The library state contains:

- `folders`
- `savedPaths`
- `locations` for standalone POIs
- `rootIds` and `folderChildren` for ordering

`LibraryRef` can point to:

- `folder:${id}`
- `file:${id}`
- `path:${id}`
- `location:${id}`

POIs are represented by `LibraryLocationEntry` and are intentionally separate from GPX files. A location stores:

- `waypoint`
- `hidden`
- `linkedFileIds`

### POI Import And Export

Imported GPX waypoints are extracted into library locations by `extractLocationsFromFile(fileId)`.

Important behavior:

- imported waypoints become standalone library POIs
- they remain linked back to the source file through `linkedFileIds`
- waypoint-only files may be deleted after extraction

Export re-materializes linked POIs into GPX output through `buildFileForExport(fileId, file)` in `library.ts`, which is consumed by `website/src/lib/components/export/utils.svelte.ts`.

Do not reintroduce a model where linked POIs live only inside route files. The intended behavior is:

- library POIs are first-class items
- links control export inclusion
- export uses a cloned file, not the working in-memory file

### Selection Model

There are two selection systems and they must stay distinct:

- `selection` in `website/src/lib/logic/selection.ts` for GPX file/tree items
- `librarySelection` in `website/src/lib/components/file-list/library-selection.ts` for library refs

Rules that matter:

- normal clicks should make library selection and file selection mutually exclusive
- cmd/ctrl clicks can add within the active selection model
- shift-click range selection in the library uses visible library refs from the DOM
- clicking an already selected single item can clear selection

When changing click behavior, be careful not to let both systems react to the same event.

### Expand Vs Select

The collapsible chevron must not count as selection.

Relevant files:

- `website/src/lib/components/collapsible-tree/CollapsibleTreeNode.svelte`
- `website/src/lib/components/file-list/FileListNodeLabel.svelte`
- `website/src/lib/components/file-list/LibraryTreeNode.svelte`

The current pattern is:

- disclosure clicks are marked with `data-collapsible-disclosure`
- selection handlers ignore disclosure clicks
- library file wrappers must ignore clicks coming from nested rows

If file, track, or segment selection starts acting strangely, check event propagation here first.

### Drag And Drop Semantics

Library drag state is tracked through `libraryDragRefs` in `library-dnd.ts`.

Important behaviors:

- multi-selection drag should move the ordered selected refs together
- dropping on folder middle moves refs into that folder
- dropping at top or bottom edges reorders siblings
- dropping one or more POIs onto the middle of a GPX file row links them to that file instead of moving them

That last behavior is implemented in `LibraryTreeNode.svelte` and persisted through `library.linkLocationsToFile(...)`.

### File Row Badges And Context Menus

`FileListNodeLabel.svelte` owns several file-tree behaviors that look unrelated but are tightly coupled:

- GPX item selection
- context menu targeting
- new track and new segment actions
- linked-POI count badge for file rows
- link/unlink library POI submenu

The `New track` and `New segment` context actions operate on the clicked row directly and should not depend on global single-selection state.

### Library Map Layer

Library POIs are rendered separately from GPX file waypoints in:

- `website/src/lib/components/map/library-locations/LibraryLocationsLayer.svelte`

Current expectations:

- POIs render as symbol markers, not simple circles
- marker center uses the POI's stored symbol when available
- fallback center graphic should remain the Trailscope logo style
- hover shows the waypoint popup
- click selects the library POI
- link-state changes must update marker appearance immediately without reload

If marker color or icon changes do not repaint immediately, inspect the layer's reactive refresh key and `source.setData(...)` path.

### Trackpoint Popup

`website/src/lib/components/map/gpx-layer/TrackpointPopup.svelte` is not shown by default during ordinary route hover.

Current triggers are:

- shift-hover over a rendered GPX line in `gpx-layer.ts`
- map right-click through `CoordinatesPopup.svelte`

If a task asks to change when the trackpoint popup appears, update those trigger points instead of editing only the popup component.

### Common Traps In This Area

- `library.ts` writes through `settings.libraryData`, so schema changes need normalization logic.
- `fileStateCollection` and `library` react to each other; be careful with loops around waypoint extraction.
- context menu behavior can fail if selection is updated too late.
- drag-drop can easily regress selection if wrapper and inner row handlers both respond to the same click.
- map marker icon updates can appear stale if the layer refresh effect does not explicitly depend on POI state.
