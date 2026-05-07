<script lang="ts">
    import ButtonWithTooltip from '$lib/components/ButtonWithTooltip.svelte';
    import * as Popover from '$lib/components/ui/popover/index.js';
    import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
    import Separator from '$lib/components/ui/separator/separator.svelte';
    import { onDestroy, onMount, type Snippet } from 'svelte';
    import {
        BrickWall,
        TriangleRight,
        HeartPulse,
        MountainSnow,
        Orbit,
        SquareActivity,
        Thermometer,
        Zap,
        Circle,
        Check,
        ChartNoAxesColumn,
        Compass,
        RefreshCw,
    } from '@lucide/svelte';
    import type { Readable, Writable } from 'svelte/store';
    import type { Coordinates, GPXGlobalStatistics, GPXStatisticsGroup } from 'gpx';
    import { settings } from '$lib/logic/settings';
    import { i18n } from '$lib/i18n.svelte';
    import { ElevationProfile } from '$lib/components/elevation-profile/elevation-profile';
    import { getSlopeColor, highwayColors, surfaceColors } from '$lib/assets/colors';

    const { velocityUnits } = settings;

    let {
        gpxStatistics,
        slicedGPXStatistics,
        hoveredPoint,
        additionalDatasets,
        elevationFill,
        showControls = true,
        onRequestElevation,
        onRecalculateSurface,
        topOverlay,
    }: {
        gpxStatistics: Readable<GPXStatisticsGroup>;
        slicedGPXStatistics: Writable<[GPXGlobalStatistics, number, number] | undefined>;
        hoveredPoint: Writable<Coordinates | null>;
        additionalDatasets: Writable<string[]>;
        elevationFill: Writable<'slope' | 'surface' | 'highway' | 'unexplored' | undefined>;
        showControls?: boolean;
        onRequestElevation?: () => Promise<void> | void;
        onRecalculateSurface?: () => Promise<void> | void;
        topOverlay?: Snippet;
    } = $props();

    let canvas: HTMLCanvasElement;
    let overlay: HTMLCanvasElement;
    let elevationProfile: ElevationProfile | null = null;
    let controlsOpen = $state(false);
    let requestingElevation = $state(false);
    let recalculatingSurface = $state(false);
    const topOverlayInset = '2.5rem';

    function stripedBackground(baseColor: string, stripeColor: string) {
        return `repeating-linear-gradient(45deg, ${baseColor} 0 4px, ${stripeColor} 4px 7px)`;
    }

    function getGroupedLegendItems(
        counts: Record<string, number> | undefined,
        knownColors: Record<string, string>,
        labelPrefix: 'surface' | 'highway',
        styleForColor: (color: string) => string
    ) {
        if (!counts) {
            return [];
        }

        const knownOrder = Object.keys(knownColors);
        const grouped = new Map<string, { representative: string; count: number; order: number }>();

        for (const value of Object.keys(counts)) {
            const count = counts[value];
            if (count <= 0) {
                continue;
            }

            const color = knownColors[value] ?? knownColors.missing;
            const orderIndex = knownOrder.indexOf(value);
            const order = orderIndex === -1 ? Number.MAX_SAFE_INTEGER : orderIndex;
            const existing = grouped.get(color);

            if (
                !existing ||
                count > existing.count ||
                (count === existing.count && order < existing.order)
            ) {
                grouped.set(color, { representative: value, count, order });
            }
        }

        return [...grouped.entries()]
            .sort((left, right) => left[1].order - right[1].order)
            .map(([color, entry]) => ({
                key: `${labelPrefix}-${color.replace(/[^a-zA-Z0-9]/g, '-')}`,
                label: i18n._(`toolbar.routing.${labelPrefix}.${entry.representative}`),
                style: styleForColor(color),
            }));
    }

    function getLegendItems(
        fill: 'slope' | 'surface' | 'highway' | 'unexplored' | undefined,
        extensions: Record<string, Record<string, number>> | undefined
    ) {
        if (fill === 'slope') {
            return [
                {
                    key: 'descent',
                    label: `${i18n._('quantities.slope')} -`,
                    style: `background-color: ${getSlopeColor(-20)}`,
                },
                {
                    key: 'flat',
                    label: `${i18n._('quantities.slope')} 0%`,
                    style: `background-color: ${getSlopeColor(0)}`,
                },
                {
                    key: 'climb',
                    label: `${i18n._('quantities.slope')} +`,
                    style: `background-color: ${getSlopeColor(20)}`,
                },
            ];
        }

        if (fill === 'surface' || fill === 'highway') {
            const surfaceLegendItems = getGroupedLegendItems(
                extensions?.surface,
                surfaceColors,
                'surface',
                (color) => `background-color: ${color}`
            );
            const highwayLegendItems = getGroupedLegendItems(
                extensions?.highway,
                highwayColors,
                'highway',
                (color) => `background: ${stripedBackground('#ffffff', color)}`
            );

            return [...surfaceLegendItems, ...highwayLegendItems];
        }

        if (fill === 'unexplored') {
            return [
                {
                    key: 'explored',
                    label: 'Explored',
                    style: 'background-color: #0d9488',
                },
                {
                    key: 'unexplored',
                    label: 'Unexplored',
                    style: 'background-color: #c2410c',
                },
                {
                    key: 'unknown',
                    label: i18n._('toolbar.routing.surface.unknown'),
                    style: 'background-color: rgba(128,128,128,0.3)',
                },
            ];
        }

        return [];
    }

    let legendItems = $derived(getLegendItems($elevationFill, $gpxStatistics?.global.extensions));

    $effect(() => {
        if ($elevationFill === 'highway') {
            elevationFill.set('surface');
        }
    });

    async function handleRecalculateSurface() {
        if (!onRecalculateSurface || recalculatingSurface) {
            return;
        }
        controlsOpen = false;
        recalculatingSurface = true;
        try {
            await onRecalculateSurface();
        } finally {
            recalculatingSurface = false;
        }
    }

    async function handleRequestElevation() {
        if (!onRequestElevation || requestingElevation) {
            return;
        }
        controlsOpen = false;
        requestingElevation = true;
        try {
            await onRequestElevation();
        } finally {
            requestingElevation = false;
        }
    }

    onMount(() => {
        elevationProfile = new ElevationProfile(
            gpxStatistics,
            slicedGPXStatistics,
            hoveredPoint,
            additionalDatasets,
            elevationFill,
            canvas,
            overlay
        );
    });

    onDestroy(() => {
        if (elevationProfile) {
            elevationProfile.destroy();
        }
    });
</script>

<div class="h-full grow min-w-0 min-h-0 flex gap-2 items-stretch">
    <div class="relative grow min-w-0 min-h-0">
        {#if topOverlay}
            <div class="pointer-events-none absolute inset-x-0 top-0 z-10">
                <div class="pointer-events-auto">
                    {@render topOverlay()}
                </div>
            </div>
        {/if}
        <canvas
            bind:this={overlay}
            class="w-full h-full absolute z-0 pointer-events-none"
            style={topOverlay
                ? `top: ${topOverlayInset}; height: calc(100% - ${topOverlayInset});`
                : undefined}
        ></canvas>
        <canvas
            bind:this={canvas}
            class="w-full h-full absolute z-0"
            style={topOverlay
                ? `top: ${topOverlayInset}; height: calc(100% - ${topOverlayInset});`
                : undefined}
        ></canvas>
    </div>
    {#if legendItems.length > 0 || showControls}
        <div
            class="w-28 shrink-0 border-l pl-2 flex flex-col gap-2 min-h-0 text-[10px] leading-tight text-muted-foreground"
        >
            {#if showControls}
                <div class="pointer-events-auto">
                    <div>
                        <Popover.Root bind:open={controlsOpen}>
                            <Popover.Trigger>
                                <ButtonWithTooltip
                                    label={i18n._('chart.settings')}
                                    variant="default"
                                    side="left"
                                    class="h-[29px] w-[29px] p-0 flex items-center justify-center touch-manipulation border border-border/80 bg-accent/70 text-accent-foreground shadow-sm hover:bg-accent"
                                >
                                    <ChartNoAxesColumn size="16" strokeWidth={2.5} />
                                </ButtonWithTooltip>
                            </Popover.Trigger>
                            <Popover.Content
                                class="w-fit p-0 flex flex-col"
                                side="left"
                                align="start"
                                sideOffset={8}
                            >
                                <ToggleGroup.Root
                                    class="flex flex-col items-start gap-0 p-1 w-full border-none"
                                    type="single"
                                    bind:value={$elevationFill}
                                >
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="slope"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $elevationFill === 'slope'}
                                                <Circle
                                                    class="size-1.5 fill-current text-current"
                                                />
                                            {/if}
                                        </div>
                                        <TriangleRight size="15" />
                                        {i18n._('quantities.slope')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="surface"
                                        variant="outline"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $elevationFill === 'surface'}
                                                <Circle
                                                    class="size-1.5 fill-current text-current"
                                                />
                                            {/if}
                                        </div>
                                        <BrickWall size="15" />
                                        {i18n._('quantities.surface')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="unexplored"
                                        variant="outline"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $elevationFill === 'unexplored'}
                                                <Circle
                                                    class="size-1.5 fill-current text-current"
                                                />
                                            {/if}
                                        </div>
                                        <Compass size="15" />
                                        Unexplored
                                    </ToggleGroup.Item>
                                </ToggleGroup.Root>
                                {#if onRequestElevation || onRecalculateSurface}
                                    <Separator />
                                    <div class="p-1">
                                        {#if onRequestElevation}
                                            <button
                                                class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start items-center hover:bg-accent hover:text-foreground disabled:opacity-50"
                                                type="button"
                                                disabled={requestingElevation}
                                                onclick={handleRequestElevation}
                                            >
                                                <div class="w-6 flex justify-center items-center">
                                                    <MountainSnow size="14" />
                                                </div>
                                                {i18n._('toolbar.elevation.button')}
                                            </button>
                                        {/if}
                                        {#if onRecalculateSurface}
                                            <button
                                                class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start items-center hover:bg-accent hover:text-foreground disabled:opacity-50"
                                                type="button"
                                                disabled={recalculatingSurface}
                                                onclick={handleRecalculateSurface}
                                            >
                                                <div class="w-6 flex justify-center items-center">
                                                    <RefreshCw
                                                        size="14"
                                                        class={recalculatingSurface
                                                            ? 'animate-spin'
                                                            : undefined}
                                                    />
                                                </div>
                                                Recalculate surface
                                            </button>
                                        {/if}
                                    </div>
                                {/if}
                                <Separator />
                                <ToggleGroup.Root
                                    class="flex flex-col items-start gap-0 p-1"
                                    type="multiple"
                                    bind:value={$additionalDatasets}
                                >
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="speed"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $additionalDatasets.includes('speed')}
                                                <Check size="14" />
                                            {/if}
                                        </div>
                                        <Zap size="15" />
                                        {$velocityUnits === 'speed'
                                            ? i18n._('quantities.speed')
                                            : i18n._('quantities.pace')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="hr"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $additionalDatasets.includes('hr')}
                                                <Check size="14" />
                                            {/if}
                                        </div>
                                        <HeartPulse size="15" />
                                        {i18n._('quantities.heartrate')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="cad"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $additionalDatasets.includes('cad')}
                                                <Check size="14" />
                                            {/if}
                                        </div>
                                        <Orbit size="15" />
                                        {i18n._('quantities.cadence')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="atemp"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $additionalDatasets.includes('atemp')}
                                                <Check size="14" />
                                            {/if}
                                        </div>
                                        <Thermometer size="15" />
                                        {i18n._('quantities.temperature')}
                                    </ToggleGroup.Item>
                                    <ToggleGroup.Item
                                        class="p-0 pr-1.5 h-6 w-full gap-1.5 rounded flex justify-start data-[state=on]:bg-background data-[state=on]:hover:bg-accent hover:bg-accent hover:text-foreground"
                                        value="power"
                                    >
                                        <div class="w-6 flex justify-center items-center">
                                            {#if $additionalDatasets.includes('power')}
                                                <Check size="14" />
                                            {/if}
                                        </div>
                                        <SquareActivity size="15" />
                                        {i18n._('quantities.power')}
                                    </ToggleGroup.Item>
                                </ToggleGroup.Root>
                            </Popover.Content>
                        </Popover.Root>
                    </div>
                </div>
            {/if}
            {#if legendItems.length > 0}
                <div class="flex flex-col gap-1 grow min-h-0 overflow-y-auto pr-1">
                    {#each legendItems as item (item.key)}
                        <div class="flex items-center gap-1">
                            <span
                                class="size-3 shrink-0 rounded-sm border border-black/15 shadow-sm"
                                style={item.style}
                            ></span>
                            <span class="min-w-0 break-words">{item.label}</span>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    {/if}
</div>
