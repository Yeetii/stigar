<script lang="ts">
    import { goto } from '$app/navigation';
    import { base } from '$app/paths';
    import { onMount } from 'svelte';
    import { Button } from '$lib/components/ui/button';
    import { config } from '$lib/config';
    import { activeSession } from '$lib/stores/session-store';

    let working = $state(true);
    let error = $state('');

    const stravaAuthUrl = $derived(
        `https://www.strava.com/oauth/authorize?client_id=${config.stravaClientId}&response_type=code&redirect_uri=${encodeURIComponent(config.callBackUri)}&scope=activity:read`
    );

    onMount(async () => {
        const code = new URLSearchParams(window.location.search).get('code');

        if (!code) {
            working = false;
            error = 'Missing Strava authorization code.';
            return;
        }

        try {
            const response = await fetch(`${config.apiUrl}${code}/login`, {
                method: 'POST',
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error('Failed to authenticate with the legacy backend.');
            }

            activeSession.set(true);
            goto(`${base}/app`);
        } catch {
            activeSession.set(false);
            working = false;
            error = 'Could not connect to Strava. Try the authorization flow again.';
        }
    });
</script>

<div class="min-h-screen flex items-center justify-center px-4">
    <div class="w-full max-w-md rounded-xl border bg-background p-6 shadow-sm">
        <h1 class="text-xl font-semibold">Connecting Strava</h1>
        {#if working}
            <p class="mt-2 text-sm text-muted-foreground">
                Finishing authentication with the existing Peaks Hunters backend.
            </p>
        {:else}
            <p class="mt-2 text-sm text-destructive">{error}</p>
            <div class="mt-4 flex gap-2">
                <Button href="/app" variant="outline">Back to map</Button>
                <Button href={stravaAuthUrl}>Try again</Button>
            </div>
        {/if}
    </div>
</div>
