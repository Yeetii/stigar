<script lang="ts">
    import MapRectangleSelect from '#lib/components/map/MapRectangleSelect.svelte';
    import { cleanSelectionBounds } from '#lib/components/toolbar/tools/clean-selection-state.js';

    function onSelectionStart() {
        cleanSelectionBounds.set(null);
    }

    function onSelectionComplete(
        selectionResult: Parameters<
            NonNullable<
                InstanceType<typeof MapRectangleSelect>['$$prop_def']['onSelectionComplete']
            >
        >[0]
    ) {
        cleanSelectionBounds.set(selectionResult.geographicBounds);
    }
</script>

<MapRectangleSelect
    showCrosshairCursor={true}
    persistedBounds={$cleanSelectionBounds}
    {onSelectionStart}
    {onSelectionComplete}
/>
