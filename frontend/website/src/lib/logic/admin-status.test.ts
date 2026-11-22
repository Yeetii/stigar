import { describe, expect, it } from 'vitest';
import { normalizeAdminStatus } from './admin-status';

describe('normalizeAdminStatus', () => {
    it('keeps all values from a self-hosted backend payload with one row per queue', () => {
        const payload = {
            queues: [
                { queueName: 'activityfetchjobs', enqueuedCount: 3 },
                { queueName: 'scraperace', enqueuedCount: 0 },
            ],
            scheduledCount: 4,
            failedCount: 5,
            postgresTables: [{ tableName: 'activities', rowCount: 12, sizeBytes: 4096 }],
            databaseSizeBytes: 1073741824,
            activeConnections: 6,
            newActivitiesLast24Hours: 100,
            processedNewActivitiesLast24Hours: 80,
            totalRaceOrganizers: 7,
            totalRaces: 21,
            history: [],
        };

        expect(normalizeAdminStatus(payload)).toEqual(payload);
    });

    it('maps the previous Azure field names so an older backend still renders', () => {
        const result = normalizeAdminStatus({
            serviceBusQueues: [
                {
                    queueName: 'activities',
                    activeMessageCount: 3,
                    scheduledMessageCount: 4,
                    deadLetterMessageCount: 5,
                },
                {
                    queueName: 'races',
                    activeMessageCount: 1,
                    scheduledMessageCount: 2,
                    deadLetterMessageCount: 0,
                },
            ],
            cosmosContainers: [{ containerName: 'activities', documentCount: 12 }],
            newActivitiesLast24Hours: 100,
        });

        expect(result.queues).toEqual([
            { queueName: 'activities', enqueuedCount: 3 },
            { queueName: 'races', enqueuedCount: 1 },
        ]);
        expect(result.scheduledCount).toBe(6);
        expect(result.failedCount).toBe(5);
        expect(result.postgresTables).toEqual([
            { tableName: 'activities', rowCount: 12, sizeBytes: -1 },
        ]);
        expect(result.newActivitiesLast24Hours).toBe(100);
    });

    it('returns safe defaults when the backend omits the array fields', () => {
        expect(normalizeAdminStatus({})).toEqual({
            queues: [],
            scheduledCount: 0,
            failedCount: 0,
            postgresTables: [],
            databaseSizeBytes: null,
            activeConnections: null,
            newActivitiesLast24Hours: 0,
            processedNewActivitiesLast24Hours: 0,
            totalRaceOrganizers: 0,
            totalRaces: 0,
            history: [],
        });
    });

    it.each([null, undefined, 'unexpected', 42, []])(
        'returns safe defaults for a non-object payload (%p)',
        (payload) => {
            expect(normalizeAdminStatus(payload).queues).toEqual([]);
            expect(normalizeAdminStatus(payload).postgresTables).toEqual([]);
        }
    );

    it('drops malformed entries and coerces wrong scalar types', () => {
        const result = normalizeAdminStatus({
            queues: [null, 'broken', { queueName: 5, enqueuedCount: '3' }],
            scheduledCount: '4',
            failedCount: Number.POSITIVE_INFINITY,
            postgresTables: [undefined, { tableName: 'ok', rowCount: '7', sizeBytes: 'bad' }],
            databaseSizeBytes: '1024',
            activeConnections: Number.POSITIVE_INFINITY,
            newActivitiesLast24Hours: 0,
            totalRaces: -2,
        });

        expect(result.queues).toEqual([{ queueName: '', enqueuedCount: 0 }]);
        expect(result.scheduledCount).toBe(0);
        expect(result.failedCount).toBe(0);
        expect(result.postgresTables).toEqual([{ tableName: 'ok', rowCount: 0, sizeBytes: -1 }]);
        expect(result.databaseSizeBytes).toBeNull();
        expect(result.activeConnections).toBeNull();
        expect(result.newActivitiesLast24Hours).toBe(0);
        expect(result.totalRaces).toBe(-2);
    });
});
