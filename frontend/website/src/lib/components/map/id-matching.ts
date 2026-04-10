function normalizeComparableId(value: unknown) {
    if (value === null || value === undefined) {
        return '';
    }

    return String(value).trim().toLowerCase();
}

function getIdSuffix(value: unknown) {
    const normalized = normalizeComparableId(value);
    const separatorIndex = normalized.indexOf(':');
    return separatorIndex === -1 ? normalized : normalized.slice(separatorIndex + 1);
}

function getIdVariants(value: unknown) {
    const normalized = normalizeComparableId(value);
    if (!normalized) {
        return new Set<string>();
    }

    const variants = new Set<string>([normalized, getIdSuffix(normalized)]);
    const hyphenParts = normalized.split('-').filter(Boolean);
    if (hyphenParts.length > 1) {
        variants.add(hyphenParts[hyphenParts.length - 1]);
    }

    return variants;
}

export function idsMatch(left: unknown, right: unknown) {
    const leftVariants = getIdVariants(left);
    const rightVariants = getIdVariants(right);

    if (leftVariants.size === 0 || rightVariants.size === 0) {
        return false;
    }

    return [...leftVariants].some((variant) => rightVariants.has(variant));
}
