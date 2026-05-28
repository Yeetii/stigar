import { browser } from '$app/environment';
import { writable } from 'svelte/store';

const ADMIN_KEY_STORAGE_KEY = 'trailscope_admin_key';
const ADMIN_KEY_COOKIE_NAME = 'x-admin-key';

function getAdminKeyCookie() {
    if (!browser) {
        return null;
    }

    const cookiePrefix = `${ADMIN_KEY_COOKIE_NAME}=`;
    const cookieEntry = document.cookie.split('; ').find((row) => row.startsWith(cookiePrefix));
    if (!cookieEntry) {
        return null;
    }

    return decodeURIComponent(cookieEntry.slice(cookiePrefix.length));
}

function setAdminKeyCookie(key: string | null) {
    if (!browser) {
        return;
    }

    if (!key) {
        document.cookie = `${ADMIN_KEY_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
        return;
    }

    document.cookie = `${ADMIN_KEY_COOKIE_NAME}=${encodeURIComponent(key)}; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax`;
}

export function createAdminKeyStore() {
    const { subscribe, set } = writable<string | null>(null);

    // Load from localStorage on creation
    if (browser) {
        const stored = localStorage.getItem(ADMIN_KEY_STORAGE_KEY) ?? getAdminKeyCookie();
        if (stored) {
            set(stored);
        }
    }

    return {
        subscribe,
        set: (key: string | null) => {
            if (browser) {
                if (key) {
                    localStorage.setItem(ADMIN_KEY_STORAGE_KEY, key);
                } else {
                    localStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
                }

                setAdminKeyCookie(key);
            }
            set(key);
        },
        clear: () => {
            if (browser) {
                localStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
                setAdminKeyCookie(null);
            }
            set(null);
        },
    };
}

export const adminKey = createAdminKeyStore();
