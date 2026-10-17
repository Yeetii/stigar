<script lang="ts">
    import { X, ChevronDown, Info } from '@lucide/svelte';
    import DatePicker from '#lib/components/ui/date-picker/DatePicker.svelte';
    import Tooltip from '#lib/components/Tooltip.svelte';
    import {
        conversionLastUpdated,
        supportedCurrencies,
        type CurrencyCode,
    } from '#lib/logic/currency.js';
    import { settings } from '#lib/logic/settings.js';
    import { get } from 'svelte/store';
    import { raceDistanceMatchesFilters, raceFilters, type RaceFilters } from './races-filters';
    import { RACE_ROUTE_COLOR_LEDGER } from './race-route-colors';
    import { ensureRacesMetadataLoaded, racesSourceFeatureCount } from './races-store';
    import { visibleMapBounds } from './visible-bounds-store';
    import { map } from '#lib/components/map/map.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import {
        parseFeeAmount,
        convertToUserCurrency,
        entryFeeMaxFilterStep,
    } from '#lib/logic/currency.js';

    const { currency } = settings;
    /** `Setting` is not a raw `Writable`; drive step from an explicit subscription so it is never left at the browser default of 1. */
    let maxFeeStep = $state(entryFeeMaxFilterStep(get(currency)));
    $effect(() => {
        return currency.subscribe((c) => {
            maxFeeStep = entryFeeMaxFilterStep(c);
        });
    });
    const MAX_VISIBLE_TYPES = 6;
    let raceTypesExpanded = $state(false);
    let raceFiltersCollapsed = $state(true);

    $effect(() => {
        void ensureRacesMetadataLoaded();
    });

    function isPointInBounds(
        point: [number, number],
        bounds: [[number, number], [number, number]]
    ) {
        const [[minLng, minLat], [maxLng, maxLat]] = bounds;
        return point[0] >= minLng && point[0] <= maxLng && point[1] >= minLat && point[1] <= maxLat;
    }

    function geometryIntersectsBounds(
        geometry: { type: string; coordinates: any } | null,
        bounds: [[number, number], [number, number]]
    ) {
        if (!geometry) return false;
        if (geometry.type === 'Point') {
            return isPointInBounds(geometry.coordinates as [number, number], bounds);
        }
        if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
            return (geometry.coordinates as [number, number][]).some((coord) =>
                isPointInBounds(coord, bounds)
            );
        }
        if (geometry.type === 'MultiLineString') {
            return (geometry.coordinates as [number, number][][]).some((line) =>
                line.some((coord) => isPointInBounds(coord, bounds))
            );
        }
        return false;
    }

    function matchesRaceFilters(props: Record<string, unknown> | null, filters: RaceFilters) {
        if (!props) return false;

        if (filters.raceTypes.length > 0) {
            const raceType = String(props.raceType ?? '');
            const raceTypeValues = raceType
                .split(',')
                .map((value) => value.trim())
                .filter(Boolean);
            if (!filters.raceTypes.some((selected) => raceTypeValues.includes(selected))) {
                return false;
            }
        }

        const date = String(props.date ?? '');
        if (filters.dateFrom && date < filters.dateFrom) return false;
        if (filters.dateTo && date > filters.dateTo) return false;

        if (!raceDistanceMatchesFilters(props.distance, filters)) return false;

        const elevationGain = Number(props.elevationGain);
        if (
            filters.elevationMin != null &&
            (Number.isNaN(elevationGain) || elevationGain < filters.elevationMin)
        )
            return false;
        if (
            filters.elevationMax != null &&
            (Number.isNaN(elevationGain) || elevationGain > filters.elevationMax)
        )
            return false;

        const runningStones = Number(props.runningStones);
        if (
            filters.minStones != null &&
            (Number.isNaN(runningStones) || runningStones < filters.minStones)
        )
            return false;

        const itraPoints = Number(props.itraPoints);
        if (
            filters.minItraPoints != null &&
            (Number.isNaN(itraPoints) || itraPoints < filters.minItraPoints)
        )
            return false;

        if (filters.maxFee != null) {
            const feeAmount = parseFeeAmount(props.startFee);
            if (feeAmount == null) return false;
            const converted = convertToUserCurrency(
                feeAmount,
                String(props.currency ?? undefined),
                String($currency)
            );
            if (converted == null || converted > filters.maxFee) return false;
        }

        return true;
    }

    const visibleRaceStats = $derived.by(() => {
        const activeMap = get(map);
        const currentVisibleBounds = $visibleMapBounds;
        const loadedFeatures = (() => {
            if (!activeMap) return [] as any[];
            try {
                return activeMap.querySourceFeatures('races', {
                    sourceLayer: 'trails',
                });
            } catch {
                return [] as any[];
            }
        })();
        const typeCounts = new Map<string, number>();
        const seen = new Set<string>();
        const zoom = activeMap?.getZoom?.();
        const countAll = typeof zoom === 'number' && zoom < 2;
        const hasActiveFilters =
            $raceFilters.raceTypes.length > 0 ||
            $raceFilters.dateFrom !== '' ||
            $raceFilters.dateTo !== '' ||
            $raceFilters.distanceMin != null ||
            $raceFilters.distanceMax != null ||
            $raceFilters.elevationMin != null ||
            $raceFilters.elevationMax != null ||
            $raceFilters.minStones != null ||
            $raceFilters.minItraPoints != null ||
            $raceFilters.maxFee != null;

        if (countAll && !hasActiveFilters && $racesSourceFeatureCount != null) {
            return {
                count: $racesSourceFeatureCount,
                raceTypes: [] as Array<{ type: string; count: number }>,
            };
        }

        if (!countAll && !currentVisibleBounds) {
            return {
                count: 0,
                raceTypes: [] as Array<{ type: string; count: number }>,
            };
        }

        const bounds = countAll ? null : currentVisibleBounds;

        for (const feature of loadedFeatures) {
            const id =
                feature.id != null
                    ? String(feature.id)
                    : String(feature.properties?.name ?? JSON.stringify(feature.properties));
            if (!id || seen.has(id)) continue;
            if (!countAll && bounds && !geometryIntersectsBounds(feature.geometry as any, bounds))
                continue;
            if (
                !matchesRaceFilters(
                    feature.properties as Record<string, unknown> | null,
                    $raceFilters
                )
            )
                continue;

            seen.add(id);

            const rt = feature.properties?.raceType;
            if (rt) {
                for (const t of String(rt).split(',')) {
                    const trimmed = t.trim();
                    if (trimmed) {
                        typeCounts.set(trimmed, (typeCounts.get(trimmed) ?? 0) + 1);
                    }
                }
            }
        }

        return {
            count: seen.size,
            raceTypes: [...typeCounts.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([type, count]) => ({ type, count })),
        };
    });

    const visibleRaceCount = $derived.by(() => visibleRaceStats.count);
    const raceTypesByCount = $derived.by(() => visibleRaceStats.raceTypes);
    const visibleRaceTypes = $derived.by(() =>
        raceTypesExpanded ? raceTypesByCount : raceTypesByCount.slice(0, MAX_VISIBLE_TYPES)
    );
    const hasMoreTypes = $derived.by(() => raceTypesByCount.length > MAX_VISIBLE_TYPES);
    const hasActiveRaceFilters = $derived.by(
        () =>
            $raceFilters.raceTypes.length > 0 ||
            $raceFilters.dateFrom !== '' ||
            $raceFilters.dateTo !== '' ||
            $raceFilters.distanceMin != null ||
            $raceFilters.distanceMax != null ||
            $raceFilters.elevationMin != null ||
            $raceFilters.elevationMax != null ||
            $raceFilters.minStones != null ||
            $raceFilters.minItraPoints != null ||
            $raceFilters.maxFee != null
    );
    const activeRaceFilterSummary = $derived.by(() => {
        const filters = $raceFilters;
        const labels: string[] = [];
        if (filters.raceTypes.length) {
            labels.push(
                `${filters.raceTypes.length} type${filters.raceTypes.length === 1 ? '' : 's'}`
            );
        }
        if (filters.dateFrom || filters.dateTo) labels.push('date');
        if (filters.distanceMin != null || filters.distanceMax != null) labels.push('distance');
        if (filters.elevationMin != null || filters.elevationMax != null) labels.push('elevation');
        if (filters.minStones != null) labels.push('stones');
        if (filters.minItraPoints != null) labels.push('ITRA points');
        if (filters.maxFee != null) labels.push('fee');
        return labels.length > 0 ? labels : ['No active filters'];
    });

    const defaultFilters = (): RaceFilters => ({
        raceTypes: [],
        dateFrom: '',
        dateTo: '',
        distanceMin: null,
        distanceMax: null,
        elevationMin: null,
        elevationMax: null,
        minStones: null,
        minItraPoints: null,
        maxFee: null,
    });

    function toggleRaceType(type: string) {
        raceFilters.update((f) => {
            const next = new Set(f.raceTypes);
            if (next.has(type)) {
                next.delete(type);
            } else {
                next.add(type);
            }
            return { ...f, raceTypes: [...next] };
        });
    }

    function setRaceField<K extends keyof RaceFilters>(key: K, raw: string) {
        raceFilters.update((f) => {
            const numericKeys = [
                'distanceMin',
                'distanceMax',
                'elevationMin',
                'elevationMax',
                'minStones',
                'minItraPoints',
                'maxFee',
            ];
            if (numericKeys.includes(key as string)) {
                const n = raw === '' ? null : parseFloat(raw);
                return { ...f, [key]: n == null || isNaN(n) ? null : n };
            }
            return { ...f, [key]: raw as RaceFilters[K] };
        });
    }

    function clearRaceFilters() {
        raceFilters.set(defaultFilters());
    }

    function toggleRaceFiltersCollapsed() {
        raceFiltersCollapsed = !raceFiltersCollapsed;
    }

    import { CalendarDate, type DateValue } from '@internationalized/date';

    function parseCalendarDate(str: string): CalendarDate | undefined {
        if (!str) return undefined;
        const [y, m, d] = str.split('-').map(Number);
        return y && m && d ? new CalendarDate(y, m, d) : undefined;
    }

    function toDateString(val: DateValue | undefined): string {
        if (!val) return '';
        const y = String(val.year).padStart(4, '0');
        const m = String(val.month).padStart(2, '0');
        const d = String(val.day).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    const dateFromValue = $derived(parseCalendarDate($raceFilters.dateFrom));
    const dateToValue = $derived(parseCalendarDate($raceFilters.dateTo));
</script>

<div class="flex flex-col gap-1.5">
    {#snippet raceColorSwatches()}
        {#each RACE_ROUTE_COLOR_LEDGER as entry (entry.key)}
            <div class="flex items-center gap-0.5">
                <span
                    class="size-2 shrink-0 rounded-sm border border-black shadow-sm dark:border-white"
                    style:background-color={entry.color}
                    title={entry.label}
                ></span>
                <span class="max-w-18 truncate text-[9px] leading-tight text-muted-foreground"
                    >{entry.label}</span
                >
            </div>
        {/each}
    {/snippet}

    <div class="flex items-center justify-between gap-2">
        <button
            type="button"
            class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-0.5 py-0.5 text-left outline-none ring-offset-background select-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
            aria-expanded={!raceFiltersCollapsed}
            aria-controls="race-filters-panel"
            aria-label="Toggle race filters"
            onclick={toggleRaceFiltersCollapsed}
        >
            <span class="shrink-0 text-xs font-semibold">
                Races <span class="font-normal text-muted-foreground">({visibleRaceCount})</span>
            </span>
            {#if !raceFiltersCollapsed}
                <span
                    class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
                    aria-label="Race route colors on map"
                >
                    {@render raceColorSwatches()}
                </span>
            {/if}
        </button>
        <div class="flex shrink-0 items-center gap-1">
            {#if hasActiveRaceFilters}
                <button
                    type="button"
                    class="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    onclick={clearRaceFilters}
                >
                    <X size={10} />
                    Clear
                </button>
            {/if}
            <button
                type="button"
                class="flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                onclick={toggleRaceFiltersCollapsed}
            >
                {raceFiltersCollapsed ? 'Show filters' : 'Hide filters'}
                <ChevronDown
                    size={10}
                    class="transition-transform {raceFiltersCollapsed ? '' : 'rotate-180'}"
                />
            </button>
        </div>
    </div>

    <div id="race-filters-panel" class="flex flex-col gap-1.5">
        {#if raceFiltersCollapsed}
            <div
                class="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/50 pt-1.5"
                aria-label="Race route colors on map"
            >
                <span class="text-[9px] font-medium text-muted-foreground">Colors</span>
                {@render raceColorSwatches()}
            </div>
            <div
                class="rounded-md border bg-background/95 px-2 py-1 text-[10px] text-muted-foreground"
            >
                {#if hasActiveRaceFilters}
                    <div class="flex flex-wrap items-center gap-1">
                        {#each activeRaceFilterSummary as label}
                            <span
                                class="rounded-full bg-accent/20 px-1.5 py-0.5 text-[9px] leading-none text-foreground"
                            >
                                {label}
                            </span>
                        {/each}
                    </div>
                {:else}
                    <div class="text-[10px] text-muted-foreground">No filters. Expand to edit.</div>
                {/if}
            </div>
        {:else}
            {#if raceTypesByCount.length > 0}
                <div class="flex flex-wrap gap-1">
                    {#each visibleRaceTypes as { type } (type)}
                        {@const selected = $raceFilters.raceTypes.includes(type)}
                        <button
                            type="button"
                            class="rounded-md border px-2 py-0.5 text-[11px] transition-colors {selected
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'bg-background text-foreground hover:bg-accent'}"
                            onclick={() => toggleRaceType(type)}
                        >
                            {type}
                        </button>
                    {/each}
                    {#if hasMoreTypes}
                        <button
                            type="button"
                            class="flex items-center gap-0.5 rounded-md border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            onclick={() => (raceTypesExpanded = !raceTypesExpanded)}
                        >
                            {raceTypesExpanded
                                ? 'Less'
                                : `+${raceTypesByCount.length - MAX_VISIBLE_TYPES} more`}
                            <ChevronDown
                                size={10}
                                class="transition-transform {raceTypesExpanded ? 'rotate-180' : ''}"
                            />
                        </button>
                    {/if}
                </div>
            {/if}

            <div class="flex flex-wrap items-center gap-1.5">
                <div class="flex items-center gap-1">
                    <span class="text-[10px] text-muted-foreground">Dist</span>
                    <input
                        type="number"
                        min="0"
                        step="10"
                        placeholder="min"
                        value={$raceFilters.distanceMin ?? ''}
                        oninput={(e) =>
                            setRaceField('distanceMin', (e.target as HTMLInputElement).value)}
                        class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                    />
                    <span class="text-[10px] text-muted-foreground">–</span>
                    <input
                        type="number"
                        min="0"
                        step="10"
                        placeholder="max"
                        value={$raceFilters.distanceMax ?? ''}
                        oninput={(e) =>
                            setRaceField('distanceMax', (e.target as HTMLInputElement).value)}
                        class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                    />
                    <span class="text-[10px] text-muted-foreground">km</span>
                </div>

                <div class="flex items-center gap-1">
                    <span class="text-[10px] text-muted-foreground">Elev</span>
                    <input
                        type="number"
                        min="0"
                        step="500"
                        placeholder="min"
                        value={$raceFilters.elevationMin ?? ''}
                        oninput={(e) =>
                            setRaceField('elevationMin', (e.target as HTMLInputElement).value)}
                        class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                    />
                    <span class="text-[10px] text-muted-foreground">–</span>
                    <input
                        type="number"
                        min="0"
                        step="500"
                        placeholder="max"
                        value={$raceFilters.elevationMax ?? ''}
                        oninput={(e) =>
                            setRaceField('elevationMax', (e.target as HTMLInputElement).value)}
                        class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                    />
                    <span class="text-[10px] text-muted-foreground">m</span>
                </div>

                <div class="flex items-center gap-1">
                    <span class="text-[10px] text-muted-foreground">Date</span>
                    <DatePicker
                        value={dateFromValue}
                        placeholder="From"
                        locale={i18n.lang}
                        class="h-6 gap-1 rounded border bg-background px-1.5 text-[11px] shadow-none"
                        onchange={(v) => setRaceField('dateFrom', toDateString(v))}
                    />
                    <span class="text-[10px] text-muted-foreground">–</span>
                    <DatePicker
                        value={dateToValue}
                        placeholder="To"
                        locale={i18n.lang}
                        class="h-6 gap-1 rounded border bg-background px-1.5 text-[11px] shadow-none"
                        onchange={(v) => setRaceField('dateTo', toDateString(v))}
                    />
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
                <div class="flex items-center gap-1">
                    <span class="text-[10px] text-muted-foreground">UTMB Stones</span>
                    <select
                        class="h-6 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        value={$raceFilters.minStones ?? ''}
                        onchange={(e) =>
                            setRaceField('minStones', (e.target as HTMLSelectElement).value)}
                    >
                        <option value="">min</option>
                        {#each Array(9)
                            .fill(0)
                            .map((_, i) => i) as n}
                            <option value={n}>{n}</option>
                        {/each}
                    </select>
                </div>

                <div class="flex items-center gap-1">
                    <span class="text-[10px] text-muted-foreground">ITRA Points</span>
                    <select
                        class="h-6 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        value={$raceFilters.minItraPoints ?? ''}
                        onchange={(e) =>
                            setRaceField('minItraPoints', (e.target as HTMLSelectElement).value)}
                    >
                        <option value="">min</option>
                        {#each Array(7)
                            .fill(0)
                            .map((_, i) => i) as n}
                            <option value={n}>{n}</option>
                        {/each}
                    </select>
                </div>

                <div class="flex items-center gap-1">
                    <Tooltip
                        label={`Currency conversion last updated: ${conversionLastUpdated}`}
                        side="bottom"
                    >
                        <span
                            class="inline-flex cursor-help items-center gap-1 text-[10px] text-muted-foreground"
                        >
                            Entry fee
                            <Info size={12} />
                        </span>
                    </Tooltip>
                    <input
                        type="number"
                        min="0"
                        step={String(maxFeeStep)}
                        placeholder="max"
                        value={$raceFilters.maxFee ?? ''}
                        oninput={(e) =>
                            setRaceField('maxFee', (e.target as HTMLInputElement).value)}
                        class="h-6 w-20 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                    />
                    <select
                        class="h-6 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
                        value={$currency}
                        onchange={(e) =>
                            currency.set((e.target as HTMLSelectElement).value as CurrencyCode)}
                    >
                        {#each supportedCurrencies as cur}
                            <option value={cur}>{cur}</option>
                        {/each}
                    </select>
                </div>
            </div>
        {/if}
    </div>
</div>
