<script lang="ts">
    import { onDestroy, onMount } from 'svelte';
    import {
        Globe,
        Mountain,
        Trophy,
        MapPin,
        Route,
        LayoutGrid,
        Cloud,
        Waypoints,
    } from '@lucide/svelte';
    import { OVERLAY_CODE_TO_KEY } from '#lib/components/map/overlay-quick-switch-config.js';
    import {
        OVERLAY_QUICK_SWITCH_KEYS,
        OVERLAY_PACKAGE_LABELS,
        getBoundOverlayEntries,
        toggleOverlayPackage,
        type OverlayPackageId,
        type OverlayQuickSwitchKey,
    } from '#lib/components/map/overlay-controller.js';
    import { settings } from '#lib/logic/settings.js';
    import { bumpRaceDateFromIfStale } from '#lib/components/map/races/races-filters.js';
    import { isTypingTarget } from '#lib/components/map/keyboard.js';
    import { adminKey } from '#lib/stores/admin-key-store.js';
    import type { Component } from 'svelte';

    const { overlayQuickSwitches, activeOverlayPackages } = settings;

    const PACKAGE_ICONS: Record<OverlayPackageId, Component> = {
        visited: Globe,
        'peaks-parks': Mountain,
        races: Trophy,
        poi: MapPin,
        trails: Route,
        statshunters: LayoutGrid,
        weather: Cloud,
        meshcore: Waypoints,
    };

    function overlayKeyFromKeyboard(event: KeyboardEvent): OverlayQuickSwitchKey | null {
        const fromCode = OVERLAY_CODE_TO_KEY[event.code];
        if (fromCode && OVERLAY_QUICK_SWITCH_KEYS.includes(fromCode)) return fromCode;
        const k = event.key.toLowerCase();
        if (OVERLAY_QUICK_SWITCH_KEYS.includes(k as OverlayQuickSwitchKey))
            return k as OverlayQuickSwitchKey;
        return null;
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
        const key = overlayKeyFromKeyboard(event);
        if (!key) return;

        const packageId = $overlayQuickSwitches[key];
        if (!packageId) return;
        if (packageId === 'meshcore' && !$adminKey) return;

        toggleOverlayPackage(packageId);
        event.preventDefault();
    }

    onMount(() => {
        bumpRaceDateFromIfStale();
        window.addEventListener('keydown', onKeyDown);
    });

    onDestroy(() => {
        window.removeEventListener('keydown', onKeyDown);
    });

    const entries = $derived(
        getBoundOverlayEntries($overlayQuickSwitches).filter(
            (entry) => entry.packageId !== 'meshcore' || !!$adminKey
        )
    );
</script>

{#if entries.length > 0}
    <div class="pointer-events-auto flex flex-row gap-1 shrink-0">
        {#each entries as entry (entry.key)}
            {@const isActive = ($activeOverlayPackages ?? []).includes(entry.packageId)}
            {@const Icon = PACKAGE_ICONS[entry.packageId]}
            <button
                type="button"
                class="pointer-events-auto touch-manipulation relative size-10 shrink-0 overflow-hidden rounded-md bg-background/95 shadow-sm ring-1 backdrop-blur transition-transform hover:scale-[1.05] {isActive
                    ? 'ring-primary ring-2'
                    : 'ring-border/80'}"
                title={`${entry.key.toUpperCase()}: ${OVERLAY_PACKAGE_LABELS[entry.packageId]}`}
                aria-label={`Toggle ${OVERLAY_PACKAGE_LABELS[entry.packageId]} overlay (key ${entry.key.toUpperCase()})`}
                onclick={() => toggleOverlayPackage(entry.packageId)}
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
