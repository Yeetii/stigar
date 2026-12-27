<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import Tooltip from '#lib/components/Tooltip.svelte';
    import WithUnits from '#lib/components/WithUnits.svelte';

    import { MoveDownRight, MoveUpRight, Ruler, Timer, Zap, Compass } from '@lucide/svelte';

    import { i18n } from '#lib/i18n.svelte.js';
    import { formatRoutingProfileLabel } from '#lib/components/toolbar/tools/routing/routing-profile-metadata.js';
    import type { GPXGlobalStatistics, GPXStatisticsGroup } from 'gpx';
    import type { Readable } from 'svelte/store';
    import { settings } from '#lib/logic/settings.js';
    import { unexploredPercent } from '#lib/logic/unexplored.js';
    import { secondsToShortTime } from '#lib/units.js';

    const { velocityUnits, routingProfile } = settings;

    const PROFILE_ESTIMATES: Record<string, { speedKmh: number; climbMh: number }> = {
        racing_bike: { speedKmh: 25, climbMh: 1000 },
        bike: { speedKmh: 20, climbMh: 800 },
        gravel_bike: { speedKmh: 17, climbMh: 700 },
        mountain_bike: { speedKmh: 12, climbMh: 500 },
        foot: { speedKmh: 9, climbMh: 400 },
        hike: { speedKmh: 6.5, climbMh: 600 },
        winter_running: { speedKmh: 7.5, climbMh: 500 },
    };
    const ROUTE_ESTIMATE_PADDING = 1.35;

    let panelHeight: number = $state(0);
    let panelWidth: number = $state(0);

    let {
        gpxStatistics,
        slicedGPXStatistics,
        orientation,
        summaryOnly = false,
        class: className = '',
    }: {
        gpxStatistics: Readable<GPXStatisticsGroup>;
        slicedGPXStatistics: Readable<[GPXGlobalStatistics, number, number] | undefined>;
        orientation: 'horizontal' | 'vertical';
        summaryOnly?: boolean;
        class?: string;
    } = $props();

    let statistics = $derived(
        $slicedGPXStatistics !== undefined ? $slicedGPXStatistics[0] : $gpxStatistics.global
    );

    let compactSummary = $derived(summaryOnly && orientation === 'horizontal');
    let estimatedTimeProfileLabel = $derived(formatRoutingProfileLabel($routingProfile, i18n._));

    let estimatedTime = $derived.by(() => {
        const profile = PROFILE_ESTIMATES[$routingProfile];
        if (!profile || !statistics.distance.total) return null;
        if (statistics.time.moving > 0) return null;
        const distKm = statistics.distance.total;
        const gainM = statistics.elevation.gain;
        return Math.round(
            (distKm / profile.speedKmh + gainM / profile.climbMh) * ROUTE_ESTIMATE_PADDING * 3600
        );
    });

    let elevationBalanced = $derived(
        Math.abs(statistics.elevation.gain - statistics.elevation.loss) <= 20
    );
</script>

<Card.Root
    class="h-full {orientation === 'vertical'
        ? 'min-w-40 sm:min-w-44'
        : 'w-full h-fit my-1'} border-none shadow-none p-0 {compactSummary
        ? 'text-xs sm:text-sm'
        : 'text-sm sm:text-base'} bg-transparent {className}"
>
    <Card.Content class="h-full p-0">
        <div
            bind:clientHeight={panelHeight}
            bind:clientWidth={panelWidth}
            class="flex {orientation === 'vertical'
                ? 'flex-col h-full justify-center'
                : 'flex-row w-full justify-evenly'} {compactSummary ? 'gap-2 sm:gap-3' : 'gap-4'}"
        >
            <Tooltip label={i18n._('quantities.distance')}>
                <span class="flex flex-row items-center whitespace-nowrap leading-none">
                    <Ruler
                        size={compactSummary ? 14 : 16}
                        class={compactSummary ? 'mr-0.5' : 'mr-1'}
                    />
                    <WithUnits value={statistics.distance.total} type="distance" />
                </span>
            </Tooltip>
            {#if estimatedTime !== null}
                <Tooltip label={`Estimated time (${estimatedTimeProfileLabel})`}>
                    <span class="flex flex-row items-center whitespace-nowrap leading-none">
                        <Timer
                            size={compactSummary ? 14 : 16}
                            class={compactSummary ? 'mr-0.5' : 'mr-1'}
                        />
                        ~{secondsToShortTime(estimatedTime)}
                    </span>
                </Tooltip>
            {/if}
            {#if elevationBalanced}
                <Tooltip label={i18n._('quantities.elevation_gain_loss')}>
                    <span class="flex flex-row items-center whitespace-nowrap leading-none">
                        <div
                            class="relative {compactSummary ? 'mr-0.5' : 'mr-1'}"
                            style="width: {compactSummary ? 14 : 16}px; height: {compactSummary
                                ? 14
                                : 16}px;"
                        >
                            <MoveUpRight size={compactSummary ? 14 : 16} class="absolute" />
                            <MoveDownRight
                                size={compactSummary ? 14 : 16}
                                class="absolute"
                                style="opacity: 0.6;"
                            />
                        </div>
                        <WithUnits value={statistics.elevation.gain} type="elevation" />
                    </span>
                </Tooltip>
            {:else}
                <Tooltip label={i18n._('quantities.elevation_gain_loss')}>
                    <span class="flex flex-row items-center whitespace-nowrap leading-none">
                        <MoveUpRight
                            size={compactSummary ? 14 : 16}
                            class={compactSummary ? 'mr-0.5' : 'mr-1'}
                        />
                        <WithUnits value={statistics.elevation.gain} type="elevation" />
                        <MoveDownRight
                            size={compactSummary ? 14 : 16}
                            class={compactSummary ? 'mx-0.5' : 'mx-1'}
                        />
                        <WithUnits value={statistics.elevation.loss} type="elevation" />
                    </span>
                </Tooltip>
            {/if}
            {#if !summaryOnly && (panelHeight > 120 || (orientation === 'horizontal' && panelWidth > 450))}
                <Tooltip
                    label="{$velocityUnits === 'speed'
                        ? i18n._('quantities.speed')
                        : i18n._('quantities.pace')} ({i18n._('quantities.moving')} / {i18n._(
                        'quantities.total'
                    )})"
                >
                    <span class="flex flex-row items-center">
                        <Zap size="16" class="mr-1" />
                        <WithUnits value={statistics.speed.moving} type="speed" showUnits={false} />
                        <span class="mx-1">/</span>
                        <WithUnits value={statistics.speed.total} type="speed" />
                    </span>
                </Tooltip>
            {/if}
            {#if !summaryOnly && (panelHeight > 150 || (orientation === 'horizontal' && panelWidth > 620))}
                <Tooltip
                    label="{i18n._('quantities.time')} ({i18n._('quantities.moving')} / {i18n._(
                        'quantities.total'
                    )})"
                >
                    <span class="flex flex-row items-center">
                        <Timer size="16" class="mr-1" />
                        <WithUnits value={statistics.time.moving} type="time" />
                        <span class="mx-1">/</span>
                        <WithUnits value={statistics.time.total} type="time" />
                    </span>
                </Tooltip>
            {/if}
            {#if !summaryOnly && $unexploredPercent !== null}
                <Tooltip label="Unexplored">
                    <span class="flex flex-row items-center">
                        <Compass size="16" class="mr-1" />
                        {$unexploredPercent} %
                    </span>
                </Tooltip>
            {/if}
        </div>
    </Card.Content>
</Card.Root>
