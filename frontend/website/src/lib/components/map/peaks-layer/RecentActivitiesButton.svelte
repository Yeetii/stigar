<script lang="ts">
    import { onMount } from 'svelte';
    import { Activity } from '@lucide/svelte';
    import CustomControl from '#lib/components/map/custom-control/CustomControl.svelte';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import RecentActivitiesModal from '#lib/components/map/peaks-layer/RecentActivitiesModal.svelte';
    import { activeSession } from '#lib/stores/session-store.js';
    import { prefetchRecentActivities, unviewedCount } from './recent-activities-store.js';

    let modalOpen = $state(false);

    // The component is only mounted while signed in: prefetch the list on app
    // load so opening the modal renders it instantly from the cache.
    onMount(() => {
        void prefetchRecentActivities();
    });
</script>

{#if $activeSession}
    <RecentActivitiesModal bind:open={modalOpen} />
    <CustomControl class="order-2 w-[29px] h-[29px] shrink-0">
        <ButtonWithTooltip
            variant="ghost"
            class="relative w-full h-full p-0"
            side="left"
            label="Recent activities"
            onclick={() => (modalOpen = true)}
        >
            <Activity size={16} class="shrink-0" />
            {#if $unviewedCount > 0}
                <span
                    class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground"
                    aria-label="{$unviewedCount} unviewed activities"
                >
                    {$unviewedCount > 99 ? '99+' : $unviewedCount}
                </span>
            {/if}
        </ButtonWithTooltip>
    </CustomControl>
{/if}
