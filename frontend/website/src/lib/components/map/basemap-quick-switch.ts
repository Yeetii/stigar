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

export type PreviewStyleInput = string | maplibregl.StyleSpecification | null;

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
    return lookupBasemap(basemapKey) ?? get(customLayers)[basemapKey]?.value ?? basemaps[defaultBasemap];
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
        return (basemapInfo.countryBasemaps as Record<string, string>)[countryCode] ?? basemapInfo.defaultBasemap;
    }

    if (
        previousResolvedBasemap &&
        Object.values(basemapInfo.countryBasemaps).includes(previousResolvedBasemap)
    ) {
        return previousResolvedBasemap;
    }

    return basemapInfo.defaultBasemap;
}

export function getBasemapPreviewStyle(
    basemapKey: string,
    zoom: number,
    lng: number,
    lat: number,
    previousResolvedBasemap: string | null = null
): { resolvedBasemapKey: string; style: PreviewStyleInput } {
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
            style: basemapInfo.includes(maptilerKeyPlaceHolder)
                ? basemapInfo.replaceAll(maptilerKeyPlaceHolder, PUBLIC_MAPTILER_KEY)
                : basemapInfo,
        };
    }

    if (isCompositeBasemapDefinition(basemapInfo)) {
        return { resolvedBasemapKey, style: null };
    }

    return {
        resolvedBasemapKey,
        style: structuredClone(basemapInfo),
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
