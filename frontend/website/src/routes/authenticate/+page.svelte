<script lang="ts">
    import { goto } from '$app/navigation';
    import { resolve } from '$app/paths';
    import { onMount } from 'svelte';
    import { Button } from '#lib/components/ui/button/index.js';
    import { config } from '#lib/config.js';
    import { setStoredSessionToken } from '#lib/logic/session-auth.js';
    import { activeSession, userProfile, type UserProfile } from '#lib/stores/session-store.js';

    type LoginResponse = {
        userId?: string | null;
        username?: string | null;
        firstName?: string | null;
        lastName?: string | null;
        syncStatus?: UserProfile['syncStatus'] | null;
        foundTotals?: UserProfile['foundTotals'] | null;
        sessionToken?: string | null;
    };

    let working = $state(true);
    let error = $state('');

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

            try {
                const data = (await response.json()) as LoginResponse;
                if (typeof data.sessionToken === 'string' && data.sessionToken.length > 0) {
                    setStoredSessionToken(data.sessionToken);
                }
                userProfile.set({
                    userId: data.userId ?? null,
                    username: data.username ?? null,
                    firstName: data.firstName ?? null,
                    lastName: data.lastName ?? null,
                    syncStatus: data.syncStatus ?? null,
                    foundTotals: data.foundTotals ?? null,
                });
            } catch {
                // Profile data unavailable — login still succeeded
            }

            activeSession.set(true);
            goto(resolve(`app`));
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
            <p class="mt-2 text-sm text-muted-foreground">Finishing up authentication...</p>
        {:else}
            <p class="mt-2 text-sm text-destructive">{error}</p>
            <div class="mt-4 flex gap-2">
                <Button href="/app" variant="outline">Back to map</Button>
                <Button href={config.stravaAuthUrl}>Try again</Button>
            </div>
        {/if}
    </div>
</div>
