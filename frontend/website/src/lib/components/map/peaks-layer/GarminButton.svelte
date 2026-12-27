<script lang="ts">
    import CustomControl from '#lib/components/map/custom-control/CustomControl.svelte';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import { isGarminAllowedUser } from '#lib/logic/garmin.js';
    import { userProfile } from '#lib/stores/session-store.js';
    import GarminCoursesModal from '#lib/components/map/peaks-layer/GarminCoursesModal.svelte';

    let modalOpen = $state(false);

    let isAllowedUser = $derived(isGarminAllowedUser($userProfile?.userId));
</script>

{#if isAllowedUser}
    <GarminCoursesModal bind:open={modalOpen} />
    <CustomControl class="order-2 w-[29px] h-[29px] shrink-0">
        <ButtonWithTooltip
            variant="ghost"
            class="w-full h-full p-0"
            side="left"
            label="Garmin courses"
            onclick={() => (modalOpen = true)}
        >
            <img
                src="/garmin/garmin_logo_icon.svg"
                alt=""
                aria-hidden="true"
                class="h-4 w-4 shrink-0"
            />
        </ButtonWithTooltip>
    </CustomControl>
{/if}
