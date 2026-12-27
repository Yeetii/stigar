export const SESSION_TOKEN_STORAGE_KEY = 'sessionToken';

function getStorage(): Storage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

export function getStoredSessionToken(): string | null {
    const storage = getStorage();
    if (!storage) {
        return null;
    }

    try {
        const token = storage.getItem(SESSION_TOKEN_STORAGE_KEY);
        return token && token.trim().length > 0 ? token : null;
    } catch {
        return null;
    }
}

export function setStoredSessionToken(token: string | null): void {
    const storage = getStorage();
    if (!storage) {
        return;
    }

    try {
        if (token && token.trim().length > 0) {
            storage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
        } else {
            storage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        }
    } catch {
        // Storage may be unavailable (private mode); session falls back to cookies.
    }
}

export function sessionAuthHeaders(headers?: HeadersInit): Headers {
    const merged = new Headers(headers);
    const token = getStoredSessionToken();
    if (token) {
        merged.set('Authorization', `Bearer ${token}`);
    }
    return merged;
}

/**
 * Fetches a session-authenticated API endpoint. Sends the persisted session token as a
 * bearer header (required on mobile browsers that block third-party cookies) while keeping
 * `credentials: 'include'` for older cookie-only sessions.
 */
export async function apiFetch(
    input: RequestInfo | URL,
    init: RequestInit = {}
): Promise<Response> {
    const sentToken = getStoredSessionToken();
    const response = await fetch(input, {
        credentials: 'include',
        ...init,
        headers: sessionAuthHeaders(init.headers),
    });

    // Only discard the credential this request actually used. A request started
    // before login completed can return 401 after a newer token was stored.
    if (response.status === 401 && sentToken && getStoredSessionToken() === sentToken) {
        setStoredSessionToken(null);
    }

    return response;
}
