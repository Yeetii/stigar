import { SphericalMercator } from '@mapbox/sphericalmercator';
import { getLayers } from './utils';
import { get, writable } from 'svelte/store';
import { liveQuery } from 'dexie';
import { overpassQueryData } from '#lib/assets/layers.js';
import { MapPopup } from '#lib/components/map/map-popup.js';
import { settings } from '#lib/logic/settings.js';
import { db } from '#lib/db.js';
import type { GeoJSONSource } from 'maplibre-gl';
import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
import type { MapLayerEventManager } from '#lib/components/map/map-layer-event-manager.js';
import { loadSVGIcon } from '#lib/utils.js';
import { fetchOverpassJson } from '#lib/components/map/overpass.js';

const { currentOverpassQueries } = settings;

const mercator = new SphericalMercator({
    size: 256,
});

export let overpassData = writable<GeoJSON.FeatureCollection>({
    type: 'FeatureCollection',
    features: [],
});
let data = overpassData;

liveQuery(() => db.overpassdata.toArray()).subscribe((pois) => {
    data.set({ type: 'FeatureCollection', features: pois.map((poi) => poi.poi) });
});

export class OverpassLayer {
    minZoom = 12;
    queryZoom = 12;
    expirationTime = 7 * 24 * 3600 * 1000;
    map: maplibregl.Map;
    layerEventManager: MapLayerEventManager;
    popup: MapPopup;

    currentQueries: Set<string> = new Set();
    nextQueries: Map<string, { x: number; y: number; queries: string[] }> = new Map();

    unsubscribes: (() => void)[] = [];
    queryIfNeededBinded = this.queryIfNeeded.bind(this);
    updateBinded = this.update.bind(this);
    onMouseEnterBinded = this.onMouseEnter.bind(this);
    onMouseLeaveBinded = this.onMouseLeave.bind(this);
    onClickBinded = this.onClick.bind(this);

    constructor(map: maplibregl.Map, layerEventManager: MapLayerEventManager) {
        this.map = map;
        this.layerEventManager = layerEventManager;
        this.popup = new MapPopup(map, {
            closeButton: false,
            focusAfterOpen: false,
            maxWidth: undefined,
            offset: 15,
            hideDistance: 150,
        });
    }

    add() {
        this.map.on('moveend', this.queryIfNeededBinded);
        this.map.on('style.load', this.updateBinded);
        this.unsubscribes.push(data.subscribe(this.updateBinded));
        this.unsubscribes.push(
            currentOverpassQueries.subscribe(() => {
                this.updateBinded();
                this.queryIfNeededBinded();
            })
        );

        this.update();
    }

    queryIfNeeded() {
        if (this.map.getZoom() >= this.minZoom) {
            const bounds = this.map.getBounds()?.toArray();
            if (bounds) {
                this.query([bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]]);
            }
        }
    }

    update() {
        this.loadIcons();

        const fullData = get(data);
        const queries = getCurrentQueries();
        const d: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: fullData.features.filter((feature) =>
                queries.includes(feature.properties!.query)
            ),
        };

        try {
            let source = this.map.getSource('overpass') as GeoJSONSource | undefined;
            if (source) {
                source.setData(d);
            } else {
                this.map.addSource('overpass', {
                    type: 'geojson',
                    data: d,
                });
            }

            if (!this.map.getLayer('overpass')) {
                this.map.addLayer(
                    {
                        id: 'overpass',
                        type: 'symbol',
                        source: 'overpass',
                        layout: {
                            'icon-image': ['get', 'icon'],
                            'icon-size': 0.25,
                            'icon-padding': 0,
                            'icon-allow-overlap': ['step', ['zoom'], false, 14, true],
                        },
                    },
                    ANCHOR_LAYER_KEY.overpass
                );

                this.layerEventManager.on('mouseenter', 'overpass', this.onMouseEnterBinded, {
                    blockInRoutingMode: true,
                });
                this.layerEventManager.on('mouseleave', 'overpass', this.onMouseLeaveBinded, {
                    blockInRoutingMode: true,
                });
                this.layerEventManager.on('click', 'overpass', this.onClickBinded, {
                    blockInRoutingMode: true,
                });
            }
        } catch (_error) {
            // No reliable way to check if the map is ready to add sources and layers
        }
    }

    remove() {
        this.map.off('moveend', this.queryIfNeededBinded);
        this.map.off('style.load', this.updateBinded);
        this.layerEventManager.off('mouseenter', 'overpass', this.onMouseEnterBinded);
        this.layerEventManager.off('mouseleave', 'overpass', this.onMouseLeaveBinded);
        this.layerEventManager.off('click', 'overpass', this.onClickBinded);
        this.unsubscribes.forEach((unsubscribe) => unsubscribe());

        try {
            if (this.map.getLayer('overpass')) {
                this.map.removeLayer('overpass');
            }

            if (this.map.getSource('overpass')) {
                this.map.removeSource('overpass');
            }
        } catch (_error) {
            // No reliable way to check if the map is ready to remove sources and layers
        }
    }

    onMouseEnter(e: any) {
        this.map.getCanvas().style.cursor = e.features?.length ? 'pointer' : '';
    }

    onMouseLeave() {
        this.map.getCanvas().style.cursor = '';
    }

    onClick(e: any) {
        const popupItems = (e.features ?? [])
            .map((feature: any) => {
                const props = feature.properties;
                if (!props) return null;
                return {
                    item: {
                        ...props,
                        sym: overpassQueryData[props.query]?.symbol ?? '',
                    },
                };
            })
            .filter((item: any): item is { item: any } => item !== null);

        if (popupItems.length === 0) return;
        if (popupItems.length === 1) {
            this.popup.setItem(popupItems[0], { pinned: true });
        } else {
            this.popup.setItem(
                {
                    item: popupItems[0].item,
                    items: popupItems,
                    itemIndex: 0,
                },
                { pinned: true }
            );
        }
    }

    query(bbox: [number, number, number, number]) {
        let queries = getCurrentQueries();
        if (queries.length === 0) {
            return;
        }

        let tileLimits = mercator.xyz(bbox, this.queryZoom);
        let time = Date.now();

        const centerX = (tileLimits.minX + tileLimits.maxX) / 2;
        const centerY = (tileLimits.minY + tileLimits.maxY) / 2;
        const tiles: Array<{ x: number; y: number }> = [];
        for (let x = tileLimits.minX; x <= tileLimits.maxX; x++) {
            for (let y = tileLimits.minY; y <= tileLimits.maxY; y++) {
                tiles.push({ x, y });
            }
        }
        tiles.sort(
            (a, b) =>
                (a.x - centerX) ** 2 +
                (a.y - centerY) ** 2 -
                ((b.x - centerX) ** 2 + (b.y - centerY) ** 2)
        );

        for (const { x, y } of tiles) {
            if (this.currentQueries.has(`${x},${y}`)) {
                continue;
            }

            db.overpasstiles
                .where('[x+y]')
                .equals([x, y])
                .toArray()
                .then((querytiles) => {
                    let missingQueries = queries.filter(
                        (query) =>
                            !querytiles.some(
                                (querytile) =>
                                    querytile.query === query &&
                                    time - querytile.time < this.expirationTime
                            )
                    );
                    if (missingQueries.length > 0) {
                        this.queryTile(x, y, missingQueries);
                    }
                });
        }
    }

    queryTile(x: number, y: number, queries: string[]) {
        if (this.currentQueries.size > 5) {
            return;
        }

        this.currentQueries.add(`${x},${y}`);

        const bounds = mercator.bbox(x, y, this.queryZoom);
        fetchOverpassJson(getQueryForBounds(bounds, queries))
            .then((data) => this.storeOverpassData(x, y, queries, data))
            .catch(() => this.currentQueries.delete(`${x},${y}`));
    }

    storeOverpassData(x: number, y: number, queries: string[], data: any) {
        let time = Date.now();
        let queryTiles = queries.map((query) => ({ x, y, query, time }));
        let pois: { query: string; id: number; poi: GeoJSON.Feature }[] = [];

        if (data.elements === undefined) {
            return;
        }

        for (let element of data.elements) {
            for (let query of queries) {
                if (belongsToQuery(element, query)) {
                    pois.push({
                        query,
                        id: element.id,
                        poi: {
                            type: 'Feature',
                            geometry: {
                                type: 'Point',
                                coordinates: element.center
                                    ? [element.center.lon, element.center.lat]
                                    : [element.lon, element.lat],
                            },
                            properties: {
                                id: element.id,
                                lat: element.center ? element.center.lat : element.lat,
                                lon: element.center ? element.center.lon : element.lon,
                                query: query,
                                icon: `overpass-${query}`,
                                tags: element.tags,
                                type: element.type,
                            },
                        },
                    });
                }
            }
        }

        db.transaction('rw', db.overpasstiles, db.overpassdata, async () => {
            await db.overpasstiles.bulkPut(queryTiles);
            await db.overpassdata.bulkPut(pois);
        });

        this.currentQueries.delete(`${x},${y}`);
    }

    loadIcons() {
        let currentQueries = getCurrentQueries();
        currentQueries.forEach((query) => {
            loadSVGIcon(
                this.map,
                `overpass-${query}`,
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
                    <circle cx="20" cy="20" r="20" fill="${overpassQueryData[query].icon.color}" />
                    <g transform="translate(8 8)">
                    ${overpassQueryData[query].icon.svg.replace('stroke="currentColor"', 'stroke="white"')}
                    </g>
                </svg>`
            );
        });
    }
}

function getQueryForBounds(bounds: [number, number, number, number], queries: string[]) {
    return `[bbox:${bounds[1]},${bounds[0]},${bounds[3]},${bounds[2]}][out:json];(${getQueries(queries)});out center;`;
}

function getQueries(queries: string[]) {
    return queries.map((query) => getQuery(query)).join('');
}

function getQuery(query: string) {
    if (Array.isArray(overpassQueryData[query].tags)) {
        return overpassQueryData[query].tags.map((tags) => getQueryItem(tags)).join('');
    } else {
        return getQueryItem(overpassQueryData[query].tags);
    }
}

function getQueryItem(tags: Record<string, string | string[]>) {
    let arrayEntry = Object.entries(tags).find((entry): entry is [string, string[]] =>
        Array.isArray(entry[1])
    );
    if (arrayEntry !== undefined) {
        return arrayEntry[1]
            .map(
                (val) =>
                    `nwr${Object.entries(tags)
                        .map(([tag, value]) => `[${tag}=${tag === arrayEntry[0] ? val : value}]`)
                        .join('')};`
            )
            .join('');
    } else {
        return `nwr${Object.entries(tags)
            .map(([tag, value]) => `[${tag}=${value}]`)
            .join('')};`;
    }
}

function belongsToQuery(element: any, query: string) {
    if (Array.isArray(overpassQueryData[query].tags)) {
        return overpassQueryData[query].tags.some((tags) => belongsToQueryItem(element, tags));
    } else {
        return belongsToQueryItem(element, overpassQueryData[query].tags);
    }
}

function belongsToQueryItem(element: any, tags: Record<string, string | string[]>) {
    return Object.entries(tags).every(([tag, value]) =>
        Array.isArray(value) ? value.includes(element.tags[tag]) : element.tags[tag] === value
    );
}

export function getCurrentQueries() {
    let currentQueries = get(currentOverpassQueries);
    if (currentQueries === undefined) {
        return [];
    }

    return Object.entries(getLayers(currentQueries))
        .filter(([_, selected]) => selected)
        .map(([query, _]) => query);
}
