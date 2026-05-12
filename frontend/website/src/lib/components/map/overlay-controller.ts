/**
 * Parent controller for overlay packages.
 *
 * Each overlay package is a pre-composed bundle of related map features that
 * can be toggled as a unit (see spec: overlay-quick-switch.md). The controller
 * owns whether a package is mounted (= in `activeOverlayPackages`) and defines
 * the declarative `OVERLAY_PACKAGES` registry used by the UI and keyboard handler.
 *
 * Sub-settings (showPeaks, showWeatherStations, currentOverlays, etc.) are all
 * persisted by the `Setting` class in IndexedDB and retained in memory for the
 * lifetime of the session, so there is nothing extra to save on unmount. The
 * registry's `applyDefaults` is only called on the very first activation of a
 * package in a session.
 *
 * Usage:
 *   1. Call `initOverlayController()` once on app mount; call the returned
 *      teardown on destroy.
 *   2. Use `mountOverlay(id)` / `unmountOverlay(id)` for direct control, or
 *      `toggleOverlayPackage` for solo/additive keyboard-driven toggling.
 *   3. In the page template, render each overlay group inside
 *      `{#if $activeOverlayPackages?.includes(id)}` so it is truly absent
 *      from the DOM (and the map) when off.
 *   4. Consume `OVERLAY_PACKAGES` to drive UI (labels, keys, icons, etc.).
 */

import { get } from 'svelte/store';
import { settings } from '$lib/logic/settings';
import { overpassTree, type LayerTreeType } from '$lib/assets/layers';
import {
    OVERLAY_QUICK_SWITCH_CONFIG,
    OVERLAY_QUICK_SWITCH_KEYS,
    OVERLAY_PACKAGE_LABELS,
    type OverlayPackageId,
    type OverlayQuickSwitchKey,
    type OverlayQuickSwitchBindings,
} from './overlay-quick-switch-config';

export type { OverlayPackageId, OverlayQuickSwitchKey, OverlayQuickSwitchBindings };
export { OVERLAY_QUICK_SWITCH_KEYS, OVERLAY_PACKAGE_LABELS };

// ---------------------------------------------------------------------------
// Package registry
//
// Each entry declares what default settings to apply on first activation.
// Sub-settings are persisted by the `Setting` class so they do not need to be
// saved/restored — the registry is only consulted the very first time a package
// is turned on in a session.
// ---------------------------------------------------------------------------

type PackageDefinition = {
    /** Human-readable name (mirrors OVERLAY_QUICK_SWITCH_CONFIG for convenience). */
    label: string;
    /** Keyboard key bound to this package by default. */
    key: string;
    /** Apply sensible initial values the first time the package is activated. */
    applyDefaults: () => void;
};

function setAllLeaves(tree: LayerTreeType, value: boolean): LayerTreeType {
    const result: LayerTreeType = {};
    for (const [key, val] of Object.entries(tree)) {
        result[key] = typeof val === 'boolean' ? value : setAllLeaves(val as LayerTreeType, value);
    }
    return result;
}

export const OVERLAY_PACKAGES: Record<OverlayPackageId, PackageDefinition> = {
    visited: {
        label: 'Visited',
        key: 'q',
        applyDefaults: () => {
            settings.showVisitedCountryRegionFills.set(true);
        },
    },
    'peaks-parks': {
        label: 'Peaks & Parks',
        key: 'w',
        applyDefaults: () => {
            settings.showPeaks.set(true);
            settings.showProtectedAreas.set(true);
        },
    },
    poi: {
        label: 'POI',
        key: 'e',
        applyDefaults: () => {
            settings.currentOverpassQueries.set(setAllLeaves(overpassTree, true));
        },
    },
    races: {
        label: 'Races',
        key: 'r',
        applyDefaults: () => {
            settings.showRaces.set(true);
        },
    },
    trails: {
        label: 'Trails',
        key: 't',
        applyDefaults: () => {
            settings.showHighwaysOverlay.set(true);
            if (settings.currentOverlays.hasPersistedValue()) {
                return;
            }

            settings.currentOverlays.update((overlays) => {
                if (!overlays) return overlays;
                const inner = overlays.overlays;
                const innerTree: LayerTreeType =
                    typeof inner === 'object' && inner !== null ? inner : {};
                const world = innerTree.world;
                const worldTree: LayerTreeType =
                    typeof world === 'object' && world !== null ? world : {};
                const wt = worldTree.waymarked_trails;
                if (!wt || typeof wt === 'boolean') return overlays;
                return {
                    ...overlays,
                    overlays: {
                        ...innerTree,
                        world: {
                            ...worldTree,
                            waymarked_trails: {
                                ...(wt as LayerTreeType),
                                waymarkedTrailsHiking: true,
                            },
                        },
                    },
                };
            });
        },
    },
    statshunters: {
        label: 'Stats Hunters',
        key: 'y',
        applyDefaults: () => {
            settings.showStatshuntersTiles.set(true);
        },
    },
    weather: {
        label: 'Weather',
        key: 'u',
        applyDefaults: () => {
            settings.showWeatherStations.set(true);
            settings.showWebcams.set(true);
            settings.showWeatherRadar.set(false);
        },
    },
} satisfies Record<OverlayPackageId, PackageDefinition>;

// Validate at module load that OVERLAY_PACKAGES covers every id in the config.
// TypeScript enforces this via the `Record<OverlayPackageId, ...>` type above,
// but this runtime check catches mismatches in tests / hot reload.
for (const { packageId } of OVERLAY_QUICK_SWITCH_CONFIG) {
    if (!(packageId in OVERLAY_PACKAGES)) {
        console.warn(`overlay-controller: no package definition for '${packageId}'`);
    }
}

// ---------------------------------------------------------------------------
// Tracking — packages that have been activated at least once (or were loaded
// from DB), so we know not to overwrite their settings with defaults on remount.
// ---------------------------------------------------------------------------

const activatedPackages = new Set<OverlayPackageId>();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Mount an overlay package.
 * Applies defaults only on very first activation (not DB-loaded, not previously
 * activated this session). Sub-settings are already in memory/IndexedDB so
 * remounts pick them up automatically.
 */
export function mountOverlay(id: OverlayPackageId): void {
    if (!activatedPackages.has(id)) {
        OVERLAY_PACKAGES[id]?.applyDefaults();
        activatedPackages.add(id);
    }

    settings.activeOverlayPackages.update((pkgs) => {
        const current = pkgs ?? [];
        if (current.includes(id)) return current;
        return [...current, id];
    });
}

/**
 * Unmount an overlay package.
 * Only removes the package from the active list; sub-settings are left
 * untouched because they are already persisted by the `Setting` class.
 */
export function unmountOverlay(id: OverlayPackageId): void {
    settings.activeOverlayPackages.update((pkgs) =>
        (pkgs ?? []).filter((p: OverlayPackageId) => p !== id)
    );
}

/**
 * Initialise the controller at app startup.
 * Marks all currently-active packages (loaded from DB) as already activated
 * so `mountOverlay` skips the defaults step for them.
 * Returns a teardown function to call on app destroy.
 */
export function initOverlayController(): () => void {
    const initialPackages = get(settings.activeOverlayPackages) ?? [];
    for (const id of initialPackages) {
        activatedPackages.add(id);
    }
    return () => {
        activatedPackages.clear();
    };
}

// ---------------------------------------------------------------------------
// Raster overlay gating
// ---------------------------------------------------------------------------

/** Returns the overlay package that owns a given raster overlay id, or null. */
function rasterOverlayPackage(overlayId: string): OverlayPackageId | null {
    if (
        overlayId.startsWith('waymarkedTrails') ||
        [
            'bikerouterGravel',
            'cyclOSMlite',
            'openRailwayMap',
            'mapterhornHillshade',
            'trailforksHeatmap',
        ].includes(overlayId)
    ) {
        return 'trails';
    }
    if (overlayId.startsWith('swisstopo') || overlayId.startsWith('ign')) {
        return 'peaks-parks';
    }
    return null;
}

/**
 * Whether a map raster overlay should render: layer tree on *and* its owning
 * overlay package active. Custom/extension overlay keys render when at least
 * one overlay package is active.
 */
export function isRasterOverlayEnabledOnMap(
    overlayId: string,
    treeEnabled: boolean,
    packages: OverlayPackageId[] | null | undefined
): boolean {
    if (!treeEnabled) return false;
    const pk = packages ?? [];
    if (pk.length === 0) return false;
    const owner = rasterOverlayPackage(overlayId);
    if (owner !== null) return pk.includes(owner);
    if (overlayId.startsWith('custom-') || overlayId.startsWith('extension-')) return true;
    return false;
}

// ---------------------------------------------------------------------------
// Toggle logic (keyboard / button handler)
// ---------------------------------------------------------------------------

/**
 * Toggle an overlay package.
 *
 * Solo mode (additive=false): activates the package and deactivates all others.
 * If the package is the only active one, it is turned off entirely.
 *
 * Additive mode (additive=true, Shift held): toggles the package independently
 * without affecting other active packages.
 */
export function toggleOverlayPackage(id: OverlayPackageId, additive: boolean): void {
    const current = get(settings.activeOverlayPackages) ?? [];
    const isActive = current.includes(id);

    if (additive) {
        if (isActive) {
            unmountOverlay(id);
        } else {
            mountOverlay(id);
        }
    } else {
        if (isActive && current.length === 1) {
            unmountOverlay(id);
        } else {
            for (const pkg of current) {
                if (pkg !== id) unmountOverlay(pkg);
            }
            if (!isActive) mountOverlay(id);
        }
    }
}

export function getBoundOverlayEntries(bindings: OverlayQuickSwitchBindings): Array<{
    key: OverlayQuickSwitchKey;
    packageId: OverlayPackageId;
}> {
    return OVERLAY_QUICK_SWITCH_KEYS.map((key) => ({
        key,
        packageId: bindings[key] ?? null,
    })).filter((entry) => entry.packageId !== null) as Array<{
        key: OverlayQuickSwitchKey;
        packageId: OverlayPackageId;
    }>;
}
