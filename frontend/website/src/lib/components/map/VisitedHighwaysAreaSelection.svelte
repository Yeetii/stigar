<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import * as maplibregl from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { HIGHWAYS_VECTOR_LAYER_IDS } from '#lib/components/map/trails/highways-style.js';
    import { visitedPathIds } from '#lib/stores/visited-paths.js';
    import { computeVisitedHighwaySelectionStats } from '#lib/components/map/visited-highways-selection/visited-highways-selection.js';
    import { getDistanceWithUnits } from '#lib/units.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import {
        type RectangleGeographicBounds,
        type RectangleSelectionResult,
    } from '#lib/components/map/rectangle-selection.js';
    import MapRectangleSelect from '#lib/components/map/MapRectangleSelect.svelte';
    let persistedSelectionBounds = $state<RectangleGeographicBounds | null>(null);
    let highwayStatsPopup: maplibregl.Popup | null = null;
    const POPUP_EDGE_GAP_PX = 28;

    type PopupPlacement = 'top' | 'bottom' | 'left' | 'right';

    function removeHighwayStatsPopup() {
        const popup = highwayStatsPopup;
        highwayStatsPopup = null;
        persistedSelectionBounds = null;
        popup?.remove();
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
        selectionResult: RectangleSelectionResult
    ) {
        const layerIds = [
            HIGHWAYS_VECTOR_LAYER_IDS.baseLine,
            HIGHWAYS_VECTOR_LAYER_IDS.baseLineDashed,
        ].filter((id) => _map.getLayer(id));
        if (layerIds.length === 0) {
            return;
        }

        const features = _map.queryRenderedFeatures(
            [
                [selectionResult.pixelBounds.left, selectionResult.pixelBounds.top],
                [selectionResult.pixelBounds.right, selectionResult.pixelBounds.bottom],
            ],
            { layers: layerIds }
        );
        const stats = computeVisitedHighwaySelectionStats(
            features,
            $visitedPathIds,
            selectionResult.geographicBounds
        );
        const popupHtml = buildHighwayStatsPopupHtml(stats);

        removeHighwayStatsPopup();
        persistedSelectionBounds = selectionResult.geographicBounds;

        let popup = createHighwayStatsPopup(
            _map,
            selectionResult.geographicBounds,
            popupHtml,
            'top'
        );
        const popupRect = popup.getElement().getBoundingClientRect();
        const placement = pickPopupPlacement(
            _map.getContainer().clientWidth,
            _map.getContainer().clientHeight,
            selectionResult.pixelBounds.left,
            selectionResult.pixelBounds.top,
            selectionResult.pixelBounds.right,
            selectionResult.pixelBounds.bottom,
            popupRect.width,
            popupRect.height
        );

        if (placement !== 'top') {
            popup.remove();
            popup = createHighwayStatsPopup(
                _map,
                selectionResult.geographicBounds,
                popupHtml,
                placement
            );
        }

        highwayStatsPopup = popup;
        highwayStatsPopup.on('close', removeHighwayStatsPopup);
    }

    function onSelectionComplete(selectionResult: RectangleSelectionResult) {
        const _map = get(map);
        if (!_map) {
            return;
        }

        showVisitedHighwayStats(_map, selectionResult);
    }

    onDestroy(() => {
        removeHighwayStatsPopup();
    });
</script>

<MapRectangleSelect
    showCrosshairCursor={true}
    persistedBounds={persistedSelectionBounds}
    onSelectionStart={onMapInteractionStart}
    {onSelectionComplete}
/>
