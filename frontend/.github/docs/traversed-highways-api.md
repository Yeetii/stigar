# Backend: `GET /api/visitedPaths`

## Purpose

Returns all OSM highway segments (ways) that the authenticated user has traversed based on their recorded activities. The frontend uses this to paint an explored-trails layer on the map.

---

## Endpoint

```
GET /api/visitedPaths
```

### Authentication

Requires an active session. Read the session from the request cookie (the same mechanism used by `summitedPeaks` and `summitsStats`). Return **401** immediately if no valid session is found — the frontend handles this by clearing the session state and hiding the layer.

### Response: 200 OK

Return a GeoJSON `FeatureCollection` of `LineString` features, one per traversed OSM way segment.

```json
{
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "id": "way:123456",
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [11.5, 48.1],
                    [11.5008, 48.1008],
                    [11.5016, 48.1016]
                ]
            },
            "properties": {
                "osmId": "way:123456",
                "highway": "path",
                "name": "Forest trail",
                "distanceMeters": 350
            }
        }
    ]
}
```

#### Feature fields

| Field                       | Type           | Required | Description                                                                                                                |
| --------------------------- | -------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | string         | yes      | Same value as `properties.osmId`. Allows the frontend to deduplicate features by ID.                                       |
| `geometry.type`             | `"LineString"` | yes      | Must be `LineString`. Features with other geometry types are silently dropped by the frontend.                             |
| `geometry.coordinates`      | `[lon, lat][]` | yes      | Ordered array of `[longitude, latitude]` pairs. Do **not** include elevation (z) — the frontend does not use it here.      |
| `properties.osmId`          | string         | yes      | OSM way reference in the format `"way:{wayId}"`, e.g. `"way:123456"`. Used by routing weight integration later.            |
| `properties.highway`        | string         | yes      | OSM `highway` tag value, e.g. `"path"`, `"track"`, `"footway"`.                                                            |
| `properties.name`           | string         | no       | OSM `name` tag when present. Omit or set to `null` for unnamed ways.                                                       |
| `properties.distanceMeters` | number         | yes      | Length of this way segment in metres, rounded to the nearest metre. Used for future area-coverage percentage calculations. |

### Response: 401 Unauthorized

Return when no valid session cookie is present.

```json
{ "message": "Unauthorized" }
```

### Response: 500 Internal Server Error

Return on unexpected backend errors.

---

## Implementation Guide

### Overview

1. Resolve the authenticated user from the session cookie.
2. Load all of the user's recorded activities.
3. For each activity, determine which OSM way segments the GPS track crosses.
4. Deduplicate across activities (a way only needs to appear once).
5. Build and return the GeoJSON FeatureCollection.

### Step 1 — Resolve the user

Use the same session-cookie validation used by `summitedPeaks`. Extract the user ID / Strava athlete ID from the session.

### Step 2 — Load activities

Retrieve all activities for the user from your activity store. Each activity needs at minimum its GPS track as a sequence of `(latitude, longitude)` points.

### Step 3 — Map GPS tracks to OSM ways

For each activity track, find the OSM ways that the track traverses. The recommended approach:

1. **Segment the track** into individual lat/lon pairs.
2. **Query OSM ways** that intersect the bounding box of the track (or segments of it to keep the query manageable). Use the Overpass API or a local OSM database.
3. **Match each OSM way** against the track using a distance threshold (e.g. consider a way "traversed" when the track passes within 15 m of a sufficient fraction of its nodes, or when the track has a point within 15 m for at least 60 % of the way's length).
4. **Collect the OSM way IDs** that satisfy the threshold.

> **Performance note:** For users with many activities, batch the queries by geographic tile rather than processing all activities in a single pass. Cache results per activity so they are not recomputed on every request.

### Step 4 — Deduplicate and enrich

Collect the unique set of OSM way IDs across all activities. For each unique way:

- Fetch or look up its geometry (ordered `[lon, lat]` coordinate sequence).
- Fetch or look up its tags: `highway`, `name` (optional), and compute `distanceMeters` from the coordinate sequence using the Haversine formula.

### Step 5 — Build the response

Assemble the GeoJSON FeatureCollection and return it with `Content-Type: application/json`.

---

## Caching Recommendation

Computing traversed highways is expensive. Cache the result per user:

- **Invalidate** the cache when a new activity is added (webhook or on-next-request TTL).
- A TTL of **1 hour** is a reasonable default.
- Store the serialised GeoJSON in your blob/cache layer keyed by user ID.

---

## Example: Azure Function skeleton (C# / .NET isolated)

```csharp
[Function("VisitedPaths")]
public async Task<HttpResponseData> Run(
    [HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "visitedPaths")]
    HttpRequestData req,
    FunctionContext ctx)
{
    var userId = GetUserIdFromSession(req);  // same helper as summitedPeaks
    if (userId == null)
    {
        var unauthorized = req.CreateResponse(HttpStatusCode.Unauthorized);
        await unauthorized.WriteAsJsonAsync(new { message = "Unauthorized" });
        return unauthorized;
    }

    var traversedWays = await _visitedPathsService.GetTraversedWaysAsync(userId);

    var featureCollection = new
    {
        type = "FeatureCollection",
        features = traversedWays.Select(way => new
        {
            type = "Feature",
            id = way.OsmId,
            geometry = new
            {
                type = "LineString",
                coordinates = way.Coordinates  // IEnumerable<double[]> of [lon, lat]
            },
            properties = new
            {
                osmId = way.OsmId,
                highway = way.Highway,
                name = way.Name,             // null when unnamed — serialiser omits or returns null
                distanceMeters = way.DistanceMeters
            }
        })
    };

    var ok = req.CreateResponse(HttpStatusCode.OK);
    await ok.WriteAsJsonAsync(featureCollection);
    return ok;
}
```

---

## Notes for the frontend integration

- The frontend calls this endpoint **once per session** after login and caches the result in a Svelte store. There is no pagination or viewport-based streaming.
- The frontend **silently drops** any feature that is not a valid `LineString` with `osmId` and `highway` strings, so partial data is safe to return.
- The frontend **auto-clears** the layer and resets its loaded state on sign-out (401 response or explicit logout). No cache-busting header is needed on the client side.
- The frontend **does not refresh** the data while the session is active. If the user adds a new activity, they need to reload the page (or you can add a refresh button in a future iteration).
