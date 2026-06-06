import { get } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import peakNormalIconUrl from '$lib/assets/peak-normal.svg';
import peakNormalSummitedIconUrl from '$lib/assets/peak-normal-summited.svg';
import peakRegionIconUrl from '$lib/assets/peak-region.svg';
import peakRegionSummitedIconUrl from '$lib/assets/peak-region-summited.svg';
import peakCountryIconUrl from '$lib/assets/peak-country.svg';
import peakCountrySummitedIconUrl from '$lib/assets/peak-country-summited.svg';
import { regionBoundariesData } from '$lib/components/map/admin-boundaries/admin-boundaries';
import { MapPopup } from '$lib/components/map/map-popup';
import {
    ensurePeaksForIds,
    ensurePeaksNear,
    getSelectedPeakIds,
    peakGroups,
    peaksData,
    selectedPeakGroupIds,
    summitedPeaksData,
} from './peaks-store';
import { settings } from '$lib/logic/settings';
import {
    getPeakElevation,
    getPeakOsmId,
    getPeakOsmPath,
    getPeakTags,
    type PeakFeatureProperties,
} from './peak-poi-details';
import { focusPeakFeature } from '$lib/components/map/map-focus';
import { PEAKS_TILE_ZOOM, PEAKS_MIN_FETCH_ZOOM } from '$lib/components/map/zoom-constants';
const LABEL_TEXT_COLOR = '#0f172a';
const LABEL_HALO_COLOR = 'rgba(255, 255, 255, 0.96)';
const SOURCE_IDS = {
    peaks: 'peaks',
    summitedPeaks: 'summited-peaks',
} as const;
const LAYER_IDS = {
    peaks: 'peaks',
    peaksClusters: 'peaks-clusters',
    peaksClusterCount: 'peaks-cluster-count',
    summitedPeaks: 'summited-peaks',
    summitedPeaksClusters: 'summited-peaks-clusters',
    summitedPeaksClusterCount: 'summited-peaks-cluster-count',
} as const;

const UNSUMMITED_PEAK_LAYER_IDS = [LAYER_IDS.peaks] as const;

export class PeaksLayer {
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: MapPopup;

    unsubscribes: (() => void)[] = [];
    queryIfNeededBinded = this.queryIfNeeded.bind(this);
    updateBinded = this.update.bind(this);
    handlePeakClickBinded = this.handlePeakClick.bind(this);
    handleClusterClickBinded = this.handleClusterClick.bind(this);
    handleMouseEnterBinded = this.handleMouseEnter.bind(this);
    handleMouseLeaveBinded = this.handleMouseLeave.bind(this);

    constructor(map: maplibregl.Map, layerEventManager: MapLayerEventManager) {
        this.map = map;
        this.layerEventManager = layerEventManager;
        this.popup = new MapPopup(map, {
            closeButton: false,
            focusAfterOpen: false,
            maxWidth: undefined,
            offset: 18,
            hideOnMouseMove: false,
        });
    }

    add() {
        this.map.on('moveend', this.queryIfNeededBinded);
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(peaksData.subscribe(this.updateBinded));
        this.unsubscribes.push(summitedPeaksData.subscribe(this.updateBinded));
        this.unsubscribes.push(settings.showPeaks.subscribe(this.updateBinded));
        this.unsubscribes.push(
            selectedPeakGroupIds.subscribe(() => {
                void this.loadSelectedGroupPeaks();
                this.update();
            })
        );
        this.unsubscribes.push(peakGroups.subscribe(this.updateBinded));
        this.unsubscribes.push(regionBoundariesData.subscribe(this.updateBinded));

        for (const layerId of [...UNSUMMITED_PEAK_LAYER_IDS, LAYER_IDS.summitedPeaks]) {
            this.layerEventManager.on('click', layerId, this.handlePeakClickBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded, {
                blockInRoutingMode: true,
            });
        }

        for (const layerId of [LAYER_IDS.peaksClusters, LAYER_IDS.summitedPeaksClusters]) {
            this.layerEventManager.on('click', layerId, this.handleClusterClickBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded, {
                blockInRoutingMode: true,
            });
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded, {
                blockInRoutingMode: true,
            });
        }

        this.update();
        this.queryIfNeeded();
    }

    queryIfNeeded() {
        if (this.map.getZoom() < PEAKS_MIN_FETCH_ZOOM) return;

        ensurePeaksNear(this.map.getCenter());
    }

    update() {
        this.loadIcons();

        const showPeaks = get(settings.showPeaks);
        const peaks = get(peaksData);
        const summited = get(summitedPeaksData);
        const allowedPeakIds = getAllowedPeakIds();
        const filteredSummited = filterFeatureCollectionByIds(summited, allowedPeakIds);

        const summitedIds = new Set(filteredSummited.features.map((feature) => feature.id));
        const filteredPeaks = filterFeatureCollectionByIds(peaks, allowedPeakIds);
        const unsummitedPeaks: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: filteredPeaks.features.filter((feature) => !summitedIds.has(feature.id)),
        };

        const regionData = get(regionBoundariesData);
        const regionTallestIds = extractRegionTallestPeakIds(regionData);
        const countryTallestIds = extractCountryTallestPeakIds(regionData);

        const taggedUnsummited: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: unsummitedPeaks.features.map((f) =>
                tagWithTier(f, regionTallestIds, countryTallestIds)
            ),
        };
        const taggedSummited: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: filteredSummited.features.map((f) =>
                tagWithTier(f, regionTallestIds, countryTallestIds)
            ),
        };

        const unsummitedIconExpr = [
            'case',
            ['==', ['get', 'peakTier'], 'country'],
            'peak-country-icon',
            ['==', ['get', 'peakTier'], 'region'],
            'peak-region-icon',
            'peak-normal-icon',
        ] as unknown as string;
        const summitedIconExpr = [
            'case',
            ['==', ['get', 'peakTier'], 'country'],
            'peak-country-summited-icon',
            ['==', ['get', 'peakTier'], 'region'],
            'peak-region-summited-icon',
            'peak-normal-summited-icon',
        ] as unknown as string;

        try {
            this.setSource(SOURCE_IDS.peaks, taggedUnsummited);
            this.setPeakLayer(LAYER_IDS.peaks, SOURCE_IDS.peaks, unsummitedIconExpr, 8, undefined, {
                prioritizeElevation: true,
            });

            this.setSource(SOURCE_IDS.summitedPeaks, taggedSummited, {
                cluster: true,
                clusterMaxZoom: 8,
                clusterRadius: 40,
            });
            this.setSummitedClusterLayer(
                SOURCE_IDS.summitedPeaks,
                LAYER_IDS.summitedPeaksClusters,
                'peak-normal-summited-icon'
            );
            this.setPeakLayer(LAYER_IDS.summitedPeaks, SOURCE_IDS.summitedPeaks, summitedIconExpr);
            this.setVisibility([...UNSUMMITED_PEAK_LAYER_IDS], showPeaks);
            this.setVisibility(
                [LAYER_IDS.summitedPeaks, LAYER_IDS.summitedPeaksClusters],
                showPeaks
            );
        } catch {
            // Map not ready
        }
    }

    setVisibility(layerIds: string[], visible: boolean) {
        for (const layerId of layerIds) {
            if (this.map.getLayer(layerId)) {
                this.map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
            }
        }
    }

    setSource(id: string, data: GeoJSON.FeatureCollection, extra?: object) {
        const source = this.map.getSource(id) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            this.map.addSource(id, { type: 'geojson', data, ...extra });
        }
    }

    setPeakLayer(
        id: string,
        source: string,
        icon: string,
        minzoom = 5,
        filter?: any,
        options?: { prioritizeElevation?: boolean }
    ) {
        if (!this.map.getLayer(id)) {
            this.map.addLayer(
                {
                    id,
                    type: 'symbol',
                    source,
                    minzoom,
                    filter: filter
                        ? (['all', ['!', ['has', 'point_count']], filter] as any)
                        : ['!', ['has', 'point_count']],
                    layout: {
                        'icon-image': icon,
                        'icon-size': 0.75,
                        'icon-allow-overlap': options?.prioritizeElevation ? false : true,
                        'icon-ignore-placement': options?.prioritizeElevation ? false : true,
                        'symbol-sort-key': options?.prioritizeElevation
                            ? ['*', -1, ['to-number', ['get', 'elevation'], 0]]
                            : 0,
                        'text-field': [
                            'format',
                            ['coalesce', ['get', 'name'], 'Unknown peak'],
                            {},
                            ['case', ['has', 'elevation'], '\n', ''],
                            {},
                            [
                                'case',
                                ['has', 'elevation'],
                                ['concat', ['to-string', ['get', 'elevation']], ' m'],
                                '',
                            ],
                            { 'font-scale': 0.82 },
                        ],
                        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 12, 14, 13],
                        'text-offset': [0, 1.35],
                        'text-anchor': 'top',
                        'text-allow-overlap': options?.prioritizeElevation ? false : true,
                        'text-ignore-placement': options?.prioritizeElevation ? false : true,
                        'text-optional': options?.prioritizeElevation ? false : true,
                        'text-font': ['Noto Sans Regular'],
                    },
                    paint: {
                        'text-color': LABEL_TEXT_COLOR,
                        'text-halo-color': LABEL_HALO_COLOR,
                        'text-halo-width': 1.25,
                        'text-halo-blur': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.peaks
            );
        }
    }

    setSummitedClusterLayer(source: string, clusterLayerId: string, icon: string) {
        if (!this.map.getLayer(clusterLayerId)) {
            this.map.addLayer(
                {
                    id: clusterLayerId,
                    type: 'symbol',
                    source,
                    filter: ['has', 'point_count'],
                    layout: {
                        'icon-image': icon,
                        'icon-size': 0.75,
                        'icon-allow-overlap': true,
                        'icon-ignore-placement': true,
                        'text-field': ['to-string', ['get', 'point_count']],
                        'text-size': 16,
                        'text-font': ['Noto Sans Bold'],
                        'text-offset': [0, 0.2],
                        'text-anchor': 'center',
                    },
                    paint: {
                        'text-color': '#ffffff',
                        'text-halo-color': '#000000',
                        'text-halo-width': 1.5,
                        'text-halo-blur': 0.35,
                    },
                },
                ANCHOR_LAYER_KEY.peaks
            );
        }
    }

    setClusterLayers(source: string, clusterLayerId: string, labelLayerId: string, color: string) {
        if (!this.map.getLayer(clusterLayerId)) {
            this.map.addLayer(
                {
                    id: clusterLayerId,
                    type: 'circle',
                    source,
                    filter: ['has', 'point_count'],
                    paint: {
                        'circle-color': color,
                        'circle-opacity': 0.82,
                        'circle-radius': ['step', ['get', 'point_count'], 18, 10, 22, 50, 28],
                        'circle-stroke-color': '#ffffff',
                        'circle-stroke-width': 2,
                    },
                },
                ANCHOR_LAYER_KEY.peaks
            );
        }

        if (!this.map.getLayer(labelLayerId)) {
            this.map.addLayer(
                {
                    id: labelLayerId,
                    type: 'symbol',
                    source,
                    filter: ['has', 'point_count'],
                    layout: {
                        'text-field': ['to-string', ['get', 'point_count']],
                        'text-size': 12,
                        'text-font': ['Noto Sans Bold'],
                    },
                    paint: {
                        'text-color': '#ffffff',
                        'text-halo-color': '#000000',
                        'text-halo-width': 1.5,
                    },
                },
                ANCHOR_LAYER_KEY.peaks
            );
        }
    }

    handlePeakClick(event: maplibregl.MapLayerMouseEvent) {
        const features = (event.features ?? []).filter(
            (feature) => feature.geometry?.type === 'Point'
        );
        if (features.length === 0) return;
        (event.originalEvent as any).__mapLayerConsumed = true;

        const peakItems = features.map((feature) => {
            const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates;
            const properties = (feature.properties ?? {}) as PeakFeatureProperties;
            const osmId = getPeakOsmId(feature);
            return {
                item: {
                    _type: 'peak',
                    id: String(feature.id ?? `${lng},${lat}`),
                    osmId,
                    osmPath: getPeakOsmPath(osmId, properties),
                    lat,
                    lon: lng,
                    name: properties.name,
                    country: properties.country,
                    elevation: getPeakElevation(properties),
                    summitsCount: properties.summitsCount,
                    firstAscent: properties.firstAscent,
                    lastAscent: properties.lastAscent,
                    summited: feature.layer.id === LAYER_IDS.summitedPeaks,
                    tags: getPeakTags(properties),
                },
            };
        });

        focusPeakFeature(this.map, features[0]);

        if (peakItems.length === 1) {
            this.popup.setItem(peakItems[0], { pinned: true });
        } else {
            this.popup.setItem(
                { item: peakItems[0].item, items: peakItems, itemIndex: 0 },
                { pinned: true }
            );
        }
    }

    handleClusterClick(event: maplibregl.MapLayerMouseEvent) {
        const feature = event.features?.[0];
        if (!feature) return;

        const geometry = feature.geometry;
        if (geometry.type !== 'Point') return;

        const [lng, lat] = geometry.coordinates;
        this.map.easeTo({
            center: [lng, lat],
            zoom: Math.min(this.map.getZoom() + 2, 14),
            duration: 700,
        });
    }

    handleMouseEnter() {
        this.map.getCanvas().style.cursor = 'pointer';
    }

    handleMouseLeave() {
        this.map.getCanvas().style.cursor = '';
    }

    loadIcons() {
        this.loadIcon('peak-normal-icon', peakNormalIconUrl);
        this.loadIcon('peak-normal-summited-icon', peakNormalSummitedIconUrl);
        this.loadIcon('peak-region-icon', peakRegionIconUrl);
        this.loadIcon('peak-region-summited-icon', peakRegionSummitedIconUrl);
        this.loadIcon('peak-country-icon', peakCountryIconUrl);
        this.loadIcon('peak-country-summited-icon', peakCountrySummitedIconUrl);
    }

    loadIcon(id: string, url: string) {
        if (this.map.hasImage(id)) return;

        const img = new Image();
        img.onload = () => {
            if (!this.map.hasImage(id)) {
                this.map.addImage(id, img);
            }
        };
        img.src = url;
    }

    remove() {
        this.map.off('moveend', this.queryIfNeededBinded);
        this.map.off('style.load', this.updateBinded);
        this.unsubscribes.forEach((u) => u());

        for (const layerId of [...UNSUMMITED_PEAK_LAYER_IDS, LAYER_IDS.summitedPeaks]) {
            this.layerEventManager.off('click', layerId, this.handlePeakClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        for (const layerId of [LAYER_IDS.peaksClusters, LAYER_IDS.summitedPeaksClusters]) {
            this.layerEventManager.off('click', layerId, this.handleClusterClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        this.popup.remove();
        this.map.getCanvas().style.cursor = '';

        try {
            for (const id of Object.values(LAYER_IDS)) {
                if (this.map.getLayer(id)) this.map.removeLayer(id);
            }
            for (const id of Object.values(SOURCE_IDS)) {
                if (this.map.getSource(id)) this.map.removeSource(id);
            }
        } catch {
            // Map not ready
        }
    }

    async loadSelectedGroupPeaks() {
        const selectedPeakIds = getSelectedPeakIds();
        if (selectedPeakIds.length === 0) {
            return;
        }

        try {
            await ensurePeaksForIds(selectedPeakIds);
        } catch {
            // Ignore filter preload errors and leave the currently loaded peaks visible.
        }
    }
}

function filterFeatureCollectionByIds(
    featureCollection: GeoJSON.FeatureCollection,
    allowedPeakIds: Set<string> | null
) {
    if (!allowedPeakIds) {
        return featureCollection;
    }

    return {
        ...featureCollection,
        features: featureCollection.features.filter((feature) =>
            allowedPeakIds.has(String(feature.id))
        ),
    };
}

function getAllowedPeakIds() {
    const selectedIds = get(selectedPeakGroupIds);
    if (selectedIds.length === 0) {
        return null;
    }

    return new Set(getSelectedPeakIds());
}

function tallestPeakNumericId(props: Record<string, unknown>): string | null {
    const raw = props.tallestPeakWithin as Record<string, unknown> | null | undefined;
    if (!raw || raw.id == null) return null;
    // tallestPeakWithin.id is "node:12345" — extract just the numeric part (same as CurrentAreaStats)
    const rawId = String(raw.id);
    return rawId.split(':')[1] ?? rawId;
}

/** IDs of the tallest peak in each region (admin_level=4 feature). */
function extractRegionTallestPeakIds(fc: GeoJSON.FeatureCollection): Set<string> {
    const ids = new Set<string>();
    for (const feature of fc.features) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props || props.isPointer) continue;
        const id = tallestPeakNumericId(props);
        if (id) ids.add(id);
    }
    return ids;
}

/**
 * IDs of the tallest peak per country, derived by grouping region features by countryCode
 * and picking the region with the highest-elevation tallestPeakWithin — mirroring CurrentAreaStats.
 */
function extractCountryTallestPeakIds(fc: GeoJSON.FeatureCollection): Set<string> {
    const bestByCountry = new Map<string, { elevation: number; numericId: string }>();
    for (const feature of fc.features) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props || props.isPointer) continue;
        const countryCode = props.countryCode as string | undefined;
        if (!countryCode) continue;
        const raw = props.tallestPeakWithin as Record<string, unknown> | null | undefined;
        if (!raw || typeof raw.elevation !== 'number' || raw.id == null) continue;
        const numericId = tallestPeakNumericId(props);
        if (!numericId) continue;
        const existing = bestByCountry.get(countryCode);
        if (!existing || raw.elevation > existing.elevation) {
            bestByCountry.set(countryCode, { elevation: raw.elevation, numericId });
        }
    }
    const ids = new Set<string>();
    for (const { numericId } of bestByCountry.values()) ids.add(numericId);
    return ids;
}

function tagWithTier(
    feature: GeoJSON.Feature,
    regionIds: Set<string>,
    countryIds: Set<string>
): GeoJSON.Feature {
    // Match against String(feature.id) — the numeric OSM node id — same as CurrentAreaStats
    const key = String(feature.id ?? '');
    const peakTier = countryIds.has(key) ? 'country' : regionIds.has(key) ? 'region' : 'normal';
    return { ...feature, properties: { ...feature.properties, peakTier } };
}
