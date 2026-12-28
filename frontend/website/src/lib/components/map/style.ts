import { settings } from '#lib/logic/settings.js';
import { startPerfTimer } from '#lib/perf/perf-sink.js';
import { get, writable, type Writable } from 'svelte/store';
import {
    basemaps,
    defaultBasemap,
    isCompositeBasemapDefinition,
    lookupBasemap,
    overlays,
    terrainSources,
    type BasemapValue,
} from '#lib/assets/layers.js';
import { getLayers } from '#lib/components/map/layer-control/utils.js';
import { i18n } from '#lib/i18n.svelte.js';
import {
    countryBoundariesData,
    loadAdminBoundariesForBounds,
    loadAdminBoundariesForPoint,
    preloadAdminBoundariesForPoint,
} from '#lib/components/map/admin-boundaries/admin-boundaries.js';
import {
    COMPOSITE_BASEMAP_MIN_ZOOM,
    getCountryCodeAtLocation,
    resolveBasemapKeyForView,
} from '#lib/components/map/basemap-quick-switch.js';
import { isRasterOverlayEnabledOnMap } from '#lib/components/map/overlay-controller.js';
import { isTerrainActive, terrainStyleKey } from '#lib/components/map/terrain-style.js';

const {
    currentBasemap,
    currentOverlays,
    customLayers,
    opacities,
    terrainSource,
    activeOverlayPackages,
} = settings;

const emptySource: maplibregl.GeoJSONSourceSpecification = {
    type: 'geojson',
    data: {
        type: 'FeatureCollection',
        features: [],
    },
};
const STIGAR_BASEMAP_LAYER_METADATA_KEY = 'stigar:basemap-managed';
export const ANCHOR_LAYER_KEY = {
    overlays: 'overlays-end',
    mapillary: 'mapillary-end',
    tracks: 'tracks-end',
    directionMarkers: 'direction-markers-end',
    distanceMarkers: 'distance-markers-end',
    startEndMarkers: 'start-end-markers-end',
    interactions: 'interactions-end',
    overpass: 'overpass-end',
    peaks: 'peaks-end',
    waypoints: 'waypoints-end',
    routingControls: 'routing-controls-end',
};

function markLayerAsBasemapManaged(
    layer: maplibregl.LayerSpecification
): maplibregl.LayerSpecification {
    return {
        ...layer,
        metadata: {
            ...(layer.metadata ?? {}),
            [STIGAR_BASEMAP_LAYER_METADATA_KEY]: true,
        },
    };
}

function isBasemapManagedLayer(layer: maplibregl.LayerSpecification): boolean {
    return (
        (layer.metadata as Record<string, unknown> | undefined)?.[
            STIGAR_BASEMAP_LAYER_METADATA_KEY
        ] === true
    );
}

const anchorLayers: maplibregl.LayerSpecification[] = Object.values(ANCHOR_LAYER_KEY).map((id) =>
    markLayerAsBasemapManaged({
        id: id,
        type: 'symbol',
        source: 'empty-source',
    })
);

type ResolvedBasemapStyleInfo = string | maplibregl.StyleSpecification;

function normalizeGlyphFontStack(textFont: unknown): unknown {
    if (
        Array.isArray(textFont) &&
        textFont.length > 1 &&
        textFont.every((font) => typeof font === 'string')
    ) {
        return [textFont[0]];
    }
    return textFont;
}

function normalizeStyleGlyphFontStacks(style: maplibregl.StyleSpecification) {
    for (const layer of style.layers ?? []) {
        if (layer.type !== 'symbol' || !layer.layout || !('text-font' in layer.layout)) continue;
        layer.layout['text-font'] = normalizeGlyphFontStack(
            layer.layout['text-font']
        ) as NonNullable<maplibregl.SymbolLayerSpecification['layout']>['text-font'];
    }

    return style;
}

export const basemapDebugInfo = writable<{
    selectedBasemap: string;
    activeBasemap: string;
    resolvedCountryCode: string | null;
}>({
    selectedBasemap: get(currentBasemap),
    activeBasemap: get(currentBasemap),
    resolvedCountryCode: null,
});

export class StyleManager {
    private _map: Writable<maplibregl.Map | null>;
    private _pastOverlays: Set<string> = new Set();
    private _basemapRequestId = 0;
    private _resolvedCompositeBasemap: string | null = null;
    private _styleCache = new Map<string, maplibregl.StyleSpecification>();
    private _appliedStyleKey: string | null = null;
    private _storeUnsubscribes: (() => void)[] = [];
    private _attachedMap: maplibregl.Map | null = null;
    private _styleLoadBinded = () => this.updateOverlays();
    private _pitchBinded = () => this.updateTerrain();
    private _moveEndBinded = () => void this.handleMapMoveEnd();

    constructor(map: Writable<maplibregl.Map | null>) {
        this._map = map;
        this._storeUnsubscribes.push(
            this._map.subscribe((map_) => {
                this.detachMapListeners();
                if (map_) {
                    this._attachedMap = map_;
                    map_.on('style.load', this._styleLoadBinded);
                    map_.on('pitch', this._pitchBinded);
                    map_.on('moveend', this._moveEndBinded);
                    void this.updateBasemap();
                    this.loadCompositeBasemapBoundaries(map_);
                    void this.refreshCompositeBasemapIfNeeded();
                }
            })
        );
        this._storeUnsubscribes.push(
            currentBasemap.subscribe(() => {
                this._resolvedCompositeBasemap = null;
                this._appliedStyleKey = null;
                this.updateBasemapDebugInfo();
                void this.updateBasemap();
                this.loadCompositeBasemapBoundaries();
                void this.refreshCompositeBasemapIfNeeded();
            })
        );
        this._storeUnsubscribes.push(currentOverlays.subscribe(() => this.updateOverlays()));
        this._storeUnsubscribes.push(activeOverlayPackages.subscribe(() => this.updateOverlays()));
        this._storeUnsubscribes.push(opacities.subscribe(() => this.updateOverlays()));
        this._storeUnsubscribes.push(terrainSource.subscribe(() => this.updateTerrain()));
        this._storeUnsubscribes.push(
            customLayers.subscribe(() => {
                this._appliedStyleKey = null;
                void this.updateBasemap();
            })
        );
        this._storeUnsubscribes.push(
            countryBoundariesData.subscribe(() => {
                void this.refreshCompositeBasemapIfNeeded();
            })
        );
    }

    destroy() {
        this.detachMapListeners();
        this._storeUnsubscribes.forEach((unsubscribe) => unsubscribe());
        this._storeUnsubscribes = [];
    }

    private detachMapListeners() {
        if (!this._attachedMap) return;
        this._attachedMap.off('style.load', this._styleLoadBinded);
        this._attachedMap.off('pitch', this._pitchBinded);
        this._attachedMap.off('moveend', this._moveEndBinded);
        this._attachedMap = null;
    }

    async updateBasemap() {
        const requestId = ++this._basemapRequestId;
        const stopBuildStyle = startPerfTimer('style.build');
        const { style, styleKey } = await this.buildStyle().finally(stopBuildStyle);
        if (requestId !== this._basemapRequestId) return;

        const map_ = get(this._map);
        if (!map_) return;

        if (styleKey === this._appliedStyleKey) return;

        const stopSetStyle = startPerfTimer('style.setStyle');
        try {
            map_.setStyle(style, {
                diff: true,
                transformStyle: (previousStyle, nextStyle) =>
                    this.preserveRuntimeStyle(previousStyle, nextStyle),
            });
        } finally {
            stopSetStyle();
        }
        this._appliedStyleKey = styleKey;
    }

    async buildStyle(): Promise<{ style: maplibregl.StyleSpecification; styleKey: string }> {
        const custom = get(customLayers);
        const projectionType = this.getProjectionType();

        const style: maplibregl.StyleSpecification = {
            version: 8,
            projection: {
                type: projectionType,
            },
            sources: {
                'empty-source': emptySource,
            },
            layers: [],
        };

        const basemapInfo = this.getCurrentBasemapInfo(custom);
        if (isCompositeBasemapDefinition(basemapInfo)) {
            const map_ = get(this._map);
            const center = map_?.getCenter();
            const zoom = map_?.getZoom() ?? 0;
            if (center && zoom >= COMPOSITE_BASEMAP_MIN_ZOOM) {
                await preloadAdminBoundariesForPoint(2, center.lng, center.lat);
            }
        }
        const { resolvedBasemapKey, resolvedStyleInfo } = this.resolveBasemapStyleInfo(
            basemapInfo,
            custom
        );
        const basemapStyle = await this.get(resolvedStyleInfo);

        const terrain = this.getCurrentTerrain();
        // Only add the DEM source when terrain is actually active (pitched). At
        // pitch 0 the source is unused, yet MapLibre still fetches its tiles.json
        // at startup and keeps it in the style.
        const styleKey = `${resolvedBasemapKey}|${terrainStyleKey(terrain)}`;

        this.merge(style, basemapStyle);

        if (isTerrainActive(terrain)) {
            style.sources[terrain.source] = terrainSources[terrain.source];
            style.terrain = terrain;
        }

        await this.mergeEnabledOverlaysIntoStyle(style, custom);

        style.layers.unshift({
            id: 'stigar-space-background',
            type: 'background',
            metadata: {
                [STIGAR_BASEMAP_LAYER_METADATA_KEY]: true,
            },
            paint: {
                'background-color': '#000',
                'background-opacity': 1,
            },
        });

        style.layers.push(...anchorLayers);

        return { style, styleKey };
    }

    private applyOverlayOpacity(layer: maplibregl.LayerSpecification, opacity: number | undefined) {
        if (opacity === undefined) return;

        if (layer.type === 'raster') {
            layer.paint = layer.paint ?? {};
            layer.paint['raster-opacity'] = opacity;
        } else if (layer.type === 'hillshade') {
            layer.paint = layer.paint ?? {};
            layer.paint['hillshade-exaggeration'] = opacity / 2;
        }
    }

    private async mergeEnabledOverlaysIntoStyle(
        style: maplibregl.StyleSpecification,
        custom = get(customLayers)
    ) {
        const overlayOpacities = get(opacities);
        const overlayPackages = get(activeOverlayPackages) ?? [];
        const layers = getLayers(get(currentOverlays) ?? {});

        for (const overlay in layers) {
            if (!isRasterOverlayEnabledOnMap(overlay, layers[overlay], overlayPackages)) continue;

            const overlayInfo = custom[overlay]?.value ?? overlays[overlay];
            if (!overlayInfo) continue;

            const overlayStyle = await this.get(overlayInfo);
            const opacity = overlayOpacities[overlay];

            for (const layer of overlayStyle.layers ?? []) {
                this.applyOverlayOpacity(layer, opacity);
            }

            this.merge(style, overlayStyle);
        }
    }

    private preserveRuntimeStyle(
        previousStyle: maplibregl.StyleSpecification | undefined,
        nextStyle: maplibregl.StyleSpecification
    ): maplibregl.StyleSpecification {
        if (!previousStyle) {
            return nextStyle;
        }

        const previousLayers = previousStyle.layers ?? [];
        const nextLayers = [...(nextStyle.layers ?? [])];
        const nextLayerIds = new Set(nextLayers.map((layer) => layer.id));
        const nextSources = { ...(nextStyle.sources ?? {}) };

        for (const [index, layer] of previousLayers.entries()) {
            if (isBasemapManagedLayer(layer) || nextLayerIds.has(layer.id)) {
                continue;
            }

            if ('source' in layer && typeof layer.source === 'string') {
                const sourceId = layer.source;
                const previousSource = previousStyle.sources?.[sourceId];
                if (previousSource && !(sourceId in nextSources)) {
                    nextSources[sourceId] = previousSource;
                }
            }

            const insertBeforeId = previousLayers
                .slice(index + 1)
                .find(
                    (candidate) =>
                        isBasemapManagedLayer(candidate) && nextLayerIds.has(candidate.id)
                )?.id;
            const insertIndex = insertBeforeId
                ? nextLayers.findIndex((candidate) => candidate.id === insertBeforeId)
                : -1;

            if (insertIndex >= 0) {
                nextLayers.splice(insertIndex, 0, layer);
            } else {
                nextLayers.push(layer);
            }
            nextLayerIds.add(layer.id);
        }

        return {
            ...nextStyle,
            sources: nextSources,
            layers: nextLayers,
        };
    }

    async updateOverlays() {
        const map_ = get(this._map);
        if (!map_) return;
        if (!map_.getSource('empty-source')) return;

        const custom = get(customLayers);
        const overlayOpacities = get(opacities);
        const overlayPackages = get(activeOverlayPackages) ?? [];
        const stopOverlaysTimer = startPerfTimer('overlays.update');
        try {
            const layers = getLayers(get(currentOverlays) ?? {});
            for (let overlay in layers) {
                const enabled = isRasterOverlayEnabledOnMap(
                    overlay,
                    layers[overlay],
                    overlayPackages
                );
                if (!enabled) {
                    if (this._pastOverlays.has(overlay)) {
                        const overlayInfo = custom[overlay]?.value ?? overlays[overlay];
                        const overlayStyle = await this.get(overlayInfo);
                        for (let layer of overlayStyle.layers ?? []) {
                            if (map_.getLayer(layer.id)) {
                                map_.removeLayer(layer.id);
                            }
                        }
                        this._pastOverlays.delete(overlay);
                    }
                } else {
                    const overlayInfo = custom[overlay]?.value ?? overlays[overlay];
                    const overlayStyle = await this.get(overlayInfo);
                    const opacity = overlayOpacities[overlay];

                    for (let sourceId in overlayStyle.sources) {
                        if (!map_.getSource(sourceId)) {
                            map_.addSource(sourceId, overlayStyle.sources[sourceId]);
                        }
                    }

                    for (let layer of overlayStyle.layers ?? []) {
                        if (!map_.getLayer(layer.id)) {
                            this.applyOverlayOpacity(layer, opacity);
                            map_.addLayer(layer, ANCHOR_LAYER_KEY.overlays);
                        }
                    }

                    this._pastOverlays.add(overlay);
                }
            }
        } catch (_e) {
        } finally {
            stopOverlaysTimer();
        }
    }

    updateTerrain() {
        const map_ = get(this._map);
        if (!map_) return;

        const mapTerrain = map_.getTerrain();
        const terrain = this.getCurrentTerrain();
        if (JSON.stringify(mapTerrain) !== JSON.stringify(terrain)) {
            const stopTerrainTimer = startPerfTimer('terrain.update');
            try {
                if (terrain.exaggeration > 0) {
                    if (!map_.getSource(terrain.source)) {
                        map_.addSource(terrain.source, terrainSources[terrain.source]);
                    }
                    map_.setTerrain(terrain);
                } else {
                    map_.setTerrain(null);
                }
            } finally {
                stopTerrainTimer();
            }
        }
    }

    async get(
        styleInfo: maplibregl.StyleSpecification | string
    ): Promise<maplibregl.StyleSpecification> {
        if (typeof styleInfo === 'string') {
            let styleUrl = styleInfo as string;
            const cached = this._styleCache.get(styleUrl);
            if (cached) return structuredClone(cached);
            const stopStyleFetch = startPerfTimer('style.fetch');
            let response: Response;
            try {
                response = await fetch(styleUrl);
            } finally {
                stopStyleFetch();
            }
            if (!response.ok) {
                throw new Error(`Style fetch failed: ${response.status} ${styleUrl}`);
            }
            const style = normalizeStyleGlyphFontStacks(await response.json());
            this._styleCache.set(styleUrl, style);
            return structuredClone(style);
        } else {
            return normalizeStyleGlyphFontStacks(styleInfo);
        }
    }

    merge(style: maplibregl.StyleSpecification, other: maplibregl.StyleSpecification) {
        style.sources = { ...style.sources, ...other.sources };
        for (let layer of other.layers ?? []) {
            if (layer.type === 'symbol' && layer.layout && 'text-font' in layer.layout) {
                layer.layout['text-font'] = normalizeGlyphFontStack(
                    layer.layout['text-font']
                ) as NonNullable<maplibregl.SymbolLayerSpecification['layout']>['text-font'];
            }
            if (layer.type === 'symbol' && layer.layout && layer.layout['text-field']) {
                const textField = layer.layout['text-field'];
                if (
                    Array.isArray(textField) &&
                    textField.length >= 2 &&
                    textField[0] === 'coalesce' &&
                    Array.isArray(textField[1]) &&
                    textField[1][0] === 'get' &&
                    typeof textField[1][1] === 'string' &&
                    textField[1][1].startsWith('name')
                ) {
                    layer.layout['text-field'] = [
                        'coalesce',
                        ['get', `name:${i18n.lang}`],
                        ['get', 'name'],
                    ];
                }
            }
            style.layers.push(markLayerAsBasemapManaged(layer));
        }
        if (other.sprite && !style.sprite) {
            style.sprite = other.sprite;
        }
        if (other.glyphs && !style.glyphs) {
            style.glyphs = other.glyphs;
        }
    }

    private getProjectionType(): 'globe' | 'mercator' {
        const map_ = get(this._map);
        const projection = map_?.getProjection();
        return projection?.type === 'mercator' ? 'mercator' : 'globe';
    }

    getCurrentTerrain() {
        const terrain = get(terrainSource);
        const map_ = get(this._map);
        return {
            source: terrain,
            exaggeration: !map_ || map_.getPitch() === 0 ? 0 : 1,
        };
    }

    private async handleMapMoveEnd() {
        this.loadCompositeBasemapBoundaries();
        const stopRefreshTimer = startPerfTimer('basemap.refresh');
        try {
            await this.refreshCompositeBasemapIfNeeded();
        } finally {
            stopRefreshTimer();
        }
    }

    private loadCompositeBasemapBoundaries(map_ = get(this._map)) {
        if (!map_) return;

        const basemapInfo = this.getCurrentBasemapInfo();
        if (!isCompositeBasemapDefinition(basemapInfo)) return;

        // Below the composite switch zoom the country code is not consulted
        // (resolveBasemapKeyForView returns the default basemap), so skip the
        // boundary fetch entirely instead of loading tiles that cannot affect
        // the basemap.
        if (map_.getZoom() < COMPOSITE_BASEMAP_MIN_ZOOM) return;

        const bounds = map_.getBounds().toArray();
        const center = map_.getCenter();
        loadAdminBoundariesForPoint(2, center.lng, center.lat);
        loadAdminBoundariesForBounds(2, [bounds[0], bounds[1]]);
    }

    private async refreshCompositeBasemapIfNeeded() {
        const basemapInfo = this.getCurrentBasemapInfo();
        if (!isCompositeBasemapDefinition(basemapInfo)) {
            this._resolvedCompositeBasemap = null;
            this.updateBasemapDebugInfo();
            return;
        }

        const resolvedBasemap = this.resolveCompositeBasemapKey(basemapInfo);
        if (resolvedBasemap === this._resolvedCompositeBasemap) return;

        this._resolvedCompositeBasemap = resolvedBasemap;
        this.updateBasemapDebugInfo();
        await this.updateBasemap();
    }

    private getCurrentBasemapInfo(custom = get(customLayers)) {
        const basemap = get(currentBasemap);
        return lookupBasemap(basemap) ?? custom[basemap]?.value ?? basemaps[defaultBasemap];
    }

    private resolveBasemapStyleInfo(
        basemapInfo: BasemapValue,
        custom = get(customLayers)
    ): { resolvedBasemapKey: string; resolvedStyleInfo: ResolvedBasemapStyleInfo } {
        if (!isCompositeBasemapDefinition(basemapInfo)) {
            this._resolvedCompositeBasemap = null;
            this.updateBasemapDebugInfo();
            return {
                resolvedBasemapKey: get(currentBasemap),
                resolvedStyleInfo: basemapInfo,
            };
        }

        const resolvedBasemapKey = this.resolveCompositeBasemapKey(basemapInfo);
        this._resolvedCompositeBasemap = resolvedBasemapKey;
        this.updateBasemapDebugInfo();
        const resolvedBasemapInfo =
            lookupBasemap(resolvedBasemapKey) ??
            custom[resolvedBasemapKey]?.value ??
            lookupBasemap(basemapInfo.defaultBasemap);

        if (isCompositeBasemapDefinition(resolvedBasemapInfo)) {
            const fallbackBasemap = lookupBasemap(basemapInfo.defaultBasemap);
            if (!fallbackBasemap || isCompositeBasemapDefinition(fallbackBasemap)) {
                throw new Error(
                    `Composite basemap ${resolvedBasemapKey} resolved to another composite`
                );
            }
            return {
                resolvedBasemapKey: basemapInfo.defaultBasemap,
                resolvedStyleInfo: fallbackBasemap,
            };
        }

        return { resolvedBasemapKey, resolvedStyleInfo: resolvedBasemapInfo };
    }

    private resolveCompositeBasemapKey(
        basemapInfo: Extract<BasemapValue, { type: 'country-switcher' }>
    ) {
        const map_ = get(this._map);
        const zoom = map_?.getZoom() ?? 0;
        const center = map_?.getCenter();
        if (!center) return basemapInfo.defaultBasemap;

        return resolveBasemapKeyForView(
            get(currentBasemap),
            zoom,
            center.lng,
            center.lat,
            this._resolvedCompositeBasemap
        );
    }

    private getCountryCodeAtCenter() {
        const map_ = get(this._map);
        if (!map_) return null;

        const center = map_.getCenter();
        return getCountryCodeAtLocation(center.lng, center.lat);
    }

    private updateBasemapDebugInfo() {
        const selectedBasemap = get(currentBasemap);
        basemapDebugInfo.set({
            selectedBasemap,
            activeBasemap: this._resolvedCompositeBasemap ?? selectedBasemap,
            resolvedCountryCode: this.getCountryCodeAtCenter(),
        });
    }
}
