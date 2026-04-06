import { browser } from '$app/environment';
import { writable } from 'svelte/store';
import { config } from '$lib/config';

function hasSessionCookie() {
    return document.cookie.split('; ').some((row) => row.startsWith('session='));
}

async function hasBackendSession(): Promise<boolean> {
    try {
        const response = await fetch(`${config.apiUrl}summitedPeaks`, {
            method: 'GET',
            credentials: 'include',
        });

        return response.ok;
    } catch {
        return false;
    }
}

function createSessionStore() {
    const { subscribe, set } = writable<boolean>(browser ? hasSessionCookie() : false);

    return {
        subscribe,
        set,
        async refresh() {
            if (!browser) {
                return;
            }

            if (hasSessionCookie()) {
                set(true);
                return;
            }

            set(await hasBackendSession());
        },
    };
}

export const activeSession = createSessionStore();

export function refreshActiveSession() {
    return activeSession.refresh();
}
