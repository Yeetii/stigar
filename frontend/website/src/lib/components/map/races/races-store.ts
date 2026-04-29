import { writable } from 'svelte/store';
import { PMTiles } from 'pmtiles';
import { RACES_PM_TILES_URL } from './races-layer';

export const racesSourceFeatureCount = writable<number | null>(null);

function extractSourceFeatureCount(
    metadata: Record<string, any> | null | undefined
): number | null {
    if (!metadata || typeof metadata !== 'object') return null;

    const directCount = metadata.raceCount ?? metadata.totalRaces ?? metadata.featureCount;
    if (typeof directCount === 'number' && Number.isFinite(directCount)) {
        return directCount;
    }

    const layers = metadata.tilestats?.layers;
    if (Array.isArray(layers)) {
        const trailsLayer = layers.find((layer: any) => layer?.layer === 'trails');
        const tilestatsCount = trailsLayer?.count;
        if (typeof tilestatsCount === 'number' && Number.isFinite(tilestatsCount)) {
            return tilestatsCount;
        }
    }

    return null;
}

export async function ensureRacesMetadataLoaded(): Promise<void> {
    try {
        const p = new PMTiles(RACES_PM_TILES_URL);
        const metadata = (await p.getMetadata()) as Record<string, any> | undefined;
        racesSourceFeatureCount.set(extractSourceFeatureCount(metadata));
    } catch {
        racesSourceFeatureCount.set(null);
    }
}
