<script lang="ts">
    import { onDestroy } from 'svelte';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import { adminKey } from '#lib/stores/admin-key-store.js';

    const MESHCORE_SOURCE_ID = 'meshcore-coverage-source';
    const MESHCORE_LAYER_ID = 'meshcore-coverage-layer';
    const MESHCORE_TILE_URL =
        'https://swe.meshmapper.net/vector_tile.php?z={z}&x={x}&y={y}&types=1';
    const { showMeshcoreCoverage } = settings;

    let currentMap: maplibregl.Map | null = null;

    function ensureLayer(mapInstance: maplibregl.Map) {
        if (!mapInstance.getSource('empty-source')) return;
        if (!$adminKey || !$showMeshcoreCoverage) {
            removeLayer(mapInstance);
            return;
        }

        if (!mapInstance.getSource(MESHCORE_SOURCE_ID)) {
            mapInstance.addSource(MESHCORE_SOURCE_ID, {
                type: 'vector',
                tiles: [MESHCORE_TILE_URL],
                minzoom: 7,
                maxzoom: 14,
            });
        }

        if (!mapInstance.getLayer(MESHCORE_LAYER_ID)) {
            mapInstance.addLayer(
                {
                    id: MESHCORE_LAYER_ID,
                    type: 'fill',
                    source: MESHCORE_SOURCE_ID,
                    'source-layer': 'coverage',
                    paint: {
                        'fill-color': [
                            'match',
                            ['get', 'st'],
                            1,
                            '#1e7e34',
                            2,
                            '#17a2b8',
                            3,
                            '#fd7e14',
                            4,
                            '#6f42c1',
                            5,
                            '#6c757d',
                            '#bd2130',
                        ],
                        'fill-outline-color': [
                            'match',
                            ['get', 'st'],
                            1,
                            '#14522d',
                            2,
                            '#117a8b',
                            3,
                            '#d96b0c',
                            4,
                            '#59359a',
                            5,
                            '#545b62',
                            '#8b101b',
                        ],
                        'fill-opacity': 0.38,
                    },
                },
                ANCHOR_LAYER_KEY.overlays
            );
        }
    }

    function removeLayer(mapInstance: maplibregl.Map) {
        if (mapInstance.getLayer(MESHCORE_LAYER_ID)) {
            mapInstance.removeLayer(MESHCORE_LAYER_ID);
        }
        if (mapInstance.getSource(MESHCORE_SOURCE_ID)) {
            mapInstance.removeSource(MESHCORE_SOURCE_ID);
        }
    }

    function handleStyleLoad() {
        if (currentMap) {
            ensureLayer(currentMap);
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (currentMap === mapInstance) return;

        if (currentMap) {
            currentMap.off('style.load', handleStyleLoad);
            removeLayer(currentMap);
        }

        currentMap = mapInstance;

        if (currentMap) {
            currentMap.on('style.load', handleStyleLoad);
            ensureLayer(currentMap);
        }
    });

    $effect(() => {
        const mapInstance = currentMap;
        $adminKey;
        $showMeshcoreCoverage;
        if (!mapInstance) return;
        ensureLayer(mapInstance);
    });

    onDestroy(() => {
        unsubscribe();
        if (currentMap) {
            currentMap.off('style.load', handleStyleLoad);
            removeLayer(currentMap);
            currentMap = null;
        }
    });
</script>
