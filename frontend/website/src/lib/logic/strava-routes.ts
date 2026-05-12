/** Strava route type: 1 = Ride, 2 = Run */
export const STRAVA_ROUTE_TYPE_RIDE = 1;
export const STRAVA_ROUTE_TYPE_RUN = 2;

/** Strava route sub-type: 1 = Road, 2 = MTB, 3 = Cross, 4 = Trail, 5 = Mixed */
export const STRAVA_ROUTE_SUB_TYPE_ROAD = 1;
export const STRAVA_ROUTE_SUB_TYPE_MTB = 2;
export const STRAVA_ROUTE_SUB_TYPE_CROSS = 3;
export const STRAVA_ROUTE_SUB_TYPE_TRAIL = 4;
export const STRAVA_ROUTE_SUB_TYPE_MIXED = 5;

export type StravaRoute = {
    id: number;
    idStr: string;
    name: string;
    description: string | null;
    distanceMeters: number | null;
    elevationGain: number | null;
    activityType: 'Bike' | 'Road bike' | 'Gravel bike' | 'Mountain bike' | 'Run' | 'Trail run';
    createdAt: string | null;
    updatedAt: string | null;
    private: boolean | null;
    starred: boolean | null;
    summaryPolyline: string | null;
};

/** Decode a Google-encoded polyline string into [lat, lng] pairs. */
export function decodePolyline(encoded: string): [number, number][] {
    const coords: [number, number][] = [];
    let index = 0;
    let lat = 0;
    let lng = 0;
    while (index < encoded.length) {
        let b: number;
        let shift = 0;
        let result = 0;
        do {
            b = encoded.charCodeAt(index++) - 63;
            result |= (b & 0x1f) << shift;
            shift += 5;
        } while (b >= 0x20);
        lat += result & 1 ? ~(result >> 1) : result >> 1;
        shift = 0;
        result = 0;
        do {
            b = encoded.charCodeAt(index++) - 63;
            result |= (b & 0x1f) << shift;
            shift += 5;
        } while (b >= 0x20);
        lng += result & 1 ? ~(result >> 1) : result >> 1;
        coords.push([lat / 1e5, lng / 1e5]);
    }
    return coords;
}

const SUB_TYPE_NAMES: Record<number, string> = {
    [STRAVA_ROUTE_SUB_TYPE_ROAD]: 'Road',
    [STRAVA_ROUTE_SUB_TYPE_MTB]: 'MTB',
    [STRAVA_ROUTE_SUB_TYPE_CROSS]: 'Cross',
    [STRAVA_ROUTE_SUB_TYPE_TRAIL]: 'Trail',
    [STRAVA_ROUTE_SUB_TYPE_MIXED]: 'Mixed',
};

/**
 * Maps the app's internal route activity string to Strava type/subType numbers.
 */
export function routeActivityToStravaType(routeActivity: string | undefined): {
    type: number;
    subType: number;
} {
    if (routeActivity === 'foot') {
        return { type: STRAVA_ROUTE_TYPE_RUN, subType: STRAVA_ROUTE_SUB_TYPE_MIXED };
    } else if (routeActivity === 'hike') {
        return { type: STRAVA_ROUTE_TYPE_RUN, subType: STRAVA_ROUTE_SUB_TYPE_TRAIL };
    } else if (routeActivity === 'mountain_bike') {
        return { type: STRAVA_ROUTE_TYPE_RIDE, subType: STRAVA_ROUTE_SUB_TYPE_MTB };
    } else if (routeActivity === 'gravel_bike') {
        return { type: STRAVA_ROUTE_TYPE_RIDE, subType: STRAVA_ROUTE_SUB_TYPE_CROSS };
    } else if (routeActivity === 'racing_bike') {
        return { type: STRAVA_ROUTE_TYPE_RIDE, subType: STRAVA_ROUTE_SUB_TYPE_ROAD };
    } else {
        // Default: ride / trail
        return { type: STRAVA_ROUTE_TYPE_RIDE, subType: STRAVA_ROUTE_SUB_TYPE_TRAIL };
    }
}
