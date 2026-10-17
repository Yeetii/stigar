<script lang="ts">
    import { onDestroy, onMount, tick, untrack } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '#lib/components/map/map.js';
    import { settings } from '#lib/logic/settings.js';
    import { isTypingTarget } from '#lib/components/map/keyboard.js';
    import { getGeometryCoordinates } from '#lib/components/map/map-focus.js';
    import * as maplibregl from 'maplibre-gl';
    import { protectedAreasData } from '#lib/components/map/protected-areas/protected-areas.js';
    import {
        overpassData,
        getCurrentQueries,
    } from '#lib/components/map/layer-control/overpass-layer.js';
    import { racesCache } from '#lib/components/map/races/races-store.js';
    import { db } from '#lib/db.js';
    import { parseCoordinates } from '#lib/coordinates.js';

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
    let suggestionsVersion = 0;
    let listElement = $state<HTMLUListElement | null>(null);
    let selectedKey = $state<string | null>(null);

    function suggestionKey(s: Suggestion) {
        return `${s.source}:${s.label}:${s.description}`;
    }

    // Markers shown on the map while the result list is visible
    let activeMarkers: (maplibregl.Marker | null)[] = [];
    let persistedMarker: maplibregl.Marker | null = null;
    let persistedMarkerTimer: ReturnType<typeof setTimeout> | null = null;

    function clearPersistedMarker() {
        persistedMarker?.remove();
        persistedMarker = null;
        if (persistedMarkerTimer !== null) {
            clearTimeout(persistedMarkerTimer);
            persistedMarkerTimer = null;
        }
    }

    function showPersistedMarker(mapInstance: maplibregl.Map, geometry: GeoJSON.Geometry) {
        const center = geometryCentroid(geometry);
        if (!center) return;

        clearPersistedMarker();

        const el = document.createElement('div');
        el.className = 'search-preview-marker search-preview-marker--selected';
        el.style.zIndex = '9999';

        persistedMarker = new maplibregl.Marker({ element: el })
            .setLngLat(center)
            .addTo(mapInstance);
        persistedMarkerTimer = setTimeout(() => {
            clearPersistedMarker();
        }, 5000);
    }

    function zoomToSuggestion(mapInstance: maplibregl.Map, geometry: GeoJSON.Geometry) {
        const coordinates = getGeometryCoordinates(geometry);
        if (coordinates.length === 0) return false;

        let west = Number.POSITIVE_INFINITY;
        let south = Number.POSITIVE_INFINITY;
        let east = Number.NEGATIVE_INFINITY;
        let north = Number.NEGATIVE_INFINITY;

        for (const [lng, lat] of coordinates) {
            west = Math.min(west, lng);
            south = Math.min(south, lat);
            east = Math.max(east, lng);
            north = Math.max(north, lat);
        }

        if (
            !Number.isFinite(west) ||
            !Number.isFinite(south) ||
            !Number.isFinite(east) ||
            !Number.isFinite(north)
        ) {
            return false;
        }

        if (west === east && south === north) {
            mapInstance.easeTo({
                center: [west, south],
                zoom: 15,
                duration: 700,
            });
            return true;
        }

        mapInstance.fitBounds(
            [
                [west, south],
                [east, north],
            ],
            {
                padding: typeof window !== 'undefined' && window.innerWidth < 640 ? 0 : 80,
                duration: 700,
                maxZoom: 15,
            }
        );
        return true;
    }

    function geometryCentroid(geom: GeoJSON.Geometry): [number, number] | null {
        switch (geom.type) {
            case 'Point':
                return [geom.coordinates[0], geom.coordinates[1]];
            case 'MultiPoint':
            case 'LineString': {
                if (!geom.coordinates.length) return null;
                let lngSum = 0,
                    latSum = 0;
                for (const c of geom.coordinates) {
                    lngSum += c[0];
                    latSum += c[1];
                }
                return [lngSum / geom.coordinates.length, latSum / geom.coordinates.length];
            }
            case 'MultiLineString':
            case 'Polygon': {
                const ring = geom.coordinates[0];
                if (!ring?.length) return null;
                let lngSum = 0,
                    latSum = 0;
                for (const c of ring) {
                    lngSum += c[0];
                    latSum += c[1];
                }
                return [lngSum / ring.length, latSum / ring.length];
            }
            case 'MultiPolygon': {
                const ring = geom.coordinates[0]?.[0];
                if (!ring?.length) return null;
                let lngSum = 0,
                    latSum = 0;
                for (const c of ring) {
                    lngSum += c[0];
                    latSum += c[1];
                }
                return [lngSum / ring.length, latSum / ring.length];
            }
            default:
                return null;
        }
    }

    function updateMarkerHighlight(idx: number) {
        activeMarkers.forEach((m, i) => {
            if (!m) return;
            const selected = i === idx;
            const el = m.getElement();
            el.classList.toggle('search-preview-marker--selected', selected);
            el.style.zIndex = selected ? '9999' : '';
            if (selected) el.parentElement?.appendChild(el);
        });
    }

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
        selectedKey = null;
        tick().then(() => inputElement?.focus());
    }

    function closeSearch() {
        open = false;
        query = '';
        suggestions = [];
        nominatimResults = [];
        nominatimLoading = false;
        selectedKey = null;
        if (nominatimDebounceTimer !== null) {
            clearTimeout(nominatimDebounceTimer);
            nominatimDebounceTimer = null;
        }
        selectedIndex = 0;
    }

    function getFeatureName(feature: GeoJSON.Feature) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props) return '';
        // Check nested tags.name first so POI features use their actual name, not the category
        if (typeof props.tags === 'object' && props.tags !== null) {
            const tags = props.tags as Record<string, unknown>;
            if (typeof tags.name === 'string' && tags.name.trim() !== '') return tags.name;
        }
        if (typeof props.name === 'string' && props.name.trim() !== '') return props.name;
        if (typeof props.display_name === 'string' && props.display_name.trim() !== '')
            return props.display_name;
        if (typeof props.title === 'string' && props.title.trim() !== '') return props.title;
        if (typeof props.ref === 'string' && props.ref.trim() !== '') return props.ref;
        if (typeof props.query === 'string' && props.query.trim() !== '') return props.query;
        return '';
    }

    function getFeatureDescription(feature: GeoJSON.Feature, source: string) {
        const props = feature.properties as Record<string, unknown> | null;
        if (!props) return source;
        if (source === 'Protected areas') {
            return typeof props.areaType === 'string' ? props.areaType : source;
        }
        if (source === 'Races') {
            const raceType =
                typeof props.raceType === 'string' ? props.raceType.split(',')[0].trim() : '';
            const location =
                typeof props.location === 'string' && props.location.trim()
                    ? props.location.trim()
                    : typeof props.country === 'string'
                      ? props.country.trim()
                      : '';
            const parts = ['Race', raceType, location].filter(Boolean);
            return parts.join(' · ');
        }
        if (source === 'POI') {
            return typeof props.query === 'string' ? props.query : source;
        }
        return source;
    }

    async function collectSuggestions(): Promise<Suggestion[]> {
        const mapInstance = get(map);
        if (!mapInstance || query.trim() === '') return [];
        const trimmedQuery = query.trim();
        const searchTerm = trimmedQuery.toLowerCase();
        const activePackages = get(settings.activeOverlayPackages) ?? [];
        const activeResults: Suggestion[] = [];
        const inactiveResults: Suggestion[] = [];
        const seen = new Set<string>();

        const parsedCoordinates = parseCoordinates(trimmedQuery);
        if (parsedCoordinates) {
            activeResults.push({
                label: `${parsedCoordinates.lat.toFixed(6)}, ${parsedCoordinates.lon.toFixed(6)}`,
                description: 'Coordinates',
                geometry: {
                    type: 'Point',
                    coordinates: [parsedCoordinates.lon, parsedCoordinates.lat],
                },
                source: 'Coordinates',
            });
        }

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

        const racesActive = activePackages.includes('races');
        const racesBucket = racesActive ? activeResults : inactiveResults;
        const cachedRaces = get(racesCache);
        for (const feature of cachedRaces.values()) {
            if (!feature.geometry) continue;
            const name = getFeatureName(feature);
            const props = feature.properties as Record<string, unknown> | null;
            const location =
                typeof props?.location === 'string' ? props.location.toLowerCase() : '';
            const country = typeof props?.country === 'string' ? props.country.toLowerCase() : '';
            if (
                !name.toLowerCase().includes(searchTerm) &&
                !location.includes(searchTerm) &&
                !country.includes(searchTerm)
            )
                continue;
            const key = `Races:${name}:${JSON.stringify(feature.geometry)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            racesBucket.push({
                label: name,
                description: getFeatureDescription(feature, 'Races'),
                geometry: feature.geometry as GeoJSON.Geometry,
                source: 'Races',
                inactive: !racesActive,
            });
        }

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

        const sortedActive = activeResults.sort((a, b) => {
            const score = (s: Suggestion) => {
                const l = s.label.toLowerCase();
                if (l === searchTerm) return 0;
                if (l.startsWith(searchTerm)) return 1;
                return 2;
            };
            return score(a) - score(b) || a.label.localeCompare(b.label);
        });
        const sortedInactive = inactiveResults.sort((a, b) => {
            const score = (s: Suggestion) => {
                const l = s.label.toLowerCase();
                if (l === searchTerm) return 0;
                if (l.startsWith(searchTerm)) return 1;
                return 2;
            };
            return score(a) - score(b) || a.label.localeCompare(b.label);
        });
        return [...sortedActive, ...sortedInactive].slice(0, 20);
    }

    async function updateSuggestions() {
        const version = ++suggestionsVersion;
        const results = await collectSuggestions();
        if (version !== suggestionsVersion) return;
        suggestions = results;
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
            selectIndex(Math.min(selectedIndex + 1, allSuggestions.length - 1));
            scrollSelectedIntoView();
            event.preventDefault();
            return;
        }
        if (event.key === 'ArrowUp') {
            selectIndex(Math.max(selectedIndex - 1, 0));
            scrollSelectedIntoView();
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

    function scrollSelectedIntoView() {
        tick().then(() => {
            if (!listElement) return;
            const item = listElement.children[selectedIndex] as HTMLElement | undefined;
            item?.scrollIntoView({ block: 'nearest' });
        });
    }

    function selectIndex(index: number) {
        selectedIndex = index;
        selectedKey = allSuggestions[index] ? suggestionKey(allSuggestions[index]) : null;
    }

    function activateSuggestion(index: number) {
        const mapInstance = get(map);
        const suggestion = allSuggestions[index];
        if (!mapInstance || !suggestion) return;
        if (zoomToSuggestion(mapInstance, suggestion.geometry)) {
            showPersistedMarker(mapInstance, suggestion.geometry);
            closeSearch();
        }
    }

    function pickSuggestion(index: number) {
        selectIndex(index);
        activateSuggestion(index);
    }

    function handleOpenSearch() {
        openSearch();
    }

    function handleToggleSearch() {
        if (open) {
            closeSearch();
        } else {
            openSearch();
        }
    }

    function handleMapClick(event: MouseEvent) {
        const panel = document.querySelector('.feature-search-panel');
        const searchBtn = document.querySelector('.maplibregl-ctrl-search');
        const target = event.target as Node;
        if (panel && !panel.contains(target) && !searchBtn?.contains(target)) {
            closeSearch();
        }
    }

    const allSuggestions: Suggestion[] = $derived.by(() => {
        const term = query.trim().toLowerCase();
        const score = (s: Suggestion) => {
            const l = s.label.toLowerCase();
            if (l === term) return 0;
            if (l.startsWith(term)) return 1;
            return 2;
        };
        const sortFn = (a: Suggestion, b: Suggestion) =>
            score(a) - score(b) || a.label.localeCompare(b.label);
        const active = [...suggestions.filter((s) => !s.inactive), ...nominatimResults].sort(
            sortFn
        );
        const inactive = suggestions.filter((s) => s.inactive);
        return [...active, ...inactive];
    });

    // Create/destroy markers whenever the result list changes
    $effect(() => {
        const mapInstance = get(map);
        const suggestionList = allSuggestions;
        const isOpen = open;

        for (const m of activeMarkers) m?.remove();
        activeMarkers = [];

        if (!mapInstance || !isOpen || suggestionList.length === 0) return;

        for (const s of suggestionList) {
            const center = geometryCentroid(s.geometry);
            if (!center) {
                activeMarkers.push(null);
                continue;
            }
            const el = document.createElement('div');
            el.className = 'search-preview-marker';
            activeMarkers.push(
                new maplibregl.Marker({ element: el }).setLngLat(center).addTo(mapInstance)
            );
        }

        untrack(() => updateMarkerHighlight(selectedIndex));

        return () => {
            for (const m of activeMarkers) m?.remove();
            activeMarkers = [];
        };
    });

    // Fit map bounds to results whenever they change.
    $effect(() => {
        const mapInstance = get(map);
        const currentSuggestions = allSuggestions;
        const isOpen = open;

        if (!mapInstance || !isOpen || currentSuggestions.length === 0) return;

        const validCenters: [number, number][] = [];
        for (const s of currentSuggestions) {
            const center = geometryCentroid(s.geometry);
            if (center) validCenters.push(center);
        }

        if (validCenters.length === 1) {
            mapInstance.easeTo({
                center: validCenters[0],
                zoom: Math.max(mapInstance.getZoom(), 12),
                duration: 300,
            });
        } else if (validCenters.length > 1) {
            const lngs = validCenters.map((c) => c[0]);
            const lats = validCenters.map((c) => c[1]);
            mapInstance.fitBounds(
                [
                    [Math.min(...lngs), Math.min(...lats)],
                    [Math.max(...lngs), Math.max(...lats)],
                ],
                { padding: 100, maxZoom: 14, duration: 300 }
            );
        }
    });

    // Re-anchor selectedIndex when the list changes so the selected item doesn't shift.
    $effect(() => {
        const list = allSuggestions;
        if (selectedKey === null) return;
        const newIdx = list.findIndex((s) => suggestionKey(s) === selectedKey);
        if (newIdx !== -1 && newIdx !== selectedIndex) {
            selectedIndex = newIdx;
        }
    });

    // Update the highlighted marker when selection changes
    $effect(() => {
        updateMarkerHighlight(selectedIndex);
    });

    onMount(() => {
        window.addEventListener('keydown', handleGlobalKeyDown);
        window.addEventListener('open-feature-search', handleOpenSearch);
        window.addEventListener('toggle-feature-search', handleToggleSearch);
        document.getElementById('map')?.addEventListener('click', handleMapClick);
    });

    onDestroy(() => {
        clearPersistedMarker();
        window.removeEventListener('keydown', handleGlobalKeyDown);
        window.removeEventListener('open-feature-search', handleOpenSearch);
        window.removeEventListener('toggle-feature-search', handleToggleSearch);
        document.getElementById('map')?.removeEventListener('click', handleMapClick);
    });
</script>

{#if open}
    <div
        class="feature-search-panel pointer-events-auto absolute top-16 left-1/2 z-50 w-96 -translate-x-1/2 rounded-xl border border-border/80 bg-background/95 p-3 shadow-2xl backdrop-blur-md text-foreground"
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
                    bind:this={listElement}
                    class="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border/80 bg-background text-sm shadow-sm"
                >
                    {#each allSuggestions as suggestion, index}
                        <li class="border-b border-border/80 last:border-b-0">
                            <button
                                type="button"
                                class={`w-full text-left px-3 py-2 transition ${suggestion.inactive ? 'opacity-60' : ''} ${
                                    index === selectedIndex
                                        ? 'bg-accent text-accent-foreground'
                                        : 'hover:bg-accent/10'
                                }`}
                                onclick={() => pickSuggestion(index)}
                                onmouseenter={() => selectIndex(index)}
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

<style>
    :global(.search-preview-marker) {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--secondary);
        border: 2px solid var(--primary);
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
        transition:
            width 0.1s,
            height 0.1s,
            background 0.1s;
        cursor: pointer;
    }

    :global(.search-preview-marker--selected) {
        width: 18px;
        height: 18px;
        background: var(--primary);
        border-color: var(--secondary);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    }
</style>
