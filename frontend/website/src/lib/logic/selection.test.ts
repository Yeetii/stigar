import { beforeEach, describe, expect, it, vi } from 'vitest';

function createStore<T>(initial: T) {
    let value = initial;
    const subscribers = new Set<(value: T) => void>();

    return {
        subscribe(run: (value: T) => void) {
            run(value);
            subscribers.add(run);
            return () => subscribers.delete(run);
        },
        set(next: T) {
            value = next;
            subscribers.forEach((run) => run(value));
        },
        get() {
            return value;
        },
    };
}

const mocks = vi.hoisted(() => {
    const routingProfile = createStore<'bike' | 'foot' | 'hike'>('bike');
    const fileOrder = createStore<string[]>([]);
    const files = new Map<string, { _data?: { routeActivity?: string } }>();

    return {
        routingProfile,
        fileOrder,
        files,
        resetFiles() {
            files.clear();
        },
        setFile(fileId: string, routeActivity?: string) {
            files.set(fileId, routeActivity ? { _data: { routeActivity } } : { _data: {} });
        },
        settings: {
            routingProfile,
            fileOrder,
        },
        fileStateCollection: {
            getFile(fileId: string) {
                return files.get(fileId);
            },
            subscribe() {
                return () => {};
            },
        },
    };
});

vi.mock('#lib/logic/settings.js', () => ({
    settings: mocks.settings,
}));

vi.mock('#lib/logic/file-state.js', () => ({
    fileStateCollection: mocks.fileStateCollection,
    GPXFileStateCollectionObserver: class {},
}));

import { ListFileItem, ListTrackItem } from '#lib/components/file-list/file-list.js';
import { selection } from '#lib/logic/selection.js';

describe('selection routing profile sync', () => {
    beforeEach(() => {
        selection.clear();
        mocks.resetFiles();
        mocks.fileOrder.set([]);
        mocks.routingProfile.set('bike');
    });

    it('switches the routing profile to the selected route activity', () => {
        mocks.setFile('file-1', 'hike');

        selection.selectFile('file-1');

        expect(mocks.routingProfile.get()).toBe('hike');
    });

    it('switches when multiple selected items belong to the same file', () => {
        mocks.setFile('file-1', 'foot');

        selection.set([new ListFileItem('file-1'), new ListTrackItem('file-1', 0)]);

        expect(mocks.routingProfile.get()).toBe('foot');
    });

    it('does not change the routing profile for selections spanning multiple files', () => {
        mocks.setFile('file-1', 'hike');
        mocks.setFile('file-2', 'foot');

        selection.set([new ListFileItem('file-1'), new ListFileItem('file-2')]);

        expect(mocks.routingProfile.get()).toBe('bike');
    });

    it('does not change the routing profile when the file has no saved route activity', () => {
        mocks.setFile('file-1');

        selection.selectFile('file-1');

        expect(mocks.routingProfile.get()).toBe('bike');
    });
});
