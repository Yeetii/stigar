export function hasTruthySnowmobileValue(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value !== '' &&
        value !== 'no' &&
        value !== 'false' &&
        value !== '0'
    );
}

export function hasTruthySnowmobileTag(
    properties: GeoJSON.GeoJsonProperties | null | undefined
): boolean {
    return hasTruthySnowmobileValue(properties?.snowmobile);
}
