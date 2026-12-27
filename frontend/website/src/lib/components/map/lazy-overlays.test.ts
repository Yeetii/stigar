import type { Component } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

import { createOverlayLoader } from './lazy-overlays.js';

const stub = (() => null) as unknown as Component;

function fakeLoaders() {
    return {
        a: vi.fn(async () => ({ A: stub })),
        b: vi.fn(async () => ({ B: stub })),
    };
}

describe('createOverlayLoader', () => {
    it('loads a package once and reuses the resolved components', async () => {
        const loaders = fakeLoaders();
        const loader = createOverlayLoader(loaders);

        const first = await loader.load('a');
        const second = await loader.load('a');

        expect(loaders.a).toHaveBeenCalledTimes(1);
        expect(second).toBe(first);
    });

    it('shares a single in-flight load between concurrent callers', async () => {
        let resolveLoad!: (value: Record<string, Component>) => void;
        const a = vi.fn(
            () =>
                new Promise<Record<string, Component>>((resolve) => {
                    resolveLoad = resolve;
                })
        );
        const loader = createOverlayLoader({ a });

        const first = loader.load('a');
        const second = loader.load('a');

        expect(second).toBe(first);
        resolveLoad({ A: stub });
        await expect(first).resolves.toEqual({ A: stub });
        expect(a).toHaveBeenCalledTimes(1);
    });

    it('loads different packages independently', async () => {
        const loaders = fakeLoaders();
        const loader = createOverlayLoader(loaders);

        const [a, b] = await Promise.all([loader.load('a'), loader.load('b')]);

        expect(a).toEqual({ A: stub });
        expect(b).toEqual({ B: stub });
        expect(loaders.a).toHaveBeenCalledTimes(1);
        expect(loaders.b).toHaveBeenCalledTimes(1);
    });

    it('evicts a failed load so a later activation retries', async () => {
        const a = vi
            .fn<() => Promise<Record<string, Component>>>()
            .mockRejectedValueOnce(new Error('chunk failed'))
            .mockResolvedValueOnce({ A: stub });
        const loader = createOverlayLoader({ a });

        await expect(loader.load('a')).rejects.toThrow('chunk failed');
        await expect(loader.load('a')).resolves.toEqual({ A: stub });
        expect(a).toHaveBeenCalledTimes(2);
    });
});
