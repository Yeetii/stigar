<script lang="ts">
    import { onDestroy } from 'svelte';
    import { map } from '$lib/components/map/map';
    import { ANCHOR_LAYER_KEY } from '$lib/components/map/style';
    import { settings } from '$lib/logic/settings';
    import {
        currentRadarFrameTime,
        radarData,
        initWeatherStore,
        type RadarTimePath,
    } from './weather-store';

    const { showWeatherRadar } = settings;

    const RADAR_OPACITY = 0.6;
    const ANIMATION_INTERVAL_MS = 1000;
    const RADAR_TILE_SIZE = 512;
    const RADAR_MAX_ZOOM = 7;
    const MAX_ANIMATION_FRAMES = 6;
    const RADAR_SOURCE_ID = 'weather-radar';
    const RADAR_LAYER_ID = 'weather-radar';

    let currentFrameIndex = 0;
    let animationTimer: ReturnType<typeof setInterval> | null = null;
    let animationFrames: RadarTimePath[] = [];
    let currentFramePath: string | null = null;

    type MutableRasterSource = {
        setTiles(tiles: string[]): void;
        loaded(): boolean;
    };

    function radarTileUrl(host: string, frame: RadarTimePath) {
        return `${host}${frame.path}/${RADAR_TILE_SIZE}/{z}/{x}/{y}/2/1_1.png`;
    }

    function getRadarSource(mapInstance: maplibregl.Map) {
        return mapInstance.getSource(RADAR_SOURCE_ID) as MutableRasterSource | undefined;
    }

    function ensureRadarSource(mapInstance: maplibregl.Map, host: string, frame: RadarTimePath) {
        let source = getRadarSource(mapInstance);

        if (!source) {
            mapInstance.addSource(RADAR_SOURCE_ID, {
                type: 'raster',
                tiles: [radarTileUrl(host, frame)],
                tileSize: RADAR_TILE_SIZE,
                maxzoom: RADAR_MAX_ZOOM,
            });
            source = getRadarSource(mapInstance);
        }

        return source;
    }

    function ensureRadarLayer(mapInstance: maplibregl.Map) {
        if (mapInstance.getLayer(RADAR_LAYER_ID)) return;

        mapInstance.addLayer(
            {
                id: RADAR_LAYER_ID,
                type: 'raster',
                source: RADAR_SOURCE_ID,
                paint: {
                    'raster-opacity': RADAR_OPACITY,
                    'raster-opacity-transition': { duration: 0, delay: 0 },
                },
            },
            ANCHOR_LAYER_KEY.overlays
        );
    }

    function setCurrentFrame(mapInstance: maplibregl.Map, host: string, frame: RadarTimePath) {
        const source = ensureRadarSource(mapInstance, host, frame);
        if (!source || currentFramePath === frame.path) return;

        source.setTiles([radarTileUrl(host, frame)]);
        currentFramePath = frame.path;
        currentRadarFrameTime.set(frame.time * 1000);
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) return;

        const radar = $radarData;
        if (!$showWeatherRadar || !radar || radar.radar.length === 0) {
            clearRadarLayers(mapInstance);
            return;
        }

        animationFrames = radar.radar.slice(-MAX_ANIMATION_FRAMES);
        currentFrameIndex %= animationFrames.length;

        ensureRadarSource(mapInstance, radar.host, animationFrames[currentFrameIndex]);
        ensureRadarLayer(mapInstance);
        setCurrentFrame(mapInstance, radar.host, animationFrames[currentFrameIndex]);
        startAnimation();
    }

    function startAnimation() {
        if (animationFrames.length <= 1) return;
        if (animationTimer !== null) return;

        animationTimer = setInterval(() => {
            const mapInstance = $map;
            const radar = $radarData;
            const source = mapInstance ? getRadarSource(mapInstance) : undefined;
            if (!mapInstance || !radar || !$showWeatherRadar || animationFrames.length <= 1) return;
            if (!source?.loaded()) return;

            currentFrameIndex = (currentFrameIndex + 1) % animationFrames.length;
            setCurrentFrame(mapInstance, radar.host, animationFrames[currentFrameIndex]);
        }, ANIMATION_INTERVAL_MS);
    }

    function stopAnimation() {
        if (animationTimer !== null) {
            clearInterval(animationTimer);
            animationTimer = null;
        }
    }

    function clearRadarLayers(mapInstance: maplibregl.Map) {
        stopAnimation();
        if (mapInstance.getLayer(RADAR_LAYER_ID)) mapInstance.removeLayer(RADAR_LAYER_ID);
        if (mapInstance.getSource(RADAR_SOURCE_ID)) mapInstance.removeSource(RADAR_SOURCE_ID);
        animationFrames = [];
        currentFramePath = null;
        currentFrameIndex = 0;
        currentRadarFrameTime.set(null);
    }

    function cleanup() {
        const mapInstance = $map;
        stopAnimation();
        if (!mapInstance) return;
        clearRadarLayers(mapInstance);
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            ensureLayers();
        }
    });

    $effect(() => {
        if ($showWeatherRadar) {
            initWeatherStore();
        } else {
            stopAnimation();
            const mapInstance = $map;
            if (mapInstance) clearRadarLayers(mapInstance);
        }
        ensureLayers();
    });

    $effect(() => {
        $radarData;
        ensureLayers();
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
        }
        unsubscribe();
        cleanup();
    });
</script>
