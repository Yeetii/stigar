/**
 * Compute the "Unexplored %" for a route: the percentage of the route's
 * total distance that follows paths the user has not yet visited.
 *
 * Matching is done by snapping each route track point to the nearest
 * path feature (within a tolerance), then checking visited status.
 */

import { derived } from 'svelte/store';
import { highwaysData } from '#lib/components/map/highways-overlay/highways-overlay.js';
import { visitedPathIds } from '#lib/stores/visited-paths.js';
import { gpxStatistics } from '#lib/logic/statistics.js';
import { buildPathGrid, nearestPathId } from '#lib/logic/path-grid.js';
import type { GPXStatisticsGroup } from 'gpx';

// ---- computation ----

function compute(
    stats: GPXStatisticsGroup,
    paths: GeoJSON.FeatureCollection,
    visited: Set<string>
): number | null {
    if (paths.features.length === 0 || stats.global.distance.total === 0) return null;
    if (visited.size === 0) return null;

    const _t0 = performance.now();
    const grid = buildPathGrid(paths.features);
    console.debug(
        `[highways] buildPathGrid: ${paths.features.length} features in ${(performance.now() - _t0).toFixed(1)}ms`
    );
    let exploredDist = 0;
    let prevDist = 0;

    stats.forEachTrackPoint((trkpt, distance) => {
        const segDist = distance - prevDist;
        prevDist = distance;
        if (segDist === 0) return;

        const coords = trkpt.getCoordinates();
        const id = nearestPathId(coords.lon, coords.lat, grid);
        if (id && visited.has(id)) {
            exploredDist += segDist;
        }
    });

    const total = stats.global.distance.total;
    if (total === 0) return null;

    return Math.round((1 - exploredDist / total) * 100);
}

// ---- exported reactive store ----

export const unexploredPercent = derived(
    [gpxStatistics, highwaysData, visitedPathIds],
    ([$stats, $paths, $visited]) => compute($stats, $paths, $visited)
);
