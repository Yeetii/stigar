<script lang="ts">
    import { onDestroy } from 'svelte';
    import { map } from '$lib/components/map/map';
    import { TrailMarkingLayer } from './TrailMarkingLayer';

    let layer: TrailMarkingLayer | null = null;

    map.onLoad((_map) => {
        layer?.remove();
        layer = new TrailMarkingLayer(_map);
        layer.add();
    });

    onDestroy(() => {
        layer?.remove();
        layer = null;
    });
</script>
