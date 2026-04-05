import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGPX, parseGPX } from '../src/io';

const testDirectory = fileURLToPath(new URL('.', import.meta.url));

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
