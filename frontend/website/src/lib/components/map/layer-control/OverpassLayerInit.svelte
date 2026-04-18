<script lang="ts">
    import { OverpassLayer } from './overpass-layer';
    import { map } from '$lib/components/map/map';

    let overpassLayer: OverpassLayer;

    map.onLoad((_map: maplibregl.Map) => {
        if (overpassLayer) {
            overpassLayer.remove();
        }
        overpassLayer = new OverpassLayer(_map, map.layerEventManager!);
        overpassLayer.add();
    });
</script>
