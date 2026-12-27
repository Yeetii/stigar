import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import {
    fetchWikidataPoiDetails,
    getOverpassPoiImage,
    getOverpassPoiLinks,
    getWikidataId,
} from './overpass-poi-details';

describe('overpass-poi-details', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        vi.restoreAllMocks();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('extracts a valid wikidata id', () => {
        expect(getWikidataId({ wikidata: ' q42 ' })).toBe('Q42');
        expect(getWikidataId({ wikidata: 'not-valid' })).toBeUndefined();
    });

    it('resolves commons file tags to image and page urls', () => {
        expect(getOverpassPoiImage({ wikimedia_commons: 'File:Trail hut.jpg' })).toEqual({
            fileName: 'Trail hut.jpg',
            imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Trail%20hut.jpg',
            pageUrl: 'https://commons.wikimedia.org/wiki/File:Trail_hut.jpg',
        });
    });

    it('builds wikipedia and wikidata links from osm tags', () => {
        expect(
            getOverpassPoiLinks(
                {
                    wikidata: 'Q42',
                    wikipedia: 'en:Douglas Adams',
                    wikimedia_commons: 'Category:Douglas Adams',
                },
                'de'
            )
        ).toEqual({
            wikidataId: 'Q42',
            wikidataUrl: 'https://www.wikidata.org/wiki/Q42',
            wikipediaUrl: 'https://en.wikipedia.org/wiki/Douglas_Adams',
            commonsUrl: 'https://commons.wikimedia.org/wiki/Category%3ADouglas_Adams',
        });
    });

    it('loads wikidata labels, descriptions and commons images', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                entities: {
                    Q42: {
                        labels: {
                            en: { value: 'Douglas Adams' },
                            de: { value: 'Douglas Adams DE' },
                        },
                        descriptions: {
                            en: { value: 'English writer and humorist' },
                        },
                        claims: {
                            P2044: [
                                {
                                    mainsnak: {
                                        datavalue: {
                                            value: {
                                                amount: '+42',
                                                unit: 'http://www.wikidata.org/entity/Q11573',
                                            },
                                        },
                                    },
                                },
                            ],
                            P18: [
                                {
                                    mainsnak: {
                                        datavalue: {
                                            value: 'Portrait of Douglas Adams.jpg',
                                        },
                                    },
                                },
                            ],
                        },
                        sitelinks: {
                            enwiki: { title: 'Douglas Adams' },
                            commonswiki: { title: 'Category:Douglas Adams' },
                        },
                    },
                },
            }),
        }) as typeof fetch;

        await expect(fetchWikidataPoiDetails({ wikidata: 'Q42' }, 'de-DE')).resolves.toEqual({
            wikidataId: 'Q42',
            wikidataUrl: 'https://www.wikidata.org/wiki/Q42',
            label: 'Douglas Adams DE',
            description: 'English writer and humorist',
            imageUrl:
                'https://commons.wikimedia.org/wiki/Special:FilePath/Portrait%20of%20Douglas%20Adams.jpg',
            imagePageUrl: 'https://commons.wikimedia.org/wiki/File:Portrait_of_Douglas_Adams.jpg',
            imageFileName: 'Portrait of Douglas Adams.jpg',
            attributes: [
                {
                    propertyId: 'P2044',
                    label: 'Elevation above sea level',
                    value: '42 m',
                },
            ],
            wikipediaUrl: 'https://en.wikipedia.org/wiki/Douglas_Adams',
            commonsUrl: 'https://commons.wikimedia.org/wiki/Category%3ADouglas_Adams',
        });
    });

    it('formats decimal quantity claims with units', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                entities: {
                    Q100: {
                        claims: {
                            P2044: [
                                {
                                    mainsnak: {
                                        datavalue: {
                                            value: {
                                                amount: '+12.5',
                                                unit: 'http://www.wikidata.org/entity/Q11573',
                                            },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                },
            }),
        }) as typeof fetch;

        await expect(fetchWikidataPoiDetails({ wikidata: 'Q100' }, 'en')).resolves.toMatchObject({
            attributes: [
                {
                    propertyId: 'P2044',
                    label: 'Elevation above sea level',
                    value: '12.5 m',
                },
            ],
        });
    });

    it('prefers direct osm image tags over wikidata p18 images', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                entities: {
                    Q1: {
                        claims: {
                            P18: [
                                {
                                    mainsnak: {
                                        datavalue: {
                                            value: 'Fallback image.jpg',
                                        },
                                    },
                                },
                            ],
                        },
                    },
                },
            }),
        }) as typeof fetch;

        await expect(
            fetchWikidataPoiDetails(
                {
                    wikidata: 'Q1',
                    image: 'https://example.com/direct.jpg',
                },
                'en'
            )
        ).resolves.toMatchObject({
            imageUrl: 'https://example.com/direct.jpg',
        });
    });
});
