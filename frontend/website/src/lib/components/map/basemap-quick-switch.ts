import { PUBLIC_MAPTILER_KEY } from '$env/static/public';
import {
    basemaps,
    defaultBasemap,
    isCompositeBasemapDefinition,
    lookupBasemap,
    maptilerKeyPlaceHolder,
    type BasemapId,
} from '$lib/assets/layers';
import { countryBoundariesData } from '$lib/components/map/admin-boundaries/admin-boundaries';
import { findContainingFeature } from '$lib/components/map/geo';
import { isSelected, toggle } from '$lib/components/map/layer-control/utils';
import {
    settings,
    type BasemapQuickSwitchBindings,
    type BasemapQuickSwitchKey,
} from '$lib/logic/settings';
import { get } from 'svelte/store';
import { COMPOSITE_BASEMAP_MIN_ZOOM } from '$lib/components/map/zoom-constants';

export type PreviewStyleInput = maplibregl.StyleSpecification | null;

const previewStyleCache = new Map<string, Promise<maplibregl.StyleSpecification>>();

export { COMPOSITE_BASEMAP_MIN_ZOOM };

const { currentBasemap, previousBasemap, selectedBasemapTree, customLayers } = settings;

export const QUICK_SWITCH_KEYS: BasemapQuickSwitchKey[] = [
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
];

function getBasemapInfo(basemapKey: string) {
    return (
        lookupBasemap(basemapKey) ??
        get(customLayers)[basemapKey]?.value ??
        basemaps[defaultBasemap]
    );
}

export function getCountryCodeAtLocation(lng: number, lat: number) {
    const feature = findContainingFeature(get(countryBoundariesData), lng, lat);
    const properties = feature?.properties as Record<string, unknown> | undefined;
    const alpha2 = properties?.['isO3166-1:alpha2'];
    return typeof alpha2 === 'string' && alpha2.length > 0 ? alpha2 : null;
}

export function resolveBasemapKeyForView(
    basemapKey: string,
    zoom: number,
    lng: number,
    lat: number,
    previousResolvedBasemap: string | null = null
) {
    const basemapInfo = getBasemapInfo(basemapKey);
    if (!isCompositeBasemapDefinition(basemapInfo)) {
        return basemapKey;
    }

    if (zoom < COMPOSITE_BASEMAP_MIN_ZOOM) {
        return basemapInfo.defaultBasemap;
    }

    const countryCode = getCountryCodeAtLocation(lng, lat);
    if (countryCode) {
        return (
            (basemapInfo.countryBasemaps as Record<string, string>)[countryCode] ??
            basemapInfo.defaultBasemap
        );
    }

    if (
        previousResolvedBasemap &&
        Object.values(basemapInfo.countryBasemaps).includes(previousResolvedBasemap)
    ) {
        return previousResolvedBasemap;
    }

    return basemapInfo.defaultBasemap;
}

/**
 * Snaps a lng/lat to the center of the tile that contains it at the given zoom.
 * This keeps preview maps stable — they only change position when the main map
 * crosses a tile boundary, preventing constant tile re-fetches while panning.
 */
export function snapToTileCenter(
    lng: number,
    lat: number,
    zoom: number
): { lng: number; lat: number } {
    const n = Math.pow(2, Math.floor(zoom));
    const tileX = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const tileY = Math.floor(
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
    );
    const centerLng = ((tileX + 0.5) / n) * 360 - 180;
    const centerLat =
        (Math.atan(Math.sinh(Math.PI * (1 - (2 * (tileY + 0.5)) / n))) * 180) / Math.PI;
    return { lng: centerLng, lat: centerLat };
}

/**
 * Returns the lat/lng bounding box [minLng, minLat, maxLng, maxLat] of the
 * tile that contains (lng, lat) at the given integer zoom level.
 * Passing this to MapLibre's fitBounds() guarantees the preview is positioned
 * exactly within a single tile — no floating-point center drift.
 */
export function getPreviewTileBounds(
    lng: number,
    lat: number,
    zoom: number
): [number, number, number, number] {
    const z = Math.floor(zoom);
    const n = Math.pow(2, z);
    const tileX = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const tileY = Math.floor(
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
    );
    const minLng = (tileX / n) * 360 - 180;
    const maxLng = ((tileX + 1) / n) * 360 - 180;
    const maxLat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * tileY) / n))) * 180) / Math.PI;
    const minLat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (tileY + 1)) / n))) * 180) / Math.PI;
    return [minLng, minLat, maxLng, maxLat];
}

function toPreviewStyle(style: maplibregl.StyleSpecification): maplibregl.StyleSpecification {
    const previewStyle = structuredClone(style);
    previewStyle.layers = (previewStyle.layers ?? []).filter((layer) => layer.type !== 'symbol');
    delete previewStyle.glyphs;
    delete previewStyle.sprite;
    return previewStyle;
}

async function getCachedPreviewStyle(styleUrl: string): Promise<maplibregl.StyleSpecification> {
    let cached = previewStyleCache.get(styleUrl);
    if (!cached) {
        cached = fetch(styleUrl)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Preview style fetch failed: ${response.status} ${styleUrl}`);
                }
                return response.json();
            })
            .then((style) => toPreviewStyle(style as maplibregl.StyleSpecification));
        previewStyleCache.set(styleUrl, cached);
    }
    return structuredClone(await cached);
}

export async function getBasemapPreviewStyle(
    basemapKey: string,
    zoom: number,
    lng: number,
    lat: number,
    previousResolvedBasemap: string | null = null
): Promise<{ resolvedBasemapKey: string; style: PreviewStyleInput }> {
    const resolvedBasemapKey = resolveBasemapKeyForView(
        basemapKey,
        zoom,
        lng,
        lat,
        previousResolvedBasemap
    );
    const basemapInfo = getBasemapInfo(resolvedBasemapKey);

    if (typeof basemapInfo === 'string') {
        return {
            resolvedBasemapKey,
            style: await getCachedPreviewStyle(
                basemapInfo.includes(maptilerKeyPlaceHolder)
                    ? basemapInfo.replaceAll(maptilerKeyPlaceHolder, PUBLIC_MAPTILER_KEY)
                    : basemapInfo
            ),
        };
    }

    if (isCompositeBasemapDefinition(basemapInfo)) {
        return { resolvedBasemapKey, style: null };
    }

    return {
        resolvedBasemapKey,
        style: toPreviewStyle(basemapInfo),
    };
}

export function switchToBasemap(basemapKey: string) {
    selectedBasemapTree.update((tree) => {
        if (!isSelected(tree, basemapKey)) {
            toggle(tree, basemapKey);
        }
        return tree;
    });

    previousBasemap.set(get(currentBasemap));
    currentBasemap.set(basemapKey as BasemapId);
}

export function getBoundBasemapEntries(bindings: BasemapQuickSwitchBindings) {
    return QUICK_SWITCH_KEYS.map((key) => ({
        key,
        basemapKey: bindings[key] ?? null,
    })).filter((entry) => entry.basemapKey !== null);
}
