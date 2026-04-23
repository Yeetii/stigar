import { writable } from 'svelte/store';
import { PMTiles } from 'pmtiles';

const RACES_PM_TILES_URL =
    'https://cosmoslocalstorage.blob.core.windows.net/race-tiles/production/trails.pmtiles';

let racesPMTiles: PMTiles | null = null;
let racesPMTilesLoading: Promise<void> | null = null;
let racesMetadataLoading: Promise<void> | null = null;

export const racesSourceFeatureCount = writable<number | null>(null);

async function getRacesPMTiles(): Promise<PMTiles> {
    if (racesPMTiles) return racesPMTiles;
    if (!racesPMTilesLoading) {
        racesPMTiles = new PMTiles(RACES_PM_TILES_URL);
        racesPMTilesLoading = racesPMTiles
            .getHeader()
            .then(() => undefined)
            .catch((error) => {
                racesPMTiles = null;
                racesPMTilesLoading = null;
                throw error;
            });
    }
    await racesPMTilesLoading;
    return racesPMTiles!;
}

function extractSourceFeatureCount(metadata: Record<string, any> | null | undefined): number | null {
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

export function ensureRacesMetadataLoaded(): Promise<void> {
    if (!racesMetadataLoading) {
        racesMetadataLoading = (async () => {
            try {
                const pmtiles = await getRacesPMTiles();
                const metadata = (await pmtiles.getMetadata()) as Record<string, any> | undefined;
                racesSourceFeatureCount.set(extractSourceFeatureCount(metadata));
            } catch {
                racesSourceFeatureCount.set(null);
            }
        })();
    }
    return racesMetadataLoading;
}
