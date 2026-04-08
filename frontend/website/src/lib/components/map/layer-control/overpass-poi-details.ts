export type OverpassPoiTags = Record<string, string>;

export type OverpassPoiImage = {
    imageUrl: string;
    pageUrl?: string;
    fileName?: string;
};

export type OverpassPoiLinks = {
    wikidataId?: string;
    wikidataUrl?: string;
    wikipediaUrl?: string;
    commonsUrl?: string;
};

export type OverpassPoiWikidataDetails = OverpassPoiLinks & {
    label?: string;
    description?: string;
    imageUrl?: string;
    imagePageUrl?: string;
    imageFileName?: string;
    attributes?: OverpassPoiWikidataAttribute[];
};

type WikidataValueMap = Record<string, { value: string }>;
type WikidataQuantityValue = {
    amount?: string;
    unit?: string;
};
type WikidataDataValue = {
    value?: string | WikidataQuantityValue;
};
type WikidataClaim = {
    mainsnak?: { datavalue?: WikidataDataValue };
};
type WikidataEntity = {
    labels?: WikidataValueMap;
    descriptions?: WikidataValueMap;
    claims?: Record<string, WikidataClaim[]>;
    sitelinks?: Record<string, { title: string }>;
};

export type OverpassPoiWikidataAttribute = {
    propertyId: string;
    label: string;
    value: string;
};

const WIKIDATA_ENTITY_BASE = 'https://www.wikidata.org/wiki/Special:EntityData/';
const WIKIDATA_PAGE_BASE = 'https://www.wikidata.org/wiki/';
const COMMONS_PAGE_BASE = 'https://commons.wikimedia.org/wiki/';
const COMMONS_FILE_BASE = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
const COMMONS_UPLOAD_HOST = 'upload.wikimedia.org';
const COMMONS_HOST = 'commons.wikimedia.org';
const IMAGE_FILE_PATTERN = /\.(avif|gif|jpe?g|png|svg|webp)$/i;
const WIKIDATA_ENTITY_UNIT_PREFIX = 'http://www.wikidata.org/entity/';

const WIKIDATA_ATTRIBUTE_DEFINITIONS = [
    {
        propertyId: 'P2044',
        label: 'Elevation above sea level',
        format: formatQuantityClaim,
    },
] as const;

const wikidataDetailsCache = new Map<string, Promise<OverpassPoiWikidataDetails | null>>();

function normalizeTagValue(value: string | undefined) {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}

function encodeWikiTitle(title: string) {
    return encodeURIComponent(title.replace(/ /g, '_'));
}

function isHttpUrl(value: string) {
    return /^https?:\/\//i.test(value);
}

function isCommonsUrl(value: string) {
    try {
        const url = new URL(value);
        return url.hostname === COMMONS_HOST || url.hostname === COMMONS_UPLOAD_HOST;
    } catch {
        return false;
    }
}

function normalizeWikimediaFileName(value: string | undefined) {
    const normalized = normalizeTagValue(value);
    if (!normalized) return undefined;

    if (/^(File|Image):/i.test(normalized)) {
        return normalized.replace(/^(File|Image):/i, '').trim();
    }

    if (/^Category:/i.test(normalized)) {
        return undefined;
    }

    if (IMAGE_FILE_PATTERN.test(normalized)) {
        return normalized;
    }

    return undefined;
}

function buildCommonsFileUrls(fileName: string): OverpassPoiImage {
    return {
        fileName,
        imageUrl: `${COMMONS_FILE_BASE}${encodeURIComponent(fileName)}`,
        pageUrl: `${COMMONS_PAGE_BASE}File:${encodeWikiTitle(fileName)}`,
    };
}

function pickLocalizedValue(values: WikidataValueMap | undefined, language: string) {
    if (!values) return undefined;

    const normalizedLanguage = language.toLowerCase();
    const baseLanguage = normalizedLanguage.split('-')[0];

    return (
        values[normalizedLanguage]?.value ??
        values[baseLanguage]?.value ??
        values.en?.value ??
        Object.values(values)[0]?.value
    );
}

function getFirstClaimString(entity: WikidataEntity | undefined, property: string) {
    const value = entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
    return typeof value === 'string' ? value : undefined;
}

function getFirstClaimValue(entity: WikidataEntity | undefined, property: string) {
    return entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
}

function formatNumber(value: number, language: string, maximumFractionDigits = 2) {
    return new Intl.NumberFormat(language || 'en', {
        maximumFractionDigits,
    }).format(value);
}

function getUnitLabel(unit: string | undefined) {
    if (!unit || unit === '1') {
        return '';
    }

    const normalized = unit.startsWith(WIKIDATA_ENTITY_UNIT_PREFIX)
        ? unit.slice(WIKIDATA_ENTITY_UNIT_PREFIX.length)
        : unit;

    switch (normalized) {
        case 'Q11573':
            return 'm';
        case 'Q174728':
            return 'cm';
        case 'Q3710':
            return 'ft';
        case 'Q828224':
            return 'km';
        default:
            return '';
    }
}

function formatQuantityClaim(value: unknown, language: string) {
    if (!value || typeof value !== 'object') {
        return undefined;
    }

    const quantity = value as WikidataQuantityValue;
    if (!quantity.amount) {
        return undefined;
    }

    const numericValue = Number(quantity.amount);
    if (!Number.isFinite(numericValue)) {
        return undefined;
    }

    const formattedNumber = formatNumber(
        numericValue,
        language,
        Number.isInteger(numericValue) ? 0 : 2
    );
    const unitLabel = getUnitLabel(quantity.unit);

    return unitLabel ? `${formattedNumber} ${unitLabel}` : formattedNumber;
}

function getWikidataAttributes(entity: WikidataEntity | undefined, language: string) {
    if (!entity?.claims) {
        return undefined;
    }

    const attributes = WIKIDATA_ATTRIBUTE_DEFINITIONS.flatMap((definition) => {
        const rawValue = getFirstClaimValue(entity, definition.propertyId);
        const formattedValue = definition.format(rawValue, language);
        if (!formattedValue) {
            return [];
        }

        return [
            {
                propertyId: definition.propertyId,
                label: definition.label,
                value: formattedValue,
            } satisfies OverpassPoiWikidataAttribute,
        ];
    });

    return attributes.length > 0 ? attributes : undefined;
}

function buildWikipediaUrlFromTitle(language: string, title: string) {
    const normalizedLanguage = language.toLowerCase().split('-')[0] || 'en';
    return `https://${normalizedLanguage}.wikipedia.org/wiki/${encodeWikiTitle(title)}`;
}

export function getWikidataId(tags: OverpassPoiTags) {
    const wikidataId = normalizeTagValue(tags.wikidata);
    return wikidataId && /^Q\d+$/i.test(wikidataId) ? wikidataId.toUpperCase() : undefined;
}

export function getOverpassPoiImage(tags: OverpassPoiTags): OverpassPoiImage | undefined {
    for (const key of ['image', 'image:0']) {
        const imageValue = normalizeTagValue(tags[key]);
        if (!imageValue) continue;

        if (isHttpUrl(imageValue)) {
            return {
                imageUrl: imageValue,
                pageUrl: isCommonsUrl(imageValue) ? imageValue : undefined,
            };
        }

        const commonsFileName = normalizeWikimediaFileName(imageValue);
        if (commonsFileName) {
            return buildCommonsFileUrls(commonsFileName);
        }
    }

    const commonsFileName = normalizeWikimediaFileName(tags.wikimedia_commons);
    if (commonsFileName) {
        return buildCommonsFileUrls(commonsFileName);
    }

    return undefined;
}

export function getOverpassPoiLinks(tags: OverpassPoiTags, language: string): OverpassPoiLinks {
    const wikidataId = getWikidataId(tags);
    const wikipediaTag = normalizeTagValue(tags.wikipedia);
    const commonsTag = normalizeTagValue(tags.wikimedia_commons);
    const normalizedLanguage = language.toLowerCase().split('-')[0] || 'en';

    let wikipediaUrl: string | undefined;
    if (wikipediaTag) {
        const separatorIndex = wikipediaTag.indexOf(':');
        if (separatorIndex > 0) {
            const wikipediaLanguage = wikipediaTag.slice(0, separatorIndex);
            const title = wikipediaTag.slice(separatorIndex + 1);
            if (title) {
                wikipediaUrl = buildWikipediaUrlFromTitle(wikipediaLanguage, title);
            }
        } else {
            wikipediaUrl = buildWikipediaUrlFromTitle(normalizedLanguage, wikipediaTag);
        }
    }

    let commonsUrl: string | undefined;
    if (commonsTag) {
        if (isHttpUrl(commonsTag)) {
            commonsUrl = commonsTag;
        } else if (/^Category:/i.test(commonsTag)) {
            commonsUrl = `${COMMONS_PAGE_BASE}${encodeWikiTitle(commonsTag)}`;
        } else {
            const commonsFileName = normalizeWikimediaFileName(commonsTag);
            if (commonsFileName) {
                commonsUrl = `${COMMONS_PAGE_BASE}File:${encodeWikiTitle(commonsFileName)}`;
            }
        }
    }

    return {
        wikidataId,
        wikidataUrl: wikidataId ? `${WIKIDATA_PAGE_BASE}${wikidataId}` : undefined,
        wikipediaUrl,
        commonsUrl,
    };
}

async function fetchWikidataEntityDetails(wikidataId: string, language: string) {
    const cacheKey = `${wikidataId}:${language.toLowerCase()}`;
    const cached = wikidataDetailsCache.get(cacheKey);
    if (cached) {
        return cached;
    }

    const request = fetch(`${WIKIDATA_ENTITY_BASE}${wikidataId}.json`)
        .then(async (response) => {
            if (!response.ok) {
                throw new Error(`Wikidata ${response.status}`);
            }

            const data = (await response.json()) as { entities?: Record<string, WikidataEntity> };
            const entity = data.entities?.[wikidataId];
            if (!entity) {
                return null;
            }

            const imageFileName = getFirstClaimString(entity, 'P18');
            const image = imageFileName ? buildCommonsFileUrls(imageFileName) : undefined;
            const normalizedLanguage = language.toLowerCase();
            const baseLanguage = normalizedLanguage.split('-')[0] || 'en';
            const sitelinks = entity.sitelinks ?? {};
            const wikipediaSitelink =
                sitelinks[`${normalizedLanguage}wiki`] ??
                sitelinks[`${baseLanguage}wiki`] ??
                sitelinks.enwiki;
            const commonsSitelink = sitelinks.commonswiki;

            return {
                wikidataId,
                wikidataUrl: `${WIKIDATA_PAGE_BASE}${wikidataId}`,
                label: pickLocalizedValue(entity.labels, language),
                description: pickLocalizedValue(entity.descriptions, language),
                imageUrl: image?.imageUrl,
                imagePageUrl: image?.pageUrl,
                imageFileName: image?.fileName,
                attributes: getWikidataAttributes(entity, language),
                wikipediaUrl: wikipediaSitelink
                    ? buildWikipediaUrlFromTitle(
                          wikipediaSitelink === sitelinks.enwiki ? 'en' : baseLanguage,
                          wikipediaSitelink.title
                      )
                    : undefined,
                commonsUrl: commonsSitelink
                    ? `${COMMONS_PAGE_BASE}${encodeWikiTitle(commonsSitelink.title)}`
                    : image?.pageUrl,
            } satisfies OverpassPoiWikidataDetails;
        })
        .catch((error) => {
            wikidataDetailsCache.delete(cacheKey);
            throw error;
        });

    wikidataDetailsCache.set(cacheKey, request);
    return request;
}

export async function fetchWikidataPoiDetails(
    tags: OverpassPoiTags,
    language: string
): Promise<OverpassPoiWikidataDetails | null> {
    const links = getOverpassPoiLinks(tags, language);
    const directImage = getOverpassPoiImage(tags);

    if (!links.wikidataId) {
        if (!directImage && !links.wikipediaUrl && !links.commonsUrl) {
            return null;
        }

        return {
            ...links,
            imageUrl: directImage?.imageUrl,
            imagePageUrl: directImage?.pageUrl,
            imageFileName: directImage?.fileName,
        };
    }

    const wikidataDetails = await fetchWikidataEntityDetails(links.wikidataId, language);

    return {
        ...wikidataDetails,
        ...links,
        imageUrl: directImage?.imageUrl ?? wikidataDetails?.imageUrl,
        imagePageUrl: directImage?.pageUrl ?? wikidataDetails?.imagePageUrl,
        imageFileName: directImage?.fileName ?? wikidataDetails?.imageFileName,
        commonsUrl: links.commonsUrl ?? wikidataDetails?.commonsUrl,
        wikipediaUrl: links.wikipediaUrl ?? wikidataDetails?.wikipediaUrl,
    };
}
