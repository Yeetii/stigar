import { browser } from '$app/environment';
import { writable } from 'svelte/store';

function hasSessionCookie() {
    return document.cookie.split('; ').some((row) => row.startsWith('session='));
}

function createSessionStore() {
    const { subscribe, set } = writable<boolean>(browser ? hasSessionCookie() : false);

    return {
        subscribe,
        set,
        refresh() {
            if (browser) {
                set(hasSessionCookie());
            }
        },
    };
}

export const activeSession = createSessionStore();

export function refreshActiveSession() {
    activeSession.refresh();
}
