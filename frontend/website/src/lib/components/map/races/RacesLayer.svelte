<script lang="ts">
    import { RacesLayer } from './races-layer';
    import { map } from '$lib/components/map/map';

    let racesLayer: RacesLayer;

    map.onLoad((_map: maplibregl.Map) => {
        if (racesLayer) racesLayer.remove();
        racesLayer = new RacesLayer(_map, map.layerEventManager!);
        racesLayer.add();
    });
</script>
