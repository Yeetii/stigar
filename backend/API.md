# API Reference

Base URL: `https://peakshunters.erikmagnusson.com/api`

## OpenAPI Source of Truth

Canonical OpenAPI is stored at `API/openapi/openapi.source.json`.

How it is built:
- Pull the generated OpenAPI document from the running Functions app (`/api/openapi/v3.json`).
- Link and augment coverage from `bruno/**/*.bru` requests.

Sync command (run from repo root):
- `npm run openapi:sync`

API endpoint exposing the canonical source file:
- `GET /openapi/source.json`

## Authentication

Authenticated endpoints require a session credential obtained from `POST /{authCode}/login`:
either the `session` cookie or `Authorization: Bearer <sessionToken>`.
Requests without a valid session return `401 Unauthorized`.

---

## Auth

### `POST /{authCode}/login`

Exchange a Strava OAuth authorization code for a session.

**Path params**
| Param | Type | Description |
|---|---|---|
| `authCode` | string | OAuth code from Strava callback |

**Response** `200 OK` `application/json`
Sets a `session` cookie (HttpOnly, SameSite=None, Secure, MaxAge=30 days) and returns the
session token for clients that store it and send `Authorization: Bearer <sessionToken>`.

```ts
{
  userId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  syncStatus: {
    totalActivitiesOnStrava: number | null;
    syncedActivities: number;
    processedActivities: {
      summitedPeaks: number;
      visitedPaths: number;
      visitedAreas: number;
    };
    updatedAtUtc: string | null;
  };
  sessionToken: string;
}
```

**Errors**
- `400` — token exchange failed

---

## User Sync

### `GET /userSync`

🔒 Authenticated

Returns the authenticated user's synced Trailscope snapshot.

**Response** `200 OK` `application/json`
```ts
{
  settings: Array<{
    key: string
    updatedAt: number
    deleted: boolean
    value: unknown | null
  }>
  files: Array<{
    key: string
    updatedAt: number
    deleted: boolean
    value: unknown | null
  }>
}
```

Conflict rule: newest `updatedAt` wins.

### `POST /userSync`

🔒 Authenticated

Accepts local sync changes and returns the merged authoritative snapshot.

**Request body** `application/json`
```ts
{
  settings: Array<{
    key: string
    updatedAt: number
    deleted: boolean
    value: unknown | null
  }>
  files: Array<{
    key: string
    updatedAt: number
    deleted: boolean
    value: unknown | null
  }>
}
```

**Response** `200 OK` `application/json`
Same shape as `GET /userSync`.

---

## Activities

### `GET /activities`

🔒 Authenticated

All activities for the current user that have a polyline, as a GeoJSON FeatureCollection.

**Response** `200 OK` `application/json` — GeoJSON `FeatureCollection`

Each Feature:
```ts
{
  type: "Feature"
  id: string                  // activity ID
  geometry: {
    type: "LineString"
    coordinates: [number, number][]   // [lon, lat]
  }
  properties: {
    id: string
    userId: string
    name: string
    description: string | null
    distance: number | null         // metres
    movingTime: number | null       // seconds
    elapsedTime: number | null      // seconds
    calories: number | null
    totalElevationGain: number | null  // metres
    elevHigh: number | null
    elevLow: number | null
    sportType: string               // e.g. "Run", "TrailRun", "BackcountrySki"
    startDate: string               // ISO 8601
    startDateLocal: string          // ISO 8601
    timezone: string | null
    startLatLng: [number, number] | null
    endLatLng: [number, number] | null
    athleteCount: number | null
    averageSpeed: number | null
    maxSpeed: number | null
  }
}
```

---

## Paths

### `GET /paths/{x}/{y}`

OSM hiking/cycling paths in a slippy tile (zoom 11), fetched from cache or Overpass on first request.

**Path params**
| Param | Type |
|---|---|
| `x` | int |
| `y` | int |

**Response** `200 OK` — GeoJSON `FeatureCollection` of path LineStrings with OSM tags as properties.

---

## Races

### `GET /races/{x}/{y}`

Trail running race routes indexed by slippy tile.

**Path params**
| Param | Type |
|---|---|
| `x` | int |
| `y` | int |

**Query params**
| Param | Type | Default |
|---|---|---|
| `zoom` | int | `8` |

**Response** `200 OK` — GeoJSON `FeatureCollection` of race LineStrings.

---

### `GET /activities/{x}/{y}`

Paths in a slippy tile (zoom 11), same data source as `/paths/{x}/{y}`.

**Path params**
| Param | Type |
|---|---|
| `x` | int |
| `y` | int |

**Response** `200 OK` — GeoJSON `FeatureCollection`

---

### `GET /visitedPaths/{z}/{x}/{y}`

🔒 Authenticated

Paths the current user has visited within the given slippy-map tile. Uses the same z12 shard zoom as highway tiles; request at any zoom and the endpoint resolves to the intersecting z12 tiles.

**Path params**
| Param | Type | Description |
|---|---|---|
| `z` | number | Zoom level |
| `x` | number | Tile X |
| `y` | number | Tile Y |

**Response** `200 OK` `application/json`
```ts
Array<{
  osmId: string           // OSM way id, e.g. "way/123"
  timesVisited: number
  first: string | null    // ISO 8601 date of the first visit
  last: string | null     // ISO 8601 date of the last visit
}>
```

Ordered by `timesVisited` descending.

---

### `GET /tiles/highways/{z}/{x}/{y}.pbf`

OSM highway/trail vector tile (Mapbox Vector Tile, gzip-compressed) served from z12 canonical shards. Request at any zoom: `z < 12` aggregates the intersecting z12 shards via a cached index, `z = 12` serves the canonical shard, `z > 12` serves the parent z12 shard. Highway tiles are rebuilt from OSM data; no authentication is required for normal reads.

**Path params**
| Param | Type | Description |
|---|---|---|
| `z` | int | Zoom level |
| `x` | int | Tile X |
| `y` | int | Tile Y |

**Query params**
| Param | Type | Default | Description |
|---|---|---|---|
| `forceRefresh` | `true` | — | Rebuild the canonical z12 shard behind the tile from Overpass and return the rebuilt tile at the requested zoom. Only allowed for `z >= 14`. Requires a signed-in session. |

**Response** `200 OK` `application/x-protobuf`

Headers:
- `X-Tile-Source-Written-At` — ISO 8601 write time of the shard/index data.
- `X-Tile-Incomplete: true` — set when one or more backing shards are missing; completeness is signaled only by this header.
- `Cache-Control: no-store` on force-refresh or incomplete responses, `public,max-age=60` otherwise.

A `forceRefresh=true` request is allowed for any authenticated user at zoom 14 or higher and rate limited heavily per user and per client IP (`HighwayRefresh:UserLimit` / `HighwayRefresh:UserWindowSeconds`, defaults 3 per 300 s per user; `HighwayRefresh:IpLimit` / `HighwayRefresh:IpWindowSeconds`, defaults 6 per 300 s per IP). Zoom 14+ ensures each tile maps to exactly one canonical z12 parent shard. Each refresh rebuilds the requested z12 shard and rebuilds directly adjacent z12 shards when features touch the shared edge.

**Errors**
- `400` — malformed tile coordinates, or `forceRefresh=true` below zoom 14
- `401` — `forceRefresh=true` without a valid session
- `429` — refresh rate limit exceeded; `Retry-After` gives the seconds to wait

---

### `POST /tiles/highways/refresh`

🔒 Authenticated

Batch version of the highway refresh used by the map right-click "Refresh highways here" action. Accepts up to 64 tiles at zoom 14 or higher, maps each to its canonical z12 parent shard, and refreshes the deduplicated shard set (with the same seam-neighbor rebuild). Costs one rate-limit slot per call, shared with the `forceRefresh` limiter.

**Request body** `application/json`
```ts
{
  tiles: Array<{ z: number; x: number; y: number }>
}
```

**Response** `200 OK` `application/json`
```ts
{
  tiles: Array<{
    z: number
    x: number
    y: number
    refreshed: boolean
    error?: string | null
    sourceWrittenAt?: string | null
  }>
}
```

**Errors**
- `400` — empty `tiles`, more than 64 tiles, invalid tile coordinates, or any tile below zoom 14
- `401` — missing or invalid session
- `429` — refresh rate limit exceeded; `Retry-After` gives the seconds to wait

---

## Peaks

### `GET /peaks`

Peaks near a coordinate, returned as a GeoJSON FeatureCollection.

**Query params**
| Param | Type | Required | Description |
|---|---|---|---|
| `lat` | number | ✓ | Latitude (±90) |
| `lon` | number | ✓ | Longitude (±180) |
| `radius` | number | | Radius in metres, clamped to [40000, 100000] |

**Response** `200 OK` — GeoJSON `FeatureCollection` of peak Points with OSM tags as properties.

**Errors**
- `400` — invalid lat/lon

---

### `GET /peaks/{x}/{y}`

OSM peaks in a slippy tile.

**Path params**
| Param | Type |
|---|---|
| `x` | int |
| `y` | int |

**Query params**
| Param | Type | Default |
|---|---|---|
| `zoom` | int | `11` |

**Response** `200 OK` — GeoJSON `FeatureCollection` of peak Points.

---

### `GET /summitedPeaks`

🔒 Authenticated

All peaks the current user has summited, as a GeoJSON FeatureCollection.

**Response** `200 OK` — GeoJSON `FeatureCollection`

Each Feature is a peak Point with OSM properties plus:
```ts
properties: {
  // ...OSM tags (name, ele, etc.)
  summited: true
  summitsCount: number
  firstAscent: string | undefined   // ISO 8601
  lastAscent: string | undefined    // ISO 8601
}
```

---

### `GET /peaksGroups`

All configured peak groups (e.g. mountain ranges, lists).

**Response** `200 OK` `application/json`
```ts
Array<{
  id: string          // UUID
  parentId: string | null
  name: string
  amountOfPeaks: number
  peakIds: string[]
  boundrary: GeoJSON.Feature | null   // note: intentional spelling in API
}>
```

---

### `GET /gridIndices`

Slippy tile coordinates containing the given peaks.

**Query params**
| Param | Type | Required | Description |
|---|---|---|---|
| `peakIds` | string | ✓ | Comma-separated peak IDs |

**Response** `200 OK` `application/json`
```ts
string[]   // each entry is "x,y"
```

**Errors**
- `400` — missing `peakIds`

---

## Protected Areas

### `GET /protectedAreas/{x}/{y}`

National parks, nature reserves, and protected areas in a slippy tile.

**Path params**
| Param | Type |
|---|---|
| `x` | int |
| `y` | int |

**Query params**
| Param | Type | Default |
|---|---|---|
| `zoom` | int | `8` |

**Response** `200 OK` — GeoJSON `FeatureCollection` of area Polygons/MultiPolygons with OSM tags as properties.

---

### `GET /visitedProtectedAreas`

🔒 Authenticated

All protected areas the current user has visited.

**Response** `200 OK` `application/json`
```ts
Array<{
  areaId: string            // OSM ID, e.g. "relation:2202162" — join against /protectedAreas/{x}/{y}
  name: string
  areaType: string          // "national_park" | "nature_reserve" | "protected_area"
  timesVisited: number
  activityIds: string[]     // sorted ascending
  dates: string[]           // ISO 8601, sorted ascending by activity start date
  wikidata: string | null   // Wikidata QID, e.g. "Q123456"
  wikimediaCommons: string | null
}>
```

Ordered by `timesVisited` descending, then `name` ascending.

---

## Stats

### `GET /summitsStats`

🔒 Authenticated

Aggregated summit statistics for the current user.

**Response** `200 OK` `application/json`
```ts
{
  totalPeaksClimbed: number
  totalPeaksClimbedCategorized: number[]  // 9 entries; index = floor(elevationMetres / 1000)
  mostVisitedPeaks: Array<{
    id: string
    name: string
    count: number
    elevation: number | null
  }>                                      // top 5, ordered by count descending
}
```

---

### `GET /{userId}/skiDays`

Ski day statistics. Requires function API key (`?code=...`).

**Path params**
| Param | Type |
|---|---|
| `userId` | string |

**Query params**
| Param | Type | Description |
|---|---|---|
| `before` | string (ISO 8601) | Filter activities before this date |
| `after` | string (ISO 8601) | Filter activities after this date |

**Response** `200 OK` `application/json`
```ts
{
  alpineSkiDays: number
  backcountrySkiDays: number
  nordicSkiDays: number
  snowboardDays: number
  backcountrySkiElevationGain: number
  alpineSkiVerticalDrop: number
  totalSkiDays: number
}
```

---

### `GET /{userId}/streaks`

Activity streak statistics. Requires function API key (`?code=...`).

**Path params**
| Param | Type |
|---|---|
| `userId` | string |

**Query params**
| Param | Type | Description |
|---|---|---|
| `before` | string (ISO 8601) | Filter activities before this date |
| `after` | string (ISO 8601) | Filter activities after this date |

**Response** `200 OK` `application/json`
```ts
{
  currentActivityStreak: number
  longestActivityStreak: number
  currentRunningStreak: number
  longestRunningStreak: number
  // date fields present but not yet computed
}
```

---

## Explore Tiles

Self-hosted per-user Explorer / Squadrats overlay grid. The read path only serves a cached payload and never computes tiles. Zoom `14` is the standard overlay grid; zoom `17` is the smaller-squares grid. No third-party tile provider is involved.

### `GET /explore/tiles/{userId}`

🔒 Authenticated (session cookie or Bearer token)

Returns the cached overlay payload for the authenticated user. The `userId` path value must match the session user. This route is registered at the root, outside the `/api` base path.

**Path params**
| Param | Type | Description |
|---|---|---|
| `userId` | string | Strava user id; must equal the session user's id |

**Query params**
| Param | Type | Default | Values |
|---|---|---|---|
| `zoom` | int | `14` | `14`, `17` |

**Response** `200 OK` `application/json`
```ts
{
  tiles: Array<{ x: number; y: number }>
  square: { x1: number; y1: number; x2: number; y2: number }
  cluster: Array<{ x: number; y: number }>
  restCluster: Array<{ x: number; y: number }>
}
```

`x`/`y` are integer slippy indices at the requested zoom (z14: 0–16383, z17: 0–131071). `square` is the inclusive bounds of the largest fully filled square of tiles; `cluster` is the largest 4-connected component; `restCluster` is every other component flattened. When no cached payload exists yet, all lists are empty and `square` is zeroed.

**Errors**
- `400` — `zoom` is not `14` or `17`
- `401` — missing or invalid session
- `403` — `userId` does not match the session user

### `POST /admin/explore/backfill`

🔒 Admin only

Bumps the `ActivityExploreTiles` job epoch. The existing five-minute poll then re-enqueues every activity so the per-user tiles and their cached payloads are rebuilt from scratch. No rows are rewritten by this call. This route is registered at the root, outside the `/api` base path.

**Response** `200 OK` `application/json`
```ts
{
  epoch: number   // new epoch value
}
```

**Errors**
- `401` — missing or invalid `x-admin-key` header

---

## Routing

### `POST /route`

Proxy to GraphHopper routing API.

**Request body** `application/json` — GraphHopper route request object

**Response** — GraphHopper response, status code and body passed through verbatim.

### `POST /mcp`

Anonymous remote MCP endpoint exposing `post_graphhopper_route_simple`.

**Request body** `application/json` — MCP JSON-RPC requests

**Transport** — Streamable HTTP / JSON-RPC over POST

**Tool input**
```ts
{
  points: Array<{ lon: number; lat: number }>
  routingType: "foot" | "hike" | "bike" | "mtb" | "racingbike"
}
```

---

## Job Queue

### `DELETE /api/manage/queues/{queueName}`

The legacy admin bulk wipe is disabled. Authorized requests return `409 Conflict` without modifying the queue or job state. Requests without a valid admin key return `401 Unauthorized`.

### `POST /queue/{jobType}`

🔒 Authenticated

Re-queue activity processing jobs for the current user.

**Path params**
| Param | Type | Values |
|---|---|---|
| `jobType` | string | `summits` \| `visitedPaths` \| `visitedAreas` |

**Query params**
| Param | Type | Description |
|---|---|---|
| `startDate` | string (ISO 8601) | Only queue activities on or after this date |
| `endDate` | string (ISO 8601) | Only queue activities on or before this date |

**Response** `200 OK` `application/json`
```ts
number   // count of jobs queued
```

**Errors**
- `400` — unknown `jobType`

---

## Manual Scraping

### `POST /manage/races/scrape/mistral`

🔒 Admin only

Queue a manual scrape job using the Mistral Studio Agent API. The worker writes scraper output into the race organizer document and then triggers race assembly.

**Request body** `application/json`
```ts
{
  "url": "https://example-race-site.com/event/123",
  "name": "Example Ultra"
}
```

**Response** `200 OK` `application/json`
```ts
{
  "eventKey": "example-race-site.com",
  "canonicalUrl": "https://example-race-site.com/event/123"
}
```

**Errors**
- `400` — Invalid request payload or URL
- `401` — Missing or invalid admin key

---

## Strava Routes

### `GET /strava/routes`

🔒 Authenticated (session cookie or Bearer token)

List the authenticated user's Strava routes.

**Response** `200 OK` `application/json`
```ts
Array<{
  id: number
  idStr: string
  name: string
  description: string | null
  distanceMeters: number | null
  elevationGain: number | null
  activityType: string        // e.g. "Run/hike", "Road bike", "Mountain bike", "Gravel bike", "Bike"
  createdAt: string | null    // ISO 8601
  updatedAt: string | null    // ISO 8601
  private: boolean | null
  starred: boolean | null
  summaryPolyline: string | null
}>
```

**Errors**
- `401` — Missing or invalid session

---

### `POST /strava/routes`

🔒 Authenticated (session cookie or Bearer token)

Create a Strava route by uploading a GPX file.

**Query params**
| Param | Type | Required | Description |
|---|---|---|---|
| `name` | string | ✅ | Name for the route on Strava |
| `type` | number | — | `1` = Ride, `2` = Run. Defaults to `2` |
| `subType` | number | — | `1` = Road, `2` = MTB, `3` = Cross, `4` = Trail, `5` = Mixed. Defaults to `4` |
| `description` | string | — | Optional route description |
| `filename` | string | — | Filename for the GPX upload. Defaults to `route.gpx` |

**Request body** `application/octet-stream` — raw GPX file content

**Response** `200 OK` `application/json` — the created Strava route object

**Errors**
- `400` — `name` query parameter is missing
- `401` — Missing or invalid session

---

### `GET /strava/routes/{routeId}/gpx`

🔒 Authenticated (session cookie or Bearer token)

Export a Strava route as a GPX file.

**Path params**
| Param | Type | Description |
|---|---|---|
| `routeId` | string | Strava route ID |

**Response** `200 OK` `application/gpx+xml` — GPX file download (`Content-Disposition: attachment`)

**Errors**
- `401` — Missing or invalid session
- `404` — Route not found

---

### `DELETE /strava/routes/{routeId}`

🔒 Authenticated (session cookie or Bearer token)

Delete a Strava route by ID.

**Path params**
| Param | Type | Description |
|---|---|---|
| `routeId` | string | Strava route ID |

**Response** `204 No Content`

**Errors**
- `401` — Missing or invalid session
- `404` — Route not found

---

## Assemble Race Jobs

### `POST /manage/races/assemble`

🔒 Admin only

Queue assemble jobs for all stored race organizers. Each organizer key is enqueued on the `assembleRace` Hangfire queue so the backend can produce final race documents.

**Response** `200 OK` `application/json`
```ts
number   // count of jobs queued
```

**Errors**
- `401` — Missing or invalid admin key
