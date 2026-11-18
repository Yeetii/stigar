export type ServiceBusQueueStatus = {
    queueName: string;
    activeMessageCount: number;
    scheduledMessageCount: number;
    deadLetterMessageCount: number;
};

export type CosmosContainerStatus = {
    containerName: string;
    documentCount: number;
};

export type AdminStatus = {
    serviceBusQueues: ServiceBusQueueStatus[];
    cosmosContainers: CosmosContainerStatus[];
    provisionedThroughput: number | null;
    liveRuPerSecond: number | null;
    newActivitiesLast24Hours: number;
    processedNewActivitiesLast24Hours: number;
    totalRaceOrganizers: number;
    totalRaces: number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function finiteNumberOr<T extends number | null>(value: unknown, fallback: T): number | T {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringOrEmpty(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function normalizeQueues(value: unknown): ServiceBusQueueStatus[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((entry) => {
        const queue = asRecord(entry);
        if (!queue) {
            return [];
        }

        return [
            {
                queueName: stringOrEmpty(queue.queueName),
                activeMessageCount: finiteNumberOr(queue.activeMessageCount, 0),
                scheduledMessageCount: finiteNumberOr(queue.scheduledMessageCount, 0),
                deadLetterMessageCount: finiteNumberOr(queue.deadLetterMessageCount, 0),
            },
        ];
    });
}

function normalizeContainers(value: unknown): CosmosContainerStatus[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((entry) => {
        const container = asRecord(entry);
        if (!container) {
            return [];
        }

        return [
            {
                containerName: stringOrEmpty(container.containerName),
                documentCount: finiteNumberOr(container.documentCount, 0),
            },
        ];
    });
}

/**
 * The manage/status endpoint can return a different shape when the backend changes.
 * Normalizing at the fetch boundary keeps the admin page from crashing on missing
 * or malformed fields instead of relying on a blind `as AdminStatus` cast.
 */
export function normalizeAdminStatus(raw: unknown): AdminStatus {
    const source = asRecord(raw) ?? {};

    return {
        serviceBusQueues: normalizeQueues(source.serviceBusQueues),
        cosmosContainers: normalizeContainers(source.cosmosContainers),
        provisionedThroughput: finiteNumberOr(source.provisionedThroughput, null),
        liveRuPerSecond: finiteNumberOr(source.liveRuPerSecond, null),
        newActivitiesLast24Hours: finiteNumberOr(source.newActivitiesLast24Hours, 0),
        processedNewActivitiesLast24Hours: finiteNumberOr(
            source.processedNewActivitiesLast24Hours,
            0
        ),
        totalRaceOrganizers: finiteNumberOr(source.totalRaceOrganizers, 0),
        totalRaces: finiteNumberOr(source.totalRaces, 0),
    };
}
