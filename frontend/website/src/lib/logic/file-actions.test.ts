import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
    let selectedItems: Array<{ getFileId: () => string }> = [];
    let routingProfile = 'bike';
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
        fileStateCollection: {
            getFile: vi.fn(),
            forEach: vi.fn(),
        },
        library: {
            createLocation: vi.fn(),
        },
        getElevation: vi.fn(),
        currentTool: {
            set: vi.fn(),
        },
        setRoutingProfile(value: string) {
            routingProfile = value;
        },
        settings: {
            routingProfile: {
                subscribe(run: (value: string) => void) {
                    run(routingProfile);
                    return () => {};
                },
            },
        },
    };
});

vi.mock('#lib/logic/file-state.js', () => ({
    fileStateCollection: mocks.fileStateCollection,
}));

vi.mock('#lib/logic/file-action-manager.js', () => ({
    fileActionManager: mocks.fileActionManager,
}));

vi.mock('#lib/logic/selection.js', () => ({
    selection: mocks.selection,
    copied: { subscribe: () => () => {}, set: vi.fn() },
    cut: { subscribe: () => () => {}, set: vi.fn() },
    applyToOrderedItemsFromFile: vi.fn(),
}));

vi.mock('#lib/components/toolbar/tools.js', () => ({
    currentTool: mocks.currentTool,
    Tool: {
        ROUTING: 'ROUTING',
    },
}));

vi.mock('#lib/components/toolbar/tools/scissors/scissors.js', () => ({
    SplitType: {},
}));

vi.mock('#lib/components/file-list/file-list.js', () => ({
    ListFileItem: class {},
    ListLevel: {},
    ListRootItem: class {},
    ListTrackItem: class {},
    ListTrackSegmentItem: class {},
    ListWaypointItem: class {},
    ListWaypointsItem: class {},
    sortItems: vi.fn(),
}));

vi.mock('#lib/i18n.svelte.js', () => ({
    i18n: {
        _: vi.fn((key: string) => key),
    },
}));

vi.mock('#lib/logic/settings.js', () => ({
    settings: mocks.settings,
}));

vi.mock('#lib/utils.js', () => ({
    getClosestLinePoint: vi.fn(),
    getClosestTrackSegments: vi.fn(),
    getElevation: mocks.getElevation,
}));

vi.mock('#lib/logic/statistics.js', () => ({
    gpxStatistics: {},
}));

vi.mock('#lib/logic/bounds.js', () => ({
    boundsManager: {},
}));

vi.mock('#lib/logic/library.js', () => ({
    library: mocks.library,
}));

import { fileActions, newGPXFile } from '#lib/logic/file-actions.js';

describe('fileActions.addOrUpdateWaypoint', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-09-03T12:00:00Z'));
        mocks.setSelectedItems([]);
        mocks.setRoutingProfile('bike');
        mocks.fileActionManager.applyToFile.mockReset();
        mocks.fileActionManager.applyToFiles.mockReset();
        mocks.fileActionManager.applyGlobal.mockReset();
        mocks.fileStateCollection.getFile.mockReset();
        mocks.fileStateCollection.forEach.mockReset();
        mocks.fileStateCollection.forEach.mockImplementation(() => {});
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

    it('names new files after the current activity and date', () => {
        const file = newGPXFile();

        expect(file.metadata.name).toBe('Bike 2026-09-03');
    });

    it('increments duplicate activity-date names', () => {
        mocks.fileStateCollection.forEach.mockImplementation(
            (callback: (fileId: string, file: { metadata: { name?: string } }) => void) => {
                callback('file-1', { metadata: { name: 'Bike 2026-09-03' } });
                callback('file-2', { metadata: { name: 'Bike 2026-09-03 2' } });
            }
        );

        const file = newGPXFile();

        expect(file.metadata.name).toBe('Bike 2026-09-03 3');
    });

    it('uses the selected routing profile label in new file names', () => {
        mocks.setRoutingProfile('hike');

        const file = newGPXFile();

        expect(file.metadata.name).toBe('Trail run 2026-09-03');
    });
});
