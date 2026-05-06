<script lang="ts">
    import {
        ListFileItem,
        ListTrackItem,
        ListTrackSegmentItem,
    } from '$lib/components/file-list/file-list';
    import { map } from '$lib/components/map/map';
    import { trackpointPopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';
    import { currentTool, Tool } from '$lib/components/toolbar/tools';
    import { TrackPoint } from 'gpx';
    import { selection } from '$lib/logic/selection';
    import { librarySelection } from '$lib/components/file-list/library-selection';

    map.onLoad((map_) => {
        map_.on('contextmenu', (e) => {
            if ((e.originalEvent as any).__mapLayerHandled) {
                return;
            }
            // Don't show coordinates popup when right-clicking on a GPX route, waypoint, or library POI
            const gpxFeature = map_
                .queryRenderedFeatures(e.point)
                .find(
                    (f) =>
                        f.properties?.trackSegmentId !== undefined ||
                        f.properties?.waypointIndex !== undefined ||
                        f.layer?.id === 'library-locations'
                );
            if (gpxFeature) {
                return;
            }
            if (
                map_.queryRenderedFeatures(e.point, {
                    layers: map_
                        .getLayersOrder()
                        .filter((layerId) => layerId.startsWith('routing-controls')),
                }).length
            ) {
                // Clicked on routing control, ignoring
                return;
            }
            trackpointPopup?.setItem({
                item: new TrackPoint({
                    attributes: {
                        lat: e.lngLat.lat,
                        lon: e.lngLat.lng,
                    },
                }),
            });
        });

        map_.on('click', (e) => {
            if ((e.originalEvent as any).__mapLayerHandled) {
                return;
            }
            if ($currentTool === Tool.ROUTING) {
                const selected = selection.getOrderedSelection(false);
                const target = selected[selected.length - 1];
                if (
                    !target ||
                    target instanceof ListFileItem ||
                    target instanceof ListTrackItem ||
                    target instanceof ListTrackSegmentItem
                ) {
                    return;
                }
            }
            // Click on empty map area — clear selections
            selection.clear();
            librarySelection.clear();
        });
    });
</script>
