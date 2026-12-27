<script lang="ts">
    import { get } from 'svelte/store';
    import MapRectangleSelect from '#lib/components/map/MapRectangleSelect.svelte';
    import { selection } from '#lib/logic/selection.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { ListFileItem } from '#lib/components/file-list/file-list.js';
    import { settings } from '#lib/logic/settings.js';
    import { librarySelection } from '#lib/components/file-list/library-selection.js';
    import { map } from '#lib/components/map/map.js';
    import type { RectangleSelectionResult } from '#lib/components/map/rectangle-selection.js';

    const { treeFileView } = settings;
    function onSelectionComplete(selectionResult: RectangleSelectionResult) {
        const _map = get(map);
        if (!_map) return;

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
                [selectionResult.pixelBounds.left, selectionResult.pixelBounds.top],
                [selectionResult.pixelBounds.right, selectionResult.pixelBounds.bottom],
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
    }
</script>

<MapRectangleSelect requireShiftKey={true} allowTouch={false} {onSelectionComplete} />
