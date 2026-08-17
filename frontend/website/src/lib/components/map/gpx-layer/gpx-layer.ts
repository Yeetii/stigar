import { get, type Readable } from 'svelte/store';
import maplibregl, {
    type GeoJSONSource,
    type FilterSpecification,
    type MapGeoJSONFeature,
    type MapLayerMouseEvent,
    type MapLayerTouchEvent,
} from 'maplibre-gl';
import { map } from '$lib/components/map/map';
import { waypointPopup, trackpointPopup } from './gpx-layer-popup';
import {
    ListTrackSegmentItem,
    ListWaypointItem,
    ListWaypointsItem,
    ListTrackItem,
    ListFileItem,
    ListRootItem,
} from '$lib/components/file-list/file-list';
import { getClosestLinePoint, getElevation, loadSVGIcon } from '$lib/utils';
import { selectedWaypoint } from '$lib/components/toolbar/tools/waypoint/waypoint';
import { MapPin, Square } from 'lucide-static';
import { resolveWaypointSymbol, symbols } from '$lib/assets/symbols';
import type { GPXFileWithStatistics } from '$lib/logic/statistics-tree';
import { selection } from '$lib/logic/selection';
import { librarySelection } from '$lib/components/file-list/library-selection';
import { settings } from '$lib/logic/settings';
import { currentTool, Tool } from '$lib/components/toolbar/tools';
import { fileActionManager } from '$lib/logic/file-action-manager';
import { fileActions } from '$lib/logic/file-actions';
import { splitAs } from '$lib/components/toolbar/tools/scissors/scissors';
import { mapCursor, MapCursorState } from '$lib/logic/map-cursor';
import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
import { gpxColors } from '$lib/components/map/gpx-layer/gpx-layers';
import { routeTypeFilter, shouldShowFileForRouteTypeFilter } from '$lib/logic/route-type-filter';
import {
    library,
    getParentFolderId,
    getInheritedFolderColor,
    type LibraryRef,
} from '$lib/logic/library';
import type { Waypoint } from 'gpx';
import { mapContextMenuRequest } from '$lib/stores/map-context-menu.svelte';
import { hoveredPoint } from '$lib/logic/statistics';

const colors = [
    '#ff0000',
    '#0000ff',
    '#46e646',
    '#00ccff',
    '#ff9900',
    '#ff00ff',
    '#ffff32',
    '#288228',
    '#9933ff',
    '#50f0be',
    '#8c645a',
];

const WATERWAY_CLASSES = new Set(['river', 'stream']);
const CROSSING_HITBOX_PX = 12;
const BRIDGE_TUNNEL_EXCLUSION_PX = 36;

type Coordinate = [number, number];

const colorCount: { [key: string]: number } = {};
for (let color of colors) {
    colorCount[color] = 0;
}

// Get the color with the least amount of uses
function getColor(fileId: string) {
    let color = colors.reduce((a, b) => (colorCount[a] <= colorCount[b] ? a : b));
    colorCount[color]++;
    gpxColors.update((colors) => {
        colors.set(fileId, color);
        return colors;
    });
    return color;
}

function replaceColor(fileId: string, oldColor: string, newColor: string) {
    if (colorCount.hasOwnProperty(oldColor)) {
        colorCount[oldColor]--;
    }
    colorCount[newColor]++;
    gpxColors.update((colors) => {
        colors.set(fileId, newColor);
        return colors;
    });
}

function removeColor(fileId: string, color: string) {
    if (colorCount.hasOwnProperty(color)) {
        colorCount[color]--;
    }
    gpxColors.update((colors) => {
        colors.delete(fileId);
        return colors;
    });
}

function getLineCoordinates(geometry: GeoJSON.Geometry | null | undefined): Coordinate[][] {
    if (!geometry) return [];
    if (geometry.type === 'LineString') return [geometry.coordinates as Coordinate[]];
    if (geometry.type === 'MultiLineString') return geometry.coordinates as Coordinate[][];
    return [];
}

function getSegmentIntersection(
    routeStart: Coordinate,
    routeEnd: Coordinate,
    waterStart: Coordinate,
    waterEnd: Coordinate
): Coordinate | null {
    const routeDx = routeEnd[0] - routeStart[0];
    const routeDy = routeEnd[1] - routeStart[1];
    const waterDx = waterEnd[0] - waterStart[0];
    const waterDy = waterEnd[1] - waterStart[1];
    const denominator = routeDx * waterDy - routeDy * waterDx;

    if (Math.abs(denominator) < 1e-12) return null;

    const deltaX = waterStart[0] - routeStart[0];
    const deltaY = waterStart[1] - routeStart[1];
    const routeT = (deltaX * waterDy - deltaY * waterDx) / denominator;
    const waterT = (deltaX * routeDy - deltaY * routeDx) / denominator;

    if (routeT < 0 || routeT > 1 || waterT < 0 || waterT > 1) return null;

    return [routeStart[0] + routeT * routeDx, routeStart[1] + routeT * routeDy];
}

function isRiverOrStreamFeature(feature: MapGeoJSONFeature) {
    const value = feature.properties?.class ?? feature.properties?.type;
    return typeof value === 'string' && WATERWAY_CLASSES.has(value);
}

function isBridgeOrTunnelFeature(feature: MapGeoJSONFeature) {
    const properties = feature.properties ?? {};
    return (
        properties.bridge === 'yes' ||
        properties.bridge === true ||
        properties.bridge === 1 ||
        properties.tunnel === 'yes' ||
        properties.tunnel === true ||
        properties.tunnel === 1 ||
        (typeof properties.brunnel === 'string' && properties.brunnel !== 'no')
    );
}

function escapeSvgText(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function getMarkerInnerContent(symbolValue?: string | undefined) {
    const resolved = resolveWaypointSymbol(symbolValue);
    const symbolSvg = resolved?.key ? symbols[resolved.key]?.iconSvg : undefined;

    if (resolved?.emoji) {
        return `<text x="12" y="10.6" text-anchor="middle" dominant-baseline="middle" font-size="9.5" font-family="Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji, sans-serif">${escapeSvgText(
            resolved.emoji
        )}</text>`;
    }

    return (
        symbolSvg
            ?.replace('width="24"', 'width="10"')
            .replace('height="24"', 'height="10"')
            .replace('stroke="currentColor"', 'stroke="white"')
            .replace('stroke-width="2"', 'stroke-width="2.5" x="7" y="5"') ?? ''
    );
}

export function getSvgForSymbol(symbolValue?: string | undefined, layerColor?: string | undefined) {
    const hasCustomCenter =
        resolveWaypointSymbol(symbolValue)?.emoji || resolveWaypointSymbol(symbolValue)?.key;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    ${
        layerColor
            ? Square.replace('width="24"', 'width="12"')
                  .replace('height="24"', 'height="12"')
                  .replace('stroke="currentColor"', 'stroke="SteelBlue"')
                  .replace('stroke-width="2"', 'stroke-width="1.5" x="9.6" y="0.4"')
                  .replace('fill="none"', `fill="${layerColor}"`)
            : ''
    }
    ${MapPin.replace('width="24"', '')
        .replace('height="24"', '')
        .replace('stroke="currentColor"', '')
        .replace('path', `path fill="#3fb1ce" stroke="SteelBlue" stroke-width="1"`)
        .replace(
            'circle',
            `circle fill="white" stroke="${hasCustomCenter ? 'none' : 'white'}" stroke-width="2"`
        )} 
    ${getMarkerInnerContent(symbolValue)}
    </svg>`;
}

const { directionMarkers, treeFileView, defaultOpacity, defaultWidth, showRouteWaterCrossings } =
    settings;

export class GPXLayer {
    fileId: string;
    file: Readable<GPXFileWithStatistics | undefined>;
    layerColor: string;
    folderColorOverride: string | undefined = undefined;
    selected: boolean = false;
    destroyed: boolean = false;
    currentWaypointData: GeoJSON.FeatureCollection | null = null;
    draggedWaypointIndex: number | null = null;
    draggingStartingPosition: maplibregl.Point = new maplibregl.Point(0, 0);
    unsubscribe: Function[] = [];
    private crossingMoveUpdate: (() => void) | null = null;

    updateBinded: () => void = this.update.bind(this);
    layerOnMouseEnterBinded: (e: any) => void = this.layerOnMouseEnter.bind(this);
    layerOnMouseLeaveBinded: () => void = this.layerOnMouseLeave.bind(this);
    layerOnMouseMoveBinded: (e: any) => void = this.layerOnMouseMove.bind(this);
    layerOnClickBinded: (e: MapLayerMouseEvent) => void = this.layerOnClick.bind(this);
    layerOnContextMenuBinded: (e: MapLayerMouseEvent) => void = this.layerOnContextMenu.bind(this);
    waypointLayerOnMouseEnterBinded: (e: MapLayerMouseEvent) => void =
        this.waypointLayerOnMouseEnter.bind(this);
    waypointLayerOnMouseLeaveBinded: (e: MapLayerMouseEvent) => void =
        this.waypointLayerOnMouseLeave.bind(this);
    waypointLayerOnClickBinded: (e: MapLayerMouseEvent) => void =
        this.waypointLayerOnClick.bind(this);
    waypointLayerOnMouseDownBinded: (e: MapLayerMouseEvent) => void =
        this.waypointLayerOnMouseDown.bind(this);
    waypointLayerOnTouchStartBinded: (e: MapLayerTouchEvent) => void =
        this.waypointLayerOnTouchStart.bind(this);
    waypointLayerOnMouseMoveBinded: (e: MapLayerMouseEvent | MapLayerTouchEvent) => void =
        this.waypointLayerOnMouseMove.bind(this);
    waypointLayerOnMouseUpBinded: (e: MapLayerMouseEvent | MapLayerTouchEvent) => void =
        this.waypointLayerOnMouseUp.bind(this);
    waypointLayerOnTouchCancelBinded: () => void = this.waypointLayerOnTouchCancel.bind(this);
    waypointLayerOnContextMenuBinded: (e: MapLayerMouseEvent) => void =
        this.waypointLayerOnContextMenu.bind(this);

    constructor(fileId: string, file: Readable<GPXFileWithStatistics | undefined>) {
        this.fileId = fileId;
        this.file = file;
        this.layerColor = getColor(fileId);
        this.unsubscribe.push(
            map.subscribe(($map) => {
                if ($map) {
                    $map.on('style.load', this.updateBinded);
                    this.update();
                }
            })
        );
        this.unsubscribe.push(file.subscribe(this.updateBinded));
        this.unsubscribe.push(
            selection.subscribe(($selection) => {
                let newSelected = $selection.hasAnyChildren(new ListFileItem(this.fileId));
                if (this.selected || newSelected) {
                    this.selected = newSelected;
                    this.update();
                }
                if (newSelected) {
                    this.moveToFront();
                }
            })
        );
        this.unsubscribe.push(directionMarkers.subscribe(this.updateBinded));
        this.unsubscribe.push(showRouteWaterCrossings.subscribe(this.updateBinded));
        this.unsubscribe.push(routeTypeFilter.subscribe(this.updateBinded));
        this.unsubscribe.push(library.subscribe(this.updateBinded));
    }

    update() {
        if (this.destroyed) {
            return;
        }

        const _map = get(map);
        const layerEventManager = map.layerEventManager;
        let file = get(this.file)?.file;
        const activeRouteTypes = get(routeTypeFilter);
        if (!_map || !layerEventManager || !file) {
            return;
        }

        const showFile = shouldShowFileForRouteTypeFilter(file, activeRouteTypes);

        if (
            file._data.style &&
            file._data.style.color &&
            this.layerColor !== `#${file._data.style.color}`
        ) {
            replaceColor(this.fileId, this.layerColor, `#${file._data.style.color}`);
            this.layerColor = `#${file._data.style.color}`;
        }

        const libraryState = get(library);
        const parentFolderId = getParentFolderId(libraryState, `file:${this.fileId}` as LibraryRef);
        this.folderColorOverride = getInheritedFolderColor(libraryState, parentFolderId);

        this.loadIcons();

        try {
            let source = _map.getSource(this.fileId) as GeoJSONSource | undefined;
            if (source) {
                source.setData(this.getGeoJSON());
            } else {
                _map.addSource(this.fileId, {
                    type: 'geojson',
                    data: this.getGeoJSON(),
                });
            }

            if (!_map.getLayer(this.fileId)) {
                _map.addLayer(
                    {
                        id: this.fileId,
                        type: 'line',
                        source: this.fileId,
                        layout: {
                            'line-join': 'round',
                            'line-cap': 'round',
                        },
                        paint: {
                            'line-color': ['get', 'color'],
                            'line-width': ['get', 'width'],
                            'line-opacity': ['get', 'opacity'],
                        },
                    },
                    ANCHOR_LAYER_KEY.tracks
                );

                layerEventManager.on('click', this.fileId, this.layerOnClickBinded);
                layerEventManager.on('contextmenu', this.fileId, this.layerOnContextMenuBinded);
                layerEventManager.on('mouseenter', this.fileId, this.layerOnMouseEnterBinded);
                layerEventManager.on('mouseleave', this.fileId, this.layerOnMouseLeaveBinded);
                layerEventManager.on('mousemove', this.fileId, this.layerOnMouseMoveBinded);
            }

            let visibleTrackSegmentIds: string[] = [];
            file.forEachSegment((segment, trackIndex, segmentIndex) => {
                if (showFile && !segment._data.hidden) {
                    visibleTrackSegmentIds.push(`${trackIndex}-${segmentIndex}`);
                }
            });

            // Show hidden segments if they are selected (even if file is filtered out)
            const $selection = get(selection);
            file.forEachSegment((segment, trackIndex, segmentIndex) => {
                if (
                    segment._data.hidden &&
                    $selection.hasAnyParent(
                        new ListTrackSegmentItem(this.fileId, trackIndex, segmentIndex)
                    )
                ) {
                    visibleTrackSegmentIds.push(`${trackIndex}-${segmentIndex}`);
                }
            });

            const segmentFilter: FilterSpecification = [
                'in',
                ['get', 'trackSegmentId'],
                ['literal', visibleTrackSegmentIds],
            ];

            _map.setFilter(this.fileId, segmentFilter, { validate: false });

            if (get(directionMarkers)) {
                if (!_map.getLayer(this.fileId + '-direction')) {
                    _map.addLayer(
                        {
                            id: this.fileId + '-direction',
                            type: 'symbol',
                            source: this.fileId,
                            layout: {
                                'text-field': '»',
                                'text-offset': [0, -0.06],
                                'text-keep-upright': false,
                                'text-max-angle': 361,
                                'text-allow-overlap': true,
                                'text-font': ['Open Sans Bold'],
                                'symbol-placement': 'line',
                                'symbol-spacing': 20,
                            },
                            paint: {
                                'text-color': 'white',
                                'text-halo-width': 0.2,
                                'text-halo-color': 'white',
                            },
                        },
                        ANCHOR_LAYER_KEY.directionMarkers
                    );
                }

                _map.setFilter(this.fileId + '-direction', segmentFilter, { validate: false });
            } else {
                if (_map.getLayer(this.fileId + '-direction')) {
                    _map.removeLayer(this.fileId + '-direction');
                }
            }

            let waypointSource = _map.getSource(this.fileId + '-waypoints') as
                | GeoJSONSource
                | undefined;
            this.currentWaypointData = this.getWaypointsGeoJSON();
            if (waypointSource) {
                waypointSource.setData(this.currentWaypointData);
            } else {
                _map.addSource(this.fileId + '-waypoints', {
                    type: 'geojson',
                    data: this.currentWaypointData,
                    promoteId: 'waypointIndex',
                });
            }

            if (!_map.getLayer(this.fileId + '-waypoints')) {
                _map.addLayer(
                    {
                        id: this.fileId + '-waypoints',
                        type: 'symbol',
                        source: this.fileId + '-waypoints',
                        layout: {
                            'icon-image': ['get', 'icon'],
                            'icon-size': 0.3,
                            'icon-anchor': 'bottom',
                            'icon-padding': 0,
                            'icon-allow-overlap': true,
                        },
                    },
                    ANCHOR_LAYER_KEY.waypoints
                );

                layerEventManager.on(
                    'mouseenter',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnMouseEnterBinded
                );
                layerEventManager.on(
                    'mouseleave',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnMouseLeaveBinded
                );
                layerEventManager.on(
                    'click',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnClickBinded
                );
                layerEventManager.on(
                    'mousedown',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnMouseDownBinded
                );
                layerEventManager.on(
                    'touchstart',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnTouchStartBinded
                );
                layerEventManager.on(
                    'contextmenu',
                    this.fileId + '-waypoints',
                    this.waypointLayerOnContextMenuBinded
                );
            }

            let visibleWaypoints: number[] = [];
            file.wpt.forEach((waypoint, waypointIndex) => {
                if (showFile && !waypoint._data.hidden) {
                    visibleWaypoints.push(waypointIndex);
                }
            });

            // Show hidden waypoints if they are selected (even if file is filtered out)
            file.wpt.forEach((waypoint, waypointIndex) => {
                if (
                    waypoint._data.hidden &&
                    $selection.hasAnyParent(new ListWaypointItem(this.fileId, waypointIndex))
                ) {
                    visibleWaypoints.push(waypointIndex);
                }
            });

            _map.setFilter(
                this.fileId + '-waypoints',
                ['in', ['get', 'waypointIndex'], ['literal', visibleWaypoints]],
                { validate: false }
            );

            this.updateCrossingsLayer(segmentFilter);
        } catch (_e) {
            // No reliable way to check if the map is ready to add sources and layers
            return;
        }
    }

    remove() {
        if (this.destroyed) {
            return;
        }

        this.destroyed = true;

        const _map = get(map);

        this.unsubscribe.forEach((unsubscribe) => unsubscribe());
        this.unsubscribe = [];

        if (_map) {
            _map.off('style.load', this.updateBinded);
            this.removeCrossingMoveUpdate(_map);
        }

        const layerEventManager = map.layerEventManager;
        if (layerEventManager) {
            layerEventManager.off('click', this.fileId, this.layerOnClickBinded);
            layerEventManager.off('contextmenu', this.fileId, this.layerOnContextMenuBinded);
            layerEventManager.off('mouseenter', this.fileId, this.layerOnMouseEnterBinded);
            layerEventManager.off('mouseleave', this.fileId, this.layerOnMouseLeaveBinded);
            layerEventManager.off('mousemove', this.fileId, this.layerOnMouseMoveBinded);

            layerEventManager.off(
                'mouseenter',
                this.fileId + '-waypoints',
                this.waypointLayerOnMouseEnterBinded
            );
            layerEventManager.off(
                'mouseleave',
                this.fileId + '-waypoints',
                this.waypointLayerOnMouseLeaveBinded
            );
            layerEventManager.off(
                'click',
                this.fileId + '-waypoints',
                this.waypointLayerOnClickBinded
            );
            layerEventManager.off(
                'mousedown',
                this.fileId + '-waypoints',
                this.waypointLayerOnMouseDownBinded
            );
            layerEventManager.off(
                'touchstart',
                this.fileId + '-waypoints',
                this.waypointLayerOnTouchStartBinded
            );
            layerEventManager.off(
                'contextmenu',
                this.fileId + '-waypoints',
                this.waypointLayerOnContextMenuBinded
            );
        }

        const tryRemoveLayer = (layerId: string) => {
            if (_map?.getLayer(layerId)) {
                try {
                    _map.removeLayer(layerId);
                } catch {}
            }
        };

        const tryRemoveSource = (sourceId: string) => {
            if (_map?.getSource(sourceId)) {
                try {
                    _map.removeSource(sourceId);
                } catch {}
            }
        };

        if (_map) {
            tryRemoveLayer(this.fileId + '-direction');
            tryRemoveLayer(this.fileId);
            tryRemoveSource(this.fileId);
            tryRemoveLayer(this.fileId + '-crossings');
            tryRemoveSource(this.fileId + '-crossings');
            tryRemoveLayer(this.fileId + '-waypoints');
            tryRemoveSource(this.fileId + '-waypoints');
        }

        removeColor(this.fileId, this.layerColor);
    }

    moveToFront() {
        const _map = get(map);
        if (!_map) {
            return;
        }
        if (_map.getLayer(this.fileId)) {
            _map.moveLayer(this.fileId, ANCHOR_LAYER_KEY.tracks);
        }
        if (_map.getLayer(this.fileId + '-waypoints')) {
            _map.moveLayer(this.fileId + '-waypoints', ANCHOR_LAYER_KEY.waypoints);
        }
        if (_map.getLayer(this.fileId + '-direction')) {
            _map.moveLayer(this.fileId + '-direction', ANCHOR_LAYER_KEY.directionMarkers);
        }
        if (_map.getLayer(this.fileId + '-crossings')) {
            _map.moveLayer(this.fileId + '-crossings', ANCHOR_LAYER_KEY.waypoints);
        }
    }

    layerOnMouseEnter(e: any) {
        let trackIndex = e.features[0].properties.trackIndex;
        let segmentIndex = e.features[0].properties.segmentIndex;

        if (
            get(currentTool) === Tool.SCISSORS &&
            get(selection).hasAnyParent(
                new ListTrackSegmentItem(this.fileId, trackIndex, segmentIndex)
            )
        ) {
            mapCursor.notify(MapCursorState.SCISSORS, true);
        } else {
            mapCursor.notify(MapCursorState.LAYER_HOVER, true);
        }
    }

    layerOnMouseLeave() {
        mapCursor.notify(MapCursorState.SCISSORS, false);
        mapCursor.notify(MapCursorState.LAYER_HOVER, false);
        if (this.selected && get(currentTool) !== Tool.ROUTING) {
            hoveredPoint.set(null);
        }
    }

    layerOnMouseMove(e: any) {
        if (this.selected && get(currentTool) !== Tool.ROUTING) {
            hoveredPoint.set({
                lat: e.lngLat.lat,
                lon: e.lngLat.lng,
            });
        }
        if (e.originalEvent.altKey) {
            let trackIndex = e.features[0].properties.trackIndex;
            let segmentIndex = e.features[0].properties.segmentIndex;

            const file = get(this.file)?.file;
            if (file) {
                const closest = getClosestLinePoint(
                    file.trk[trackIndex].trkseg[segmentIndex].trkpt,
                    { lat: e.lngLat.lat, lon: e.lngLat.lng }
                );
                trackpointPopup?.setItem({ item: closest, fileId: this.fileId });
            }
        }
    }

    layerOnClick(e: MapLayerMouseEvent) {
        let trackIndex = e.features![0].properties!.trackIndex;
        let segmentIndex = e.features![0].properties!.segmentIndex;

        if (
            get(currentTool) === Tool.SCISSORS &&
            get(selection).hasAnyParent(
                new ListTrackSegmentItem(this.fileId, trackIndex, segmentIndex)
            )
        ) {
            if (get(map)?.queryRenderedFeatures(e.point, { layers: ['split-controls'] }).length) {
                // Clicked on split control, ignoring
                return;
            }

            fileActions.split(get(splitAs), this.fileId, trackIndex, segmentIndex, {
                lat: e.lngLat.lat,
                lon: e.lngLat.lng,
            });
            return;
        }

        let file = get(this.file)?.file;
        if (!file) {
            return;
        }

        let item = undefined;
        if (get(treeFileView) && file.getSegments().length > 1) {
            // Select inner item
            item =
                file.children[trackIndex].children.length > 1
                    ? new ListTrackSegmentItem(this.fileId, trackIndex, segmentIndex)
                    : new ListTrackItem(this.fileId, trackIndex);
        } else {
            item = new ListFileItem(this.fileId);
        }

        if (
            get(currentTool) === Tool.ROUTING &&
            get(selection).hasAnyChildren(new ListRootItem(), true, ['waypoints']) &&
            get(selection).hasAnyParent(item)
        ) {
            (e.originalEvent as any).__mapLayerHandled = true;
            return;
        }

        const currentSelection = get(selection);
        if (
            get(currentTool) === Tool.ROUTING &&
            currentSelection.hasAnyChildren(new ListRootItem(), true, ['waypoints']) &&
            !currentSelection.hasAnyParent(item)
        ) {
            return;
        }

        const clickedInsideSelectedRoute =
            currentSelection.hasAnyParent(item) ||
            currentSelection.hasAnyChildren(item, false, ['waypoints']);

        if (e.originalEvent.ctrlKey || e.originalEvent.metaKey || e.originalEvent.shiftKey) {
            selection.addSelectItem(item);
        } else if (clickedInsideSelectedRoute) {
            (e.originalEvent as any).__mapLayerHandled = true;
            return;
        } else {
            librarySelection.clear();
            selection.selectItem(item);
        }
        (e.originalEvent as any).__mapLayerHandled = true;
    }

    layerOnContextMenu(e: any) {
        if (e.originalEvent.ctrlKey) {
            this.layerOnClick(e);
            return;
        }
        const file = get(this.file)?.file;
        if (!file) return;
        (e.originalEvent as any).__mapLayerHandled = true;
        const item = new ListFileItem(this.fileId);
        mapContextMenuRequest.item = item;
        mapContextMenuRequest.x = e.originalEvent.clientX;
        mapContextMenuRequest.y = e.originalEvent.clientY;
    }

    waypointLayerOnContextMenu(e: MapLayerMouseEvent) {
        const waypointIndex = e.features?.[0]?.properties?.waypointIndex;
        (e.originalEvent as any).__mapLayerHandled = true;
        const item =
            typeof waypointIndex === 'number'
                ? new ListWaypointItem(this.fileId, waypointIndex)
                : new ListFileItem(this.fileId);
        mapContextMenuRequest.item = item;
        mapContextMenuRequest.x = e.originalEvent.clientX;
        mapContextMenuRequest.y = e.originalEvent.clientY;
    }

    waypointLayerOnMouseEnter(_e: MapLayerMouseEvent) {
        if (this.draggedWaypointIndex !== null) {
            return;
        }

        const _map = get(map);
        if (_map) {
            _map.getCanvas().style.cursor = 'pointer';
        }

        mapCursor.notify(MapCursorState.WAYPOINT_HOVER, true);
    }

    waypointLayerOnMouseLeave() {
        const _map = get(map);
        if (_map) {
            _map.getCanvas().style.cursor = '';
        }

        mapCursor.notify(MapCursorState.WAYPOINT_HOVER, false);
    }

    waypointLayerOnClick(e: MapLayerMouseEvent) {
        e.preventDefault();
        (e.originalEvent as any).__mapLayerHandled = true;

        const file = get(this.file)?.file;
        if (!file) {
            return;
        }

        const targets = (e.features ?? [])
            .map((feature) => {
                const waypointIndex = feature.properties?.waypointIndex;
                if (typeof waypointIndex !== 'number') return null;
                const waypoint = file.wpt[waypointIndex];
                if (!waypoint) return null;
                return {
                    item: waypoint,
                    fileId: this.fileId,
                };
            })
            .filter((item): item is { item: Waypoint; fileId: string } => item !== null);

        if (targets.length === 0) return;

        let waypointIndex = e.features![0].properties!.waypointIndex;
        let waypoint = file.wpt[waypointIndex];
        if (get(currentTool) === Tool.WAYPOINT) {
            if (this.selected) {
                if (e.originalEvent.shiftKey) {
                    fileActions.deleteWaypoint(this.fileId, waypointIndex);
                } else {
                    selection.selectItem(new ListWaypointItem(this.fileId, waypointIndex));
                    selectedWaypoint.set([waypoint, this.fileId]);
                }
            } else {
                if (get(treeFileView)) {
                    selection.selectItem(new ListWaypointItem(this.fileId, waypointIndex));
                } else {
                    selection.selectItem(new ListFileItem(this.fileId));
                }
                selectedWaypoint.set([waypoint, this.fileId]);
            }
        } else {
            if (get(treeFileView)) {
                if ((e.originalEvent.ctrlKey || e.originalEvent.metaKey) && this.selected) {
                    selection.addSelectItem(new ListWaypointItem(this.fileId, waypointIndex));
                } else {
                    librarySelection.clear();
                    selection.selectItem(new ListWaypointItem(this.fileId, waypointIndex));
                }
            } else {
                if (!this.selected) {
                    librarySelection.clear();
                    selection.selectItem(new ListFileItem(this.fileId));
                }
            }

            if (targets.length === 1) {
                waypointPopup?.setItem(targets[0], { pinned: true });
            } else {
                waypointPopup?.setItem(
                    { item: targets[0].item, items: targets, itemIndex: 0 },
                    { pinned: true }
                );
            }
        }
    }

    waypointLayerOnMouseDown(e: MapLayerMouseEvent) {
        if (get(currentTool) !== Tool.WAYPOINT || !this.selected) {
            return;
        }
        const _map = get(map);
        if (!_map) {
            return;
        }

        e.preventDefault();
        _map.dragPan.disable();

        this.draggedWaypointIndex = e.features![0].properties!.waypointIndex;
        this.draggingStartingPosition = e.point;
        waypointPopup?.hide();

        _map.on('mousemove', this.waypointLayerOnMouseMoveBinded);
        _map.once('mouseup', this.waypointLayerOnMouseUpBinded);
    }

    waypointLayerOnTouchStart(e: MapLayerTouchEvent) {
        if (e.points.length !== 1 || get(currentTool) !== Tool.WAYPOINT || !this.selected) {
            return;
        }
        const _map = get(map);
        if (!_map) {
            return;
        }

        this.draggedWaypointIndex = e.features![0].properties!.waypointIndex;
        this.draggingStartingPosition = e.point;
        waypointPopup?.hide();

        e.preventDefault();
        _map.dragPan.disable();

        _map.on('touchmove', this.waypointLayerOnMouseMoveBinded);
        _map.once('touchend', this.waypointLayerOnMouseUpBinded);
        _map.getCanvas().addEventListener('touchcancel', this.waypointLayerOnTouchCancelBinded, {
            once: true,
        });
    }

    waypointLayerOnMouseMove(e: MapLayerMouseEvent | MapLayerTouchEvent) {
        if (this.draggedWaypointIndex === null || e.point.equals(this.draggingStartingPosition)) {
            return;
        }

        mapCursor.notify(MapCursorState.WAYPOINT_DRAGGING, true);

        (
            this.currentWaypointData!.features[this.draggedWaypointIndex].geometry as GeoJSON.Point
        ).coordinates = [e.lngLat.lng, e.lngLat.lat];

        let waypointSource = get(map)?.getSource(this.fileId + '-waypoints') as
            | GeoJSONSource
            | undefined;
        if (waypointSource) {
            waypointSource.updateData({
                update: [
                    {
                        id: this.draggedWaypointIndex,
                        newGeometry: {
                            type: 'Point',
                            coordinates: [e.lngLat.lng, e.lngLat.lat],
                        },
                    },
                ],
            });
        }
    }

    waypointLayerOnMouseUp(e: MapLayerMouseEvent | MapLayerTouchEvent) {
        mapCursor.notify(MapCursorState.WAYPOINT_DRAGGING, false);

        const _map = get(map);
        if (!_map) {
            return;
        }

        _map.dragPan.enable();

        _map.off('mousemove', this.waypointLayerOnMouseMoveBinded);
        _map.off('touchmove', this.waypointLayerOnMouseMoveBinded);
        _map.getCanvas().removeEventListener('touchcancel', this.waypointLayerOnTouchCancelBinded);

        if (this.draggedWaypointIndex === null) {
            return;
        }
        if (e.point.equals(this.draggingStartingPosition)) {
            this.draggedWaypointIndex = null;
            return;
        }

        getElevation([
            {
                lat: e.lngLat.lat,
                lon: e.lngLat.lng,
            },
        ]).then((ele) => {
            if (this.draggedWaypointIndex === null) {
                return;
            }
            fileActionManager.applyToFile(this.fileId, (file) => {
                let wpt = file.wpt[this.draggedWaypointIndex!];
                wpt.setCoordinates({
                    lat: e.lngLat.lat,
                    lon: e.lngLat.lng,
                });
                wpt.ele = ele[0];
            });
            this.draggedWaypointIndex = null;
        });
    }

    waypointLayerOnTouchCancel() {
        mapCursor.notify(MapCursorState.WAYPOINT_DRAGGING, false);

        const _map = get(map);
        if (!_map) {
            return;
        }

        _map.dragPan.enable();
        _map.off('touchmove', this.waypointLayerOnMouseMoveBinded);
        _map.getCanvas().removeEventListener('touchcancel', this.waypointLayerOnTouchCancelBinded);
        this.draggedWaypointIndex = null;
    }

    updateCrossingsLayer(segmentFilter: FilterSpecification) {
        const _map = get(map);
        if (!_map) return;

        const enabled = get(showRouteWaterCrossings);

        this.loadCrossingIcon();

        const sourceId = this.fileId + '-crossings';
        const layerId = sourceId;
        const data: GeoJSON.FeatureCollection = enabled
            ? this.getCrossingsGeoJSON()
            : { type: 'FeatureCollection', features: [] };
        const source = _map.getSource(sourceId) as GeoJSONSource | undefined;

        if (source) {
            source.setData(data);
        } else {
            _map.addSource(sourceId, {
                type: 'geojson',
                data,
            });
        }

        if (!_map.getLayer(layerId)) {
            _map.addLayer(
                {
                    id: layerId,
                    type: 'symbol',
                    source: sourceId,
                    layout: {
                        'icon-image': 'route-water-crossing',
                        'icon-size': 0.36,
                        'icon-allow-overlap': true,
                        'icon-ignore-placement': true,
                    },
                },
                ANCHOR_LAYER_KEY.waypoints
            );
        }

        _map.setFilter(
            layerId,
            enabled && this.selected ? segmentFilter : ['==', ['get', 'hidden'], false],
            {
                validate: false,
            }
        );

        if (enabled && this.selected && !this.crossingMoveUpdate) {
            this.crossingMoveUpdate = () => {
                const currentSource = get(map)?.getSource(sourceId) as GeoJSONSource | undefined;
                currentSource?.setData(this.getCrossingsGeoJSON());
            };
            _map.on('moveend', this.crossingMoveUpdate);
        } else if (!enabled || !this.selected) {
            this.removeCrossingMoveUpdate(_map);
        }
    }

    removeCrossingMoveUpdate(_map: maplibregl.Map) {
        if (!this.crossingMoveUpdate) return;
        _map.off('moveend', this.crossingMoveUpdate);
        this.crossingMoveUpdate = null;
    }

    getCrossingsGeoJSON(): GeoJSON.FeatureCollection {
        const _map = get(map);
        if (
            !get(showRouteWaterCrossings) ||
            !_map ||
            !this.selected ||
            !_map.getLayer(this.fileId)
        ) {
            return { type: 'FeatureCollection', features: [] };
        }

        const routeFeatures = _map.queryRenderedFeatures(undefined, { layers: [this.fileId] });
        const waterwayFeatures = _map.queryRenderedFeatures().filter(isRiverOrStreamFeature);
        const features: GeoJSON.Feature[] = [];
        const seenPixels: maplibregl.Point[] = [];

        for (const routeFeature of routeFeatures) {
            const routeLines = getLineCoordinates(routeFeature.geometry);
            if (routeLines.length === 0) continue;

            for (const waterwayFeature of waterwayFeatures) {
                const waterwayLines = getLineCoordinates(waterwayFeature.geometry);
                if (waterwayLines.length === 0) continue;

                for (const routeLine of routeLines) {
                    for (let routeIndex = 1; routeIndex < routeLine.length; routeIndex++) {
                        for (const waterwayLine of waterwayLines) {
                            for (
                                let waterIndex = 1;
                                waterIndex < waterwayLine.length;
                                waterIndex++
                            ) {
                                const crossing = getSegmentIntersection(
                                    routeLine[routeIndex - 1],
                                    routeLine[routeIndex],
                                    waterwayLine[waterIndex - 1],
                                    waterwayLine[waterIndex]
                                );
                                if (!crossing || this.isBridgeOrTunnelAt(crossing)) continue;

                                const crossingPoint = _map.project(crossing);
                                if (
                                    seenPixels.some(
                                        (point) => point.dist(crossingPoint) < CROSSING_HITBOX_PX
                                    )
                                ) {
                                    continue;
                                }
                                seenPixels.push(crossingPoint);

                                features.push({
                                    type: 'Feature',
                                    geometry: {
                                        type: 'Point',
                                        coordinates: crossing,
                                    },
                                    properties: {
                                        trackSegmentId: routeFeature.properties?.trackSegmentId,
                                        hidden: false,
                                    },
                                });
                            }
                        }
                    }
                }
            }
        }

        return { type: 'FeatureCollection', features };
    }

    isBridgeOrTunnelAt(coordinates: Coordinate) {
        const _map = get(map);
        if (!_map) return false;

        const point = _map.project(coordinates);
        const hitbox: [maplibregl.PointLike, maplibregl.PointLike] = [
            [point.x - BRIDGE_TUNNEL_EXCLUSION_PX, point.y - BRIDGE_TUNNEL_EXCLUSION_PX],
            [point.x + BRIDGE_TUNNEL_EXCLUSION_PX, point.y + BRIDGE_TUNNEL_EXCLUSION_PX],
        ];

        return _map.queryRenderedFeatures(hitbox).some(isBridgeOrTunnelFeature);
    }

    loadCrossingIcon() {
        const _map = get(map);
        if (!_map) return;

        loadSVGIcon(
            _map,
            'route-water-crossing',
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" fill="#0ea5e9" stroke="white" stroke-width="3"/>
                <path d="M7 12c1.2-1.2 2.8-1.2 4 0s2.8 1.2 4 0 2.8-1.2 4 0" fill="none" stroke="white" stroke-width="2" stroke-linecap="round"/>
            </svg>`
        );
    }

    getGeoJSON(): GeoJSON.FeatureCollection {
        let file = get(this.file)?.file;
        if (!file) {
            return {
                type: 'FeatureCollection',
                features: [],
            };
        }

        let data = file.toGeoJSON();

        let trackIndex = 0,
            segmentIndex = 0;
        for (let feature of data.features) {
            if (!feature.properties) {
                feature.properties = {};
            }
            if (this.folderColorOverride) {
                feature.properties.color = this.folderColorOverride;
            } else if (!feature.properties.color) {
                feature.properties.color = this.layerColor;
            }
            if (!feature.properties.opacity) {
                feature.properties.opacity = get(defaultOpacity);
            }
            if (!feature.properties.width) {
                feature.properties.width = get(defaultWidth);
            }
            if (
                get(selection).hasAnyParent(
                    new ListTrackSegmentItem(this.fileId, trackIndex, segmentIndex)
                ) ||
                get(selection).hasAnyChildren(new ListWaypointsItem(this.fileId), true)
            ) {
                feature.properties.width = feature.properties.width + 8;
                feature.properties.opacity = Math.min(1, feature.properties.opacity + 0.1);
            }
            feature.properties.trackIndex = trackIndex;
            feature.properties.segmentIndex = segmentIndex;
            feature.properties.trackSegmentId = `${trackIndex}-${segmentIndex}`;

            segmentIndex++;
            if (segmentIndex >= file.trk[trackIndex].trkseg.length) {
                segmentIndex = 0;
                trackIndex++;
            }
        }
        return data;
    }

    getWaypointsGeoJSON(): GeoJSON.FeatureCollection {
        let file = get(this.file)?.file;

        let data: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: [],
        };

        if (!file) {
            return data;
        }

        file.wpt.forEach((waypoint, index) => {
            const resolved = resolveWaypointSymbol(waypoint.sym);
            data.features.push({
                type: 'Feature',
                geometry: {
                    type: 'Point',
                    coordinates: [waypoint.getLongitude(), waypoint.getLatitude()],
                },
                properties: {
                    fileId: this.fileId,
                    waypointIndex: index,
                    icon: `waypoint-${resolved?.id ?? 'default'}-${this.layerColor}`,
                },
            });
        });

        return data;
    }

    loadIcons() {
        const _map = get(map);
        let file = get(this.file)?.file;
        if (!_map || !file) {
            return;
        }

        let symbolIds = new Set<string | undefined>();
        file.wpt.forEach((waypoint) => {
            symbolIds.add(resolveWaypointSymbol(waypoint.sym)?.id);
        });

        symbolIds.forEach((symbolId) => {
            const iconId = `waypoint-${symbolId ?? 'default'}-${this.layerColor}`;
            const waypoint = file.wpt.find(
                (item) => resolveWaypointSymbol(item.sym)?.id === symbolId
            );
            loadSVGIcon(_map, iconId, getSvgForSymbol(waypoint?.sym, this.layerColor));
        });
    }
}
