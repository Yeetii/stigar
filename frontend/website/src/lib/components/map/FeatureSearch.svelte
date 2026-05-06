<script lang="ts">
    import { onDestroy, onMount, tick } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { settings } from '$lib/logic/settings';
    import { isTypingTarget } from '$lib/components/map/keyboard';
    import { zoomToGeometry } from '$lib/components/map/map-focus';
    import type maplibregl from 'maplibre-gl';
    import { protectedAreasData } from '$lib/components/map/protected-areas/protected-areas';
    import {
        overpassData,
        getCurrentQueries,
    } from '$lib/components/map/layer-control/overpass-layer';
    import { db } from '$lib/db';

    type Suggestion = {
        label: string;
        description: string;
        geometry: GeoJSON.Geometry;
        source: string;
        inactive?: boolean;
    };

    let open = $state(false);
    let query = $state('');
    let selectedIndex = $state(0);
    let suggestions = $state<Suggestion[]>([]);
    let nominatimResults = $state<Suggestion[]>([]);
    let nominatimLoading = $state(false);
    let inputElement = $state<HTMLInputElement | null>(null);

    let nominatimDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    async function fetchNominatim(searchTerm: string): Promise<void> {
        if (searchTerm.trim().length < 2) {
            nominatimResults = [];
            nominatimLoading = false;
            return;
        }
        nominatimLoading = true;
        try {
            const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchTerm)}&limit=5`;
            const response = await fetch(url, {
                headers: { 'Accept-Language': navigator.language },
            });
            if (!response.ok) throw new Error('Nominatim error');
            const data: Array<{
                display_name: string;
                type: string;
                lat: string;
                lon: string;
                boundingbox?: [string, string, string, string];
            }> = await response.json();
            nominatimResults = data.map((r) => ({
                label: r.display_name.split(',')[0].trim(),
                description: r.display_name,
                source: 'Location',
                geometry: r.boundingbox
                    ? ({
                          type: 'Polygon',
                          coordinates: [
                              [
                                  [parseFloat(r.boundingbox[2]), parseFloat(r.boundingbox[0])],
                                  [parseFloat(r.boundingbox[3]), parseFloat(r.boundingbox[0])],
                                  [parseFloat(r.boundingbox[3]), parseFloat(r.boundingbox[1])],
                                  [parseFloat(r.boundingbox[2]), parseFloat(r.boundingbox[1])],
                                  [parseFloat(r.boundingbox[2]), parseFloat(r.boundingbox[0])],
                              ],
                          ],
                      } as GeoJSON.Polygon)
                    : ({
                          type: 'Point',
                          coordinates: [parseFloat(r.lon), parseFloat(r.lat)],
                      } as GeoJSON.Point),
            }));
        } catch {
            nominatimResults = [];
        } finally {
            nominatimLoading = false;
        }
    }

    function scheduleNominatim(searchTerm: string) {
        if (nominatimDebounceTimer !== null) clearTimeout(nominatimDebounceTimer);
        nominatimResults = [];
        if (searchTerm.trim().length < 2) {
            nominatimLoading = false;
            return;
        }
        nominatimLoading = true;
        nominatimDebounceTimer = setTimeout(() => fetchNominatim(searchTerm), 400);
    }

    function openSearch() {
        open = true;
        query = '';
        suggestions = [];
        nominatimResults = [];
        nominatimLoading = false;
        selectedIndex = 0;
        tick().then(() => inputElement?.focus());
    }

    function closeSearch() {
        open = false;
        query = '';
        suggestions = [];
        nominatimResults = [];
        nominatimLoading = false;
        if (nominatimDebounceTimer !== null) {
            clearTimeout(nominatimDebounceTimer);
            nominatimDebounceTimer = null;
        }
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

    async function collectSuggestions(): Promise<Suggestion[]> {
        const mapInstance = get(map);
        if (!mapInstance || query.trim() === '') return [];
        const searchTerm = query.trim().toLowerCase();
        const activePackages = get(settings.activeOverlayPackages) ?? [];
        const activeResults: Suggestion[] = [];
        const inactiveResults: Suggestion[] = [];
        const seen = new Set<string>();

        const addFeature = (
            feature: GeoJSON.Feature,
            source: string,
            inactive: boolean,
            bucket: Suggestion[]
        ) => {
            const label = getFeatureName(feature);
            if (!label) return;
            if (!label.toLowerCase().includes(searchTerm)) return;
            const key = `${source}:${label}:${JSON.stringify(feature.geometry)}`;
            if (seen.has(key)) return;
            seen.add(key);
            bucket.push({
                label,
                description: getFeatureDescription(feature, source),
                geometry: feature.geometry as GeoJSON.Geometry,
                source,
                inactive,
            });
        };

        const addFeaturesFromCollection = (
            collection: GeoJSON.FeatureCollection,
            sourceName: string,
            inactive: boolean
        ) => {
            const bucket = inactive ? inactiveResults : activeResults;
            for (const feature of collection.features) {
                if (!feature.geometry) continue;
                addFeature(feature, sourceName, inactive, bucket);
            }
        };

        const addFeaturesForSource = (
            sourceId: string,
            sourceName: string,
            inactive: boolean,
            sourceLayer?: string
        ) => {
            const bucket = inactive ? inactiveResults : activeResults;
            const features = querySourceFeatures(mapInstance, sourceId, sourceLayer);
            for (const feature of features) {
                if (!feature.geometry) continue;
                addFeature(feature, sourceName, inactive, bucket);
            }
        };

        const racesActive = activePackages.includes('races');
        addFeaturesForSource('races', 'Races', !racesActive, 'trails');

        const peaksParksActive = activePackages.includes('peaks-parks');
        const peakRecords = await db.peaksdata
            .filter((r) => {
                const name = r.feature?.properties?.name;
                return typeof name === 'string' && name.toLowerCase().includes(searchTerm);
            })
            .toArray();
        for (const r of peakRecords) {
            if (r.feature?.geometry)
                addFeature(
                    r.feature,
                    'Peaks',
                    !peaksParksActive,
                    peaksParksActive ? activeResults : inactiveResults
                );
        }

        addFeaturesFromCollection(get(protectedAreasData), 'Protected areas', !peaksParksActive);

        const poiActive = activePackages.includes('poi');
        const activeQueries = getCurrentQueries();
        const allOverpassData = get(overpassData);
        const namedOverpassFeatures = allOverpassData.features.filter((f) => {
            const tags = f.properties?.tags;
            return typeof tags?.name === 'string' && tags.name.trim() !== '';
        });
        const activePoiFeatures = namedOverpassFeatures.filter(
            (f) => f.properties?.query && activeQueries.includes(f.properties.query)
        );
        const inactivePoiFeatures = namedOverpassFeatures.filter(
            (f) => f.properties?.query && !activeQueries.includes(f.properties.query)
        );
        addFeaturesFromCollection(
            { type: 'FeatureCollection', features: activePoiFeatures },
            'POI',
            !poiActive
        );
        addFeaturesFromCollection(
            { type: 'FeatureCollection', features: inactivePoiFeatures },
            'POI',
            true
        );

        const sortedActive = activeResults.sort((a, b) => a.label.localeCompare(b.label));
        const sortedInactive = inactiveResults.sort((a, b) => a.label.localeCompare(b.label));
        return [...sortedActive, ...sortedInactive].slice(0, 20);
    }

    async function updateSuggestions() {
        suggestions = await collectSuggestions();
        selectedIndex = Math.min(selectedIndex, allSuggestions.length - 1);
        if (selectedIndex < 0) selectedIndex = 0;
        scheduleNominatim(query);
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
            selectedIndex = Math.min(selectedIndex + 1, allSuggestions.length - 1);
            event.preventDefault();
            return;
        }
        if (event.key === 'ArrowUp') {
            selectedIndex = Math.max(selectedIndex - 1, 0);
            event.preventDefault();
            return;
        }
        if (event.key === 'Enter') {
            if (allSuggestions.length > 0) {
                activateSuggestion(selectedIndex);
                event.preventDefault();
            }
        }
    }

    function activateSuggestion(index: number) {
        const mapInstance = get(map);
        const suggestion = allSuggestions[index];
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

    const allSuggestions = $derived([...suggestions, ...nominatimResults]);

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
            <div class="text-sm font-semibold">Search features</div>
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
                placeholder="Type to search overlays..."
                aria-label="Search features"
                autocomplete="off"
            />
            <span
                class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
            >
                ↵
            </span>
        </div>

        {#if query.trim().length > 0}
            {#if allSuggestions.length > 0 || nominatimLoading}
                <ul
                    class="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border/80 bg-background text-sm shadow-sm"
                >
                    {#each allSuggestions as suggestion, index}
                        <li class="border-b border-border/80 last:border-b-0">
                            <button
                                type="button"
                                class={`w-full text-left px-3 py-2 transition hover:bg-accent/10 ${suggestion.inactive ? 'opacity-60' : ''} ${
                                    index === selectedIndex
                                        ? 'bg-accent/10 border border-accent/70'
                                        : ''
                                }`}
                                onclick={() => pickSuggestion(index)}
                                onmouseenter={() => (selectedIndex = index)}
                            >
                                <div class="font-medium text-foreground">{suggestion.label}</div>
                                <div class="text-xs text-muted-foreground">
                                    {suggestion.description}{suggestion.inactive
                                        ? ' · inactive'
                                        : ''}
                                </div>
                            </button>
                        </li>
                    {/each}
                    {#if nominatimLoading}
                        <li class="px-3 py-2 text-xs text-muted-foreground animate-pulse">
                            Searching locations…
                        </li>
                    {/if}
                </ul>
            {:else}
                <div
                    class="mt-2 rounded-lg border border-border/80 bg-muted/5 px-3 py-2 text-sm text-muted-foreground"
                >
                    No results found.
                </div>
            {/if}
        {/if}
    </div>
{/if}
