<script lang="ts">
    import { X, ChevronDown, Info } from '@lucide/svelte';
    import DatePicker from '$lib/components/ui/date-picker/DatePicker.svelte';
    import Tooltip from '$lib/components/Tooltip.svelte';
    import {
        conversionLastUpdated,
        supportedCurrencies,
        type CurrencyCode,
    } from '$lib/logic/currency';
    import { settings } from '$lib/logic/settings';
    import { raceFilters, type RaceFilters } from './races-filters';
    import { map } from '$lib/components/map/map';
    import { visibleMapBounds } from './visible-bounds-store';
    import { i18n } from '$lib/i18n.svelte';

    const { currency } = settings;
    const MAX_VISIBLE_TYPES = 6;
    let raceTypesExpanded = $state(false);

    const visibleRaceStats = $derived.by(() => {
        if (!$map || !$visibleMapBounds) {
            return {
                count: 0,
                raceTypes: [] as Array<{ type: string; count: number }>,
            };
        }

        try {
            const rendered = $map.queryRenderedFeatures({
                layers: ['races-lines', 'races-points'],
            });
            const typeCounts = new Map<string, number>();
            const seen = new Set<string>();

            for (const feature of rendered) {
                const props = feature.properties;
                const id = props?.name ? String(props.name) : String(feature.id ?? '');
                if (!id || seen.has(id)) continue;
                seen.add(id);

                const rt = props?.raceType;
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
        } catch {
            return {
                count: 0,
                raceTypes: [],
            };
        }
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
    <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-semibold"
            >Races <span class="font-normal text-muted-foreground">({visibleRaceCount})</span></span
        >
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
    </div>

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
                step="1"
                placeholder="min"
                value={$raceFilters.distanceMin ?? ''}
                oninput={(e) => setRaceField('distanceMin', (e.target as HTMLInputElement).value)}
                class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
            />
            <span class="text-[10px] text-muted-foreground">–</span>
            <input
                type="number"
                min="0"
                step="1"
                placeholder="max"
                value={$raceFilters.distanceMax ?? ''}
                oninput={(e) => setRaceField('distanceMax', (e.target as HTMLInputElement).value)}
                class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
            />
            <span class="text-[10px] text-muted-foreground">km</span>
        </div>

        <div class="flex items-center gap-1">
            <span class="text-[10px] text-muted-foreground">Elev</span>
            <input
                type="number"
                min="0"
                step="100"
                placeholder="min"
                value={$raceFilters.elevationMin ?? ''}
                oninput={(e) => setRaceField('elevationMin', (e.target as HTMLInputElement).value)}
                class="h-6 w-14 rounded border bg-background px-1.5 text-[11px] outline-none focus-visible:border-ring"
            />
            <span class="text-[10px] text-muted-foreground">–</span>
            <input
                type="number"
                min="0"
                step="100"
                placeholder="max"
                value={$raceFilters.elevationMax ?? ''}
                oninput={(e) => setRaceField('elevationMax', (e.target as HTMLInputElement).value)}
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
                onchange={(e) => setRaceField('minStones', (e.target as HTMLSelectElement).value)}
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
                step="1"
                placeholder="max"
                value={$raceFilters.maxFee ?? ''}
                oninput={(e) => setRaceField('maxFee', (e.target as HTMLInputElement).value)}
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
</div>
