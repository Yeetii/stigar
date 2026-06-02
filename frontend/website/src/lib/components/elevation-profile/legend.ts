import { getSlopeColor, highwayColors, surfaceColors } from '$lib/assets/colors';

type LegendFill = 'slope' | 'surface' | 'highway' | 'unexplored' | undefined;
type LegendCounts = Record<string, Record<string, number>> | undefined;
type Translate = (key: string, fallback?: string) => string;
const UNKNOWN_KEY = 'unknown';
const UNKNOWN_LEGEND_COLOR = surfaceColors.missing;

export interface LegendItem {
    key: string;
    label: string;
    style: string;
    percentage?: string;
}

function stripedBackground(baseColor: string, stripeColor: string) {
    return `repeating-linear-gradient(45deg, ${baseColor} 0 4px, ${stripeColor} 4px 7px)`;
}

function formatPercentage(value: number, total: number) {
    return `${((value / total) * 100).toFixed(1)}%`;
}

function buildCategorizedLegendItems(
    counts: Record<string, number> | undefined,
    totalDistance: number,
    knownColors: Record<string, string>,
    labelPrefix: 'surface' | 'highway',
    styleForColor: (color: string) => string,
    translate: Translate
): LegendItem[] {
    const entries = Object.entries(counts ?? {}).filter(([, count]) => count > 0);
    const knownTotal = entries.reduce((sum, [, count]) => sum + count, 0);
    const unknownDistance = Math.max(0, totalDistance - knownTotal);

    if (unknownDistance > 0) {
        entries.push([UNKNOWN_KEY, unknownDistance]);
    }

    if (entries.length === 0) {
        return [];
    }

    const total = entries.reduce((sum, [, count]) => sum + count, 0);
    const knownOrder = Object.keys(knownColors);

    return entries
        .sort(([leftValue, leftCount], [rightValue, rightCount]) => {
            if (leftCount !== rightCount) {
                return rightCount - leftCount;
            }

            const leftOrder = knownOrder.indexOf(leftValue);
            const rightOrder = knownOrder.indexOf(rightValue);

            if (leftOrder === -1 && rightOrder === -1) {
                return leftValue.localeCompare(rightValue);
            }
            if (leftOrder === -1) {
                return 1;
            }
            if (rightOrder === -1) {
                return -1;
            }
            return leftOrder - rightOrder;
        })
        .map(([value, count]) => {
            const color =
                value === UNKNOWN_KEY
                    ? UNKNOWN_LEGEND_COLOR
                    : (knownColors[value] ?? knownColors.missing);
            return {
                key: `${labelPrefix}-${value.replace(/[^a-zA-Z0-9]/g, '-')}`,
                label: translate(`toolbar.routing.${labelPrefix}.${value}`),
                style: styleForColor(color),
                percentage: formatPercentage(count, total),
            };
        });
}

export function getLegendItems(
    fill: LegendFill,
    extensions: LegendCounts,
    totalDistance: number,
    translate: Translate
): LegendItem[] {
    if (fill === 'slope') {
        return [
            {
                key: 'descent',
                label: `${translate('quantities.slope')} -`,
                style: `background-color: ${getSlopeColor(-20)}`,
            },
            {
                key: 'flat',
                label: `${translate('quantities.slope')} 0%`,
                style: `background-color: ${getSlopeColor(0)}`,
            },
            {
                key: 'climb',
                label: `${translate('quantities.slope')} +`,
                style: `background-color: ${getSlopeColor(20)}`,
            },
        ];
    }

    if (fill === 'surface' || fill === 'highway') {
        const surfaceLegendItems = buildCategorizedLegendItems(
            extensions?.surface,
            totalDistance,
            surfaceColors,
            'surface',
            (color) => `background-color: ${color}`,
            translate
        );
        const highwayLegendItems = buildCategorizedLegendItems(
            extensions?.highway,
            totalDistance,
            highwayColors,
            'highway',
            (color) => `background: ${stripedBackground('#ffffff', color)}`,
            translate
        );

        return [...surfaceLegendItems, ...highwayLegendItems];
    }

    if (fill === 'unexplored') {
        return [
            {
                key: 'explored',
                label: 'Explored',
                style: 'background-color: #0d9488',
            },
            {
                key: 'unexplored',
                label: 'Unexplored',
                style: 'background-color: #c2410c',
            },
            {
                key: 'unknown',
                label: translate('toolbar.routing.surface.unknown'),
                style: 'background-color: rgba(128,128,128,0.3)',
            },
        ];
    }

    return [];
}
