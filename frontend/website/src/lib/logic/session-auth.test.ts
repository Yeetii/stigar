import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    apiFetch,
    getStoredSessionToken,
    SESSION_TOKEN_STORAGE_KEY,
    sessionAuthHeaders,
    setStoredSessionToken,
} from './session-auth';

function createLocalStorageStub(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => void store.clear(),
        get length() {
            return store.size;
        },
        key: (index: number) => [...store.keys()][index] ?? null,
    } as Storage;
}

beforeEach(() => {
    vi.stubGlobal('localStorage', createLocalStorageStub());
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('stored session token', () => {
    it('persists and reads a token', () => {
        expect(getStoredSessionToken()).toBeNull();

        setStoredSessionToken('session-123');

        expect(getStoredSessionToken()).toBe('session-123');
        expect(localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBe('session-123');
    });

    it('clears a stored token', () => {
        setStoredSessionToken('session-123');
        setStoredSessionToken(null);

        expect(getStoredSessionToken()).toBeNull();
        expect(localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBeNull();
    });

    it('ignores blank tokens', () => {
        setStoredSessionToken('   ');

        expect(getStoredSessionToken()).toBeNull();
    });
});

describe('sessionAuthHeaders', () => {
    it('adds a bearer Authorization header when a token is stored', () => {
        setStoredSessionToken('session-123');

        const headers = sessionAuthHeaders({ Accept: 'application/json' });

        expect(headers.get('Authorization')).toBe('Bearer session-123');
        expect(headers.get('Accept')).toBe('application/json');
    });

    it('leaves headers without Authorization when no token is stored', () => {
        const headers = sessionAuthHeaders();

        expect(headers.has('Authorization')).toBe(false);
    });
});

describe('apiFetch', () => {
    it('sends credentials and the bearer token', async () => {
        setStoredSessionToken('session-123');
        const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);

        await apiFetch('https://api.example.com/api/user', {
            method: 'GET',
            headers: { Accept: 'application/json' },
        });

        const [, init] = fetchMock.mock.calls[0];
        expect(init.credentials).toBe('include');
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer session-123');
        expect(new Headers(init.headers).get('Accept')).toBe('application/json');
    });

    it('clears the stored token after a 401 response for the token it sent', async () => {
        setStoredSessionToken('stale-token');
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('', { status: 401 }))
        );

        await apiFetch('https://api.example.com/api/user');

        expect(getStoredSessionToken()).toBeNull();
    });

    it('does not clear a token stored after an unauthenticated request started', async () => {
        const fetchMock = vi.fn(async () => {
            setStoredSessionToken('fresh-token');
            return new Response('', { status: 401 });
        });
        vi.stubGlobal('fetch', fetchMock);

        await apiFetch('https://api.example.com/api/user');

        expect(getStoredSessionToken()).toBe('fresh-token');
    });

    it('merges Headers-instance init headers and preserves method, body and credentials', async () => {
        setStoredSessionToken('session-123');
        const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);

        await apiFetch('https://api.example.com/api/userSync', {
            method: 'POST',
            headers: new Headers({ 'X-Custom': '1' }),
            body: '{"x":1}',
        });

        const [, init] = fetchMock.mock.calls[0];
        const headers = new Headers(init.headers);
        expect(headers.get('Authorization')).toBe('Bearer session-123');
        expect(headers.get('X-Custom')).toBe('1');
        expect(init.method).toBe('POST');
        expect(init.body).toBe('{"x":1}');
        expect(init.credentials).toBe('include');
    });

    it('keeps the stored token on a non-401 error response', async () => {
        setStoredSessionToken('session-123');
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('', { status: 403 }))
        );

        await apiFetch('https://api.example.com/api/user');

        expect(getStoredSessionToken()).toBe('session-123');
    });

    it('omits Authorization when localStorage is unavailable (cookie fallback)', () => {
        vi.stubGlobal('localStorage', undefined);

        expect(sessionAuthHeaders({ Accept: 'application/json' }).has('Authorization')).toBe(false);
    });
});
