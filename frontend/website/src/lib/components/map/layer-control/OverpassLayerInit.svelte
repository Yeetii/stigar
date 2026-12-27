<script lang="ts">
    import { onDestroy } from 'svelte';
    import { OverpassLayer } from './overpass-layer';
    import { map } from '#lib/components/map/map.js';

    let overpassLayer: OverpassLayer | undefined;

    map.onLoad((_map: maplibregl.Map) => {
        if (overpassLayer) {
            overpassLayer.remove();
        }
        overpassLayer = new OverpassLayer(_map, map.layerEventManager!);
        overpassLayer.add();
    });

    onDestroy(() => {
        overpassLayer?.remove();
        overpassLayer = undefined;
    });
</script>
