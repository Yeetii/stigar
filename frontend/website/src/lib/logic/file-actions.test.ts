import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
    let selectedItems: Array<{ getFileId: () => string }> = [];
    const selectionValue = {
        getSelected: () => selectedItems,
    };

    return {
        setSelectedItems(items: Array<{ getFileId: () => string }>) {
            selectedItems = items;
        },
        selection: {
            subscribe(run: (value: typeof selectionValue) => void) {
                run(selectionValue);
                return () => {};
            },
            selectFileWhenLoaded: vi.fn(),
        },
        fileActionManager: {
            applyToFile: vi.fn(),
            applyToFiles: vi.fn(),
            applyGlobal: vi.fn(),
        },
        library: {
            createLocation: vi.fn(),
        },
        getElevation: vi.fn(),
        currentTool: {
            set: vi.fn(),
        },
    };
});

vi.mock('$lib/logic/file-state', () => ({
    fileStateCollection: {
        getFile: vi.fn(),
        forEach: vi.fn(),
    },
}));

vi.mock('$lib/logic/file-action-manager', () => ({
    fileActionManager: mocks.fileActionManager,
}));

vi.mock('$lib/logic/selection', () => ({
    selection: mocks.selection,
    copied: { subscribe: () => () => {}, set: vi.fn() },
    cut: { subscribe: () => () => {}, set: vi.fn() },
    applyToOrderedItemsFromFile: vi.fn(),
}));

vi.mock('$lib/components/toolbar/tools', () => ({
    currentTool: mocks.currentTool,
    Tool: {
        ROUTING: 'ROUTING',
    },
}));

vi.mock('$lib/components/toolbar/tools/scissors/scissors', () => ({
    SplitType: {},
}));

vi.mock('$lib/components/file-list/file-list', () => ({
    ListFileItem: class {},
    ListLevel: {},
    ListRootItem: class {},
    ListTrackItem: class {},
    ListTrackSegmentItem: class {},
    ListWaypointItem: class {},
    ListWaypointsItem: class {},
    sortItems: vi.fn(),
}));

vi.mock('$lib/i18n.svelte', () => ({
    i18n: {
        _: vi.fn((key: string) => key),
    },
}));

vi.mock('$lib/logic/settings', () => ({
    settings: {},
}));

vi.mock('$lib/utils', () => ({
    getClosestLinePoint: vi.fn(),
    getClosestTrackSegments: vi.fn(),
    getElevation: mocks.getElevation,
}));

vi.mock('$lib/logic/statistics', () => ({
    gpxStatistics: {},
}));

vi.mock('$lib/logic/bounds', () => ({
    boundsManager: {},
}));

vi.mock('$lib/logic/library', () => ({
    library: mocks.library,
}));

import { fileActions } from '$lib/logic/file-actions';

describe('fileActions.addOrUpdateWaypoint', () => {
    beforeEach(() => {
        mocks.setSelectedItems([]);
        mocks.fileActionManager.applyToFile.mockReset();
        mocks.fileActionManager.applyToFiles.mockReset();
        mocks.fileActionManager.applyGlobal.mockReset();
        mocks.library.createLocation.mockReset();
        mocks.getElevation.mockReset();
        mocks.getElevation.mockResolvedValue([123]);
    });

    it('creates a standalone library location when no file is selected', async () => {
        fileActions.addOrUpdateWaypoint({
            attributes: { lat: 1, lon: 2 },
            name: 'Trailhead',
        });

        await Promise.resolve();
        await Promise.resolve();

        expect(mocks.library.createLocation).toHaveBeenCalledWith(
            expect.objectContaining({
                attributes: { lat: 1, lon: 2 },
                name: 'Trailhead',
                ele: 123,
            })
        );
        expect(mocks.fileActionManager.applyToFiles).not.toHaveBeenCalled();
    });
});
