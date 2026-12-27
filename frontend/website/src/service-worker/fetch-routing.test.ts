import { describe, expect, it } from 'vitest';
import { isByteRangeRequest } from './fetch-routing';

describe('isByteRangeRequest', () => {
    it('detects a PMTiles byte-range request for a /tiles/ URL', () => {
        const request = new Request('https://m920s.tail59cad8.ts.net/tiles/trails.pmtiles', {
            headers: { Range: 'bytes=0-16383' },
        });
        expect(isByteRangeRequest(request)).toBe(true);
    });

    it('detects range requests regardless of header casing', () => {
        const request = new Request('https://example.com/archive.pmtiles', {
            headers: { range: 'bytes=234-22311' },
        });
        expect(isByteRangeRequest(request)).toBe(true);
    });

    it('lets ordinary tile and asset requests through to cache routing', () => {
        expect(isByteRangeRequest(new Request('https://tile.openstreetmap.org/4/8/5.png'))).toBe(
            false
        );
        expect(isByteRangeRequest(new Request('http://localhost:5173/assets/app.css'))).toBe(false);
    });
});
