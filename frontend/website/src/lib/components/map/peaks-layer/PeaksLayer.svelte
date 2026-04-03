<script lang="ts">
    import { PeaksLayer } from './peaks-layer';
    import { map } from '$lib/components/map/map';

    let peaksLayer: PeaksLayer;

    map.onLoad((_map: maplibregl.Map) => {
        if (peaksLayer) peaksLayer.remove();
        peaksLayer = new PeaksLayer(_map, map.layerEventManager!);
        peaksLayer.add();
    });
</script>
