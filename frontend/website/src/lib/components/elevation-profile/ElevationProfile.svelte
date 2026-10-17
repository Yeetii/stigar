<script lang="ts">
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import * as Popover from '#lib/components/ui/popover/index.js';
    import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
    import Separator from '#lib/components/ui/separator/separator.svelte';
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
    import { writable, type Readable, type Writable } from 'svelte/store';
    import type { Coordinates, GPXGlobalStatistics, GPXStatisticsGroup } from 'gpx';
    import { settings } from '#lib/logic/settings.js';
    import { i18n } from '#lib/i18n.svelte.js';
    import { ElevationProfile } from '#lib/components/elevation-profile/elevation-profile.js';
    import { getLegendCounts, getLegendItems } from '#lib/components/elevation-profile/legend.js';
    import { highwaysData } from '#lib/components/map/highways-overlay/highways-overlay.js';

    const { velocityUnits } = settings;

    let {
        gpxStatistics,
        slicedGPXStatistics,
        hoveredPoint,
        additionalDatasets,
        elevationFill,
        title,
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
        title?: string;
        showControls?: boolean;
        onRequestElevation?: () => Promise<void> | void;
        onRecalculateSurface?: () => Promise<void> | void;
        topOverlay?: Snippet;
    } = $props();

    let canvas: HTMLCanvasElement;
    let overlay: HTMLCanvasElement;
    let containerEl: HTMLDivElement;
    let elevationProfile: ElevationProfile | null = null;
    let controlsOpen = $state(false);
    let requestingElevation = $state(false);
    let recalculatingSurface = $state(false);
    let selectedLegendKey = $state<string | null>(null);
    let hoveredLegendKey = $state<string | null>(null);
    let containerWidth = $state(0);
    const highlightedLegendKey = writable<string | null>(null);

    function isHighwayLegendItem(key: string) {
        return key.startsWith('highway-');
    }

    function isSurfaceOrHighwayLegendItem(key: string) {
        return key.startsWith('surface-') || key.startsWith('highway-');
    }

    function clearLegendHighlight() {
        selectedLegendKey = null;
        hoveredLegendKey = null;
    }

    function toggleLegendKey(key: string) {
        if (!isSurfaceOrHighwayLegendItem(key)) {
            return;
        }
        selectedLegendKey = selectedLegendKey === key ? null : key;
    }

    function handleLegendContainerClick(event: MouseEvent) {
        if (event.target === event.currentTarget) {
            clearLegendHighlight();
        }
    }

    let legendItems = $derived(
        getLegendItems(
            $elevationFill,
            getLegendCounts($gpxStatistics, $highwaysData, $gpxStatistics?.global.extensions),
            $gpxStatistics?.global.distance.total ?? 0,
            i18n._
        )
    );

    $effect(() => {
        highlightedLegendKey.set(hoveredLegendKey ?? selectedLegendKey);
    });

    $effect(() => {
        if (selectedLegendKey && !legendItems.some((item) => item.key === selectedLegendKey)) {
            clearLegendHighlight();
        }
    });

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
            overlay,
            highlightedLegendKey
        );

        if (containerEl) {
            const resizeObserver = new ResizeObserver(() => {
                containerWidth = containerEl.clientWidth;
            });
            resizeObserver.observe(containerEl);
            // Set initial width
            containerWidth = containerEl.clientWidth;

            return () => {
                resizeObserver.disconnect();
            };
        }
    });

    onDestroy(() => {
        if (elevationProfile) {
            elevationProfile.destroy();
        }
    });
</script>

{#snippet controlsButton()}
    <Popover.Root bind:open={controlsOpen}>
        <Popover.Trigger>
            <ButtonWithTooltip
                label={i18n._('chart.settings')}
                variant="default"
                side="right"
                class="h-6 w-6 sm:h-[29px] sm:w-[29px] p-0 flex items-center justify-center touch-manipulation border border-border/80 bg-accent/70 text-accent-foreground shadow-sm hover:bg-accent"
            >
                <ChartNoAxesColumn size="16" strokeWidth={2.5} />
            </ButtonWithTooltip>
        </Popover.Trigger>
        <Popover.Content class="w-fit p-0 flex flex-col" side="right" align="start" sideOffset={8}>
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
                            <Circle class="size-1.5 fill-current text-current" />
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
                            <Circle class="size-1.5 fill-current text-current" />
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
                            <Circle class="size-1.5 fill-current text-current" />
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
                                    class={recalculatingSurface ? 'animate-spin' : undefined}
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
{/snippet}

<div class="h-full grow min-w-0 min-h-0 flex items-stretch" bind:this={containerEl}>
    {#if showControls && containerWidth >= 300}
        <div class="hidden sm:flex flex-col items-start shrink-0 pr-2 pointer-events-auto">
            {@render controlsButton()}
        </div>
    {/if}
    <div class="flex flex-col grow min-w-0 min-h-0 overflow-hidden">
        {#if topOverlay}
            <div class="pointer-events-none shrink-0 flex items-center gap-1 px-1 py-0.5">
                {#if showControls && containerWidth >= 300}
                    <div class="sm:hidden shrink-0 pointer-events-auto">
                        {@render controlsButton()}
                    </div>
                {/if}
                <div class="pointer-events-auto min-w-0">
                    {@render topOverlay()}
                </div>
            </div>
        {/if}
        <div class="relative grow min-w-0 min-h-0">
            {#if !topOverlay && showControls && containerWidth >= 300}
                <div class="sm:hidden absolute top-1 left-1 z-20 pointer-events-auto">
                    {@render controlsButton()}
                </div>
            {/if}
            {#if title}
                <div
                    class="pointer-events-none absolute left-1/2 top-0 z-20 hidden max-w-[calc(100%-1rem)] -translate-x-1/2 sm:block"
                >
                    <div
                        class="truncate rounded-md bg-background/75 px-2 py-0.5 text-center text-xs font-medium text-foreground shadow-sm backdrop-blur-sm"
                        {title}
                    >
                        {title}
                    </div>
                </div>
            {/if}
            <canvas bind:this={overlay} class="w-full h-full absolute z-10 pointer-events-none"
            ></canvas>
            <canvas bind:this={canvas} class="w-full h-full absolute z-0"></canvas>
        </div>
    </div>
    {#if legendItems.length > 0 && containerWidth >= 300}
        <div class="w-px shrink-0 bg-border"></div>
        <div
            class="w-28 sm:w-36 shrink-0 pl-1 sm:pl-2 flex flex-col gap-2 min-h-0 text-[10px] leading-tight text-muted-foreground"
            role="button"
            tabindex="0"
            onclick={handleLegendContainerClick}
            onkeydown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    if (event.currentTarget === event.target) {
                        clearLegendHighlight();
                    }
                }
            }}
        >
            <div class="flex flex-col gap-1 grow min-h-0 overflow-y-auto pr-1 pb-3">
                {#each legendItems as item, index (item.key)}
                    {#if isHighwayLegendItem(item.key) && index > 0 && !isHighwayLegendItem(legendItems[index - 1].key)}
                        <div class="my-0.5 h-px w-full origin-center scale-y-50 bg-border/70"></div>
                    {/if}
                    <button
                        type="button"
                        class="flex items-center gap-1 min-w-0 text-left rounded-sm w-full px-0.5 py-0.5 hover:bg-accent/40 {selectedLegendKey ===
                        item.key
                            ? 'bg-accent/50'
                            : ''}"
                        onmouseenter={() => {
                            if (isSurfaceOrHighwayLegendItem(item.key)) {
                                hoveredLegendKey = item.key;
                            }
                        }}
                        onmouseleave={() => {
                            hoveredLegendKey = null;
                        }}
                        onclick={() => toggleLegendKey(item.key)}
                    >
                        <span
                            class="size-3 shrink-0 rounded-sm border border-black/15 shadow-sm"
                            style={item.style}
                        ></span>
                        <span class="min-w-0 grow break-words">{item.label}</span>
                        {#if item.percentage}
                            <span class="shrink-0 tabular-nums text-[9px] text-foreground/80">
                                {item.percentage}
                            </span>
                        {/if}
                    </button>
                {/each}
            </div>
        </div>
    {/if}
</div>
