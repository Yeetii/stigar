<script lang="ts">
    import { onMount } from 'svelte';
    import { Dialog } from 'bits-ui';
    import { Mountain, ShieldCheck } from '@lucide/svelte';
    import { Button } from '$lib/components/ui/button';
    import { activeSession, refreshActiveSession } from '$lib/stores/session-store';
    import { config } from '$lib/config';

    let open = $state(false);

    const stravaAuthUrl = $derived(
        `https://www.strava.com/oauth/authorize?client_id=${config.stravaClientId}&response_type=code&redirect_uri=${encodeURIComponent(config.callBackUri)}&scope=activity:read`
    );

    onMount(() => {
        refreshActiveSession();
    });
</script>

{#if !$activeSession}
    <div class="pointer-events-none absolute bottom-4 left-4 z-30 max-w-sm">
        <div
            class="pointer-events-auto rounded-xl border border-border/70 bg-background/95 p-4 shadow-lg backdrop-blur-sm"
        >
            <div class="flex items-start gap-3">
                <div class="mt-0.5 rounded-full bg-primary/10 p-2 text-primary">
                    <Mountain size={18} />
                </div>
                <div class="flex flex-col gap-3">
                    <div>
                        <p class="text-sm font-semibold">Connect Strava for personal map stats</p>
                        <p class="text-sm text-muted-foreground">
                            Sign in to load your summited peaks, visited protected areas, and
                            matched paths.
                        </p>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <Button href={stravaAuthUrl}>Connect Strava</Button>
                        <Button variant="outline" onclick={() => (open = true)}>
                            What gets synced?
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <Dialog.Root bind:open>
        <Dialog.Trigger class="hidden" />
        <Dialog.Portal>
            <Dialog.Content
                class="fixed left-[50%] top-[50%] z-50 w-[min(28rem,calc(100vw-2rem))] translate-x-[-50%] translate-y-[-50%] rounded-xl border bg-background p-5 shadow-lg"
            >
                <div class="flex items-start gap-3">
                    <div class="rounded-full bg-primary/10 p-2 text-primary">
                        <ShieldCheck size={18} />
                    </div>
                    <div class="flex flex-col gap-2">
                        <h2 class="text-lg font-semibold">Use your existing Strava session</h2>
                        <p class="text-sm text-muted-foreground">
                            This keeps the old backend in place. After authorization, the app loads
                            the summit, protected-area, and visited-path data that backend already
                            calculated from your Strava activities.
                        </p>
                        <p class="text-sm text-muted-foreground">
                            Nothing in this repo writes to the backend yet. This step only
                            establishes the session used to fetch your personal map data.
                        </p>
                    </div>
                </div>
                <div class="mt-4 flex justify-end gap-2">
                    <Button variant="outline" onclick={() => (open = false)}>Close</Button>
                    <Button href={stravaAuthUrl}>Continue to Strava</Button>
                </div>
            </Dialog.Content>
        </Dialog.Portal>
    </Dialog.Root>
{/if}
