<script lang="ts">
    import { onDestroy } from 'svelte';
    import { PeaksLayer } from './peaks-layer';
    import { map } from '#lib/components/map/map.js';

    let peaksLayer: PeaksLayer | undefined;

    map.onLoad((_map: maplibregl.Map) => {
        if (peaksLayer) peaksLayer.remove();
        peaksLayer = new PeaksLayer(_map, map.layerEventManager!);
        peaksLayer.add();
    });

    onDestroy(() => {
        peaksLayer?.remove();
        peaksLayer = undefined;
    });
</script>
