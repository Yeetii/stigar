import type { Coordinates } from 'gpx';
import { TrackPoint } from 'gpx';
import { getClosestLinePoint } from '#lib/utils.js';

export function getClosestSegmentBounds(
    points: TrackPoint[],
    point: TrackPoint | Coordinates
): [number, number] {
    if (points.length <= 1) {
        return [0, 0];
    }

    const details: { before?: boolean; index?: number } = {};
    getClosestLinePoint(points, point, details);

    const beforePointIndex = Math.max(
        0,
        Math.min(
            points.length - 2,
            details.before ? (details.index ?? 0) : (details.index ?? 1) - 1
        )
    );

    return [beforePointIndex, beforePointIndex + 1];
}

export function getEnclosingAnchorPointIndices(
    anchorPointIndices: number[],
    beforePointIndex: number,
    afterPointIndex: number
): [number | null, number | null] {
    const sortedAnchorPointIndices = [...anchorPointIndices].sort((a, b) => a - b);

    let previousAnchorPointIndex: number | null = null;
    let nextAnchorPointIndex: number | null = null;

    for (const anchorPointIndex of sortedAnchorPointIndices) {
        if (anchorPointIndex <= beforePointIndex) {
            previousAnchorPointIndex = anchorPointIndex;
        }

        if (nextAnchorPointIndex === null && anchorPointIndex >= afterPointIndex) {
            nextAnchorPointIndex = anchorPointIndex;
        }
    }

    return [previousAnchorPointIndex, nextAnchorPointIndex];
}
