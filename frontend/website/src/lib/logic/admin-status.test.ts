import { describe, expect, it } from 'vitest';
import { normalizeAdminStatus } from './admin-status';

describe('normalizeAdminStatus', () => {
    it('keeps all values from a complete backend payload', () => {
        const payload = {
            serviceBusQueues: [
                {
                    queueName: 'activities',
                    activeMessageCount: 3,
                    scheduledMessageCount: 4,
                    deadLetterMessageCount: 5,
                },
            ],
            cosmosContainers: [{ containerName: 'activities', documentCount: 12 }],
            provisionedThroughput: 400,
            liveRuPerSecond: 42.5,
            newActivitiesLast24Hours: 100,
            processedNewActivitiesLast24Hours: 80,
            totalRaceOrganizers: 7,
            totalRaces: 21,
        };

        expect(normalizeAdminStatus(payload)).toEqual(payload);
    });

    it('returns safe defaults when the backend omits the array fields', () => {
        expect(normalizeAdminStatus({})).toEqual({
            serviceBusQueues: [],
            cosmosContainers: [],
            provisionedThroughput: null,
            liveRuPerSecond: null,
            newActivitiesLast24Hours: 0,
            processedNewActivitiesLast24Hours: 0,
            totalRaceOrganizers: 0,
            totalRaces: 0,
        });
    });

    it.each([null, undefined, 'unexpected', 42, []])(
        'returns safe defaults for a non-object payload (%p)',
        (payload) => {
            expect(normalizeAdminStatus(payload).serviceBusQueues).toEqual([]);
            expect(normalizeAdminStatus(payload).cosmosContainers).toEqual([]);
        }
    );

    it('drops malformed entries and coerces wrong scalar types', () => {
        const result = normalizeAdminStatus({
            serviceBusQueues: [
                null,
                'broken',
                { queueName: 5, activeMessageCount: '3', scheduledMessageCount: null },
            ],
            cosmosContainers: [undefined, { containerName: 'ok', documentCount: '7' }],
            liveRuPerSecond: 'not a number',
            provisionedThroughput: Number.POSITIVE_INFINITY,
            newActivitiesLast24Hours: 0,
            totalRaces: -2,
        });

        expect(result.serviceBusQueues).toEqual([
            {
                queueName: '',
                activeMessageCount: 0,
                scheduledMessageCount: 0,
                deadLetterMessageCount: 0,
            },
        ]);
        expect(result.cosmosContainers).toEqual([{ containerName: 'ok', documentCount: 0 }]);
        expect(result.liveRuPerSecond).toBeNull();
        expect(result.provisionedThroughput).toBeNull();
        expect(result.newActivitiesLast24Hours).toBe(0);
        expect(result.totalRaces).toBe(-2);
    });
});
