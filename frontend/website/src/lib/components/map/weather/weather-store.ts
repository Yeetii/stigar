import { writable } from 'svelte/store';

const WEATHER_API_BASE =
    import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';
const RAINVIEWER_API_URL = 'https://api.rainviewer.com/public/weather-maps.json';

const OBSERVATIONS_REFRESH_MS = 30 * 60 * 1000;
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
export const radarData = writable<RadarData | null>(null);
export const currentRadarFrameTime = writable<number | null>(null);
// null = auto-animate; number = user-selected frame index (pauses animation)
export const manualRadarFrameIndex = writable<number | null>(null);
export const showWeatherStations = writable(true);
export const showWebcams = writable(true);
export const showWeatherRadar = writable(true);

// ─── Fetch helpers ────────────────────────────────────────────────────────────

async function fetchWeatherObservations(): Promise<void> {
    try {
        const response = await fetch(`${WEATHER_API_BASE}/observations`);
        if (!response.ok) return;

        const data = (await response.json()) as GeoJSON.FeatureCollection<
            GeoJSON.Point,
            WeatherObservation['properties']
        >;
        weatherObservations.set(data.features as WeatherObservation[]);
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
let radarInterval: ReturnType<typeof setInterval> | null = null;
let initialized = false;

export function initWeatherStore() {
    if (initialized) return;
    initialized = true;

    void fetchWeatherObservations();
    void fetchRadarData();

    observationsInterval = setInterval(
        () => void fetchWeatherObservations(),
        OBSERVATIONS_REFRESH_MS
    );
    radarInterval = setInterval(() => void fetchRadarData(), RADAR_REFRESH_MS);
}

export function destroyWeatherStore() {
    initialized = false;
    if (observationsInterval !== null) clearInterval(observationsInterval);
    if (radarInterval !== null) clearInterval(radarInterval);
    observationsInterval = null;
    radarInterval = null;
    weatherObservations.set([]);
    radarData.set(null);
    currentRadarFrameTime.set(null);
}
