<script lang="ts">
    import { onDestroy } from 'svelte';
    import maplibregl from 'maplibre-gl';
    import Supercluster from 'supercluster';
    import './webcam-markers.css';
    import type { ClusterFeature, PointFeature } from 'supercluster';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { initWeatherStore } from './weather-store';

    const { showWebcams } = settings;

    const WEATHER_API_BASE =
        import.meta.env.PUBLIC_WEATHER_API_URL ?? 'https://func-weather-prod.azurewebsites.net/api';

    const DATA_ZOOM = 8; // max z-level we fetch from the API
    const MIN_WEBCAM_ZOOM = 5; // don't show or fetch below this zoom

    type WebcamProps = { name?: string; imageUrl?: string; fetchedAt?: string; id?: string };

    // Supercluster index — rebuilt each time new points are loaded
    let scIndex = new Supercluster<WebcamProps>({ radius: 60, maxZoom: 16 });
    const allPoints: GeoJSON.FeatureCollection<GeoJSON.Point, WebcamProps> = {
        type: 'FeatureCollection',
        features: [],
    };
    let markers: maplibregl.Marker[] = [];

    let attachedMap: maplibregl.Map | null = null;
    let expandedElement: HTMLElement | null = null;
    const fetchedTiles = new Set<string>();
    let fetchInProgress = false;
    let fetchAndUpdateHandler: (() => void) | null = null;
    let mapClickHandler: (() => void) | null = null;

    type WebcamCluster = ClusterFeature<WebcamProps> | PointFeature<WebcamProps>;

    function isCluster(c: WebcamCluster): c is ClusterFeature<WebcamProps> {
        return 'cluster_id' in c.properties;
    }

    // ── DOM helpers ──────────────────────────────────────────────────────────

    function applyZoomScale(zoom: number, inner: HTMLElement, ts: HTMLElement) {
        inner.style.transform = `scale(${Math.max(0, Math.min(1, zoom - 5))})`;
        ts.style.visibility = zoom >= 9 ? 'visible' : 'hidden';
    }

    function createSingletonElement(props: WebcamProps, zoom: number) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'webcam-marker';
        element.title = props.name || 'Webcam';
        element.setAttribute('aria-label', `Webcam: ${props.name || 'Webcam'}`);

        const inner = document.createElement('div');
        inner.className = 'webcam-marker__inner';

        const frame = document.createElement('span');
        frame.className = 'webcam-marker__frame';

        const image = document.createElement('img');
        image.className = 'webcam-marker__image';
        image.alt = props.name || '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        if (props.imageUrl) image.src = props.imageUrl;

        const timestamp = document.createElement('span');
        timestamp.className = 'webcam-marker__timestamp';
        timestamp.setAttribute('aria-hidden', 'true');
        if (props.fetchedAt) {
            timestamp.textContent = new Date(props.fetchedAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        }

        const pointer = document.createElement('span');
        pointer.className = 'webcam-marker__pointer';
        pointer.setAttribute('aria-hidden', 'true');

        frame.append(image, timestamp);
        inner.append(frame, pointer);
        element.append(inner);

        applyZoomScale(zoom, inner, timestamp);

        let pDownX = 0;
        let pDownY = 0;
        element.addEventListener('pointerdown', (e) => {
            pDownX = e.clientX;
            pDownY = e.clientY;
        });
        element.addEventListener('click', (event) => {
            if (Math.hypot(event.clientX - pDownX, event.clientY - pDownY) > 5) return;
            event.stopPropagation();
            if (expandedElement && expandedElement !== element) {
                expandedElement.classList.remove('webcam-marker--expanded');
            }
            element.classList.toggle('webcam-marker--expanded');
            expandedElement = element.classList.contains('webcam-marker--expanded')
                ? element
                : null;
        });

        return element;
    }

    function createClusterElement(count: number, imageUrl?: string) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'webcam-cluster-badge';
        element.setAttribute('aria-label', `${count} webcams`);

        const img = document.createElement('img');
        img.className = 'webcam-cluster-badge__image';
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        if (imageUrl) img.src = imageUrl;

        const countEl = document.createElement('span');
        countEl.className = 'webcam-cluster-badge__count';
        countEl.textContent = String(count);

        const pointer = document.createElement('span');
        pointer.className = 'webcam-cluster-badge__pointer';
        pointer.setAttribute('aria-hidden', 'true');

        element.append(img, countEl, pointer);
        return element;
    }

    // ── Supercluster sync ────────────────────────────────────────────────────

    function renderMarkers(mapInstance: maplibregl.Map, zoom: number) {
        // Clear existing markers
        for (const m of markers) m.remove();
        markers = [];
        expandedElement = null;

        if (zoom < MIN_WEBCAM_ZOOM || allPoints.features.length === 0) return;

        const b = mapInstance.getBounds();
        const west = Math.max(-180, b.getWest());
        const east = Math.min(180, b.getEast());
        const south = Math.max(-90, b.getSouth());
        const north = Math.min(90, b.getNorth());
        const clampedZoom = Math.min(Math.floor(zoom), 16);

        const clusters = scIndex.getClusters(
            [west, south, east, north],
            clampedZoom
        ) as WebcamCluster[];

        for (const c of clusters) {
            const [lng, lat] = c.geometry.coordinates;

            if (isCluster(c)) {
                const count = c.properties.point_count;
                const clusterId = c.properties.cluster_id;

                let imageUrl: string | undefined;
                try {
                    const leaves = scIndex.getLeaves(clusterId, 1);
                    imageUrl = leaves[0]?.properties.imageUrl;
                } catch {
                    /* ignore */
                }

                const element = createClusterElement(count, imageUrl);
                element.dataset.clusterId = String(clusterId);

                element.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const cid = Number(element.dataset.clusterId);
                    let expansionZoom: number;
                    try {
                        expansionZoom = scIndex.getClusterExpansionZoom(cid);
                    } catch {
                        return;
                    }
                    if (!Number.isFinite(expansionZoom) || expansionZoom < 0) return;
                    mapInstance.easeTo({ center: [lng, lat], zoom: Math.min(expansionZoom, 16) });
                });

                const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                    .setLngLat([lng, lat])
                    .addTo(mapInstance);
                markers.push(marker);
            } else {
                const element = createSingletonElement(c.properties, zoom);
                const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
                    .setLngLat([lng, lat])
                    .addTo(mapInstance);
                markers.push(marker);
            }
        }
    }

    // ── Tile fetching ────────────────────────────────────────────────────────

    function lngLatToTileXY(lng: number, lat: number, z: number) {
        const n = 2 ** z;
        const x = Math.floor(((lng + 180) / 360) * n);
        const latRad = (lat * Math.PI) / 180;
        const y = Math.floor(
            ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
        );
        return { x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
    }

    async function fetchViewportTiles(mapInstance: maplibregl.Map) {
        if (mapInstance.getZoom() < MIN_WEBCAM_ZOOM) {
            // Still need to render markers (clear them if zoom too low)
            renderMarkers(mapInstance, mapInstance.getZoom());
            return;
        }
        const bounds = mapInstance.getBounds();
        const { x: x0, y: y0 } = lngLatToTileXY(bounds.getWest(), bounds.getNorth(), DATA_ZOOM);
        const { x: x1, y: y1 } = lngLatToTileXY(bounds.getEast(), bounds.getSouth(), DATA_ZOOM);
        console.log(
            `[webcams] fetchViewportTiles: tile range x=${x0}..${x1} y=${y0}..${y1} (z=${DATA_ZOOM})`,
            `allPoints before=${allPoints.features.length}`
        );

        // Collect unfetched tile keys
        const tileKeys: string[] = [];
        for (let x = x0; x <= x1; x++) {
            for (let y = y0; y <= y1; y++) {
                const key = `${DATA_ZOOM}/${x}/${y}`;
                if (fetchedTiles.has(key)) continue;
                fetchedTiles.add(key);
                tileKeys.push(key);
            }
        }

        // Fetch at most 4 tiles concurrently
        const CONCURRENCY = 4;
        let cursor = 0;

        async function fetchTile(key: string) {
            try {
                const r = await fetch(`${WEATHER_API_BASE}/webcams/${key}`);
                if (!r.ok) return;
                const data = (await r.json()) as GeoJSON.FeatureCollection<
                    GeoJSON.Point,
                    { name?: string; imageUrl?: string; fetchedAt?: string }
                >;
                // Normalize id into properties and append to collection
                for (const f of data.features ?? []) {
                    allPoints.features.push({
                        type: 'Feature',
                        geometry: f.geometry,
                        properties: { ...f.properties, id: String(f.id) },
                    });
                }
                console.log(`[webcams] tile ${key}: +${data.features?.length ?? 0} points, total=${allPoints.features.length}`);
            } catch {
                fetchedTiles.delete(key);
            }
        }

        async function worker() {
            while (cursor < tileKeys.length) {
                const key = tileKeys[cursor++];
                await fetchTile(key);
            }
        }

        const workers: Promise<void>[] = [];
        for (let i = 0; i < Math.min(CONCURRENCY, tileKeys.length); i++) {
            workers.push(worker());
        }

        if (tileKeys.length > 0) {
            await Promise.all(workers);
        }

        // Render markers after all tiles are fetched (or if no new tiles to fetch)
        console.log(`[webcams] rendering with ${allPoints.features.length} points`);
        scIndex.load(allPoints.features);
        renderMarkers(mapInstance, mapInstance.getZoom());
    }

    // ── Map lifecycle ────────────────────────────────────────────────────────

    function fetchAndUpdate(mapInstance: maplibregl.Map) {
        if (mapInstance.getZoom() < MIN_WEBCAM_ZOOM) {
            return;
        }
        if (fetchInProgress) {
            console.log('[webcams] fetchAndUpdate: skipping (fetchInProgress)');
            return;
        }
        console.log('[webcams] fetchAndUpdate: starting');
        fetchInProgress = true;
        fetchViewportTiles(mapInstance)
            .catch((err) => console.error('[webcams] fetchAndUpdate error', err))
            .finally(() => {
                fetchInProgress = false;
                console.log('[webcams] fetchAndUpdate: complete');
            });
    }

    function addWebcamsLayer(mapInstance: maplibregl.Map) {
        if (fetchAndUpdateHandler) {
            console.log('[webcams] addWebcamsLayer: already attached, skipping');
            return;
        }
        console.log('[webcams] addWebcamsLayer: attaching handlers');
        fetchAndUpdateHandler = () => fetchAndUpdate(mapInstance);
        mapClickHandler = collapseExpanded;
        mapInstance.on('moveend', fetchAndUpdateHandler);
        mapInstance.on('click', mapClickHandler);
        // Show any existing points immediately
        if (allPoints.features.length > 0) {
            scIndex.load(allPoints.features);
            renderMarkers(mapInstance, mapInstance.getZoom());
        }
        // Initial load for the current viewport
        fetchAndUpdate(mapInstance);
    }

    function removeWebcamsLayer(mapInstance: maplibregl.Map) {
        if (fetchAndUpdateHandler) {
            mapInstance.off('moveend', fetchAndUpdateHandler);
            fetchAndUpdateHandler = null;
        }
        if (mapClickHandler) {
            mapInstance.off('click', mapClickHandler);
            mapClickHandler = null;
        }
        for (const m of markers) m.remove();
        markers = [];
        expandedElement = null;
    }

    function clearAll() {
        for (const m of markers) m.remove();
        markers = [];
        allPoints.features = [];
        scIndex = new Supercluster<WebcamProps>({ radius: 60, maxZoom: 16 });
        fetchedTiles.clear();
        expandedElement = null;
    }

    function collapseExpanded() {
        if (expandedElement) {
            expandedElement.classList.remove('webcam-marker--expanded');
            expandedElement = null;
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            attachedMap = mapInstance;
            if ($showWebcams) {
                addWebcamsLayer(mapInstance);
            }
        } else {
            attachedMap = null;
        }
    });

    $effect(() => {
        const mapInstance = $map;
        if (!mapInstance) return;

        if ($showWebcams) {
            initWeatherStore();
            addWebcamsLayer(mapInstance);
        } else {
            removeWebcamsLayer(mapInstance);
            clearAll();
        }
    });

    onDestroy(() => {
        if (attachedMap) {
            removeWebcamsLayer(attachedMap);
        }
        clearAll();
        unsubscribe();
    });
</script>
