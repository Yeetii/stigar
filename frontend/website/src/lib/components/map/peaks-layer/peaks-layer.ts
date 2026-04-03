import { SphericalMercator } from '@mapbox/sphericalmercator';
import { get, writable } from 'svelte/store';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import type { MapLayerEventManager } from '$lib/components/map/map-layer-event-manager';
import { activeSession } from '$lib/stores/session-store';
import { config } from '$lib/config';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import peakIconUrl from '$lib/assets/peak.png';
import summitedPeakIconUrl from '$lib/assets/peak-summited.png';

const mercator = new SphericalMercator({ size: 256 });
const TILE_ZOOM = 11;
const MIN_FETCH_ZOOM = 6.5;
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

type PeakProperties = {
    name?: string;
    country?: string;
    elevation?: number | string;
    summitsCount?: number | string;
    point_count?: number;
};

const peaksData = writable<GeoJSON.FeatureCollection>({ type: 'FeatureCollection', features: [] });
const summitedPeaksData = writable<GeoJSON.FeatureCollection>({
    type: 'FeatureCollection',
    features: [],
});

const queriedTiles = new Set<string>();

activeSession.subscribe(async (active) => {
    if (!active) return;
    try {
        const response = await fetch(`${config.apiUrl}summitedPeaks`, { credentials: 'include' });
        if (response.ok) {
            summitedPeaksData.set(await response.json());
        }
    } catch {
        // Session may not be ready yet
    }
});

export function addSummitedPeak(peak: GeoJSON.Feature) {
    summitedPeaksData.update((fc) => {
        if (!fc.features.find((f) => f.id === peak.id)) {
            fc.features.push(peak);
        }
        return { ...fc };
    });
}

export class PeaksLayer {
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: maplibregl.Popup | null = null;

    currentFetches = new Set<string>();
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
    }

    add() {
        this.map.on('moveend', this.queryIfNeededBinded);
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(peaksData.subscribe(this.updateBinded));
        this.unsubscribes.push(summitedPeaksData.subscribe(this.updateBinded));

        for (const layerId of [LAYER_IDS.peaks, LAYER_IDS.summitedPeaks]) {
            this.layerEventManager.on('click', layerId, this.handlePeakClickBinded);
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        for (const layerId of [LAYER_IDS.peaksClusters, LAYER_IDS.summitedPeaksClusters]) {
            this.layerEventManager.on('click', layerId, this.handleClusterClickBinded);
            this.layerEventManager.on('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.on('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        this.update();
        this.queryIfNeeded();
    }

    queryIfNeeded() {
        if (this.map.getZoom() < MIN_FETCH_ZOOM) return;

        const center = this.map.getCenter();
        const tile = lngLatToTileIndices(center.lng, center.lat, TILE_ZOOM);

        for (let x = tile.x - 1; x <= tile.x + 1; x++) {
            for (let y = tile.y - 1; y <= tile.y + 1; y++) {
                const key = `${x},${y}`;
                if (queriedTiles.has(key) || this.currentFetches.has(key)) continue;
                this.fetchTile(x, y);
            }
        }
    }

    fetchTile(x: number, y: number) {
        const key = `${x},${y}`;
        this.currentFetches.add(key);
        queriedTiles.add(key);

        fetch(`${config.apiUrl}peaks/${x}/${y}`)
            .then((r) => {
                if (!r.ok) throw new Error('Failed to fetch peaks');
                return r.json();
            })
            .then((newPeaks: GeoJSON.FeatureCollection) => {
                peaksData.update((fc) => {
                    newPeaks.features.forEach((f) => fc.features.push(f));
                    return { ...fc };
                });
            })
            .catch(() => {
                queriedTiles.delete(key);
            })
            .finally(() => {
                this.currentFetches.delete(key);
            });
    }

    update() {
        this.loadIcons();

        const peaks = get(peaksData);
        const summited = get(summitedPeaksData);

        const summitedIds = new Set(summited.features.map((f) => f.id));
        const unsummitedPeaks: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: peaks.features.filter((f) => !summitedIds.has(f.id)),
        };

        try {
            this.setSource(SOURCE_IDS.peaks, unsummitedPeaks, {
                cluster: true,
                clusterMaxZoom: 10,
                clusterRadius: 80,
            });
            this.setClusterLayers(
                SOURCE_IDS.peaks,
                LAYER_IDS.peaksClusters,
                LAYER_IDS.peaksClusterCount,
                '#64748b'
            );
            this.setPeakLayer(LAYER_IDS.peaks, SOURCE_IDS.peaks, 'peak-icon');

            this.setSource(SOURCE_IDS.summitedPeaks, summited, {
                cluster: true,
                clusterMaxZoom: 8,
                clusterRadius: 40,
            });
            this.setClusterLayers(
                SOURCE_IDS.summitedPeaks,
                LAYER_IDS.summitedPeaksClusters,
                LAYER_IDS.summitedPeaksClusterCount,
                '#f59e0b'
            );
            this.setPeakLayer(
                LAYER_IDS.summitedPeaks,
                SOURCE_IDS.summitedPeaks,
                'peak-summited-icon'
            );
        } catch {
            // Map not ready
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

    setPeakLayer(id: string, source: string, icon: string) {
        if (!this.map.getLayer(id)) {
            this.map.addLayer(
                {
                    id,
                    type: 'symbol',
                    source,
                    minzoom: 5,
                    filter: ['!', ['has', 'point_count']],
                    layout: {
                        'icon-image': icon,
                        'icon-size': 0.75,
                        'icon-allow-overlap': true,
                        'text-field': [
                            'concat',
                            ['coalesce', ['get', 'name'], 'Unknown peak'],
                            [
                                'case',
                                ['has', 'elevation'],
                                ['concat', '\n', ['to-string', ['get', 'elevation']], ' m'],
                                '',
                            ],
                        ],
                        'text-size': 11,
                        'text-offset': [0, 1.35],
                        'text-anchor': 'top',
                        'text-optional': true,
                    },
                    paint: {
                        'text-halo-color': 'white',
                        'text-halo-width': 1,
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
                    },
                    paint: {
                        'text-color': '#ffffff',
                    },
                },
                ANCHOR_LAYER_KEY.peaks
            );
        }
    }

    handlePeakClick(event: maplibregl.MapLayerMouseEvent) {
        const feature = event.features?.[0];
        if (!feature) return;

        const geometry = feature.geometry;
        if (geometry.type !== 'Point') return;

        const [lng, lat] = geometry.coordinates;
        const properties = (feature.properties ?? {}) as PeakProperties;
        const elevation = properties.elevation ? `${properties.elevation} m` : '';
        const country = properties.country ?? '';
        const summitsCount = properties.summitsCount
            ? `Summited ${properties.summitsCount} times`
            : '';
        const details = [elevation, country, summitsCount].filter(Boolean);

        this.map.easeTo({
            center: [lng, lat],
            zoom: Math.max(this.map.getZoom(), 12),
            duration: 700,
        });

        this.popup?.remove();
        this.popup = new maplibregl.Popup({ closeButton: false, offset: 18 })
            .setLngLat([lng, lat])
            .setHTML(
                `<div class="flex flex-col gap-1"><strong>${escapeHtml(properties.name ?? 'Unknown peak')}</strong>${details.length > 0 ? `<span>${escapeHtml(details.join(' • '))}</span>` : ''}</div>`
            )
            .addTo(this.map);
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
        this.loadIcon('peak-icon', peakIconUrl);
        this.loadIcon('peak-summited-icon', summitedPeakIconUrl);
    }

    loadIcon(id: string, url: string) {
        if (this.map.hasImage(id)) return;

        this.map.loadImage(url).then((image) => {
            if (!this.map.hasImage(id)) {
                this.map.addImage(id, image.data);
            }
        });
    }

    remove() {
        this.map.off('moveend', this.queryIfNeededBinded);
        this.map.off('style.load', this.updateBinded);
        this.unsubscribes.forEach((u) => u());

        for (const layerId of [LAYER_IDS.peaks, LAYER_IDS.summitedPeaks]) {
            this.layerEventManager.off('click', layerId, this.handlePeakClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        for (const layerId of [LAYER_IDS.peaksClusters, LAYER_IDS.summitedPeaksClusters]) {
            this.layerEventManager.off('click', layerId, this.handleClusterClickBinded);
            this.layerEventManager.off('mouseenter', layerId, this.handleMouseEnterBinded);
            this.layerEventManager.off('mouseleave', layerId, this.handleMouseLeaveBinded);
        }

        this.popup?.remove();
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
}

function escapeHtml(value: string) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function lngLatToTileIndices(lng: number, lat: number, zoom: number) {
    const normalizedLat = Math.max(Math.min(lat, 85.05112878), -85.05112878);
    const scale = 2 ** zoom;

    return {
        x: Math.floor(((lng + 180) / 360) * scale),
        y: Math.floor(
            ((1 -
                Math.log(
                    Math.tan((normalizedLat * Math.PI) / 180) +
                        1 / Math.cos((normalizedLat * Math.PI) / 180)
                ) /
                    Math.PI) /
                2) *
                scale
        ),
    };
}
