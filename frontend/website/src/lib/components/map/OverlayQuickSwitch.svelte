<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import { Globe, Mountain, Trophy, MapPin, Route, LayoutGrid } from '@lucide/svelte';
    import {
        OVERLAY_QUICK_SWITCH_KEYS,
        OVERLAY_PACKAGE_LABELS,
        getBoundOverlayEntries,
        toggleOverlayPackage,
        initOverlaySync,
        type OverlayPackageId,
        type OverlayQuickSwitchKey,
    } from '$lib/components/map/overlay-quick-switch';
    import { settings } from '$lib/logic/settings';
    import { bumpRaceDateFromIfStale } from '$lib/components/map/races/races-filters';
    import { isTypingTarget } from '$lib/components/map/keyboard';
    import type { Component } from 'svelte';

    const { overlayQuickSwitches, activeOverlayPackages } = settings;

    const PACKAGE_ICONS: Record<OverlayPackageId, Component> = {
        visited: Globe,
        'peaks-parks': Mountain,
        races: Trophy,
        poi: MapPin,
        trails: Route,
        statshunters: LayoutGrid,
    };

    function onKeyDown(event: KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
        const key = event.key.toLowerCase();
        if (!OVERLAY_QUICK_SWITCH_KEYS.includes(key as OverlayQuickSwitchKey)) return;

        const packageId = $overlayQuickSwitches[key as OverlayQuickSwitchKey];
        if (!packageId) return;

        toggleOverlayPackage(packageId, event.shiftKey);
        event.preventDefault();
    }

    let unsubSync: (() => void) | undefined;

    onMount(() => {
        unsubSync = initOverlaySync();
        bumpRaceDateFromIfStale();
        window.addEventListener('keydown', onKeyDown);
    });

    onDestroy(() => {
        unsubSync?.();
        window.removeEventListener('keydown', onKeyDown);
    });

    const entries = $derived(getBoundOverlayEntries($overlayQuickSwitches));
</script>

{#if entries.length > 0}
    <div class="flex flex-row gap-1 shrink-0">
        {#each entries as entry (entry.key)}
            {@const isActive = ($activeOverlayPackages ?? []).includes(entry.packageId)}
            {@const Icon = PACKAGE_ICONS[entry.packageId]}
            <button
                type="button"
                class="relative size-10 shrink-0 overflow-hidden rounded-md bg-background/95 shadow-sm ring-1 backdrop-blur transition-transform hover:scale-[1.05] {isActive
                    ? 'ring-primary ring-2'
                    : 'ring-border/80'}"
                title={`${entry.key.toUpperCase()}: ${OVERLAY_PACKAGE_LABELS[entry.packageId]}`}
                aria-label={`Toggle ${OVERLAY_PACKAGE_LABELS[entry.packageId]} overlay (key ${entry.key.toUpperCase()})`}
                onclick={(e) => toggleOverlayPackage(entry.packageId, e.shiftKey)}
            >
                <div
                    class="absolute inset-0 flex items-center justify-center {isActive
                        ? 'text-primary'
                        : 'text-foreground'}"
                >
                    <Icon size={16} />
                </div>
                <span
                    class="absolute bottom-0 right-0.5 text-[9px] font-bold leading-none {isActive
                        ? 'text-primary'
                        : 'text-foreground/80'}"
                >
                    {entry.key.toUpperCase()}
                </span>
            </button>
        {/each}
    </div>
{/if}
