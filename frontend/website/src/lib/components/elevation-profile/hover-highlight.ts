import { distance, type Coordinates } from 'gpx';

export type HoverableElevationPoint = {
    x: number;
    y: number;
    coordinates: Coordinates;
};

export function findClosestHoveredElevationPoint(
    points: HoverableElevationPoint[],
    hoveredPoint: Coordinates | null
): HoverableElevationPoint | null {
    if (!hoveredPoint || points.length === 0) {
        return null;
    }

    let closestPoint = points[0];
    let closestDistance = distance(points[0].coordinates, hoveredPoint);

    for (let index = 1; index < points.length; index++) {
        const point = points[index];
        const pointDistance = distance(point.coordinates, hoveredPoint);
        if (pointDistance < closestDistance) {
            closestPoint = point;
            closestDistance = pointDistance;
            if (closestDistance === 0) {
                break;
            }
        }
    }

    return closestPoint;
}
