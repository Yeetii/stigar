import { writable } from 'svelte/store';
import { settings } from '#lib/logic/settings.js';

const RAINVIEWER_API_URL = 'https://api.rainviewer.com/public/weather-maps.json';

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
        fetchedAt: string | null;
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

export const radarData = writable<RadarData | null>(null);
export const currentRadarFrameTime = writable<number | null>(null);
// null = auto-animate; number = user-selected frame index (pauses animation)
export const manualRadarFrameIndex = settings.manualRadarFrameIndex;
export const showWeatherStations = settings.showWeatherStations;
export const showWebcams = settings.showWebcams;
export const showWeatherRadar = settings.showWeatherRadar;

// ─── Fetch helpers ────────────────────────────────────────────────────────────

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

let radarInterval: ReturnType<typeof setInterval> | null = null;
let initialized = false;

export function initWeatherStore() {
    if (initialized) return;
    initialized = true;

    void fetchRadarData();

    radarInterval = setInterval(() => void fetchRadarData(), RADAR_REFRESH_MS);
}

export function destroyWeatherStore() {
    initialized = false;
    if (radarInterval !== null) clearInterval(radarInterval);
    radarInterval = null;
    radarData.set(null);
    currentRadarFrameTime.set(null);
}
