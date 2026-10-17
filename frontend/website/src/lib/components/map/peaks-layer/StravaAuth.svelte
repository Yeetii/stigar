<script lang="ts">
    import { onMount } from 'svelte';
    import {
        X,
        CheckCircle,
        LogOut,
        Trash2,
        User,
        ArrowDownToLine,
        BarChart2,
    } from '@lucide/svelte';
    import ButtonWithTooltip from '#lib/components/ButtonWithTooltip.svelte';
    import CustomControl from '#lib/components/map/custom-control/CustomControl.svelte';
    import {
        activeSession,
        refreshActiveSession,
        refreshUserProfile,
        userProfile,
        logout,
        deleteAccount,
    } from '#lib/stores/session-store.js';
    import { config } from '#lib/config.js';
    import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
    import Tooltip from '#lib/components/Tooltip.svelte';
    import StravaRoutesModal from '#lib/components/map/peaks-layer/StravaRoutesModal.svelte';
    import StravaStatusModal from '#lib/components/map/peaks-layer/StravaStatusModal.svelte';
    import * as Dialog from '#lib/components/ui/dialog/index.js';

    let minimized = $state(false);
    let menuOpen = $state(false);
    let routesModalOpen = $state(false);
    let statusModalOpen = $state(false);
    let deleteDialogOpen = $state(false);

    async function handleDeleteAccount() {
        await deleteAccount();
    }

    onMount(() => {
        void Promise.all([refreshActiveSession(), refreshUserProfile()]);
    });
</script>

{#if $activeSession}
    <StravaRoutesModal bind:open={routesModalOpen} />
    <StravaStatusModal bind:open={statusModalOpen} />
    <Dialog.Root bind:open={deleteDialogOpen}>
        <Dialog.Content class="sm:max-w-md" showCloseButton={false}>
            <Dialog.Header>
                <Dialog.Title>Delete account?</Dialog.Title>
                <Dialog.Description>
                    This permanently deletes your account and clears all synced data. This action
                    cannot be undone.
                </Dialog.Description>
            </Dialog.Header>
            <Dialog.Footer>
                <Dialog.Close
                    class="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                    Cancel
                </Dialog.Close>
                <button
                    type="button"
                    class="inline-flex items-center justify-center rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground shadow-xs transition-colors hover:bg-destructive/90"
                    onclick={handleDeleteAccount}
                >
                    Delete account
                </button>
            </Dialog.Footer>
        </Dialog.Content>
    </Dialog.Root>
    <CustomControl class="order-2 w-[29px] h-[29px] shrink-0">
        <DropdownMenu.Root bind:open={menuOpen}>
            <Tooltip label="Strava account" side="left" touchHold={true}>
                {#snippet children({ props: tooltipProps, handleClick })}
                    <DropdownMenu.Trigger
                        {...tooltipProps}
                        class="relative flex h-full w-full items-center justify-center rounded-md bg-inherit p-0 hover:bg-accent"
                        aria-label="Strava account"
                        onclick={(event) => handleClick(event)}
                    >
                        <img
                            src="/strava/strava_logo_icon_170697.svg"
                            alt=""
                            aria-hidden="true"
                            class="h-4 w-4 shrink-0"
                        />
                        <span
                            class="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-background"
                        >
                            <CheckCircle size={11} class="text-green-500" />
                        </span>
                    </DropdownMenu.Trigger>
                {/snippet}
            </Tooltip>
            <DropdownMenu.Content side="left" align="start" class="w-52">
                <DropdownMenu.Label class="flex items-center gap-2 pb-2">
                    <User size={14} class="text-muted-foreground shrink-0" />
                    <span class="truncate text-sm font-medium">
                        {$userProfile?.username ?? $userProfile?.firstName ?? 'Strava user'}
                    </span>
                </DropdownMenu.Label>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                    class="gap-2 cursor-pointer"
                    onclick={() => {
                        menuOpen = false;
                        statusModalOpen = true;
                    }}
                >
                    <BarChart2 size={14} />
                    Sync status
                </DropdownMenu.Item>
                <DropdownMenu.Item
                    class="gap-2 cursor-pointer"
                    onclick={() => {
                        menuOpen = false;
                        routesModalOpen = true;
                    }}
                >
                    <ArrowDownToLine size={14} />
                    Sync routes
                </DropdownMenu.Item>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                    class="gap-2 cursor-pointer"
                    onclick={() => {
                        menuOpen = false;
                        logout();
                    }}
                >
                    <LogOut size={14} />
                    Log out
                </DropdownMenu.Item>
                <DropdownMenu.Item
                    variant="destructive"
                    class="gap-2 cursor-pointer"
                    onclick={() => {
                        menuOpen = false;
                        deleteDialogOpen = true;
                    }}
                >
                    <Trash2 size={14} />
                    Delete account
                </DropdownMenu.Item>
            </DropdownMenu.Content>
        </DropdownMenu.Root>
    </CustomControl>
{:else if minimized}
    <CustomControl class="order-2 w-[29px] h-[29px] shrink-0">
        <ButtonWithTooltip
            variant="ghost"
            class="w-full h-full p-0"
            side="left"
            label="Show Strava connect"
            onclick={() => (minimized = false)}
        >
            <img
                src="/strava/strava_logo_icon_170697.svg"
                alt=""
                aria-hidden="true"
                class="h-4 w-4"
            />
        </ButtonWithTooltip>
    </CustomControl>
{:else}
    <CustomControl
        class="order-2 w-[calc(100vw-1.25rem)] max-w-[22rem] !mr-2.5 !bg-transparent !shadow-none !rounded-none sm:!mr-10"
    >
        <div
            class="rounded-xl border border-border/70 bg-background/95 p-4 shadow-lg backdrop-blur-sm"
        >
            <div class="flex flex-col gap-3">
                <div class="flex items-start gap-3">
                    <div class="mt-0.5 rounded-full bg-primary/10 p-2 text-primary">
                        <img
                            src="/strava/strava_logo_icon_170697.svg"
                            alt=""
                            aria-hidden="true"
                            class="h-[18px] w-[18px]"
                        />
                    </div>
                    <div class="flex flex-1 items-start justify-between gap-2">
                        <div>
                            <p class="text-sm font-semibold">
                                Connect Strava to personalize your map
                            </p>
                            <p class="text-sm text-muted-foreground">
                                Sign in to load your summited peaks, visited protected areas, and
                                paths. And to enable syncing your routes and settings through the
                                cloud.
                            </p>
                        </div>
                        <button
                            type="button"
                            class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/80 text-foreground shadow-sm transition-colors hover:bg-accent sm:h-9 sm:w-9"
                            aria-label="Minimize connect popup"
                            onclick={() => (minimized = true)}
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>
                <div class="flex flex-col items-start gap-2 pl-11">
                    <p class="text-sm text-muted-foreground">
                        We only read your Strava activities to calculate insights like visited
                        peaks, protected areas, and paths.
                    </p>
                    <a
                        href={config.stravaAuthUrl}
                        class="inline-flex h-12 shrink-0 overflow-hidden rounded-md"
                        aria-label="Connect with Strava"
                    >
                        <img
                            src="/strava/btn_strava_connect_with_orange.svg"
                            alt="Connect with Strava"
                            class="h-12 w-auto"
                        />
                    </a>
                </div>
            </div>
        </div>
    </CustomControl>
{/if}
