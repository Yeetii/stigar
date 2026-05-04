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

## 1  Principles

| Principle | Detail |
|-----------|--------|
| **Standalone service** | The weather backend is a separate deployable unit — its own resource group, its own Bicep module, its own CI workflow. Trailscope points at it but does not own it. Any other map app, mobile app, or data pipeline can consume the same endpoints. |
| **Stable public HTTP API** | All endpoints are plain JSON over HTTPS. No SDK, no Firestore wire protocol, no GCS signed URLs. A single base URL (`PUBLIC_WEATHER_API_URL`) is all a client needs. |
| **Infrastructure as Code** | All Azure resources declared in Bicep, deployed via GitHub Actions with OIDC (no stored credentials). |
| **Same Go code, minimal changes** | The existing Go functions are largely reused; only the storage driver and the trigger/runtime host change. |

---

## 2  Target Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  Azure — resource group  rg-live-weather                     │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Azure Function App  (consumption, Linux, Go)        │   │
│  │                                                      │   │
│  │  Timer triggers (background)                         │   │
│  │    updateSmhi          every 30 min                  │   │
│  │    updateWebcams       every 30 min                  │   │
│  │    updateTrafikverket  every 30 min                  │   │
│  │    updateSkistar       every 30 min                  │   │
│  │                                                      │   │
│  │  HTTP triggers (public read API)                     │   │
│  │    GET /observations   → GeoJSON FeatureCollection   │   │
│  │    GET /webcams        → JSON array of Webcam        │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌───────────────────────┐  ┌────────────────────────────┐  │
│  │  Azure Table Storage  │  │  Azure Blob Storage         │  │
│  │  (weather observations│  │  container: webcams         │  │
│  │   one row per station)│  │  (JPEG images, public read) │  │
│  └───────────────────────┘  └────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘

        ▲  GET /observations          ▲  GET /webcams
        │                             │
   Trailscope                    Any other client
   (weather-store.ts)
```

**Why Table Storage instead of Cosmos DB?**
Each SMHI station is one document, updated in-place every 30 minutes. Table Storage is
significantly cheaper for this access pattern and needs no throughput provisioning. If richer
querying is needed later the schema maps cleanly to Cosmos DB Table API without code changes.

---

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
}
```

Response headers: `Content-Type: application/json`, `Cache-Control: public, max-age=1800`.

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
```

Response headers: `Content-Type: application/json`, `Cache-Control: public, max-age=300`.

Both endpoints return HTTP 200 with an empty collection rather than 4xx/5xx when data is
temporarily unavailable (e.g. source API down between timer runs).

---

## 4  Azure Resources (Bicep)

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
  name: '${storageAccount.name}/default/webcams'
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

## 5  Go Code Changes

The live-weather repository needs three targeted changes; nothing else in the business logic
changes.

### 5.1  Add an Azure storage driver

Create `storage/azure.go` implementing the same interface currently used for GCS/Firestore:

```go
// ObservationStore — write one weather observation
type ObservationStore interface {
    PutObservation(ctx context.Context, id string, obs Observation) error
    ListObservations(ctx context.Context) ([]Observation, error)
}

// WebcamStore — store a webcam image
type WebcamStore interface {
    PutWebcamImage(ctx context.Context, key string, data []byte, contentType string) error
    ListWebcamURLs(ctx context.Context) ([]WebcamEntry, error)
}
```

`storage/azure.go` implements both using:
- `ObservationStore` → Azure Tables SDK (`github.com/Azure/azure-sdk-for-go/sdk/data/aztables`)
- `WebcamStore` → Azure Blob SDK (`github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`)

### 5.2  Replace the runtime host

The existing functions use the GCP Functions framework. Replace `main.go` (or add a new
build target) that uses the
[Azure Functions Go custom handler](https://learn.microsoft.com/azure/azure-functions/functions-custom-handlers)
pattern:

```go
// cmd/azfunc/main.go
func main() {
    mux := http.NewServeMux()
    // HTTP triggers
    mux.HandleFunc("/observations", handleGetObservations)
    mux.HandleFunc("/webcams", handleGetWebcams)
    // Timer triggers are invoked by the host via HTTP too
    mux.HandleFunc("/updateSmhi", handleUpdateSmhi)
    mux.HandleFunc("/updateWebcams", handleUpdateWebcams)
    mux.HandleFunc("/updateTrafikverket", handleUpdateTrafikverket)
    mux.HandleFunc("/updateSkistar", handleUpdateSkistar)

    port := os.Getenv("FUNCTIONS_CUSTOMHANDLER_PORT")
    log.Fatal(http.ListenAndServe(":"+port, mux))
}
```

Each function also needs a small `function.json` descriptor in the Azure Functions v4 format.

### 5.3  Build the binary for Azure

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

## 6  CI/CD Workflow

Add a new workflow file `.github/workflows/live-weather.yml` **in the live-weather
repository** (or a `live-weather/` subdirectory of a future mono-repo):

```yaml
name: Live Weather

on:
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
```

---

## 7  Trailscope Changes (after migration)

Once the Azure backend is live, the only Trailscope change is updating the two constants in
`weather-store.ts`:

```diff
-const FIRESTORE_BASE_URL =
-    'https://firestore.googleapis.com/v1/projects/live-weather-eefc5/databases/(default)/documents';
-const WEBCAMS_API_URL = 'https://api.weather.erikmagnusson.com/fetchWebcams';
+const WEATHER_API_BASE = import.meta.env.PUBLIC_WEATHER_API_URL
+    ?? 'https://func-live-weather-prod.azurewebsites.net/api';
+
+// inside fetchWeatherObservations():
+//   fetch(`${WEATHER_API_BASE}/observations`)
+// inside fetchWebcams():
+//   fetch(`${WEATHER_API_BASE}/webcams`)
```

Add `PUBLIC_WEATHER_API_URL` to `.env.example` and to the CI workflow env block.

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

Total estimated effort: **~5–6 developer-days**.

---

## 9  Using the API from Other Clients

Because the API speaks plain JSON over HTTPS, any client integrates with two fetches:

```ts
// TypeScript example (works in any framework or plain JS)
const BASE = 'https://func-live-weather-prod.azurewebsites.net/api';

const observations = await fetch(`${BASE}/observations`).then(r => r.json());
// → GeoJSON FeatureCollection

const webcams = await fetch(`${BASE}/webcams`).then(r => r.json());
// → Array<{ url: string; location: GeoJSONFeature }>
```

No authentication, no SDK, no vendor-specific library required.

If a client needs radar tiles they continue to use the
[Rainviewer public API](https://www.rainviewer.com/api.html) directly — that is a third-party
service and is not part of this backend.
