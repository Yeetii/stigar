import { writable } from 'svelte/store';

const FIRESTORE_BASE_URL =
    'https://firestore.googleapis.com/v1/projects/live-weather-eefc5/databases/(default)/documents';

const WEBCAMS_API_URL = 'https://api.weather.erikmagnusson.com/fetchWebcams';
const RAINVIEWER_API_URL = 'https://api.rainviewer.com/public/weather-maps.json';

const OBSERVATIONS_REFRESH_MS = 30 * 60 * 1000;
const WEBCAMS_REFRESH_MS = 5 * 60 * 1000;
const RADAR_REFRESH_MS = 5 * 60 * 1000;

// ─── Types ────────────────────────────────────────────────────────────────────

export type WeatherObservation = GeoJSON.Feature<
    GeoJSON.Point,
    {
        name: string | null;
        elevation: number | null;
        temperature_c: number | null;
        windSpeed_ms: number | null;
        windDirection_deg: number | null;
        windGustSpeed_ms: number | null;
        humidity_percent: number | null;
        newSnow24h_cm: number | null;
        snowDepth_cm: number | null;
        visibility_m: number | null;
    }
>;

export type Webcam = {
    url: string;
    location: GeoJSON.Feature<GeoJSON.Point, { url?: string }>;
};

export type RadarTimePath = {
    time: number;
    path: string;
};

export type RadarData = {
    host: string;
    radar: RadarTimePath[];
};

// ─── Stores ──────────────────────────────────────────────────────────────────

export const weatherObservations = writable<WeatherObservation[]>([]);
export const webcamData = writable<Webcam[]>([]);
export const radarData = writable<RadarData | null>(null);
export const currentRadarFrameTime = writable<number | null>(null);
export const showWeatherStations = writable(true);
export const showWebcams = writable(true);
export const showWeatherRadar = writable(true);

// ─── Firestore REST parsing ───────────────────────────────────────────────────

function parseFirestoreValue(value: unknown): unknown {
    if (typeof value !== 'object' || value === null) return null;
    const v = value as Record<string, unknown>;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('mapValue' in v) {
        const mapVal = v.mapValue as { fields?: Record<string, unknown> };
        const result: Record<string, unknown> = {};
        for (const [k, fv] of Object.entries(mapVal.fields ?? {})) {
            result[k] = parseFirestoreValue(fv);
        }
        return result;
    }
    if ('arrayValue' in v) {
        const arrayVal = v.arrayValue as { values?: unknown[] };
        return (arrayVal.values ?? []).map(parseFirestoreValue);
    }
    return null;
}

function parseFirestoreDocument(doc: Record<string, unknown>): WeatherObservation | null {
    const fields = doc.fields as Record<string, unknown> | undefined;
    if (!fields) return null;

    const name = (doc.name as string | undefined)?.split('/').pop() ?? '';
    const geometry =
        'geometry' in fields ? (parseFirestoreValue(fields.geometry) as GeoJSON.Point) : null;
    const properties =
        'properties' in fields
            ? (parseFirestoreValue(fields.properties) as WeatherObservation['properties'])
            : null;

    if (!geometry || !properties) return null;

    return {
        type: 'Feature',
        id: name,
        geometry,
        properties,
    };
}

// ─── Fetch helpers ────────────────────────────────────────────────────────────

async function fetchWeatherObservations(): Promise<void> {
    try {
        const response = await fetch(`${FIRESTORE_BASE_URL}/weatherObservations?pageSize=300`);
        if (!response.ok) return;

        const data = (await response.json()) as { documents?: Record<string, unknown>[] };
        const features = (data.documents ?? [])
            .map(parseFirestoreDocument)
            .filter((f): f is WeatherObservation => f !== null);

        weatherObservations.set(features);
    } catch {
        // Silently ignore fetch errors
    }
}

async function fetchWebcams(): Promise<void> {
    try {
        const response = await fetch(WEBCAMS_API_URL);
        if (!response.ok) return;

        const data = (await response.json()) as Webcam[];
        webcamData.set(data);
    } catch {
        // Silently ignore fetch errors
    }
}

async function fetchRadarData(): Promise<void> {
    try {
        const response = await fetch(RAINVIEWER_API_URL);
        if (!response.ok) return;

        const data = (await response.json()) as {
            host: string;
            radar: { past: RadarTimePath[]; nowcast: RadarTimePath[] };
        };
        radarData.set({
            host: data.host,
            radar: [...data.radar.past, ...data.radar.nowcast],
        });
    } catch {
        // Silently ignore fetch errors
    }
}

// ─── Polling setup ────────────────────────────────────────────────────────────

let observationsInterval: ReturnType<typeof setInterval> | null = null;
let webcamsInterval: ReturnType<typeof setInterval> | null = null;
let radarInterval: ReturnType<typeof setInterval> | null = null;
let initialized = false;

export function initWeatherStore() {
    if (initialized) return;
    initialized = true;

    void fetchWeatherObservations();
    void fetchWebcams();
    void fetchRadarData();

    observationsInterval = setInterval(
        () => void fetchWeatherObservations(),
        OBSERVATIONS_REFRESH_MS
    );
    webcamsInterval = setInterval(() => void fetchWebcams(), WEBCAMS_REFRESH_MS);
    radarInterval = setInterval(() => void fetchRadarData(), RADAR_REFRESH_MS);
}

export function destroyWeatherStore() {
    initialized = false;
    if (observationsInterval !== null) clearInterval(observationsInterval);
    if (webcamsInterval !== null) clearInterval(webcamsInterval);
    if (radarInterval !== null) clearInterval(radarInterval);
    observationsInterval = null;
    webcamsInterval = null;
    radarInterval = null;
    weatherObservations.set([]);
    webcamData.set([]);
    radarData.set(null);
    currentRadarFrameTime.set(null);
}
