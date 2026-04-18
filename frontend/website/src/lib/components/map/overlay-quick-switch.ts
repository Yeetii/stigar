import { get } from 'svelte/store';
import { settings, type OverlayPackageId, type OverlayQuickSwitchKey } from '$lib/logic/settings';
import { visitedFillEnabled } from '$lib/components/map/admin-boundaries/admin-boundaries';
import { overpassTree, type LayerTreeType } from '$lib/assets/layers';

export { type OverlayPackageId, type OverlayQuickSwitchKey };
export type OverlayQuickSwitchBindings = Partial<Record<OverlayQuickSwitchKey, OverlayPackageId>>;

export const OVERLAY_QUICK_SWITCH_KEYS: OverlayQuickSwitchKey[] = ['q', 'w', 'e', 'r', 't', 'y'];

export const OVERLAY_PACKAGE_LABELS: Record<OverlayPackageId, string> = {
    visited: 'Visited',
    'peaks-parks': 'Peaks & Parks',
    races: 'Races',
    poi: 'POI',
    trails: 'Trails',
    statshunters: 'Stats Hunters',
};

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
            visitedFillEnabled.set(true);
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
                const world = overlays?.overlays?.world;
                const wt = world?.waymarked_trails;
                if (!wt || typeof wt === 'boolean') return overlays;
                return {
                    ...overlays,
                    overlays: {
                        ...overlays.overlays,
                        world: {
                            ...(overlays.overlays as LayerTreeType).world,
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
    }
}

function deactivatePackage(id: OverlayPackageId) {
    switch (id) {
        case 'visited':
            visitedFillEnabled.set(false);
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
                const world = overlays?.overlays?.world;
                const wt = world?.waymarked_trails;
                if (!wt || typeof wt === 'boolean') return overlays;
                const disabledWt: LayerTreeType = {};
                for (const key of Object.keys(wt)) {
                    disabledWt[key] = false;
                }
                return {
                    ...overlays,
                    overlays: {
                        ...overlays.overlays,
                        world: {
                            ...(overlays.overlays as LayerTreeType).world,
                            waymarked_trails: disabledWt,
                        },
                    },
                };
            });
            break;
        case 'statshunters':
            settings.showStatshuntersTiles.set(false);
            break;
    }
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
            deactivatePackage(id);
        } else {
            settings.activeOverlayPackages.set([...current, id]);
            activatePackage(id);
        }
    } else {
        if (isActive && current.length === 1) {
            // Only active package — turn it off
            settings.activeOverlayPackages.set([]);
            deactivatePackage(id);
        } else if (!isActive) {
            // Activate this one, deactivate all others
            for (const pkg of current) {
                deactivatePackage(pkg);
            }
            activatePackage(id);
            settings.activeOverlayPackages.set([id]);
        } else {
            // Already active alongside others — make it the sole active package
            for (const pkg of current) {
                if (pkg !== id) deactivatePackage(pkg);
            }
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
