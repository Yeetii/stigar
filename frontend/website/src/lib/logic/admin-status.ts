export type AdminQueueStatus = {
    queueName: string;
    enqueuedCount: number;
};

export type AdminTableStatus = {
    tableName: string;
    rowCount: number;
    sizeBytes: number;
};

export type AdminHistoryPoint = {
    recordedAtUtc: string;
    metricType: string;
    metricName: string;
    value: number;
};

export type AdminStatus = {
    queues: AdminQueueStatus[];
    scheduledCount: number;
    failedCount: number;
    postgresTables: AdminTableStatus[];
    databaseSizeBytes: number | null;
    activeConnections: number | null;
    newActivitiesLast24Hours: number;
    processedNewActivitiesLast24Hours: number;
    totalRaceOrganizers: number;
    totalRaces: number;
    history: AdminHistoryPoint[];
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

function legacyQueues(value: unknown): Record<string, unknown>[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((entry) => {
        const queue = asRecord(entry);
        return queue ? [queue] : [];
    });
}

function sumLegacyQueueField(queues: Record<string, unknown>[], field: string): number {
    return queues.reduce((sum, queue) => sum + finiteNumberOr(queue[field], 0), 0);
}

/** Each Hangfire queue is reported as its own row with its enqueued job count. */
function normalizeQueues(value: unknown): AdminQueueStatus[] {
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
                enqueuedCount: finiteNumberOr(
                    queue.enqueuedCount,
                    finiteNumberOr(queue.activeMessageCount, 0)
                ),
            },
        ];
    });
}

/** The Cosmos container count became a PostgreSQL table row count after the migration. */
function normalizeTables(value: unknown): AdminTableStatus[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((entry) => {
        const table = asRecord(entry);
        if (!table) {
            return [];
        }

        return [
            {
                tableName: stringOrEmpty(table.tableName ?? table.containerName),
                rowCount: finiteNumberOr(table.rowCount, finiteNumberOr(table.documentCount, 0)),
                // -1 is the backend's "size unavailable" sentinel.
                sizeBytes: finiteNumberOr(table.sizeBytes, -1),
            },
        ];
    });
}

function normalizeHistory(value: unknown): AdminHistoryPoint[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((entry) => {
        const point = asRecord(entry);
        if (!point) {
            return [];
        }

        return [
            {
                recordedAtUtc: stringOrEmpty(point.recordedAtUtc),
                metricType: stringOrEmpty(point.metricType),
                metricName: stringOrEmpty(point.metricName),
                value: finiteNumberOr(point.value, 0),
            },
        ];
    });
}

/**
 * The manage/status endpoint changed shape when the backend moved off Azure.
 * Normalizing at the fetch boundary keeps the admin page from crashing or
 * silently showing empty Azure-only panels.
 */
export function normalizeAdminStatus(raw: unknown): AdminStatus {
    const source = asRecord(raw) ?? {};
    const oldQueues = legacyQueues(source.serviceBusQueues);

    return {
        queues: normalizeQueues(source.queues ?? source.serviceBusQueues),
        scheduledCount: finiteNumberOr(
            source.scheduledCount,
            sumLegacyQueueField(oldQueues, 'scheduledMessageCount')
        ),
        failedCount: finiteNumberOr(
            source.failedCount,
            sumLegacyQueueField(oldQueues, 'deadLetterMessageCount')
        ),
        postgresTables: normalizeTables(source.postgresTables ?? source.cosmosContainers),
        databaseSizeBytes: finiteNumberOr(source.databaseSizeBytes, null),
        activeConnections: finiteNumberOr(source.activeConnections, null),
        newActivitiesLast24Hours: finiteNumberOr(source.newActivitiesLast24Hours, 0),
        processedNewActivitiesLast24Hours: finiteNumberOr(
            source.processedNewActivitiesLast24Hours,
            0
        ),
        totalRaceOrganizers: finiteNumberOr(source.totalRaceOrganizers, 0),
        totalRaces: finiteNumberOr(source.totalRaces, 0),
        history: normalizeHistory(source.history),
    };
}
