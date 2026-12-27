import { describe, expect, it } from 'vitest';
import { buildHistorySeries } from './admin-history';
import type { AdminHistoryPoint } from './admin-status';

const points: AdminHistoryPoint[] = [
    {
        recordedAtUtc: '2026-11-20T10:00:00Z',
        metricType: 'table',
        metricName: 'activities',
        value: 10,
    },
    { recordedAtUtc: '2026-11-20T10:00:00Z', metricType: 'table', metricName: 'users', value: 3 },
    {
        recordedAtUtc: '2026-11-20T09:00:00Z',
        metricType: 'table',
        metricName: 'activities',
        value: 8,
    },
    {
        recordedAtUtc: '2026-11-20T09:00:00Z',
        metricType: 'queue',
        metricName: 'scraperace',
        value: 50,
    },
];

describe('buildHistorySeries', () => {
    it('groups by metric type, sorts timestamps and aligns series with nulls', () => {
        const result = buildHistorySeries(points, 'table');

        expect(result.labels).toEqual(['2026-11-20T09:00:00Z', '2026-11-20T10:00:00Z']);
        expect(result.series).toEqual([
            { name: 'activities', values: [8, 10] },
            { name: 'users', values: [null, 3] },
        ]);
    });

    it('returns empty labels and series when nothing matches', () => {
        expect(buildHistorySeries(points, 'missing')).toEqual({ labels: [], series: [] });
        expect(buildHistorySeries([], 'table')).toEqual({ labels: [], series: [] });
    });
});
