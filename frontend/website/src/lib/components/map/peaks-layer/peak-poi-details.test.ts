import { describe, expect, it } from 'vitest';

import {
    getPeakElevation,
    getPeakOsmId,
    getPeakOsmPath,
    getPeakTags,
    normalizePeakFeature,
} from './peak-poi-details';

describe('peak-poi-details', () => {
    it('derives osm path from the peak id when none is stored', () => {
        expect(getPeakOsmPath('123')).toBe('node/123');
        expect(getPeakOsmPath('way:456')).toBe('way/456');
    });

    it('keeps all api properties as tags and normalizes elevation aliases', () => {
        const feature: GeoJSON.Feature = {
            id: '357579922',
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [-105.4952863, 36.9736335],
            },
            properties: {
                ele: '2618',
                'gnis:feature_id': '894475',
                name: 'San Pedro Mesa',
                natural: 'peak',
                wikidata: 'Q49071121',
                x: '423',
                y: '797',
            },
        };

        const normalized = normalizePeakFeature(feature);
        const properties = normalized.properties as Record<string, unknown>;

        expect(getPeakOsmId(normalized)).toBe('357579922');
        expect(getPeakOsmPath('357579922', properties)).toBe('node/357579922');
        expect(getPeakElevation(properties)).toBe('2618');
        expect(properties.elevation).toBe('2618');
        expect(getPeakTags(properties)).toEqual({
            ele: '2618',
            elevation: '2618',
            'gnis:feature_id': '894475',
            name: 'San Pedro Mesa',
            natural: 'peak',
            osmId: '357579922',
            osmPath: 'node/357579922',
            wikidata: 'Q49071121',
            x: '423',
            y: '797',
        });
    });
});
