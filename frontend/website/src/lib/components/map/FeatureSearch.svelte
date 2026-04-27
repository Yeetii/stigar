<script lang="ts">
    import { onDestroy, onMount, tick } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { isTypingTarget } from '$lib/components/map/keyboard';
    import { zoomToGeometry } from '$lib/components/map/map-focus';
    import type maplibregl from 'maplibre-gl';

    type Suggestion = {
        label: string;
        description: string;
        geometry: GeoJSON.Geometry;
        source: string;
    };

    let open = $state(false);
    let query = $state('');
    let selectedIndex = $state(0);
    let suggestions = $state<Suggestion[]>([]);
    let inputElement = $state<HTMLInputElement | null>(null);

    function openSearch() {
        open = true;
        query = '';
        suggestions = [];
        selectedIndex = 0;
        tick().then(() => inputElement?.focus());
    }

    function closeSearch() {
        open = false;
        query = '';
        suggestions = [];
        selectedIndex = 0;
    }

    function getFeatureName(feature: GeoJSON.Feature) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props) return '';
        if (typeof props.name === 'string' && props.name.trim() !== '') return props.name;
        if (typeof props.display_name === 'string' && props.display_name.trim() !== '')
            return props.display_name;
        if (typeof props.title === 'string' && props.title.trim() !== '') return props.title;
        if (typeof props.ref === 'string' && props.ref.trim() !== '') return props.ref;
        if (typeof props.query === 'string' && props.query.trim() !== '') return props.query;
        if (typeof props.tags === 'object' && props.tags !== null) {
            const tags = props.tags as Record<string, unknown>;
            if (typeof tags.name === 'string' && tags.name.trim() !== '') return tags.name;
        }
        return '';
    }

    function getFeatureDescription(feature: GeoJSON.Feature, source: string) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props) return source;
        if (source === 'Protected areas') {
            return typeof props.areaType === 'string' ? props.areaType : source;
        }
        if (source === 'Races') {
            return typeof props.raceType === 'string'
                ? props.raceType.split(',')[0].trim() || source
                : source;
        }
        if (source === 'POI') {
            return typeof props.query === 'string' ? props.query : source;
        }
        return source;
    }

    function querySourceFeatures(
        mapInstance: maplibregl.Map,
        sourceId: string,
        sourceLayer?: string
    ): GeoJSON.Feature[] {
        try {
            return mapInstance.querySourceFeatures(
                sourceId,
                sourceLayer ? { sourceLayer } : undefined
            );
        } catch (_error) {
            return [];
        }
    }

    function collectSuggestions(): Suggestion[] {
        const mapInstance = get(map);
        if (!mapInstance || query.trim() === '') return [];
        const searchTerm = query.trim().toLowerCase();
        const activePackages = get(settings.activeOverlayPackages) ?? [];
        const results: Suggestion[] = [];
        const seen = new Set<string>();

        const addFeature = (feature: GeoJSON.Feature, source: string) => {
            const label = getFeatureName(feature);
            if (!label) return;
            if (!label.toLowerCase().includes(searchTerm)) return;
            const key = `${source}:${label}:${JSON.stringify(feature.geometry)}`;
            if (seen.has(key)) return;
            seen.add(key);
            results.push({
                label,
                description: getFeatureDescription(feature, source),
                geometry: feature.geometry as GeoJSON.Geometry,
                source,
            });
        };

        const addFeaturesForSource = (
            sourceId: string,
            sourceName: string,
            sourceLayer?: string
        ) => {
            const features = querySourceFeatures(mapInstance, sourceId, sourceLayer);
            for (const feature of features) {
                if (!feature.geometry) continue;
                addFeature(feature, sourceName);
            }
        };

        if (activePackages.includes('races')) {
            addFeaturesForSource('races', 'Races', 'trails');
        }

        if (activePackages.includes('peaks-parks')) {
            addFeaturesForSource('peaks', 'Peaks');
            addFeaturesForSource('summited-peaks', 'Peaks');
            addFeaturesForSource('protected-areas', 'Protected areas');
        }

        if (activePackages.includes('poi')) {
            addFeaturesForSource('overpass', 'POI');
        }

        const sorted = results.sort((a, b) => a.label.localeCompare(b.label));
        return sorted.slice(0, 12);
    }

    function updateSuggestions() {
        suggestions = collectSuggestions();
        selectedIndex = Math.min(selectedIndex, suggestions.length - 1);
        if (selectedIndex < 0) selectedIndex = 0;
    }

    function handleGlobalKeyDown(event: KeyboardEvent) {
        if (event.key.toLowerCase() !== 'f') return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (isTypingTarget(event.target)) return;
        openSearch();
        event.preventDefault();
    }

    function handleInput(event: Event) {
        query = (event.currentTarget as HTMLInputElement).value;
        updateSuggestions();
    }

    function handleKeyDown(event: KeyboardEvent) {
        if (!open) return;
        if (event.key === 'Escape') {
            closeSearch();
            event.preventDefault();
            return;
        }
        if (event.key === 'ArrowDown') {
            selectedIndex = Math.min(selectedIndex + 1, suggestions.length - 1);
            event.preventDefault();
            return;
        }
        if (event.key === 'ArrowUp') {
            selectedIndex = Math.max(selectedIndex - 1, 0);
            event.preventDefault();
            return;
        }
        if (event.key === 'Enter') {
            if (suggestions.length > 0) {
                activateSuggestion(selectedIndex);
                event.preventDefault();
            }
        }
    }

    function activateSuggestion(index: number) {
        const mapInstance = get(map);
        const suggestion = suggestions[index];
        if (!mapInstance || !suggestion) return;
        if (zoomToGeometry(mapInstance, suggestion.geometry)) {
            closeSearch();
        }
    }

    function pickSuggestion(index: number) {
        selectedIndex = index;
        activateSuggestion(index);
    }

    function handleOpenSearch() {
        openSearch();
    }

    onMount(() => {
        window.addEventListener('keydown', handleGlobalKeyDown);
        window.addEventListener('open-feature-search', handleOpenSearch);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', handleGlobalKeyDown);
        window.removeEventListener('open-feature-search', handleOpenSearch);
    });
</script>

{#if open}
    <div
        class="pointer-events-auto absolute top-16 left-1/2 z-50 w-96 -translate-x-1/2 rounded-xl border border-border/80 bg-background/95 p-3 shadow-2xl backdrop-blur-md text-foreground"
    >
        <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-semibold">Search active features</div>
            <button
                type="button"
                class="rounded px-2 py-1 text-sm text-muted-foreground hover:bg-muted/50"
                onclick={closeSearch}
                aria-label="Close feature search"
            >
                ×
            </button>
        </div>
        <div class="mt-3 relative">
            <input
                bind:this={inputElement}
                type="search"
                value={query}
                oninput={handleInput}
                onkeydown={handleKeyDown}
                class="w-full rounded-lg border border-border/80 bg-background px-3 py-2 pr-10 text-sm text-foreground outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/30"
                placeholder="Type to search active overlays..."
                aria-label="Search active features"
                autocomplete="off"
            />
            <span
                class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
            >
                ↵
            </span>
        </div>

        {#if query.trim().length > 0}
            {#if suggestions.length > 0}
                <ul
                    class="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border/80 bg-background text-sm shadow-sm"
                >
                    {#each suggestions as suggestion, index}
                        <li class="border-b border-border/80 last:border-b-0">
                            <button
                                type="button"
                                class={`w-full text-left px-3 py-2 transition hover:bg-accent/10 ${
                                    index === selectedIndex
                                        ? 'bg-accent/10 border border-accent/70'
                                        : ''
                                }`}
                                onclick={() => pickSuggestion(index)}
                                onmouseenter={() => (selectedIndex = index)}
                            >
                                <div class="font-medium text-foreground">{suggestion.label}</div>
                                <div class="text-xs text-muted-foreground">
                                    {suggestion.description}
                                </div>
                            </button>
                        </li>
                    {/each}
                </ul>
            {:else}
                <div
                    class="mt-2 rounded-lg border border-border/80 bg-muted/5 px-3 py-2 text-sm text-muted-foreground"
                >
                    No active feature results.
                </div>
            {/if}
        {/if}
    </div>
{/if}
