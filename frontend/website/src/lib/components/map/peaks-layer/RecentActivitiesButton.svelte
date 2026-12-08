<script lang="ts">
    import { Activity } from '@lucide/svelte';
    import CustomControl from '#lib/components/map/custom-control/CustomControl.svelte';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import RecentActivitiesModal from '#lib/components/map/peaks-layer/RecentActivitiesModal.svelte';
    import { activeSession } from '#lib/stores/session-store.js';

    let modalOpen = $state(false);
</script>

{#if $activeSession}
    <RecentActivitiesModal bind:open={modalOpen} />
    <CustomControl class="order-2 w-[29px] h-[29px] shrink-0">
        <ButtonWithTooltip
            variant="ghost"
            class="w-full h-full p-0"
            side="left"
            label="Recent activities"
            onclick={() => (modalOpen = true)}
        >
            <Activity size={16} class="shrink-0" />
        </ButtonWithTooltip>
    </CustomControl>
{/if}
