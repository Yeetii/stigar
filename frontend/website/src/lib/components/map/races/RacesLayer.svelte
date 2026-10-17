<script lang="ts">
    import { onDestroy } from 'svelte';
    import { RacesLayer } from './races-layer';
    import { map } from '#lib/components/map/map.js';

    let racesLayer: RacesLayer | undefined;

    map.onLoad((_map: maplibregl.Map) => {
        if (racesLayer) racesLayer.remove();
        racesLayer = new RacesLayer(_map, map.layerEventManager!);
        racesLayer.add();
    });

    onDestroy(() => {
        racesLayer?.remove();
        racesLayer = undefined;
    });
</script>
