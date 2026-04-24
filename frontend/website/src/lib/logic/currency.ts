import { browser } from '$app/environment';

const currencyRates = {
    USD: 1,
    EUR: 1.17,
    GBP: 1.35,
    CHF: 1.28,
    CAD: 0.73,
    AUD: 0.71,
    JPY: 0.0063,
    CNY: 0.146,
    SEK: 0.109,
    NOK: 0.107,
    DKK: 0.158,
    INR: 0.0107,
    SGD: 0.785,
    HKD: 0.128,
    NZD: 0.589,
    BRL: 0.2,
    MXN: 0.0579,
    ZAR: 0.0609,
    KRW: 0.00067,
    TRY: 0.024,
} as const;

export type CurrencyCode = keyof typeof currencyRates;
export const supportedCurrencies = Object.keys(currencyRates) as CurrencyCode[];

export function buildStartFeeValueExpression(): any[] {
    const fee = ['get', 'startFee'];
    const dashIndex = ['index-of', '-', fee];
    const feeValue = ['case', ['==', dashIndex, -1], fee, ['slice', fee, 0, dashIndex]];
    return ['to-number', feeValue];
}

export function buildStartFeeConversionExpression(targetCurrency: CurrencyCode): any[] {
    const feeValue = buildStartFeeValueExpression();
    const targetRate = currencyRates[targetCurrency];
    const cases: any[] = ['case'];

    for (const [currency, sourceRate] of Object.entries(currencyRates)) {
        const factor = sourceRate / targetRate;
        cases.push(['==', ['get', 'currency'], currency], ['*', feeValue, factor]);
    }

    cases.push(feeValue);
    return cases;
}

const regionToCurrency: Record<string, CurrencyCode> = {
    US: 'USD',
    CA: 'CAD',
    GB: 'GBP',
    FR: 'EUR',
    DE: 'EUR',
    ES: 'EUR',
    IT: 'EUR',
    NL: 'EUR',
    BE: 'EUR',
    CH: 'CHF',
    SE: 'SEK',
    NO: 'NOK',
    DK: 'DKK',
    AU: 'AUD',
    JP: 'JPY',
    CN: 'CNY',
};

export const conversionLastUpdated = '2026-04-22';

export const normalizeCurrency = (value: unknown): string | undefined => {
    const currency = String(value ?? '')
        .trim()
        .toUpperCase();
    return currency.length === 3 ? currency : undefined;
};

export const parseFeeAmount = (value: unknown): number | null => {
    const input = String(value ?? '').trim();
    if (!input) return null;
    const match = input
        .split('-')[0]
        ?.trim()
        .replace(/\s+/g, '')
        .match(/^(\d+(?:[.,]\d+)?)/);
    return match ? Number(match[1].replace(',', '.')) : null;
};

export const convertToUserCurrency = (
    amount: number,
    fromCurrency: string | undefined,
    toCurrency: string
): number | null => {
    const source = (normalizeCurrency(fromCurrency) ?? toCurrency) as CurrencyCode;
    const target = normalizeCurrency(toCurrency) as CurrencyCode | undefined;
    if (!target) return null;
    const sourceRate = currencyRates[source];
    const targetRate = currencyRates[target];
    return sourceRate == null || targetRate == null ? null : amount * (sourceRate / targetRate);
};

/**
 * Round `x` to the nearest point on the grid **5 × 10^k** (one rung per 0.5 order of magnitude).
 * `k = ⌊log₁₀(x/5)⌋`, `step = 5·10^k`, then **n = ⌊x/step⌋**, **r = x − n·step** (remainder), pick **n·step** or **(n+1)·step** by whether **r ≥ step/2**.
 */
function roundToNearest5Times10Pow(x: number): number {
    if (!Number.isFinite(x) || x <= 0) return 10;
    const k = Math.floor(Math.log10(x / 5));
    const step = 5 * 10 ** k;
    const n = Math.floor(x / step);
    const r = x - n * step; // remainder in [0, step) — same idea as `x % step` for positive x
    return r >= step / 2 ? (n + 1) * step : n * step;
}

/**
 * `type="number"` step for the race max entry-fee filter: convert **10 EUR**, then round to the
 * nearest **5 × 10^k** (`k = ⌊log₁₀(x/5)⌋`) using **⌊x/step⌋** and the remainder **x mod step**.
 */
export function entryFeeMaxFilterStep(targetCurrency: CurrencyCode): number {
    const raw = convertToUserCurrency(10, 'EUR', targetCurrency);
    if (raw == null || !Number.isFinite(raw) || raw <= 0) return 10;
    return Math.max(5, roundToNearest5Times10Pow(raw));
}

export const getDefaultCurrency = (): CurrencyCode => {
    if (!browser) return 'USD';
    const region = String(navigator.language ?? 'en-US')
        .split('-')[1]
        ?.toUpperCase();
    return regionToCurrency[region] ?? 'USD';
};
