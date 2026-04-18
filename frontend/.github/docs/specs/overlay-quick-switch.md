# Spec: Overlay Quick-Switch System

## Summary

Replace the hover-to-expand LayerControl (overlays/basemaps/POIs) with a quick-switch bar for **overlay packages** — pre-composed bundles of related features that can be toggled with a single click or keypress. The overlay bar mirrors the existing basemap quick-switch bar in look and behavior, placed together in the bottom-right corner.

## Motivation

The current LayerControl is buried behind a hover menu, requires multiple clicks to reach individual toggles, and treats each feature as independent. In practice, features are used in groups (e.g. you turn on peaks _and_ protected areas together, or trails _and_ explored trails together). A quick-switch bar makes overlay activation instant and keyboard-driven.

## Overlay Packages

Each package bundles related features and optional in-package controls:

| Key | Package           | Included features                                                                                            | Notes                                                           |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `Q` | **Visited**       | Visited countries fill, visited regions fill, region boundary lines, CurrentAreaStats HUD, StatsPanel button | The "explorer's view" — everything about where you've been      |
| `W` | **Peaks & Parks** | Summited peaks, peak markers, protected areas fill + outlines                                                | Summit + nature overlay                                         |
| `E` | **Races**         | Race markers, race filter controls (on-map chips), race count badge, "Fetch all" button                      | Filter chips float on the map instead of being hidden in a menu |
| `R` | **POI**           | All Overpass POI categories, category filter controls                                                        | Single toggle replaces the whole Overpass tree                  |
| `T` | **Trails**        | Waymarked trails overlay, explored trails, paths overlay (visited trails)                                    | Everything trail-related                                        |
| `Y` | **Stats Hunters** | StatsHunters tile overlay                                                                                    | Standalone — simple enough to be its own package                |

Multiple overlay packages can be active simultaneously (unlike basemaps which are exclusive). Toggling a package on/off enables/disables all its constituent layers at once.

## UI Design

### Bottom-right bar layout

```
┌─────────────────────────────────────────────────┐
│                                          [map]  │
│                                                  │
│                                                  │
│                                                  │
│           [basemaps: 1] [2] [3] [4] [5]         │
│           [overlays: Q] [W] [E] [R] [T] [Y]    │
└─────────────────────────────────────────────────┘
```

- **Two rows** in the bottom-right: basemaps on top, overlays below (or vice versa — test both).
- Overlay buttons are the **same 32×32 rounded squares** as basemap buttons.
- Each button shows:
    - An **icon** representing the package (not a map preview — overlays don't have a meaningful tile preview). Candidates: Globe for Visited, Mountain for Peaks & Parks, Trophy for Races, MapPin for POI, Route for Trails, Grid for Stats Hunters.
    - The **bound key** in the corner (like the basemap number).
    - A **highlight ring** when active (`ring-primary ring-2`), same as basemaps.
- Buttons use **solo mode by default** — clicking or pressing a key activates that overlay and deactivates all others.
- Hold **`Shift`** + click/press to **additively toggle** — the clicked overlay is toggled without affecting others. This lets you build up a multi-overlay combination.
- Clicking/pressing the already-active solo overlay turns it off (no overlays active).
- A subtle **badge** on the button can show a count when relevant (e.g. race count, POI count in viewport).

### In-package controls

When a package is active, its controls (if any) appear as floating chips/buttons near the overlay bar or on the map edge:

- **Races**: filter chips (distance, type, date) displayed as compact pill buttons above the overlay bar. A "Fetch all" button appears when there are unfetched areas.
- **POI**: category toggles as icon chips — compact row of icons for each POI subcategory, click to toggle individual categories within the active package.
- **Visited**: no extra controls — everything activates together.
- **Peaks & Parks**: optional filter button (already exists for peaks).
- **Trails**: trail type chips (hiking, cycling, MTB) if waymarked trails are included.

### Removing the LayerControl

The existing `LayerControl.svelte` (top-right hover menu) is removed. Its functionality is fully replaced by:

- Basemap selection → basemap quick-switch bar (already exists).
- Overlay toggles → overlay quick-switch packages.
- POI toggles → POI overlay package with in-package category controls.
- The basemap tree (full list for binding keys) moves to a settings/configuration panel.

## Keyboard Interaction

- Keys `Q`, `W`, `E`, `R`, `T`, `Y` toggle overlay packages in **solo mode** — activates the pressed overlay and deactivates all others (same filtering as basemap keys — ignored when typing in inputs).
- **`Shift`** + overlay key uses **additive toggle** — toggles the overlay on/off without affecting others. This allows building a multi-overlay combination.
- Pressing the same key again when it's the only active overlay turns it off.
- All keys are re-bindable via settings (same `Settings` store pattern as basemaps).

## State Management

### New stores (in `settings.ts`)

```ts
// Which overlay packages are currently active
type OverlayPackageId = 'visited' | 'peaks-parks' | 'races' | 'poi' | 'trails' | 'statshunters';
type OverlayQuickSwitchKey = 'q' | 'w' | 'e' | 'r' | 't' | 'y';

// Key → package binding (like basemapQuickSwitches)
overlayQuickSwitches: Setting<Record<OverlayQuickSwitchKey, OverlayPackageId | null>>;

// Set of currently active packages
activeOverlayPackages: Setting<Set<OverlayPackageId>>;
```

### Package → feature mapping

A registry maps each package ID to the settings it controls:

```ts
const OVERLAY_PACKAGES: Record<
    OverlayPackageId,
    {
        icon: Component;
        label: string;
        features: Array<{ store: Writable<boolean>; default: boolean }>;
    }
> = {
    visited: {
        icon: Globe,
        label: 'Visited',
        features: [
            { store: settings.showVisitedCountries, default: true },
            { store: settings.showVisitedRegions, default: true },
            { store: settings.showCurrentAreaStats, default: true },
        ],
    },
    // ...
};
```

When a package is activated, all its feature stores are set to their `default` values. When deactivated, all are set to `false`. This keeps the existing per-feature layer components unchanged — they still read their own `show*` stores.

## Implementation Plan

### Phase 1 — Overlay bar (visual parity with basemaps)

1. Create `OverlayQuickSwitch.svelte` mirroring `BasemapQuickSwitch.svelte` structure.
2. Create `OverlayQuickSwitchButton.svelte` — icon + key badge + active ring (no map preview needed).
3. Add `overlayQuickSwitches` and `activeOverlayPackages` settings.
4. Add keyboard handler for `Q`–`Y` keys alongside the basemap handler.
5. Place both bars in a shared bottom-right container.

### Phase 2 — Package activation logic

1. Define the package registry mapping package IDs to feature stores.
2. Wire toggle logic: activate/deactivate sets constituent `show*` stores.
3. Ensure mutual compatibility — multiple packages can be active without conflicts.

### Phase 3 — In-package controls

1. Move race filter UI from LayerControl to floating chips.
2. Move POI category toggles to floating chips.
3. Add trail type chips for the trails package.

### Phase 4 — Remove LayerControl

1. Move basemap tree (for key binding config) to a settings page or modal.
2. Remove `LayerControl.svelte`, `LayerTree.svelte`, `LayerTreeNode.svelte`.
3. Clean up unused overlay tree settings.

## Open Questions

1. **Icons vs previews**: Basemaps use live map previews because the visual distinction matters. Overlays are less visual — icons may be clearer. Should we try small static preview images anyway?
2. **Package customization**: Should users be able to edit which features are in each package, or are the pre-composed bundles fixed? Recommendation: fixed bundles for v1, customizable in a future iteration.
3. **Tile-based overlays**: Current tile overlays (Waymarked Trails, CyclOSM, Hillshade, etc.) are country-specific and numerous. The Trails package includes Waymarked Trails, but what about CyclOSM, Hillshade, IGN, Swisstopo? Options:
    - Add a **"Map extras"** package for tile-based overlays (hillshade, slope, cadastre).
    - Keep some tile overlays accessible only through a settings panel.
    - Bundle country-specific overlays into the relevant package (e.g. slope data into Peaks & Parks).
4. **Stats tile placement**: The StatsPanel is currently a dialog button in top-right. With the Visited package active, should the stats panel auto-open as a sidebar/HUD, or stay as a button that's just shown/hidden with the package?
5. **Discoverability**: The quick-switch bar is efficient for power users but less discoverable than a labeled menu. Consider a tooltip on first use or an onboarding hint.
6. **Mobile**: The bottom-right bar works for desktop. On mobile, a bottom sheet or swipeable tray may work better.

## Suggestions & Improvements

### Combine the two bars into one unified strip

Instead of separate rows for basemaps and overlays, use a single row with a visual divider:

```
[1] [2] [3] [4] │ [Q] [W] [E] [R] [T] [Y]
```

This saves vertical space and creates a unified control surface. The divider (or subtle color difference) distinguishes basemaps from overlays.

### Add a "last active" toggle (double-tap behavior)

Like the basemap `previousBasemap` concept — pressing an overlay key when no overlays are active could restore the last active set. Quick "everything off / restore" workflow.

### Solo-by-default with Shift for additive toggle

Default behavior is **solo mode**: click/keypress activates one overlay exclusively, deactivating all others. This keeps the map clean and focused. Hold `Shift` to additively toggle overlays on/off without clearing others — lets power users build custom combinations when needed.

### Activity badges on buttons

Show a small dot or count on buttons even when inactive to indicate available data:

- Races button shows race count in current area.
- POI button shows POI count in viewport.
- Peaks button shows a dot if there are unsummited peaks nearby.

This gives at-a-glance information without activating the overlay.

### Package presets / profiles

Allow saving the current active package combination as a named profile. E.g. "Trail running" = Trails + Races + Peaks & Parks. Switchable as a single action.

### "Visited" as a default-on package

Since the Visited overlay is likely the most commonly used, consider having it active by default for logged-in users, rather than requiring an explicit toggle.
