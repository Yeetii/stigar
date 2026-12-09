<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { GeoJSONSource } from 'maplibre-gl';
    import * as maplibregl from 'maplibre-gl';
    import { map } from '#lib/components/map/map.js';
    import { ANCHOR_LAYER_KEY } from '#lib/components/map/style.js';
    import { zoomToGeometry } from '#lib/components/map/map-focus.js';
    import {
        formatDistance,
        formatElevation,
        formatMovingTime,
        type RecentActivity,
    } from './recent-activities';
    import { clearSelectedActivity, selectedActivity } from './recent-activities-store.js';

    const sourceId = 'recent-activity-selected';
    const casingLayerId = 'recent-activity-selected-casing';
    const lineLayerId = 'recent-activity-selected-line';

    // Emerald, consistent with the discovered-highway overlay in the activity previews.
    const LINE_COLOR = '#10b981';
    const CASING_COLOR = '#ffffff';

    let listenersInstalled = false;
    let popup: maplibregl.Popup | null = null;
    let suppressPopupClose = false;

    function getFeature(): GeoJSON.Feature | null {
        const selection = $selectedActivity;
        if (!selection || selection.coordinates.length === 0) {
            return null;
        }

        return {
            type: 'Feature',
            properties: { id: selection.activity.activityId },
            geometry: {
                type: 'LineString',
                coordinates: selection.coordinates,
            },
        };
    }

    function getFeatureCollection(): GeoJSON.FeatureCollection {
        const feature = getFeature();
        return {
            type: 'FeatureCollection',
            features: feature ? [feature] : [],
        };
    }

    function handleLineClick(e: maplibregl.MapLayerMouseEvent) {
        const selection = $selectedActivity;
        const mapInstance = $map;
        if (!selection || !mapInstance) {
            return;
        }

        removePopup();
        popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 8 })
            .setLngLat(e.lngLat)
            .setDOMContent(buildPopupContent(selection.activity))
            .addTo(mapInstance);
        popup.on('close', () => {
            popup = null;
            // Mirrors the races popup-close pattern: a genuine close (X button,
            // map click) clears the selection; programmatic removals do not.
            if (!suppressPopupClose) {
                clearSelectedActivity();
            }
        });

        (e.originalEvent as unknown as { __mapLayerHandled: boolean }).__mapLayerHandled = true;
    }

    function buildPopupContent(activity: RecentActivity): HTMLDivElement {
        const container = document.createElement('div');
        container.className = 'flex flex-col gap-1 p-1 text-sm max-w-56';

        const name = document.createElement('div');
        name.className = 'font-medium';
        name.textContent =
            activity.activityName && activity.activityName.trim().length > 0
                ? activity.activityName
                : 'Unnamed activity';
        container.appendChild(name);

        const metrics = document.createElement('div');
        metrics.className = 'text-xs text-muted-foreground';
        metrics.textContent = [
            formatDistance(activity.distance),
            formatMovingTime(activity.movingTime),
            formatElevation(activity.totalElevationGain),
        ].join(' · ');
        container.appendChild(metrics);

        const link = document.createElement('a');
        link.className = 'text-xs font-medium text-primary hover:underline';
        link.href = `https://www.strava.com/activities/${activity.activityId}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'View on Strava';
        container.appendChild(link);

        return container;
    }

    function removePopup() {
        if (popup) {
            suppressPopupClose = true;
            popup.remove();
            popup = null;
            suppressPopupClose = false;
        }
    }

    function handleLineMouseEnter() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = 'pointer';
        }
    }

    function handleLineMouseLeave() {
        const mapInstance = $map;
        if (mapInstance) {
            mapInstance.getCanvas().style.cursor = '';
        }
    }

    function ensureLayers() {
        const mapInstance = $map;
        if (!mapInstance || !mapInstance.getSource('empty-source')) {
            return;
        }

        const data = getFeatureCollection();
        const source = mapInstance.getSource(sourceId) as GeoJSONSource | undefined;
        if (source) {
            source.setData(data);
        } else {
            mapInstance.addSource(sourceId, {
                type: 'geojson',
                data,
            });
        }

        if (!mapInstance.getLayer(casingLayerId)) {
            mapInstance.addLayer(
                {
                    id: casingLayerId,
                    type: 'line',
                    source: sourceId,
                    layout: {
                        'line-join': 'round',
                        'line-cap': 'round',
                    },
                    paint: {
                        'line-color': CASING_COLOR,
                        'line-width': 9,
                        'line-opacity': 0.85,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!mapInstance.getLayer(lineLayerId)) {
            mapInstance.addLayer(
                {
                    id: lineLayerId,
                    type: 'line',
                    source: sourceId,
                    layout: {
                        'line-join': 'round',
                        'line-cap': 'round',
                    },
                    paint: {
                        'line-color': LINE_COLOR,
                        'line-width': 5,
                        'line-opacity': 0.95,
                    },
                },
                ANCHOR_LAYER_KEY.tracks
            );
        }

        if (!listenersInstalled) {
            mapInstance.on('click', lineLayerId, handleLineClick);
            mapInstance.on('mouseenter', lineLayerId, handleLineMouseEnter);
            mapInstance.on('mouseleave', lineLayerId, handleLineMouseLeave);
            listenersInstalled = true;
        }
    }

    function cleanup() {
        const mapInstance = $map;
        if (!mapInstance) {
            return;
        }

        removePopup();
        [lineLayerId, casingLayerId].forEach((layerId) => {
            if (mapInstance.getLayer(layerId)) {
                mapInstance.removeLayer(layerId);
            }
        });
        if (mapInstance.getSource(sourceId)) {
            mapInstance.removeSource(sourceId);
        }

        if (listenersInstalled) {
            mapInstance.off('click', lineLayerId, handleLineClick);
            mapInstance.off('mouseenter', lineLayerId, handleLineMouseEnter);
            mapInstance.off('mouseleave', lineLayerId, handleLineMouseLeave);
            listenersInstalled = false;
        }
    }

    const unsubscribe = map.subscribe((mapInstance) => {
        if (mapInstance) {
            mapInstance.on('style.load', ensureLayers);
            ensureLayers();
        }
    });

    $effect(() => {
        const selection = $selectedActivity;
        ensureLayers();

        const mapInstance = $map;
        if (selection && mapInstance && selection.coordinates.length > 0) {
            zoomToGeometry(mapInstance, {
                type: 'LineString',
                coordinates: selection.coordinates,
            });
        }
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
