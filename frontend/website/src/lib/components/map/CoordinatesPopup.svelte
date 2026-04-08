<script lang="ts">
    import { map } from '$lib/components/map/map';
    import { trackpointPopup } from '$lib/components/map/gpx-layer/gpx-layer-popup';
    import { currentTool, Tool } from '$lib/components/toolbar/tools';
    import { TrackPoint } from 'gpx';
    import { selection } from '$lib/logic/selection';
    import { librarySelection } from '$lib/components/file-list/library-selection';

    map.onLoad((map_) => {
        map_.on('contextmenu', (e) => {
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
                return;
            }
            // Click on empty map area — clear selections
            selection.clear();
            librarySelection.clear();
        });
    });
</script>
