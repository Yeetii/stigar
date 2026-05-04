# Live Weather Backend — Azure Migration Plan

> **Current state:** The [live-weather](https://github.com/Yeetii/live-weather) backend runs on
> Google Cloud Functions (Go) with Firestore as the observation store and GCS for webcam images.
> Trailscope talks to it via the Firestore REST API and
> `https://api.weather.erikmagnusson.com/fetchWebcams`.
>
> **Goal:** Migrate that backend to Azure so it lives alongside the rest of the Trailscope
> infrastructure, while keeping the HTTP API generic enough for any other client to consume it
> without knowing anything about Trailscope internals.

---

<<<<<<< HEAD
## 1  Principles

| Principle | Detail |
|-----------|--------|
| **Standalone service** | The weather backend is a separate deployable unit — its own resource group, its own Bicep module, its own CI workflow. Trailscope points at it but does not own it. Any other map app, mobile app, or data pipeline can consume the same endpoints. |
| **Stable public HTTP API** | All endpoints are plain JSON over HTTPS. No SDK, no Firestore wire protocol, no GCS signed URLs. A single base URL (`PUBLIC_WEATHER_API_URL`) is all a client needs. |
| **Infrastructure as Code** | All Azure resources declared in Bicep, deployed via GitHub Actions with OIDC (no stored credentials). |
| **Same Go code, minimal changes** | The existing Go functions are largely reused; only the storage driver and the trigger/runtime host change. |

---

## 2  Target Architecture
=======
## 1 Principles

| Principle                         | Detail                                                                                                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Standalone service**            | The weather backend is a separate deployable unit — its own resource group, its own Bicep module, its own CI workflow. Trailscope points at it but does not own it. Any other map app, mobile app, or data pipeline can consume the same endpoints. |
| **Stable public HTTP API**        | All endpoints are plain JSON over HTTPS. No SDK, no Firestore wire protocol, no GCS signed URLs. A single base URL (`PUBLIC_WEATHER_API_URL`) is all a client needs.                                                                                |
| **Infrastructure as Code**        | All Azure resources declared in Bicep, deployed via GitHub Actions with OIDC (no stored credentials).                                                                                                                                               |
| **Same Go code, minimal changes** | The existing Go functions are largely reused; only the storage driver and the trigger/runtime host change.                                                                                                                                          |

---

## 2 Target Architecture
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

```
┌──────────────────────────────────────────────────────────────┐
│  Azure — resource group  rg-live-weather                     │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Azure Function App  (consumption, Linux, Go)        │   │
│  │                                                      │   │
│  │  Timer triggers (background)                         │   │
│  │    updateSmhi          every 30 min                  │   │
<<<<<<< HEAD
│  │    updateWebcams       every 30 min                  │   │
=======
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
│  │    updateTrafikverket  every 30 min                  │   │
│  │    updateSkistar       every 30 min                  │   │
│  │                                                      │   │
│  │  HTTP triggers (public read API)                     │   │
<<<<<<< HEAD
│  │    GET /observations   → GeoJSON FeatureCollection   │   │
│  │    GET /webcams        → JSON array of Webcam        │   │
=======
│  │    GET /observations          → GeoJSON FeatureCollection  │   │
│  │    GET /observations/{z}/{x}/{y} → GeoJSON (tile-filtered) │   │
│  │    GET /webcams               → GeoJSON FeatureCollection  │   │
│  │    GET /webcams/{z}/{x}/{y}   → GeoJSON (tile-filtered)    │   │
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌───────────────────────┐  ┌────────────────────────────┐  │
│  │  Azure Table Storage  │  │  Azure Blob Storage         │  │
<<<<<<< HEAD
│  │  (weather observations│  │  container: webcams         │  │
│  │   one row per station)│  │  (JPEG images, public read) │  │
=======
│  │  (weather observations│  │  container: webcam-cache    │  │
│  │   one row per station)│  │  (cached webcam metadata +  │  │
│  │                       │  │   JPEG images, public read) │  │
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
│  └───────────────────────┘  └────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘

        ▲  GET /observations          ▲  GET /webcams
        │                             │
   Trailscope                    Any other client
   (weather-store.ts)
```

<<<<<<< HEAD
=======
**Webcam caching model:** Webcam data is fetched on demand, not on a timer. When a client
requests `/webcams`, the handler checks the age of the cached metadata blob. If the cache is
fresh (< 5 min) it is returned immediately. If stale, the handler refreshes the cache from
upstream sources in the background (or inline on first fetch) before responding. If no client
requests webcams for an extended period, the cache simply sits stale — no background work is
done. Images are fetched from upstream providers and stored in Blob Storage at cache-refresh
time.

>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
**Why Table Storage instead of Cosmos DB?**
Each SMHI station is one document, updated in-place every 30 minutes. Table Storage is
significantly cheaper for this access pattern and needs no throughput provisioning. If richer
querying is needed later the schema maps cleanly to Cosmos DB Table API without code changes.

---

<<<<<<< HEAD
## 3  HTTP API Contract

These are the only two endpoints a client ever needs to know.

### `GET /observations`

Returns all current weather station observations as a GeoJSON FeatureCollection. Exactly the
same shape the Trailscope `WeatherObservation` type already describes:

```jsonc
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": "smhi-99450",
      "geometry": { "type": "Point", "coordinates": [18.07, 68.35] },
      "properties": {
        "name": "Kebnekaise",
        "elevation": 1365,
        "temperature_c": -4.2,
        "windSpeed_ms": 8.1,
        "windDirection_deg": 220,
        "windGustSpeed_ms": 12.5,
        "humidity_percent": 87,
        "newSnow24h_cm": 3,
        "snowDepth_cm": 142,
        "visibility_m": 4000
      }
    }
    // ...
  ]
=======
## 3 HTTP API Contract

All endpoints return GeoJSON and support optional tile-based spatial filtering. A client
can request the full global dataset or restrict to a map tile using standard XYZ coordinates.

### `GET /observations` and `GET /observations/{z}/{x}/{y}`

Returns current weather station observations as a GeoJSON FeatureCollection. When tile
parameters are given, only features whose point geometry falls within that tile's bounding
box are included.

```jsonc
{
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "id": "smhi-99450",
            "geometry": { "type": "Point", "coordinates": [18.07, 68.35] },
            "properties": {
                "name": "Kebnekaise",
                "elevation": 1365,
                "temperature_c": -4.2,
                "windSpeed_ms": 8.1,
                "windDirection_deg": 220,
                "windGustSpeed_ms": 12.5,
                "humidity_percent": 87,
                "newSnow24h_cm": 3,
                "snowDepth_cm": 142,
                "visibility_m": 4000,
            },
        },
        // ...
    ],
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
}
```

Response headers: `Content-Type: application/json`, `Cache-Control: public, max-age=1800`.

<<<<<<< HEAD
### `GET /webcams`

Returns the current webcam list:

```jsonc
[
  {
    "url": "https://<storage-account>.blob.core.windows.net/webcams/trafikverket-abc123.jpg",
    "location": {
      "type": "Feature",
      "geometry": { "type": "Point", "coordinates": [18.07, 68.35] },
      "properties": {}
    }
  }
]
=======
### `GET /webcams` and `GET /webcams/{z}/{x}/{y}`

Returns the current webcam list as a GeoJSON FeatureCollection. Each webcam is a Feature
whose geometry is the camera's location. When tile parameters are given, only webcams within
that tile's bounding box are included.

**Cache behaviour:** On each request the handler checks the age of the cached webcam
metadata in Blob Storage. If the cache is fresh (< 5 min) it is returned immediately without
touching any upstream source. If stale, the handler refreshes the cache inline (fetching from
Trafikverket etc. and writing new images + metadata to Blob Storage) before responding. If no
client has requested `/webcams` for a long period, the cache sits stale — no background work
is performed.

```jsonc
{
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "id": "trafikverket-abc123",
            "geometry": { "type": "Point", "coordinates": [18.07, 68.35] },
            "properties": {
                "imageUrl": "https://<storage-account>.blob.core.windows.net/webcam-cache/trafikverket-abc123.jpg",
                "name": "E10 Riksgränsen",
            },
        },
        // ...
    ],
}
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
```

Response headers: `Content-Type: application/json`, `Cache-Control: public, max-age=300`.

<<<<<<< HEAD
Both endpoints return HTTP 200 with an empty collection rather than 4xx/5xx when data is
temporarily unavailable (e.g. source API down between timer runs).

---

## 4  Azure Resources (Bicep)
=======
Both endpoints return HTTP 200 with an empty FeatureCollection rather than 4xx/5xx when data
is temporarily unavailable (e.g. upstream source unreachable during a cache refresh).

---

## 4 Azure Resources (Bicep)
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

Create a new file `infra/live-weather.bicep` (separate from `infra/main.bicep` so it can be
deployed independently or by another repository):

```bicep
targetScope = 'resourceGroup'

@description('Short suffix added to all resource names for uniqueness.')
param suffix string = 'prod'

@description('Azure region for all resources.')
param location string = resourceGroup().location

@description('Tags applied to all resources.')
param tags object = {
  application: 'live-weather'
  managedBy: 'bicep'
}

// ─── Storage account (Table Storage + Blob Storage in one account) ────────────

resource storageAccount 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'stliveweather${suffix}'
  location: location
  tags: tags
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    accessTier: 'Hot'
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: true  // webcam images served directly
    supportsHttpsTrafficOnly: true
  }
}

resource webcamContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
<<<<<<< HEAD
  name: '${storageAccount.name}/default/webcams'
=======
  name: '${storageAccount.name}/default/webcam-cache'
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
  properties: {
    publicAccess: 'Blob'  // images are publicly readable
  }
}

// ─── Application Insights ──────────────────────────────────────────────────────

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-live-weather-${suffix}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' } }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-live-weather-${suffix}'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: workspace.id
  }
}

// ─── Function App (consumption plan) ──────────────────────────────────────────

resource hostingPlan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: 'asp-live-weather-${suffix}'
  location: location
  tags: tags
  sku: { name: 'Y1', tier: 'Dynamic' }
  kind: 'functionapp'
  properties: { reserved: true }  // Linux
}

resource functionApp 'Microsoft.Web/sites@2024-04-01' = {
  name: 'func-live-weather-${suffix}'
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: hostingPlan.id
    siteConfig: {
      linuxFxVersion: 'CUSTOM|1.0'   // Go custom handler
      cors: {
        allowedOrigins: ['*']         // public API; lock down if needed
      }
      appSettings: [
        { name: 'AzureWebJobsStorage', value: storageAccount.properties.primaryEndpoints.blob }
        { name: 'FUNCTIONS_EXTENSION_VERSION', value: '~4' }
        { name: 'FUNCTIONS_WORKER_RUNTIME', value: 'custom' }
        { name: 'APPINSIGHTS_INSTRUMENTATIONKEY', value: appInsights.properties.InstrumentationKey }
        { name: 'STORAGE_ACCOUNT_NAME', value: storageAccount.name }
        { name: 'STORAGE_ACCOUNT_KEY', value: storageAccount.listKeys().keys[0].value }
      ]
    }
    httpsOnly: true
  }
}

// ─── Outputs ──────────────────────────────────────────────────────────────────

output functionAppHostname string = functionApp.properties.defaultHostName
output storageAccountName string = storageAccount.name
```

A matching `infra/live-weather.bicepparam` holds environment-specific overrides (suffix,
tags, etc.).

---

<<<<<<< HEAD
## 5  Go Code Changes
=======
## 5 Go Code Changes
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

The live-weather repository needs three targeted changes; nothing else in the business logic
changes.

<<<<<<< HEAD
### 5.1  Add an Azure storage driver
=======
### 5.1 Add an Azure storage driver
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

Create `storage/azure.go` implementing the same interface currently used for GCS/Firestore:

```go
<<<<<<< HEAD
// ObservationStore — write one weather observation
=======
// ObservationStore — write and read weather observations
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
type ObservationStore interface {
    PutObservation(ctx context.Context, id string, obs Observation) error
    ListObservations(ctx context.Context) ([]Observation, error)
}

<<<<<<< HEAD
// WebcamStore — store a webcam image
type WebcamStore interface {
    PutWebcamImage(ctx context.Context, key string, data []byte, contentType string) error
    ListWebcamURLs(ctx context.Context) ([]WebcamEntry, error)
=======
// WebcamCache — demand-fetched webcam store with staleness check
type WebcamCache interface {
    // Age returns how long ago the cache was last written, or a sentinel
    // value indicating the cache is empty.
    Age(ctx context.Context) (time.Duration, error)
    // Refresh fetches fresh webcam data from upstream providers, stores
    // images as blobs, and writes a metadata JSON blob.
    Refresh(ctx context.Context) error
    // List returns the current cached webcam entries regardless of age.
    List(ctx context.Context) ([]WebcamEntry, error)
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
}
```

`storage/azure.go` implements both using:
<<<<<<< HEAD
- `ObservationStore` → Azure Tables SDK (`github.com/Azure/azure-sdk-for-go/sdk/data/aztables`)
- `WebcamStore` → Azure Blob SDK (`github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`)

### 5.2  Replace the runtime host
=======

- `ObservationStore` → Azure Tables SDK (`github.com/Azure/azure-sdk-for-go/sdk/data/aztables`)
- `WebcamCache` → Azure Blob SDK (`github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`);
  metadata stored as a single JSON blob `webcam-cache/index.json` with a `Last-Modified`
  header used for staleness checks; images stored alongside it as
  `webcam-cache/<provider>-<id>.jpg`.

### 5.2 Replace the runtime host
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

The existing functions use the GCP Functions framework. Replace `main.go` (or add a new
build target) that uses the
[Azure Functions Go custom handler](https://learn.microsoft.com/azure/azure-functions/functions-custom-handlers)
pattern:

```go
// cmd/azfunc/main.go
func main() {
    mux := http.NewServeMux()
<<<<<<< HEAD
    // HTTP triggers
    mux.HandleFunc("/observations", handleGetObservations)
    mux.HandleFunc("/webcams", handleGetWebcams)
    // Timer triggers are invoked by the host via HTTP too
    mux.HandleFunc("/updateSmhi", handleUpdateSmhi)
    mux.HandleFunc("/updateWebcams", handleUpdateWebcams)
=======
    // HTTP triggers — global datasets
    mux.HandleFunc("/observations", handleGetObservations)
    mux.HandleFunc("/webcams", handleGetWebcams)
    // HTTP triggers — tile-filtered datasets ({z}/{x}/{y} parsed from path)
    mux.HandleFunc("/observations/", handleGetObservationsTile)
    mux.HandleFunc("/webcams/", handleGetWebcamsTile)
    // Timer triggers are invoked by the host via HTTP too
    mux.HandleFunc("/updateSmhi", handleUpdateSmhi)
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
    mux.HandleFunc("/updateTrafikverket", handleUpdateTrafikverket)
    mux.HandleFunc("/updateSkistar", handleUpdateSkistar)

    port := os.Getenv("FUNCTIONS_CUSTOMHANDLER_PORT")
    log.Fatal(http.ListenAndServe(":"+port, mux))
}
```

<<<<<<< HEAD
Each function also needs a small `function.json` descriptor in the Azure Functions v4 format.

### 5.3  Build the binary for Azure
=======
`handleGetWebcams` and `handleGetWebcamsTile` both apply the stale-while-revalidate logic:

```go
func handleGetWebcams(w http.ResponseWriter, r *http.Request) {
    age, _ := webcamCache.Age(r.Context())
    if age > 5*time.Minute {
        // refresh inline — caller waits but cache is warm for next request
        webcamCache.Refresh(r.Context())
    }
    entries, _ := webcamCache.List(r.Context())
    writeGeoJSON(w, toFeatureCollection(entries), 300)
}
```

Tile handlers parse `{z}/{x}/{y}` from the URL path, compute the bounding box via standard
Web Mercator maths, and filter the feature list before writing the response.

Each function also needs a small `function.json` descriptor in the Azure Functions v4 format.

### 5.3 Build the binary for Azure
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

```dockerfile
# build stage
FROM golang:1.23 AS builder
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o handler ./cmd/azfunc

# deployment artifact — just the binary + function descriptors
FROM scratch
COPY --from=builder /src/handler /handler
```

The compiled `handler` binary is what gets zipped and deployed via `func azure functionapp
publish` or the GitHub Actions workflow.

---

<<<<<<< HEAD
## 6  CI/CD Workflow
=======
## 6 CI/CD Workflow
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

Add a new workflow file `.github/workflows/live-weather.yml` **in the live-weather
repository** (or a `live-weather/` subdirectory of a future mono-repo):

```yaml
name: Live Weather

on:
<<<<<<< HEAD
  push:
    branches: [main]

permissions:
  id-token: write
  contents: read

env:
  AZURE_RESOURCE_GROUP: rg-live-weather
  AZURE_FUNCTION_APP: func-live-weather-prod
  AZURE_LOCATION: westeurope

jobs:
  build_and_deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5

      - uses: actions/setup-go@v5
        with:
          go-version: '1.23'

      - name: Build binary
        run: CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o handler ./cmd/azfunc

      - name: Azure login
        uses: azure/login@v2
        with:
          client-id: ${{ secrets.AZURE_CLIENT_ID }}
          tenant-id: ${{ secrets.AZURE_TENANT_ID }}
          subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}

      - name: Deploy infrastructure
        run: |
          az group create --name "$AZURE_RESOURCE_GROUP" --location "$AZURE_LOCATION"
          az deployment group create \
            --resource-group "$AZURE_RESOURCE_GROUP" \
            --template-file infra/live-weather.bicep \
            --parameters infra/live-weather.bicepparam

      - name: Package and deploy function
        run: |
          zip -j deploy.zip handler host.json
          az functionapp deployment source config-zip \
            --resource-group "$AZURE_RESOURCE_GROUP" \
            --name "$AZURE_FUNCTION_APP" \
            --src deploy.zip
=======
    push:
        branches: [main]

permissions:
    id-token: write
    contents: read

env:
    AZURE_RESOURCE_GROUP: rg-live-weather
    AZURE_FUNCTION_APP: func-live-weather-prod
    AZURE_LOCATION: westeurope

jobs:
    build_and_deploy:
        runs-on: ubuntu-latest
        steps:
            - uses: actions/checkout@v5

            - uses: actions/setup-go@v5
              with:
                  go-version: '1.23'

            - name: Build binary
              run: CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o handler ./cmd/azfunc

            - name: Azure login
              uses: azure/login@v2
              with:
                  client-id: ${{ secrets.AZURE_CLIENT_ID }}
                  tenant-id: ${{ secrets.AZURE_TENANT_ID }}
                  subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}

            - name: Deploy infrastructure
              run: |
                  az group create --name "$AZURE_RESOURCE_GROUP" --location "$AZURE_LOCATION"
                  az deployment group create \
                    --resource-group "$AZURE_RESOURCE_GROUP" \
                    --template-file infra/live-weather.bicep \
                    --parameters infra/live-weather.bicepparam

            - name: Package and deploy function
              run: |
                  zip -j deploy.zip handler host.json
                  az functionapp deployment source config-zip \
                    --resource-group "$AZURE_RESOURCE_GROUP" \
                    --name "$AZURE_FUNCTION_APP" \
                    --src deploy.zip
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
```

---

<<<<<<< HEAD
## 7  Trailscope Changes (after migration)
=======
## 7 Trailscope Changes (after migration)
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

Once the Azure backend is live, the only Trailscope change is updating the two constants in
`weather-store.ts`:

```diff
-const FIRESTORE_BASE_URL =
-    'https://firestore.googleapis.com/v1/projects/live-weather-eefc5/databases/(default)/documents';
-const WEBCAMS_API_URL = 'https://api.weather.erikmagnusson.com/fetchWebcams';
+const WEATHER_API_BASE = import.meta.env.PUBLIC_WEATHER_API_URL
+    ?? 'https://func-live-weather-prod.azurewebsites.net/api';
+
<<<<<<< HEAD
+// inside fetchWeatherObservations():
+//   fetch(`${WEATHER_API_BASE}/observations`)
+// inside fetchWebcams():
+//   fetch(`${WEATHER_API_BASE}/webcams`)
=======
+// inside fetchWeatherObservations(tile?):
+//   const path = tile ? `/observations/${tile.z}/${tile.x}/${tile.y}` : '/observations';
+//   fetch(`${WEATHER_API_BASE}${path}`)
+// inside fetchWebcams(tile?):
+//   const path = tile ? `/webcams/${tile.z}/${tile.x}/${tile.y}` : '/webcams';
+//   fetch(`${WEATHER_API_BASE}${path}`)
+//   // response is now GeoJSON FeatureCollection, not a plain array
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
```

Add `PUBLIC_WEATHER_API_URL` to `.env.example` and to the CI workflow env block.

<<<<<<< HEAD
The `parseFirestoreDocument` helper and all the Firestore-specific wire-format parsing in
`weather-store.ts` can then be deleted — the Azure endpoint returns plain GeoJSON directly.

---

## 8  Migration Steps (ordered)

| Step | Owner | Effort |
|------|-------|--------|
| 1. Add `storage/azure.go` to live-weather repo | live-weather | ~2 days |
| 2. Add `cmd/azfunc/main.go` + `function.json` descriptors | live-weather | ~1 day |
| 3. Write `infra/live-weather.bicep` | live-weather / Trailscope | ~0.5 day |
| 4. Add CI workflow to live-weather | live-weather | ~0.5 day |
| 5. Shadow-run: deploy Azure backend alongside GCP, verify data | ops | ~1 day |
| 6. Update `PUBLIC_WEATHER_API_URL` in Trailscope `.env` + CI | Trailscope | ~0.5 hour |
| 7. Delete Firestore/GCS parsing from `weather-store.ts` | Trailscope | ~0.5 hour |
| 8. Decommission GCP project | ops | ~0.5 day |
=======
The `parseFirestoreDocument` helper, all Firestore-specific wire-format parsing, and the
old webcam array-to-feature mapping in `weather-store.ts` can then be deleted — both Azure
endpoints return plain GeoJSON directly.

---

## 8 Migration Steps (ordered)

| Step                                                                          | Owner                     | Effort    |
| ----------------------------------------------------------------------------- | ------------------------- | --------- |
| 1. Add `storage/azure.go` to live-weather repo (obs + webcam cache)           | live-weather              | ~2 days   |
| 2. Add `cmd/azfunc/main.go` + `function.json` descriptors (incl. tile routes) | live-weather              | ~1 day    |
| 3. Write `infra/live-weather.bicep`                                           | live-weather / Trailscope | ~0.5 day  |
| 4. Add CI workflow to live-weather                                            | live-weather              | ~0.5 day  |
| 5. Shadow-run: deploy Azure backend alongside GCP, verify data                | ops                       | ~1 day    |
| 6. Update `PUBLIC_WEATHER_API_URL` in Trailscope `.env` + CI                  | Trailscope                | ~0.5 hour |
| 7. Delete Firestore/GCS parsing from `weather-store.ts`                       | Trailscope                | ~0.5 hour |
| 8. Decommission GCP project                                                   | ops                       | ~0.5 day  |
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

Total estimated effort: **~5–6 developer-days**.

---

<<<<<<< HEAD
## 9  Using the API from Other Clients

Because the API speaks plain JSON over HTTPS, any client integrates with two fetches:
=======
## 9 Using the API from Other Clients

Because the API speaks plain GeoJSON over HTTPS, any client integrates with two fetches.
Tile endpoints are optional — use them to avoid receiving the full global dataset when only a
small map viewport is visible:
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)

```ts
// TypeScript example (works in any framework or plain JS)
const BASE = 'https://func-live-weather-prod.azurewebsites.net/api';

<<<<<<< HEAD
const observations = await fetch(`${BASE}/observations`).then(r => r.json());
// → GeoJSON FeatureCollection

const webcams = await fetch(`${BASE}/webcams`).then(r => r.json());
// → Array<{ url: string; location: GeoJSONFeature }>
=======
// Full global dataset
const observations = await fetch(`${BASE}/observations`).then((r) => r.json());
// → GeoJSON FeatureCollection

const webcams = await fetch(`${BASE}/webcams`).then((r) => r.json());
// → GeoJSON FeatureCollection

// Tile-filtered (zoom 6, tile 34/18)
const tileObs = await fetch(`${BASE}/observations/6/34/18`).then((r) => r.json());
const tileWebcams = await fetch(`${BASE}/webcams/6/34/18`).then((r) => r.json());
>>>>>>> ee130eed (feat: implement weather overlay controls and sub-toggle button functionality)
```

No authentication, no SDK, no vendor-specific library required.

If a client needs radar tiles they continue to use the
[Rainviewer public API](https://www.rainviewer.com/api.html) directly — that is a third-party
service and is not part of this backend.
