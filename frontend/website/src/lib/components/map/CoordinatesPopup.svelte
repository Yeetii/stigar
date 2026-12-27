<script lang="ts">
    import { map } from '#lib/components/map/map.js';
    import { trackpointPopup } from '#lib/components/map/gpx-layer/gpx-layer-popup.js';
    import { TrackPoint } from 'gpx';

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
    });
</script>
