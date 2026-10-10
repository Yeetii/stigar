export const missingColor = '#f5f5f5';
export const surfaceColors: { [key: string]: string } = {
    missing: missingColor,

    paved: '#c8cdd2',
    asphalt: '#a8b0b8',
    concrete: '#d8dde0',
    metal: '#e0e4e8',
    stone: '#b8bec5',
    rock: '#a0a8b0',
    wood: '#e8c8a0',

    compacted: '#f5e898',
    fine_gravel: '#f0d880',
    gravel: '#e8c870',
    unpaved: '#f2df90',

    cobblestone: '#a8e8d8',
    pebblestone: '#90d8c8',
    paving_stones: '#78c8b8',
    sett: '#60b8a8',

    sand: '#faf0b0',

    dirt: '#f0b898',
    ground: '#f0b898',
    earth: '#f0b898',
    mud: '#c87858',
    clay: '#eaa888',

    grass: '#b0e8a8',
    grass_paver: '#c0f0b0',
    snow: '#d9f7ff',
};

export const highwayColors: { [key: string]: string } = {
    missing: missingColor,

    motorway: '#f09090',
    motorway_link: '#f8a0a0',
    trunk: '#f0a880',
    trunk_link: '#f8b890',

    primary: '#f0c870',
    primary_link: '#f5d080',
    secondary: '#e8d878',
    secondary_link: '#f0e088',

    tertiary: '#c8e870',
    tertiary_link: '#d0f080',

    unclassified: '#a0b8f0',
    road: '#90a8e8',
    residential: '#8098e0',
    living_street: '#98a8f0',
    service: '#a0a8d0',

    cycleway: '#80d8f0',
    track: '#68c8e0',
    snowmobile: '#22d3ee',

    footway: '#88d898',
    path: '#70c880',
    pedestrian: '#a0e8b0',

    construction: '#f0c060',
    bridleway: '#d0a888',
    rest_area: '#c0a8f0',
    services: '#b098e8',
    corridor: '#a0b0d8',
    elevator: '#9098c0',
    steps: '#9098c0',
    via_ferrata: '#9098c0',
    bus_stop: '#e098f0',
    busway: '#d080e0',
};
export const sacScaleColors: { [key: string]: string } = {
    hiking: '#007700',
    mountain_hiking: '#1843ad',
    demanding_mountain_hiking: '#ffff00',
    alpine_hiking: '#ff9233',
    demanding_alpine_hiking: '#ff0000',
    difficult_alpine_hiking: '#000000',
};

export const mtbScaleColors: { [key: string]: string } = {
    '0-': '#007700',
    '0': '#007700',
    '0+': '#007700',
    '1-': '#1843ad',
    '1': '#1843ad',
    '1+': '#1843ad',
    '2-': '#ffff00',
    '2': '#ffff00',
    '2+': '#ffff00',
    '3': '#ff0000',
    '4': '#00ff00',
    '5': '#000000',
    '6': '#b105eb',
};

function createPattern(
    backgroundColor: string,
    sacScaleColor: string | undefined,
    mtbScaleColor: string | undefined,
    size: number = 16,
    lineWidth: number = 4
) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, size, size);
        ctx.lineWidth = lineWidth;

        const halfSize = size / 2;
        const halfLineWidth = lineWidth / 2;
        if (sacScaleColor) {
            ctx.strokeStyle = sacScaleColor;
            ctx.beginPath();
            ctx.moveTo(halfSize - halfLineWidth, -halfLineWidth);
            ctx.lineTo(size + halfLineWidth, halfSize + halfLineWidth);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-halfLineWidth, halfSize - halfLineWidth);
            ctx.lineTo(halfSize + halfLineWidth, size + halfLineWidth);
            ctx.stroke();
        }
        if (mtbScaleColor) {
            ctx.strokeStyle = mtbScaleColor;
            ctx.beginPath();
            ctx.moveTo(halfSize - halfLineWidth, size + halfLineWidth);
            ctx.lineTo(size + halfLineWidth, halfSize - halfLineWidth);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-halfLineWidth, halfSize + halfLineWidth);
            ctx.lineTo(halfSize + halfLineWidth, -halfLineWidth);
            ctx.stroke();
        }
    }
    return ctx?.createPattern(canvas, 'repeat') || backgroundColor;
}

const patterns: Record<string, string | CanvasPattern> = {};
function getCachedPattern(
    patternId: string,
    backgroundColor: string,
    primaryStripeColor?: string,
    secondaryStripeColor?: string,
    size?: number,
    lineWidth?: number
) {
    if (!patterns[patternId]) {
        patterns[patternId] = createPattern(
            backgroundColor,
            primaryStripeColor,
            secondaryStripeColor,
            size,
            lineWidth
        );
    }
    return patterns[patternId];
}

export function getSurfaceColor(surface: string): string {
    return surfaceColors[surface] ? surfaceColors[surface] : surfaceColors.missing;
}

export function getSurfaceCategoryColor(surface?: string, highway?: string) {
    const surfaceColor = getSurfaceColor(surface ?? 'missing');
    if (!highway || highway === 'missing' || highway === 'unknown') {
        return surfaceColor;
    }

    const highwayColor = highwayColors[highway] ? highwayColors[highway] : highwayColors.missing;
    if (!surface || surface === 'missing' || surface === 'unknown') {
        const patternId = `surface-category-transparent-${highwayColor}`;
        return getCachedPattern(patternId, surfaceColors.missing, highwayColor, undefined, 12, 3);
    }

    const patternId = `surface-category-${surfaceColor}-${highwayColor}`;
    return getCachedPattern(patternId, surfaceColor, highwayColor, undefined, 12, 3);
}

export function getHighwayColor(
    highway: string,
    sacScale: string | undefined,
    mtbScale: string | undefined
) {
    const backgroundColor = highwayColors[highway] ? highwayColors[highway] : highwayColors.missing;
    const sacScaleColor = sacScale ? sacScaleColors[sacScale] : undefined;
    const mtbScaleColor = mtbScale ? mtbScaleColors[mtbScale] : undefined;
    if (sacScale || mtbScale) {
        const patternId = `${backgroundColor}-${[sacScale, mtbScale].filter((x) => x).join('-')}`;
        return getCachedPattern(patternId, backgroundColor, sacScaleColor, mtbScaleColor);
    }
    return backgroundColor;
}

const maxSlope = 20;
export function getSlopeColor(slope: number): string {
    if (slope > maxSlope) {
        slope = maxSlope;
    } else if (slope < -maxSlope) {
        slope = -maxSlope;
    }

    let v = slope / maxSlope;
    v = 1 / (1 + Math.exp(-6 * v));
    v = v - 0.5;

    const hue = ((0.5 - v) * 120).toString(10);
    const lightness = 90 - Math.abs(v) * 70;

    return `hsl(${hue},70%,${lightness}%)`;
}
