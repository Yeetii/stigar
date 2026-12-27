export type OpenApiOperationRecord = Record<string, unknown>;
export type OpenApiPaths = Record<string, Record<string, OpenApiOperationRecord>>;

export type OpenApiDocumentLike = {
    openapi?: string;
    swagger?: string;
    paths?: OpenApiPaths;
};

/**
 * The self-hosted API serves its canonical spec from /api/openapi/source.json and
 * its generated one from /openapi/v1.json. The older candidates stay as a
 * fallback for backends that still expose them.
 */
export function openApiSpecUrls(apiUrl: string): string[] {
    const base = apiUrl.replace(/\/+$/, '');
    const root = base.replace(/\/api$/, '');

    return [
        `${base}/openapi/source.json`,
        `${root}/openapi/v1.json`,
        `${base}/openapi/v3.json`,
        `${base}/openapi/v2.json`,
        `${base}/swagger.json`,
    ];
}

export function isOpenApiDocument(value: unknown): value is OpenApiDocumentLike {
    if (!value || typeof value !== 'object') {
        return false;
    }

    const document = value as OpenApiDocumentLike;
    return Boolean((document.openapi || document.swagger) && document.paths);
}

/**
 * The generated v1 document prefixes every path with /api while the frontend
 * base url already ends in /api. Strip it so calls do not target /api/api/*.
 */
export function normalizeOpenApiPaths<T extends { paths?: OpenApiPaths }>(document: T): T {
    if (!document.paths) {
        return document;
    }

    const normalized: OpenApiPaths = {};
    for (const [path, methods] of Object.entries(document.paths)) {
        const key = path === '/api' ? '/' : path.startsWith('/api/') ? path.slice(4) : path;
        normalized[key] = { ...(normalized[key] ?? {}), ...methods };
    }

    return { ...document, paths: normalized };
}

export function isAdminApiPath(path: string): boolean {
    return path === '/manage' || path.startsWith('/manage/');
}
