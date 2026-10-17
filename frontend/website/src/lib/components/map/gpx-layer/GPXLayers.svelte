<script lang="ts">
    import { onDestroy } from 'svelte';
    import { gpxLayers } from '#lib/components/map/gpx-layer/gpx-layers.js';
    import { DistanceMarkers } from '#lib/components/map/gpx-layer/distance-markers.js';
    import { StartEndMarkers } from '#lib/components/map/gpx-layer/start-end-markers.js';
    import { createPopups, removePopups } from '#lib/components/map/gpx-layer/gpx-layer-popup.js';
    import { map } from '#lib/components/map/map.js';

    let distanceMarkers: DistanceMarkers;
    let startEndMarkers: StartEndMarkers;

    map.onLoad((map_) => {
        gpxLayers.init();
        startEndMarkers = new StartEndMarkers();
        distanceMarkers = new DistanceMarkers();
        createPopups(map_);
    });

    onDestroy(() => {
        if (startEndMarkers) {
            startEndMarkers.remove();
        }
        if (distanceMarkers) {
            distanceMarkers.remove();
        }
        removePopups();
    });
</script>
