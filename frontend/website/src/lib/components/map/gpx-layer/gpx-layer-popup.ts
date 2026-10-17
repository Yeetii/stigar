import { MapPopup } from '#lib/components/map/map-popup.js';

export let waypointPopup: MapPopup | null = null;
export let trackpointPopup: MapPopup | null = null;
export let trailMarkingPopup: MapPopup | null = null;
export let statsHuntersTilePopup: MapPopup | null = null;

export function createPopups(map: maplibregl.Map) {
    removePopups();
    waypointPopup = new MapPopup(map, {
        closeButton: false,
        focusAfterOpen: false,
        maxWidth: undefined,
        hideDistance: 110,
        offset: {
            center: [0, 0],
            top: [0, 0],
            'top-left': [0, 0],
            'top-right': [0, 0],
            bottom: [0, -30],
            'bottom-left': [0, -30],
            'bottom-right': [0, -30],
            left: [10, -15],
            right: [-10, -15],
        },
    });
    trackpointPopup = new MapPopup(map, {
        closeButton: false,
        focusAfterOpen: false,
        maxWidth: undefined,
        hideOnMouseMove: true,
    });
    trailMarkingPopup = new MapPopup(map, {
        closeButton: false,
        focusAfterOpen: false,
        maxWidth: undefined,
        hideOnMouseMove: false,
        offset: {
            center: [0, 0],
            top: [0, 0],
            'top-left': [0, 0],
            'top-right': [0, 0],
            bottom: [0, -30],
            'bottom-left': [0, -30],
            'bottom-right': [0, -30],
            left: [10, -15],
            right: [-10, -15],
        },
    });
    statsHuntersTilePopup = new MapPopup(map, {
        closeButton: false,
        focusAfterOpen: false,
        maxWidth: undefined,
        hideOnMouseMove: false,
        offset: {
            center: [0, 0],
            top: [0, 0],
            'top-left': [0, 0],
            'top-right': [0, 0],
            bottom: [0, -30],
            'bottom-left': [0, -30],
            'bottom-right': [0, -30],
            left: [10, -15],
            right: [-10, -15],
        },
    });
}

export function removePopups() {
    if (waypointPopup !== null) {
        waypointPopup.remove();
        waypointPopup = null;
    }
    if (trackpointPopup !== null) {
        trackpointPopup.remove();
        trackpointPopup = null;
    }
    if (trailMarkingPopup !== null) {
        trailMarkingPopup.remove();
        trailMarkingPopup = null;
    }
    if (statsHuntersTilePopup !== null) {
        statsHuntersTilePopup.remove();
        statsHuntersTilePopup = null;
    }
}
