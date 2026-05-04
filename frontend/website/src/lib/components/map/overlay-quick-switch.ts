import { get } from 'svelte/store';
import { settings } from '$lib/logic/settings';
import { overpassTree, type LayerTreeType } from '$lib/assets/layers';
import {
    OVERLAY_PACKAGE_LABELS,
    OVERLAY_QUICK_SWITCH_KEYS,
    type OverlayPackageId,
    type OverlayQuickSwitchBindings,
    type OverlayQuickSwitchKey,
} from '$lib/components/map/overlay-quick-switch-config';

export { type OverlayPackageId, type OverlayQuickSwitchKey };
export { OVERLAY_PACKAGE_LABELS, OVERLAY_QUICK_SWITCH_KEYS };
export type { OverlayQuickSwitchBindings };

function setAllLeaves(tree: LayerTreeType, value: boolean): LayerTreeType {
    const result: LayerTreeType = {};
    for (const [key, val] of Object.entries(tree)) {
        if (typeof val === 'boolean') {
            result[key] = value;
        } else {
            result[key] = setAllLeaves(val as LayerTreeType, value);
        }
    }
    return result;
}

function activatePackage(id: OverlayPackageId) {
    switch (id) {
        case 'visited':
            settings.showVisitedCountryRegionFills.set(true);
            break;
        case 'peaks-parks':
            settings.showPeaks.set(true);
            settings.showProtectedAreas.set(true);
            break;
        case 'races':
            settings.showRaces.set(true);
            break;
        case 'poi':
            settings.currentOverpassQueries.set(setAllLeaves(overpassTree, true));
            break;
        case 'trails':
            settings.showPathsOverlay.set(true);
            settings.showExploredTrails.set(true);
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
            break;
        case 'statshunters':
            settings.showStatshuntersTiles.set(true);
            break;
        case 'weather':
            settings.showWeatherStations.set(true);
            settings.showWebcams.set(true);
            settings.showWeatherRadar.set(false);
            break;
    }
}

function deactivatePackage(id: OverlayPackageId) {
    switch (id) {
        case 'visited':
            settings.showVisitedCountryRegionFills.set(false);
            break;
        case 'peaks-parks':
            settings.showPeaks.set(false);
            settings.showProtectedAreas.set(false);
            break;
        case 'races':
            settings.showRaces.set(false);
            break;
        case 'poi':
            settings.currentOverpassQueries.set(setAllLeaves(overpassTree, false));
            break;
        case 'trails':
            settings.showPathsOverlay.set(false);
            settings.showExploredTrails.set(false);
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
                const disabledWt: LayerTreeType = {};
                for (const key of Object.keys(wt)) {
                    disabledWt[key] = false;
                }
                return {
                    ...overlays,
                    overlays: {
                        ...innerTree,
                        world: {
                            ...worldTree,
                            waymarked_trails: disabledWt,
                        },
                    },
                };
            });
            break;
        case 'statshunters':
            settings.showStatshuntersTiles.set(false);
            break;
        case 'weather':
            settings.showWeatherStations.set(false);
            settings.showWebcams.set(false);
            settings.showWeatherRadar.set(false);
            break;
    }
}

let previousActive: Set<OverlayPackageId> = new Set();

/** Raster overlay ids from `layers.ts` that belong to the trails quick-switch package. */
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
 * Whether a map raster overlay should render: layer tree on *and* its owning overlay package active.
 * Custom/extension overlay keys render only when at least one overlay package is active.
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

/**
 * Subscribe to activeOverlayPackages and reactively apply overlay state.
 * Returns an unsubscribe function. Call once on app mount.
 */
export function initOverlaySync(): () => void {
    const unsub = settings.activeOverlayPackages.subscribe((packages) => {
        const current = new Set(packages ?? []);

        for (const pkg of previousActive) {
            if (!current.has(pkg)) {
                deactivatePackage(pkg);
            }
        }

        for (const pkg of current) {
            if (!previousActive.has(pkg)) {
                activatePackage(pkg);
            }
        }

        previousActive = current;
    });
    return () => {
        unsub();
        resetOverlaySyncState();
    };
}

function resetOverlaySyncState() {
    previousActive = new Set();
}

/**
 * Toggle an overlay package.
 *
 * In solo mode (additive=false): activating a package deactivates all others.
 * If the package is the only active one, it is turned off entirely.
 *
 * In additive mode (additive=true, Shift held): the package is toggled
 * independently without affecting other active packages.
 */
export function toggleOverlayPackage(id: OverlayPackageId, additive: boolean) {
    const current = get(settings.activeOverlayPackages) ?? [];
    const isActive = current.includes(id);

    if (additive) {
        if (isActive) {
            settings.activeOverlayPackages.set(current.filter((p) => p !== id));
        } else {
            settings.activeOverlayPackages.set([...current, id]);
        }
    } else {
        if (isActive && current.length === 1) {
            settings.activeOverlayPackages.set([]);
        } else {
            settings.activeOverlayPackages.set([id]);
        }
    }
}

export function getBoundOverlayEntries(bindings: OverlayQuickSwitchBindings) {
    return OVERLAY_QUICK_SWITCH_KEYS.map((key) => ({
        key,
        packageId: bindings[key] ?? null,
    })).filter((entry) => entry.packageId !== null) as Array<{
        key: OverlayQuickSwitchKey;
        packageId: OverlayPackageId;
    }>;
}
