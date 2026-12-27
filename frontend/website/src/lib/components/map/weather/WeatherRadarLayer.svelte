<script lang="ts">
    import { onDestroy } from 'svelte';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { settings } from '#lib/logic/settings.js';
    import {
        currentRadarFrameTime,
        radarData,
        manualRadarFrameIndex,
        destroyWeatherStore,
        initWeatherStore,
        type RadarTimePath,
    } from './weather-store';

    const { showWeatherRadar } = settings;

    const RADAR_OPACITY = 0.6;
    // Each real frame pair is divided into STEPS_PER_FRAME sub-steps, giving
    // the illusion of interpolated intermediate frames.
    const STEPS_PER_FRAME = 5;
    const STEP_INTERVAL_MS = 220; // time between sub-steps
    const STEP_TRANSITION_MS = 200; // opacity transition per step (< interval)
    const RADAR_TILE_SIZE = 512;
    const RADAR_MAX_ZOOM = 7;
    const MAX_ANIMATION_FRAMES = 6;

    // Two slots for ping-pong cross-fade
    const SLOTS = [
        { sourceId: 'weather-radar-src-0', layerId: 'weather-radar-0' },
        { sourceId: 'weather-radar-src-1', layerId: 'weather-radar-1' },
    ] as const;
    type Slot = (typeof SLOTS)[number];

    let activeSlot = 0;
    let currentFrameIndex = 0;
    let subStep = 0; // 0 = fully on activeSlot; advances to STEPS_PER_FRAME
    let animationTimer: ReturnType<typeof setInterval> | null = null;
    let animationFrames: RadarTimePath[] = [];

    type MutableRasterSource = {
        setTiles(tiles: string[]): void;
        loaded(): boolean;
    };

    function radarTileUrl(host: string, frame: RadarTimePath) {
        return `${host}${frame.path}/${RADAR_TILE_SIZE}/{z}/{x}/{y}/2/1_1.png`;
    }

    function getSource(mapInstance: maplibregl.Map, slot: Slot): MutableRasterSource | undefined {
        return mapInstance.getSource(slot.sourceId) as MutableRasterSource | undefined;
    }

    function ensureSlot(
        mapInstance: maplibregl.Map,
        slot: Slot,
        host: string,
        frame: RadarTimePath,
        opacity: number
    ) {
        if (!mapInstance.getSource(slot.sourceId)) {
            mapInstance.addSource(slot.sourceId, {
                type: 'raster',
                tiles: [radarTileUrl(host, frame)],
                tileSize: RADAR_TILE_SIZE,
                maxzoom: RADAR_MAX_ZOOM,
            });
        }
        if (!mapInstance.getLayer(slot.layerId)) {
            mapInstance.addLayer(
                {
                    id: slot.layerId,
                    type: 'raster',
                    source: slot.sourceId,
                    paint: {
                        'raster-opacity': opacity,
                        'raster-opacity-transition': { duration: STEP_TRANSITION_MS, delay: 0 },
                    },
                },
                ANCHOR_LAYER_KEY.overlays
            );
        }
    }

    function setSlotOpacity(mapInstance: maplibregl.Map, slot: Slot, opacity: number) {
        if (mapInstance.getLayer(slot.layerId)) {
            mapInstance.setPaintProperty(slot.layerId, 'raster-opacity', opacity);
        }
    }

    function setSlotTiles(
        mapInstance: maplibregl.Map,
        slot: Slot,
        host: string,
        frame: RadarTimePath
    ) {
        getSource(mapInstance, slot)?.setTiles([radarTileUrl(host, frame)]);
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
        activeSlot = 0;
        subStep = 0;

        const currentFrame = animationFrames[currentFrameIndex];
        const nextFrame = animationFrames[(currentFrameIndex + 1) % animationFrames.length];

        // Slot 0: visible with current frame
        ensureSlot(mapInstance, SLOTS[0], radar.host, currentFrame, RADAR_OPACITY);
        // Slot 1: invisible, pre-loaded with next frame
        ensureSlot(mapInstance, SLOTS[1], radar.host, nextFrame, 0);

        currentRadarFrameTime.set(currentFrame.time * 1000);
        startAnimation();
    }

    // Called every STEP_INTERVAL_MS. Advances one sub-step of the blend between
    // the current real frame (activeSlot) and the next (1 - activeSlot).
    // When all sub-steps are consumed, advances to the next real frame.
    function advanceStep(mapInstance: maplibregl.Map, host: string) {
        subStep++;
        const alpha = subStep / STEPS_PER_FRAME;

        setSlotOpacity(mapInstance, SLOTS[activeSlot], RADAR_OPACITY * (1 - alpha));
        setSlotOpacity(mapInstance, SLOTS[1 - activeSlot], RADAR_OPACITY * alpha);

        if (subStep >= STEPS_PER_FRAME) {
            // Real frame advance
            const prevActiveSlot = activeSlot;
            activeSlot = 1 - activeSlot;
            currentFrameIndex = (currentFrameIndex + 1) % animationFrames.length;
            subStep = 0;
            currentRadarFrameTime.set(animationFrames[currentFrameIndex].time * 1000);

            // Pre-load the frame after next into the now-inactive slot
            const preloadIndex = (currentFrameIndex + 1) % animationFrames.length;
            setSlotTiles(mapInstance, SLOTS[prevActiveSlot], host, animationFrames[preloadIndex]);
        }
    }

    function startAnimation() {
        if (animationFrames.length <= 1) return;
        if (animationTimer !== null) return;

        animationTimer = setInterval(() => {
            const mapInstance = $map;
            const radar = $radarData;
            if (!mapInstance || !radar || !$showWeatherRadar || animationFrames.length <= 1) return;

            advanceStep(mapInstance, radar.host);
        }, STEP_INTERVAL_MS);
    }

    function stopAnimation() {
        if (animationTimer !== null) {
            clearInterval(animationTimer);
            animationTimer = null;
        }
    }

    function clearRadarLayers(mapInstance: maplibregl.Map) {
        stopAnimation();
        for (const slot of SLOTS) {
            if (mapInstance.getLayer(slot.layerId)) mapInstance.removeLayer(slot.layerId);
            if (mapInstance.getSource(slot.sourceId)) mapInstance.removeSource(slot.sourceId);
        }
        animationFrames = [];
        currentFrameIndex = 0;
        activeSlot = 0;
        subStep = 0;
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
            destroyWeatherStore();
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

    // Manual frame selection: pause animation and jump to the chosen frame
    $effect(() => {
        const idx = $manualRadarFrameIndex;
        const mapInstance = $map;
        const radar = $radarData;
        if (!mapInstance || !radar || animationFrames.length === 0) return;

        if (idx === null) {
            // Resume auto-animation
            startAnimation();
        } else {
            stopAnimation();
            const targetIndex = Math.max(0, Math.min(idx, animationFrames.length - 1));
            // Show target frame fully on slot 0, hide slot 1
            setSlotTiles(mapInstance, SLOTS[0], radar.host, animationFrames[targetIndex]);
            setSlotOpacity(mapInstance, SLOTS[0], RADAR_OPACITY);
            setSlotOpacity(mapInstance, SLOTS[1], 0);
            activeSlot = 0;
            currentFrameIndex = targetIndex;
            subStep = 0;
            currentRadarFrameTime.set(animationFrames[targetIndex].time * 1000);
        }
    });

    onDestroy(() => {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.off('style.load', ensureLayers);
        }
        unsubscribe();
        destroyWeatherStore();
        cleanup();
    });
</script>
