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

export const getDefaultCurrency = (): CurrencyCode => {
    if (!browser) return 'USD';
    const region = String(navigator.language ?? 'en-US')
        .split('-')[1]
        ?.toUpperCase();
    return regionToCurrency[region] ?? 'USD';
};
