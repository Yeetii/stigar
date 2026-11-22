import type { AdminHistoryPoint } from './admin-status';

export type HistorySeries = {
    name: string;
    values: Array<number | null>;
};

/** Turns the flat history payload into labels and one aligned series per metric name. */
export function buildHistorySeries(
    points: AdminHistoryPoint[],
    metricType: string
): { labels: string[]; series: HistorySeries[] } {
    const filtered = points.filter((point) => point.metricType === metricType);
    const labels = [...new Set(filtered.map((point) => point.recordedAtUtc))].sort();
    const names = [...new Set(filtered.map((point) => point.metricName))].sort();
    const values = new Map<string, number>();
    for (const point of filtered) {
        values.set(`${point.metricName}\u0000${point.recordedAtUtc}`, point.value);
    }

    return {
        labels,
        series: names.map((name) => ({
            name,
            values: labels.map((label) => values.get(`${name}\u0000${label}`) ?? null),
        })),
    };
}
