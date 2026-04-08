import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/components/map/overpass', () => ({
    fetchOverpassJson: vi.fn(),
}));

import { fetchOverpassJson } from '$lib/components/map/overpass';
import { buildPeakOsmDetailsQuery, fetchPeakOsmDetails, getPeakOsmPath } from './peak-poi-details';

describe('peak-poi-details', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('builds a generic query for numeric osm ids', () => {
        expect(buildPeakOsmDetailsQuery('123')).toBe(
            '[out:json];(nwr(id:123)[natural=peak];);out center tags qt;'
        );
        expect(getPeakOsmPath('123')).toBe('node/123');
    });

    it('builds a typed query for prefixed osm ids', () => {
        expect(buildPeakOsmDetailsQuery('way:456')).toBe(
            '[out:json];(way(456)[natural=peak];);out center tags qt;'
        );
        expect(getPeakOsmPath('way:456')).toBe('way/456');
    });

    it('loads peak tags and resolved osm path from overpass', async () => {
        vi.mocked(fetchOverpassJson).mockResolvedValue({
            elements: [
                {
                    id: 789,
                    type: 'node',
                    tags: {
                        name: 'Test Peak',
                        wikidata: 'Q123',
                    },
                },
            ],
        });

        await expect(fetchPeakOsmDetails('789')).resolves.toEqual({
            osmId: '789',
            osmPath: 'node/789',
            tags: {
                name: 'Test Peak',
                wikidata: 'Q123',
            },
        });
    });
});
