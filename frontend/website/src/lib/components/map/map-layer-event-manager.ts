import * as maplibregl from 'maplibre-gl';
import { get } from 'svelte/store';
import { currentTool, Tool } from '#lib/components/toolbar/tools.js';

type MapLayerMouseEventListener = (e: maplibregl.MapLayerMouseEvent) => void;
type MapLayerTouchEventListener = (e: maplibregl.MapLayerTouchEvent) => void;
type MapLayerEventType =
    | 'mousemove'
    | 'mouseenter'
    | 'mouseleave'
    | 'mousedown'
    | 'click'
    | 'contextmenu'
    | 'touchstart';

type MapLayerListener = {
    mousemoves: MapLayerMouseEventListener[];
    mouseenters: MapLayerMouseEventListener[];
    mouseleaves: MapLayerMouseEventListener[];
    mousedowns: MapLayerMouseEventListener[];
    clicks: MapLayerMouseEventListener[];
    contextmenus: MapLayerMouseEventListener[];
    touchstarts: MapLayerTouchEventListener[];
};

type MapLayerHandlerRegistry = Partial<Record<MapLayerEventType, (e: any) => void>>;

const ROUTING_BLOCKED_EVENTS = new Set<MapLayerEventType>(['click', 'mouseenter', 'mouseleave']);

export class MapLayerEventManager {
    private _map: maplibregl.Map;
    private _listeners: Record<string, MapLayerListener> = {};
    private _mapHandlers: Record<string, MapLayerHandlerRegistry> = {};
    private _routingBlockedLayers: Set<string> = new Set();

    constructor(map: maplibregl.Map) {
        this._map = map;
    }

    on(
        eventType: MapLayerEventType,
        layerId: string,
        listener: MapLayerMouseEventListener | MapLayerTouchEventListener,
        options?: { blockInRoutingMode?: boolean }
    ) {
        if (options?.blockInRoutingMode) {
            this._routingBlockedLayers.add(layerId);
        }
        if (!this._listeners[layerId]) {
            this._listeners[layerId] = {
                mousemoves: [],
                mouseenters: [],
                mouseleaves: [],
                mousedowns: [],
                clicks: [],
                contextmenus: [],
                touchstarts: [],
            };
        }

        const listeners = this._getListenerArray(this._listeners[layerId], eventType);
        listeners.push(listener as any);

        if (!this._mapHandlers[layerId]?.[eventType]) {
            const handler = (e: any) => this._dispatchLayerEvent(eventType, layerId, e);
            this._map.on(eventType, layerId, handler as any);
            if (!this._mapHandlers[layerId]) {
                this._mapHandlers[layerId] = {};
            }
            this._mapHandlers[layerId]![eventType] = handler;
        }
    }

    off(
        eventType: MapLayerEventType,
        layerId: string,
        listener: MapLayerMouseEventListener | MapLayerTouchEventListener
    ) {
        const layerListeners = this._listeners[layerId];
        if (!layerListeners) return;

        const filteredListeners = this._getListenerArray(layerListeners, eventType).filter(
            (l) => l !== listener
        );

        switch (eventType) {
            case 'mousemove':
                layerListeners.mousemoves = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'mouseenter':
                layerListeners.mouseenters = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'mouseleave':
                layerListeners.mouseleaves = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'mousedown':
                layerListeners.mousedowns = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'click':
                layerListeners.clicks = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'contextmenu':
                layerListeners.contextmenus = filteredListeners as MapLayerMouseEventListener[];
                break;
            case 'touchstart':
                layerListeners.touchstarts = filteredListeners as MapLayerTouchEventListener[];
                break;
        }

        const isEmpty =
            layerListeners.mousemoves.length === 0 &&
            layerListeners.mouseenters.length === 0 &&
            layerListeners.mouseleaves.length === 0 &&
            layerListeners.mousedowns.length === 0 &&
            layerListeners.clicks.length === 0 &&
            layerListeners.contextmenus.length === 0 &&
            layerListeners.touchstarts.length === 0;

        if (filteredListeners.length === 0 && this._mapHandlers[layerId]?.[eventType]) {
            this._map.off(eventType, layerId, this._mapHandlers[layerId]![eventType] as any);
            delete this._mapHandlers[layerId]![eventType];
        }

        if (isEmpty) {
            delete this._listeners[layerId];
            delete this._mapHandlers[layerId];
            this._routingBlockedLayers.delete(layerId);
        }
    }

    private _dispatchLayerEvent(
        eventType: MapLayerEventType,
        layerId: string,
        event: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent
    ) {
        if (
            ROUTING_BLOCKED_EVENTS.has(eventType) &&
            this._routingBlockedLayers.has(layerId) &&
            get(currentTool) === Tool.ROUTING
        ) {
            return;
        }

        const layerListeners = this._listeners[layerId];
        if (!layerListeners) return;
        if (
            eventType === 'mousemove' &&
            'buttons' in event.originalEvent &&
            event.originalEvent.buttons > 0
        )
            return;

        const listeners = this._getListenerArray(layerListeners, eventType);
        listeners.forEach((listener) => {
            (listener as any)(event);
        });
    }

    private _getListenerArray(
        listeners: MapLayerListener,
        eventType: MapLayerEventType
    ): Array<MapLayerMouseEventListener | MapLayerTouchEventListener> {
        switch (eventType) {
            case 'mousemove':
                return listeners.mousemoves;
            case 'mouseenter':
                return listeners.mouseenters;
            case 'mouseleave':
                return listeners.mouseleaves;
            case 'mousedown':
                return listeners.mousedowns;
            case 'click':
                return listeners.clicks;
            case 'contextmenu':
                return listeners.contextmenus;
            case 'touchstart':
                return listeners.touchstarts;
        }
    }
}
