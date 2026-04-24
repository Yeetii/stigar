<script lang="ts">
    import { onMount } from 'svelte';
    import { X } from '@lucide/svelte';
    import ButtonWithTooltip from '$lib/components/ButtonWithTooltip.svelte';
    import CustomControl from '$lib/components/map/custom-control/CustomControl.svelte';
    import { activeSession, refreshActiveSession } from '$lib/stores/session-store';
    import { config } from '$lib/config';

    let minimized = $state(false);

    const stravaAuthUrl = $derived(
        `https://www.strava.com/oauth/authorize?client_id=${config.stravaClientId}&response_type=code&redirect_uri=${encodeURIComponent(config.callBackUri)}&scope=activity:read`
    );

    onMount(() => {
        refreshActiveSession();
    });
</script>

{#if !$activeSession}
    {#if minimized}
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
                                    Sign in to load your summited peaks, visited protected areas,
                                    and paths. And to enable syncing your routes and settings
                                    through the cloud.
                                </p>
                            </div>
                            <button
                                type="button"
                                class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/80 text-foreground shadow-sm transition-colors hover:bg-accent sm:h-9 sm:w-9"
                                aria-label="Minimize connect popup"
                                onclick={() => (minimized = true)}
                            >
                                <X class="h-5 w-5 sm:h-4 sm:w-4" />
                            </button>
                        </div>
                    </div>
                    <div class="flex flex-col items-start gap-2 pl-11">
                        <p class="text-sm text-muted-foreground">
                            We only read your Strava activities to calculate insights like visited
                            peaks, protected areas, and paths.
                        </p>
                        <a
                            href={stravaAuthUrl}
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
{/if}
