<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { selection } from '$lib/logic/selection';
    import { fileStateCollection } from '$lib/logic/file-state';
    import { ListFileItem } from '$lib/components/file-list/file-list';
    import { settings } from '$lib/logic/settings';
    import { librarySelection } from '$lib/components/file-list/library-selection';

    const { treeFileView } = settings;

    let isDragging = $state(false);
    let startClientX = $state(0);
    let startClientY = $state(0);
    let currentClientX = $state(0);
    let currentClientY = $state(0);

    let boxLeft = $derived(Math.min(startClientX, currentClientX));
    let boxTop = $derived(Math.min(startClientY, currentClientY));
    let boxWidth = $derived(Math.abs(currentClientX - startClientX));
    let boxHeight = $derived(Math.abs(currentClientY - startClientY));

    let canvas: HTMLCanvasElement | null = null;
    let boxSelectActive = $state(false); // true once the drag threshold is crossed

    function onMouseDown(e: MouseEvent) {
        if (!e.shiftKey) return;

        const _map = get(map);
        if (!_map) return;

        startClientX = e.clientX;
        startClientY = e.clientY;
        currentClientX = e.clientX;
        currentClientY = e.clientY;
        isDragging = true;
        boxSelectActive = false;

        // Use capture so we receive mousemove before MapLibre does, allowing us
        // to swallow movement below the threshold (preventing map pan) without
        // disabling dragPan early (which blocks MapLibre click events).
        window.addEventListener('mousemove', onMouseMove, { capture: true });
        window.addEventListener('mouseup', onMouseUp);
    }

    function onMouseMove(e: MouseEvent) {
        if (!isDragging) return;
        currentClientX = e.clientX;
        currentClientY = e.clientY;

        if (!boxSelectActive) {
            const dx = e.clientX - startClientX;
            const dy = e.clientY - startClientY;
            if (Math.abs(dx) >= 5 || Math.abs(dy) >= 5) {
                // Threshold crossed — commit to box-select and disable map pan
                boxSelectActive = true;
                const _map = get(map);
                _map?.dragPan.disable();
            } else {
                // Below threshold: swallow the movement so the map doesn't pan
                e.stopPropagation();
            }
        }
    }

    function onMouseUp(e: MouseEvent) {
        if (!isDragging) return;

        isDragging = false;
        window.removeEventListener('mousemove', onMouseMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('mouseup', onMouseUp);

        const _map = get(map);
        if (!_map) return;

        if (boxSelectActive) {
            _map.dragPan.enable();
            boxSelectActive = false;
        } else {
            // Was a plain shift+click — dragPan was never disabled, nothing to restore
            return;
        }

        // Ignore tiny movements that were effectively clicks
        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;

        // Convert client rect to map-canvas-relative pixel coords
        const containerRect = _map.getContainer().getBoundingClientRect();
        const x1 = Math.min(startClientX, e.clientX) - containerRect.left;
        const y1 = Math.min(startClientY, e.clientY) - containerRect.top;
        const x2 = Math.max(startClientX, e.clientX) - containerRect.left;
        const y2 = Math.max(startClientY, e.clientY) - containerRect.top;

        // Collect all loaded GPX layer IDs (tracks + waypoints)
        const fileIds = new Set<string>();
        fileStateCollection.forEach((fileId) => fileIds.add(fileId));

        const gpxLayerIds = Array.from(fileIds)
            .flatMap((fileId) => [fileId, fileId + '-waypoints'])
            .filter((layerId) => !!_map.getLayer(layerId));

        const poiLayerId = 'library-locations';
        const poiLayerIds = _map.getLayer(poiLayerId) ? [poiLayerId] : [];

        const layerIds = [...gpxLayerIds, ...poiLayerIds];
        if (layerIds.length === 0) return;

        const features = _map.queryRenderedFeatures(
            [
                [x1, y1],
                [x2, y2],
            ],
            { layers: layerIds }
        );

        const selectedFileIds = new Set<string>();
        const selectedLocationIds = new Set<string>();
        features.forEach((feature) => {
            if (feature.source === poiLayerId) {
                const locationId = String(feature.properties?.id ?? '');
                if (locationId) selectedLocationIds.add(locationId);
                return;
            }
            const sourceId = feature.source;
            const fileId = sourceId.endsWith('-waypoints')
                ? sourceId.slice(0, -'-waypoints'.length)
                : sourceId;
            if (fileIds.has(fileId)) {
                selectedFileIds.add(fileId);
            }
        });

        if (selectedFileIds.size === 0 && selectedLocationIds.size === 0) return;

        if (selectedFileIds.size > 0) {
            const items = Array.from(selectedFileIds).map((fileId) => new ListFileItem(fileId));
            selection.set(items);
        } else {
            selection.clear();
        }

        if (selectedLocationIds.size > 0) {
            librarySelection.selectMultiple(
                Array.from(selectedLocationIds).map((id) => `location:${id}` as const)
            );
        } else {
            librarySelection.clear();
        }

        if (!get(treeFileView)) {
            treeFileView.set(true);
        }

        // Suppress the map's click event that fires after mouseup so that the
        // file-explorer-close logic in the app page doesn't dismiss the panel.
        canvas?.addEventListener(
            'click',
            (ev) => {
                ev.stopPropagation();
            },
            { capture: true, once: true }
        );
    }

    map.onLoad((map_) => {
        canvas = map_.getCanvas();
        // Use capture so we run before MapLibre's own mousedown listeners
        canvas.addEventListener('mousedown', onMouseDown, { capture: true });
    });

    onDestroy(() => {
        if (canvas) {
            canvas.removeEventListener('mousedown', onMouseDown, {
                capture: true,
            } as EventListenerOptions);
        }
        window.removeEventListener('mousemove', onMouseMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('mouseup', onMouseUp);

        if (isDragging) {
            const _map = get(map);
            if (boxSelectActive) _map?.dragPan.enable();
            isDragging = false;
            boxSelectActive = false;
        }
    });
</script>

{#if boxSelectActive && (boxWidth > 2 || boxHeight > 2)}
    <div
        class="pointer-events-none fixed z-[9999] border-2 border-blue-500 bg-blue-500/20"
        style="left: {boxLeft}px; top: {boxTop}px; width: {boxWidth}px; height: {boxHeight}px;"
    ></div>
{/if}
