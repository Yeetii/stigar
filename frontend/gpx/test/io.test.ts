import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGPX, parseGPX } from '../src/io';
import { GPXFile } from '../src/gpx';

const testDirectory = fileURLToPath(new URL('.', import.meta.url));

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object') {
        Object.freeze(value);
        Object.values(value as Record<string, unknown>).forEach((child) => {
            deepFreeze(child);
        });
    }
    return value;
}

test('parseGPX preserves heart rate extensions during a round trip', () => {
    const fixturePath = join(testDirectory, '..', 'test-data', 'with_hr.gpx');
    const input = readFileSync(fixturePath, 'utf8');

    const file = parseGPX(input);
    const firstTrackPoint = file.trk[0].trkseg[0].trkpt[0];

    assert.equal(file.metadata.name, 'with_hr');
    assert.equal(firstTrackPoint.getHeartRate(), 150);

    const output = buildGPX(file, []);

    assert.match(output, /<gpxtpx:hr>150<\/gpxtpx:hr>/);
    assert.match(output, /<name>with_hr<\/name>/);
});

test('GPXFile rehydrates frozen GPX-like input into mutable class instances', () => {
    const frozenInput = deepFreeze({
        attributes: {},
        metadata: {
            name: 'frozen',
        },
        wpt: [],
        trk: [
            {
                trkseg: [
                    {
                        trkpt: [
                            {
                                attributes: {
                                    lat: 1,
                                    lon: 2,
                                },
                                ele: 3,
                                _data: {
                                    anchor: true,
                                },
                            },
                        ],
                        _data: {},
                    },
                ],
                _data: {},
            },
        ],
        rte: [],
        _data: {},
    });

    const file = new GPXFile(frozenInput as any);

    assert.equal(file.metadata.author?.name, 'gpx.studio');
    assert.equal(typeof file.trk[0].trkseg[0].trkpt[0].clone, 'function');
    assert.equal(file.trk[0]._data.trackIndex, 0);
    assert.equal(file.trk[0].trkseg[0]._data.segmentIndex, 0);
});
