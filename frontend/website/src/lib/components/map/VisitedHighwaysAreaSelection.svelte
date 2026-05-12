<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import maplibregl from 'maplibre-gl';
    import { map } from '$lib/components/map/map';
    import { HIGHWAYS_VECTOR_LAYER_IDS } from '$lib/components/map/trails/highways-style';
    import { visitedPathIds } from '$lib/stores/visited-paths';
    import { computeVisitedHighwaySelectionStats } from '$lib/components/map/visited-highways-selection/visited-highways-selection';
    import { getDistanceWithUnits } from '$lib/units';
    import { i18n } from '$lib/i18n.svelte';

    let isDragging = $state(false);
    let startClientX = $state(0);
    let startClientY = $state(0);
    let currentClientX = $state(0);
    let currentClientY = $state(0);

    let boxLeft = $derived(Math.min(startClientX, currentClientX));
    let boxTop = $derived(Math.min(startClientY, currentClientY));
    let boxWidth = $derived(Math.abs(currentClientX - startClientX));
    let boxHeight = $derived(Math.abs(currentClientY - startClientY));
    let persistedBoxRect = $state<{
        left: number;
        top: number;
        width: number;
        height: number;
    } | null>(null);
    let persistedSelectionBounds = $state<{
        west: number;
        south: number;
        east: number;
        north: number;
    } | null>(null);

    let canvas: HTMLCanvasElement | null = null;
    let boxSelectActive = $state(false);
    let highwayStatsPopup: maplibregl.Popup | null = null;
    const POPUP_EDGE_GAP_PX = 28;

    type PopupPlacement = 'top' | 'bottom' | 'left' | 'right';

    function removeHighwayStatsPopup() {
        const popup = highwayStatsPopup;
        highwayStatsPopup = null;
        persistedSelectionBounds = null;
        persistedBoxRect = null;
        popup?.remove();
    }

    function updatePersistedBoxRect() {
        const _map = get(map);
        if (!_map || !persistedSelectionBounds) {
            persistedBoxRect = null;
            return;
        }

        const northWest = _map.project([
            persistedSelectionBounds.west,
            persistedSelectionBounds.north,
        ]);
        const southEast = _map.project([
            persistedSelectionBounds.east,
            persistedSelectionBounds.south,
        ]);

        persistedBoxRect = {
            left: Math.min(northWest.x, southEast.x),
            top: Math.min(northWest.y, southEast.y),
            width: Math.abs(southEast.x - northWest.x),
            height: Math.abs(southEast.y - northWest.y),
        };
    }

    function onMapInteractionStart() {
        removeHighwayStatsPopup();
    }

    function formatPercent(value: number) {
        return `${value.toFixed(1)}%`;
    }

    function formatDistanceMeters(value: number) {
        return getDistanceWithUnits(value / 1000);
    }

    function buildCategoryBarHtml(
        label: string,
        visitedMeters: number,
        totalMeters: number,
        percent: number
    ) {
        const visitedValue = formatDistanceMeters(visitedMeters);
        const totalValue = formatDistanceMeters(totalMeters);
        return `<div class="map-popup-bar"><div class="map-popup-bar__header"><span class="map-popup-bar__label">${label}</span><span class="map-popup-bar__percent">${formatPercent(percent)}</span></div><div class="map-popup-bar__track"><div class="map-popup-bar__fill" style="width:${Math.max(0, Math.min(100, percent))}%"></div></div><div class="map-popup-bar__values"><span class="map-popup-bar__visited">${visitedValue}</span><span class="map-popup-bar__total">of ${totalValue}</span></div></div>`;
    }

    function buildHighwayStatsPopupHtml(
        stats: ReturnType<typeof computeVisitedHighwaySelectionStats>
    ) {
        const bars = [
            buildCategoryBarHtml(
                i18n._('toolbar.visited_highways_stats.total_length', 'Total'),
                stats.visitedLengthMeters,
                stats.totalLengthMeters,
                stats.visitedPercent
            ),
            buildCategoryBarHtml(
                i18n._('toolbar.visited_highways_stats.total_trails', 'Trails'),
                stats.visitedTrailLengthMeters,
                stats.totalTrailLengthMeters,
                stats.visitedTrailPercent
            ),
            buildCategoryBarHtml(
                i18n._('toolbar.visited_highways_stats.total_tracks', 'Tracks'),
                stats.visitedTrackLengthMeters,
                stats.totalTrackLengthMeters,
                stats.visitedTrackPercent
            ),
        ].join('');

        return `<div class="map-popup-plain"><div class="map-popup-plain__title">${i18n._('toolbar.visited_highways_stats.popup_title', 'Visited paths stats')}</div><div class="map-popup-bar-list">${bars}</div></div>`;
    }

    function getPopupPlacementPoint(
        selectionBounds: NonNullable<typeof persistedSelectionBounds>,
        placement: PopupPlacement
    ): maplibregl.LngLatLike {
        const centerLng = (selectionBounds.west + selectionBounds.east) / 2;
        const centerLat = (selectionBounds.north + selectionBounds.south) / 2;

        switch (placement) {
            case 'bottom':
                return [centerLng, selectionBounds.south];
            case 'left':
                return [selectionBounds.west, centerLat];
            case 'right':
                return [selectionBounds.east, centerLat];
            case 'top':
            default:
                return [centerLng, selectionBounds.north];
        }
    }

    function getPopupAnchor(
        placement: PopupPlacement
    ): NonNullable<maplibregl.PopupOptions['anchor']> {
        switch (placement) {
            case 'bottom':
                return 'top';
            case 'left':
                return 'right';
            case 'right':
                return 'left';
            case 'top':
            default:
                return 'bottom';
        }
    }

    function pickPopupPlacement(
        mapWidth: number,
        mapHeight: number,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        popupWidth: number,
        popupHeight: number
    ): PopupPlacement {
        const topSpace = y1;
        const bottomSpace = mapHeight - y2;
        const leftSpace = x1;
        const rightSpace = mapWidth - x2;

        if (topSpace >= popupHeight + POPUP_EDGE_GAP_PX) {
            return 'top';
        }

        if (bottomSpace >= popupHeight + POPUP_EDGE_GAP_PX) {
            return 'bottom';
        }

        const rightFits = rightSpace >= popupWidth + POPUP_EDGE_GAP_PX;
        const leftFits = leftSpace >= popupWidth + POPUP_EDGE_GAP_PX;

        if (rightFits || leftFits) {
            if (rightFits && (!leftFits || rightSpace >= leftSpace)) {
                return 'right';
            }
            return 'left';
        }

        const fallbackPlacements: Array<{ placement: PopupPlacement; space: number }> = [
            { placement: 'bottom', space: bottomSpace },
            { placement: 'right', space: rightSpace },
            { placement: 'left', space: leftSpace },
        ];

        fallbackPlacements.sort((a, b) => b.space - a.space);
        return fallbackPlacements[0]?.placement ?? 'bottom';
    }

    function createHighwayStatsPopup(
        _map: maplibregl.Map,
        selectionBounds: NonNullable<typeof persistedSelectionBounds>,
        html: string,
        placement: PopupPlacement
    ) {
        return new maplibregl.Popup({
            anchor: getPopupAnchor(placement),
            closeButton: true,
            closeOnClick: false,
        })
            .setLngLat(getPopupPlacementPoint(selectionBounds, placement))
            .setHTML(html)
            .addTo(_map);
    }

    function showVisitedHighwayStats(
        _map: maplibregl.Map,
        x1: number,
        y1: number,
        x2: number,
        y2: number
    ) {
        const layerId = HIGHWAYS_VECTOR_LAYER_IDS.baseLine;
        if (!_map.getLayer(layerId)) {
            return;
        }

        const features = _map.queryRenderedFeatures(
            [
                [x1, y1],
                [x2, y2],
            ],
            { layers: [layerId] }
        );

        const topLeft = _map.unproject([x1, y1]);
        const bottomRight = _map.unproject([x2, y2]);
        const selectionBounds = {
            west: Math.min(topLeft.lng, bottomRight.lng),
            south: Math.min(topLeft.lat, bottomRight.lat),
            east: Math.max(topLeft.lng, bottomRight.lng),
            north: Math.max(topLeft.lat, bottomRight.lat),
        };
        const stats = computeVisitedHighwaySelectionStats(
            features,
            $visitedPathIds,
            selectionBounds
        );
        const popupHtml = buildHighwayStatsPopupHtml(stats);

        removeHighwayStatsPopup();
        persistedSelectionBounds = selectionBounds;
        updatePersistedBoxRect();

        let popup = createHighwayStatsPopup(_map, selectionBounds, popupHtml, 'top');
        const popupRect = popup.getElement().getBoundingClientRect();
        const placement = pickPopupPlacement(
            _map.getContainer().clientWidth,
            _map.getContainer().clientHeight,
            x1,
            y1,
            x2,
            y2,
            popupRect.width,
            popupRect.height
        );

        if (placement !== 'top') {
            popup.remove();
            popup = createHighwayStatsPopup(_map, selectionBounds, popupHtml, placement);
        }

        highwayStatsPopup = popup;
        highwayStatsPopup.on('close', removeHighwayStatsPopup);
    }

    function onMouseDown(e: MouseEvent) {
        if (e.button !== 0) return;

        removeHighwayStatsPopup();

        const _map = get(map);
        if (!_map) return;

        startClientX = e.clientX;
        startClientY = e.clientY;
        currentClientX = e.clientX;
        currentClientY = e.clientY;
        isDragging = true;
        boxSelectActive = false;

        window.addEventListener('mousemove', onMouseMove, { capture: true });
        window.addEventListener('mouseup', onMouseUp);
    }

    function onMouseMove(e: MouseEvent) {
        if (!isDragging) return;
        currentClientX = e.clientX;
        currentClientY = e.clientY;

        if (!boxSelectActive) {
            const dx = e.clientX - startClientX;
            const dy = e.clientY - startClientY;
            if (Math.abs(dx) >= 5 || Math.abs(dy) >= 5) {
                boxSelectActive = true;
                const _map = get(map);
                _map?.dragPan.disable();
            } else {
                e.stopPropagation();
            }
        }
    }

    function onMouseUp(e: MouseEvent) {
        if (!isDragging) return;

        isDragging = false;
        window.removeEventListener('mousemove', onMouseMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('mouseup', onMouseUp);

        const _map = get(map);
        if (!_map) return;

        if (boxSelectActive) {
            _map.dragPan.enable();
            boxSelectActive = false;
        } else {
            return;
        }

        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;

        const containerRect = _map.getContainer().getBoundingClientRect();
        const x1 = Math.min(startClientX, e.clientX) - containerRect.left;
        const y1 = Math.min(startClientY, e.clientY) - containerRect.top;
        const x2 = Math.max(startClientX, e.clientX) - containerRect.left;
        const y2 = Math.max(startClientY, e.clientY) - containerRect.top;

        showVisitedHighwayStats(_map, x1, y1, x2, y2);
        canvas?.addEventListener(
            'click',
            (ev) => {
                ev.stopPropagation();
            },
            { capture: true, once: true }
        );
    }

    map.onLoad((map_) => {
        canvas = map_.getCanvas();
        canvas.addEventListener('mousedown', onMouseDown, { capture: true });
        map_.on('click', onMapInteractionStart);
        map_.on('dragstart', onMapInteractionStart);
        map_.on('move', updatePersistedBoxRect);
    });

    onDestroy(() => {
        removeHighwayStatsPopup();
        if (canvas) {
            canvas.removeEventListener('mousedown', onMouseDown, {
                capture: true,
            } as EventListenerOptions);
        }
        const _map = get(map);
        _map?.off('click', onMapInteractionStart);
        _map?.off('dragstart', onMapInteractionStart);
        _map?.off('move', updatePersistedBoxRect);
        window.removeEventListener('mousemove', onMouseMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('mouseup', onMouseUp);

        if (isDragging) {
            if (boxSelectActive) _map?.dragPan.enable();
            isDragging = false;
            boxSelectActive = false;
        }
    });
</script>

{#if boxSelectActive && (boxWidth > 2 || boxHeight > 2)}
    <div
        class="pointer-events-none fixed z-[9999] border-2 border-blue-500 bg-blue-500/20"
        style="left: {boxLeft}px; top: {boxTop}px; width: {boxWidth}px; height: {boxHeight}px;"
    ></div>
{/if}

{#if persistedBoxRect && !boxSelectActive}
    <div
        class="pointer-events-none fixed z-[9998] border-2 border-emerald-400 bg-emerald-400/15 shadow-[0_0_0_1px_rgba(16,185,129,0.15)]"
        style="left: {persistedBoxRect.left}px; top: {persistedBoxRect.top}px; width: {persistedBoxRect.width}px; height: {persistedBoxRect.height}px;"
    ></div>
{/if}
