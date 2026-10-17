<script lang="ts">
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { adminKey } from '#lib/stores/admin-key-store.js';
    import { config } from '#lib/config.js';
    import {
        AlertCircle,
        Activity,
        Clock3,
        Eye,
        EyeOff,
        LogOut,
        RefreshCw,
        Server,
        UsersRound,
    } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { toast } from 'svelte-sonner';
    import type { UserStravaSyncStatus } from '#lib/stores/session-store.js';

    let showAdminKeyDialog = $state(false);
    let keyInputValue = $state('');
    let showKeyPassword = $state(false);
    let refreshingStatus = $state(false);
    let refetchingUserActivities = $state(false);
    let refreshingUserStravaToken = $state(false);
    let raceOrganizerSearch = $state('');
    let raceOrganizerSourceFilter = $state('');
    let raceOrganizerHasDiscovery = $state<'all' | 'yes' | 'no'>('all');
    let raceOrganizerHasScraper = $state<'all' | 'yes' | 'no'>('all');
    let selectedRaceOrganizerKey = $state<string | null>(null);
    let assembledRaceSearch = $state('');
    let assembledRaceTypeFilter = $state('');
    let raceActionUrl = $state('');
    let raceActionName = $state('');
    let raceActionScrape = $state(true);
    let mistralUrl = $state('');
    let mistralName = $state('');
    let discoveryAgent = $state('mittlopp');
    let discoveryPageStart = $state('1');
    let discoveryPageEnd = $state('2');
    let manualGpxUrl = $state('');
    let manualGpxName = $state('');
    let manualGpxDistance = $state('');
    let manualGpxContent = $state('');

    type ServiceBusQueueStatus = {
        queueName: string;
        activeMessageCount: number;
        scheduledMessageCount: number;
        deadLetterMessageCount: number;
    };

    type CosmosContainerStatus = {
        containerName: string;
        documentCount: number;
    };

    type AdminStatus = {
        serviceBusQueues: ServiceBusQueueStatus[];
        cosmosContainers: CosmosContainerStatus[];
        provisionedThroughput: number | null;
        liveRuPerSecond: number | null;
        newActivitiesLast24Hours: number;
        processedNewActivitiesLast24Hours: number;
        totalRaceOrganizers: number;
        totalRaces: number;
    };

    type AdminUserStatus = {
        userId: string;
        username: string | null;
        firstName: string | null;
        lastName: string | null;
        activityCount: number;
        lastLoggedInAtUtc: string | null;
    };

    type AdminActivityProcessingSummary = {
        totalActivities: number;
        withProcessingStatus: number;
        processedSummitedPeaks: number;
        processedVisitedPaths: number;
        processedVisitedAreas: number;
        withErrors: number;
        lastUpdatedAtUtc: string | null;
    };

    type AdminRecentUserActivityStatus = {
        activityId: string;
        activityName: string;
        startDateLocal: string;
        processingStatus: {
            summitedPeaks: boolean;
            visitedPaths: boolean;
            visitedAreas: boolean;
            summitedPeaksDoneAtUtc: string | null;
            visitedPathsDoneAtUtc: string | null;
            visitedAreasDoneAtUtc: string | null;
            lastUpdatedAtUtc: string | null;
            lastProcessingError: string | null;
        };
    };

    type AdminStravaAuthStatus = {
        hasRefreshToken: boolean;
        hasAccessToken: boolean;
        accessTokenExpiresAtUtc: string | null;
        accessTokenExpired: boolean;
        rawScope: string | null;
        scopes: string[];
        hasRead: boolean;
        hasReadAll: boolean;
        hasActivityRead: boolean;
        hasActivityReadAll: boolean;
        hasActivityWrite: boolean;
    };

    type AdminUserStats = {
        userId: string;
        username: string | null;
        firstName: string | null;
        lastName: string | null;
        activityCount: number;
        lastLoggedInAtUtc: string | null;
        stravaAuthStatus: AdminStravaAuthStatus;
        syncStatus: UserStravaSyncStatus;
        activityProcessingSummary: AdminActivityProcessingSummary;
        recentActivities: AdminRecentUserActivityStatus[];
    };

    type AdminRaceOrganizerListItem = {
        organizerKey: string;
        url: string;
        discoverySources: string[];
        scraperSources: string[];
        lastScrapedUtc: string | null;
        lastAssembledUtc: string | null;
        discoveryEntryCount: number;
        scraperRouteCount: number;
    };

    type AdminRaceDiscoveryEntry = {
        source: string;
        name: string | null;
        date: string | null;
        distance: string | null;
        raceType: string | null;
        websiteUrl: string | null;
        imageUrl: string | null;
        startFee: string | null;
        currency: string | null;
        sourceUrls: string[];
    };

    type AdminRaceScraperEntry = {
        scraper: string;
        websiteUrl: string | null;
        imageUrl: string | null;
        startFee: string | null;
        currency: string | null;
        routeCount: number;
    };

    type AdminRaceOrganizerDetail = {
        organizerKey: string;
        url: string;
        lastScrapedUtc: string | null;
        lastAssembledUtc: string | null;
        discovery: Record<string, AdminRaceDiscoveryEntry[]>;
        scrapers: Record<string, AdminRaceScraperEntry>;
    };

    type AdminAssembledRaceListItem = {
        featureId: string;
        storedId: string;
        organizerKey: string;
        name: string | null;
        date: string | null;
        distance: string | null;
        raceType: string | null;
        website: string | null;
        image: string | null;
        startFee: string | null;
        currency: string | null;
        sources: string[];
    };

    type PostRaceDiscoveryResponse = {
        agent: string;
        pageStart: number;
        pageEnd: number;
        messagesEnqueued: number;
    };

    type OpenApiDocument = {
        openapi?: string;
        swagger?: string;
        info?: {
            title?: string;
            version?: string;
            description?: string;
        };
        servers?: Array<{ url: string }>;
        paths?: Record<string, Record<string, OpenApiOperation>>;
        components?: {
            schemas?: Record<string, unknown>;
        };
    };

    type OpenApiParameter = {
        name: string;
        in: 'path' | 'query' | 'header' | 'cookie';
        description?: string;
        required?: boolean;
        schema?: Record<string, unknown>;
    };

    type OpenApiOperation = {
        summary?: string;
        description?: string;
        operationId?: string;
        tags?: string[];
        parameters?: OpenApiParameter[];
        requestBody?: {
            required?: boolean;
            content?: Record<string, { schema?: Record<string, unknown> }>;
        };
        responses?: Record<string, { description?: string; content?: Record<string, unknown> }>;
    };

    type OpenApiOperationItem = {
        key: string;
        path: string;
        method: string;
        operation: OpenApiOperation;
        tags: string[];
    };

    type ApiCallResult = {
        method: string;
        url: string;
        ok: boolean;
        status: number;
        statusText: string;
        durationMs: number;
        contentType: string | null;
        responseHeaders: Array<[string, string]>;
        body: string;
    };

    const numberFormatter = new Intl.NumberFormat();

    const adminStatus = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminStatus | null;
    }>({ status: 'idle', data: null });

    const usersStatus = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminUserStatus[] | null;
    }>({ status: 'idle', data: null });

    const initialUsersVisibleCount = 3;
    let showAllUsers = $state(false);
    let selectedUserId = $state<string | null>(null);

    const selectedUserStats = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminUserStats | null;
    }>({ status: 'idle', data: null });

    const openApiState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: OpenApiDocument | null;
        sourceUrl?: string;
    }>({ status: 'idle', data: null, sourceUrl: undefined });

    let apiBrowserSearch = $state('');
    let selectedApiTag = $state<'All' | string>('All');
    let selectedOperationKey = $state<string | null>(null);
    let selectedOperation = $derived(getSelectedOperation());

    let apiCallParamValues = $state<Record<string, string>>({});
    let apiCallHeaderValues = $state<Record<string, string>>({});
    let apiCallBody = $state('');
    let selectedRequestContentType = $state('application/json');
    let lastInitializedOperationKey = $state<string | null>(null);

    const apiCallState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: ApiCallResult | null;
    }>({ status: 'idle', data: null });

    const raceOrganizersState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminRaceOrganizerListItem[] | null;
    }>({ status: 'idle', data: null });

    const selectedRaceOrganizerState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminRaceOrganizerDetail | null;
    }>({ status: 'idle', data: null });

    const assembledRacesState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminAssembledRaceListItem[] | null;
    }>({ status: 'idle', data: null });

    const raceActionState = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
    }>({ status: 'idle' });

    onMount(() => {
        // Show dialog if no admin key is set
        if (!$adminKey) {
            showAdminKeyDialog = true;
        } else {
            void refreshAdminData();
            void loadOpenApiSpec();
        }
    });

    function handleSetAdminKey() {
        if (!keyInputValue.trim()) {
            toast.error('Admin key cannot be empty');
            return;
        }

        adminKey.set(keyInputValue);
        keyInputValue = '';
        showAdminKeyDialog = false;
        toast.success('Admin key saved');
        void refreshAdminData();
        void loadOpenApiSpec();
    }

    function handleLogout() {
        adminKey.clear();
        keyInputValue = '';
        showAdminKeyDialog = true;
        toast.success('Admin key cleared');
    }

    function adminHeaders() {
        return {
            'x-admin-key': $adminKey ?? '',
        };
    }

    function formatNumber(value: number) {
        return numberFormatter.format(value);
    }

    function formatDateTime(value: string | null | undefined) {
        if (!value) {
            return '—';
        }

        try {
            return new Date(value).toLocaleString();
        } catch {
            return value;
        }
    }

    function formatUserDisplayName(user: AdminUserStatus | AdminUserStats) {
        return (
            user.username ??
            ([user.firstName, user.lastName].filter(Boolean).join(' ') || user.userId)
        );
    }

    function formatSelectedUserDisplayName() {
        return selectedUserStats.data
            ? formatUserDisplayName(selectedUserStats.data)
            : 'User details';
    }

    function totalQueueMessages(queue: ServiceBusQueueStatus) {
        return (
            queue.activeMessageCount + queue.scheduledMessageCount + queue.deadLetterMessageCount
        );
    }

    function formatQueueSummary(queue: ServiceBusQueueStatus) {
        return [
            `${formatNumber(queue.activeMessageCount)} active`,
            `${formatNumber(queue.scheduledMessageCount)} scheduled`,
            `${formatNumber(queue.deadLetterMessageCount)} dead letters`,
        ];
    }

    function sortedServiceBusQueues() {
        return [...(adminStatus.data?.serviceBusQueues ?? [])].sort((a, b) => {
            const byMessages = totalQueueMessages(b) - totalQueueMessages(a);
            if (byMessages !== 0) {
                return byMessages;
            }

            return a.queueName.localeCompare(b.queueName);
        });
    }

    function formatApiMethod(method: string) {
        return method.toUpperCase();
    }

    function formatApiPath(path: string) {
        return `${config.apiUrl.replace(/\/$/, '')}${path}`;
    }

    function candidateOpenApiUrls() {
        const base = config.apiUrl;
        return [`${base}openapi/v3.json`, `${base}openapi/v2.json`, `${base}swagger.json`];
    }

    function isOpenApiDocument(value: unknown): value is OpenApiDocument {
        if (!value || typeof value !== 'object') {
            return false;
        }

        const maybeSpec = value as OpenApiDocument;
        return Boolean((maybeSpec.openapi || maybeSpec.swagger) && maybeSpec.paths);
    }

    function getOpenApiOperations() {
        if (!openApiState.data?.paths) {
            return [] as OpenApiOperationItem[];
        }

        const operations: OpenApiOperationItem[] = [];

        for (const [path, methods] of Object.entries(openApiState.data.paths)) {
            for (const [method, operation] of Object.entries(methods)) {
                if (!operation || typeof operation !== 'object') {
                    continue;
                }

                const normalizedMethod = method.toLowerCase();
                if (
                    !['get', 'post', 'put', 'patch', 'delete', 'options', 'head'].includes(
                        normalizedMethod
                    )
                ) {
                    continue;
                }

                const tags =
                    operation.tags && operation.tags.length > 0 ? operation.tags : ['Untagged'];
                operations.push({
                    key: `${normalizedMethod}:${path}`,
                    path,
                    method: normalizedMethod,
                    operation,
                    tags,
                });
            }
        }

        return operations.sort((a, b) => {
            const byTag = a.tags[0].localeCompare(b.tags[0]);
            if (byTag !== 0) {
                return byTag;
            }

            const byPath = a.path.localeCompare(b.path);
            if (byPath !== 0) {
                return byPath;
            }

            return a.method.localeCompare(b.method);
        });
    }

    function getApiTags() {
        const tags = new Set<string>();

        for (const operation of getOpenApiOperations()) {
            for (const tag of operation.tags) {
                tags.add(tag);
            }
        }

        return ['All', ...Array.from(tags).sort()] as const;
    }

    function getFilteredApiOperations() {
        const query = apiBrowserSearch.trim().toLowerCase();
        return getOpenApiOperations().filter((item) => {
            const tagMatch = selectedApiTag === 'All' || item.tags.includes(selectedApiTag);
            if (!tagMatch) {
                return false;
            }

            if (!query) {
                return true;
            }

            return [
                item.path,
                item.method,
                item.operation.summary,
                item.operation.description,
                item.operation.operationId,
                ...item.tags,
            ]
                .filter(Boolean)
                .some((value) => String(value).toLowerCase().includes(query));
        });
    }

    function getSelectedOperation() {
        if (!selectedOperationKey) {
            return null;
        }

        return (
            getOpenApiOperations().find((operation) => operation.key === selectedOperationKey) ??
            null
        );
    }

    function toJson(value: unknown) {
        return JSON.stringify(value, null, 2);
    }

    function resolveSchema(schema?: Record<string, unknown>) {
        if (!schema) {
            return schema;
        }

        const reference = schema.$ref;
        if (typeof reference !== 'string') {
            return schema;
        }

        const match = reference.match(/^#\/components\/schemas\/(.+)$/);
        if (!match) {
            return schema;
        }

        return openApiState.data?.components?.schemas?.[match[1]] ?? schema;
    }

    function getParameterKey(parameter: OpenApiParameter) {
        return `${parameter.in}:${parameter.name}`;
    }

    function getParameterInputId(parameter: OpenApiParameter) {
        return `api-call-${getParameterKey(parameter).replace(/[^a-z0-9_-]/gi, '-')}`;
    }

    function getParametersByLocation(
        operationItem: OpenApiOperationItem,
        location: OpenApiParameter['in']
    ) {
        return (operationItem.operation.parameters ?? []).filter(
            (parameter) => parameter.in === location
        );
    }

    function getRequestContentTypes(operationItem: OpenApiOperationItem) {
        return Object.keys(operationItem.operation.requestBody?.content ?? {});
    }

    function setParameterValue(parameter: OpenApiParameter, value: string) {
        const key = getParameterKey(parameter);

        if (parameter.in === 'header') {
            apiCallHeaderValues[key] = value;
            return;
        }

        apiCallParamValues[key] = value;
    }

    function getParameterValue(parameter: OpenApiParameter) {
        const key = getParameterKey(parameter);
        return parameter.in === 'header'
            ? (apiCallHeaderValues[key] ?? '')
            : (apiCallParamValues[key] ?? '');
    }

    function getDefaultRequestContentType(operationItem: OpenApiOperationItem) {
        return getRequestContentTypes(operationItem)[0] ?? 'application/json';
    }

    function buildApiRequestUrl(operationItem: OpenApiOperationItem) {
        let resolvedPath = operationItem.path;

        for (const parameter of getParametersByLocation(operationItem, 'path')) {
            const value = getParameterValue(parameter).trim();
            if (parameter.required && !value) {
                throw new Error(`Missing required path parameter: ${parameter.name}`);
            }

            resolvedPath = resolvedPath.replaceAll(
                `{${parameter.name}}`,
                encodeURIComponent(value)
            );
        }

        const url = new URL(formatApiPath(resolvedPath));

        for (const parameter of getParametersByLocation(operationItem, 'query')) {
            const value = getParameterValue(parameter).trim();
            if (parameter.required && !value) {
                throw new Error(`Missing required query parameter: ${parameter.name}`);
            }

            if (value) {
                url.searchParams.set(parameter.name, value);
            }
        }

        return url.toString();
    }

    function getRequestPreviewUrl() {
        if (!selectedOperation) {
            return '';
        }

        try {
            return buildApiRequestUrl(selectedOperation);
        } catch {
            return formatApiPath(selectedOperation.path);
        }
    }

    function buildApiRequestHeaders(operationItem: OpenApiOperationItem) {
        const headers: Record<string, string> = {};

        for (const parameter of getParametersByLocation(operationItem, 'header')) {
            let value = getParameterValue(parameter).trim();

            if (!value && parameter.name.toLowerCase() === 'x-admin-key' && $adminKey) {
                value = $adminKey;
            }

            if (parameter.required && !value) {
                throw new Error(`Missing required header: ${parameter.name}`);
            }

            if (value) {
                headers[parameter.name] = value;
            }
        }

        const hasRequestBody = getRequestContentTypes(operationItem).length > 0;
        const requestMethod = operationItem.method.toUpperCase();
        if (
            hasRequestBody &&
            !['GET', 'HEAD'].includes(requestMethod) &&
            apiCallBody.trim() &&
            selectedRequestContentType
        ) {
            headers['Content-Type'] = selectedRequestContentType;
        }

        return headers;
    }

    function formatResponseBody(rawBody: string, contentType: string | null) {
        if (!rawBody) {
            return '';
        }

        if (contentType?.includes('application/json')) {
            try {
                return JSON.stringify(JSON.parse(rawBody), null, 2);
            } catch {
                return rawBody;
            }
        }

        return rawBody;
    }

    async function callSelectedOperation() {
        if (!selectedOperation) {
            return;
        }

        apiCallState.status = 'loading';
        apiCallState.message = undefined;
        apiCallState.data = null;

        try {
            const method = selectedOperation.method.toUpperCase();
            const url = buildApiRequestUrl(selectedOperation);
            const headers = buildApiRequestHeaders(selectedOperation);
            const shouldSendBody =
                getRequestContentTypes(selectedOperation).length > 0 &&
                !['GET', 'HEAD'].includes(method) &&
                apiCallBody.trim().length > 0;

            const startedAt = performance.now();
            const response = await fetch(url, {
                method,
                headers,
                credentials: 'include',
                body: shouldSendBody ? apiCallBody : undefined,
            });
            const durationMs = Math.round(performance.now() - startedAt);

            const rawBody = await response.text();
            const contentType = response.headers.get('content-type');

            apiCallState.status = 'success';
            apiCallState.data = {
                method,
                url,
                ok: response.ok,
                status: response.status,
                statusText: response.statusText,
                durationMs,
                contentType,
                responseHeaders: Array.from(response.headers.entries()),
                body: formatResponseBody(rawBody, contentType),
            };
        } catch (error) {
            apiCallState.status = 'error';
            apiCallState.message = error instanceof Error ? error.message : 'Unknown error';
        }
    }

    $effect(() => {
        const currentOperation = selectedOperation;
        const operationKey = selectedOperation?.key ?? null;
        if (!operationKey || !currentOperation || operationKey === lastInitializedOperationKey) {
            return;
        }

        const initialParams: Record<string, string> = {};
        const initialHeaders: Record<string, string> = {};

        for (const parameter of currentOperation.operation.parameters ?? []) {
            const key = getParameterKey(parameter);

            if (parameter.in === 'header') {
                initialHeaders[key] =
                    parameter.name.toLowerCase() === 'x-admin-key' && $adminKey ? $adminKey : '';
            } else {
                initialParams[key] = '';
            }
        }

        apiCallParamValues = initialParams;
        apiCallHeaderValues = initialHeaders;
        selectedRequestContentType = getDefaultRequestContentType(currentOperation);
        apiCallBody = selectedRequestContentType.includes('json') ? '{}' : '';

        apiCallState.status = 'idle';
        apiCallState.message = undefined;
        apiCallState.data = null;
        lastInitializedOperationKey = operationKey;
    });

    async function loadOpenApiSpec() {
        openApiState.status = 'loading';
        openApiState.message = undefined;
        openApiState.data = null;
        openApiState.sourceUrl = undefined;

        let lastError = 'Unable to load OpenAPI specification';

        for (const candidateUrl of candidateOpenApiUrls()) {
            try {
                const response = await fetch(candidateUrl, {
                    method: 'GET',
                    headers: {
                        Accept: 'application/json',
                    },
                });

                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }

                const payload = (await response.json()) as unknown;
                if (!isOpenApiDocument(payload)) {
                    throw new Error('Response was not a valid OpenAPI document');
                }

                openApiState.status = 'success';
                openApiState.data = payload;
                openApiState.sourceUrl = candidateUrl;

                const operations = getOpenApiOperations();
                selectedOperationKey = operations.length > 0 ? operations[0].key : null;
                selectedApiTag = 'All';

                return;
            } catch (error) {
                lastError = error instanceof Error ? error.message : 'Unknown error';
            }
        }

        openApiState.status = 'error';
        openApiState.message = `Could not fetch OpenAPI JSON from ${candidateOpenApiUrls().join(', ')}. ${lastError}`;
    }

    function totalActiveQueueMessages() {
        return (
            adminStatus.data?.serviceBusQueues.reduce(
                (sum, queue) => sum + queue.activeMessageCount,
                0
            ) ?? 0
        );
    }

    function totalScheduledQueueMessages() {
        return (
            adminStatus.data?.serviceBusQueues.reduce(
                (sum, queue) => sum + queue.scheduledMessageCount,
                0
            ) ?? 0
        );
    }

    function totalDeadLetterQueueMessages() {
        return (
            adminStatus.data?.serviceBusQueues.reduce(
                (sum, queue) => sum + queue.deadLetterMessageCount,
                0
            ) ?? 0
        );
    }

    function totalCosmosDocuments() {
        return (
            adminStatus.data?.cosmosContainers.reduce(
                (sum, container) => sum + container.documentCount,
                0
            ) ?? 0
        );
    }

    async function getUsersStatus() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        usersStatus.status = 'loading';
        usersStatus.message = undefined;
        usersStatus.data = null;

        try {
            const response = await fetch(`${config.apiUrl}manage/users`, {
                method: 'GET',
                headers: adminHeaders(),
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            usersStatus.status = 'success';
            usersStatus.data = (await response.json()) as AdminUserStatus[];
        } catch (error) {
            usersStatus.status = 'error';
            usersStatus.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${usersStatus.message}`);
        }
    }

    async function getUserStats(userId: string) {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        selectedUserId = userId;
        selectedUserStats.status = 'loading';
        selectedUserStats.message = undefined;
        selectedUserStats.data = null;

        try {
            const response = await fetch(`${config.apiUrl}manage/users/${userId}/stats`, {
                method: 'GET',
                headers: adminHeaders(),
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            selectedUserStats.status = 'success';
            selectedUserStats.data = (await response.json()) as AdminUserStats;
        } catch (error) {
            selectedUserStats.status = 'error';
            selectedUserStats.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${selectedUserStats.message}`);
        }
    }

    async function refetchSelectedUserActivities() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        if (!selectedUserStats.data) {
            toast.error('Select a user first');
            return;
        }

        const userId = selectedUserStats.data.userId;
        refetchingUserActivities = true;

        try {
            const response = await fetch(
                `${config.apiUrl}manage/users/${userId}/activities/refetch`,
                {
                    method: 'POST',
                    headers: adminHeaders(),
                }
            );

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            toast.success('Strava activity refetch queued');
            await getUserStats(userId);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${message}`);
        } finally {
            refetchingUserActivities = false;
        }
    }

    async function refreshSelectedUserStravaToken() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        if (!selectedUserStats.data) {
            toast.error('Select a user first');
            return;
        }

        const userId = selectedUserStats.data.userId;
        refreshingUserStravaToken = true;

        try {
            const response = await fetch(
                `${config.apiUrl}manage/users/${userId}/strava/refreshToken`,
                {
                    method: 'POST',
                    headers: adminHeaders(),
                }
            );

            if (!response.ok) {
                const body = await response.text();
                throw new Error(`HTTP ${response.status}: ${body || response.statusText}`);
            }

            toast.success('Strava token refreshed');
            await getUserStats(userId);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${message}`);
        } finally {
            refreshingUserStravaToken = false;
        }
    }

    async function getAdminStatus() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        adminStatus.status = 'loading';
        adminStatus.message = undefined;
        adminStatus.data = null;

        try {
            const response = await fetch(`${config.apiUrl}manage/status`, {
                method: 'GET',
                headers: adminHeaders(),
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            adminStatus.status = 'success';
            adminStatus.data = (await response.json()) as AdminStatus;
            toast.success('Admin status retrieved');
        } catch (error) {
            adminStatus.status = 'error';
            adminStatus.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${adminStatus.message}`);
        }
    }

    async function refreshAdminData() {
        refreshingStatus = true;
        try {
            await Promise.all([
                getAdminStatus(),
                getUsersStatus(),
                getRaceOrganizers(),
                getAssembledRaces(),
            ]);
            if (selectedUserId) {
                await getUserStats(selectedUserId);
            }
            if (selectedRaceOrganizerKey) {
                await getRaceOrganizerDetail(selectedRaceOrganizerKey);
            }
        } finally {
            refreshingStatus = false;
        }
    }

    async function getRaceOrganizers() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        raceOrganizersState.status = 'loading';
        raceOrganizersState.message = undefined;
        raceOrganizersState.data = null;

        try {
            const url = new URL(`${config.apiUrl}manage/races/organizers`);
            if (raceOrganizerSearch.trim())
                url.searchParams.set('search', raceOrganizerSearch.trim());
            if (raceOrganizerSourceFilter.trim())
                url.searchParams.set('source', raceOrganizerSourceFilter.trim());
            if (raceOrganizerHasDiscovery !== 'all')
                url.searchParams.set('hasDiscovery', String(raceOrganizerHasDiscovery === 'yes'));
            if (raceOrganizerHasScraper !== 'all')
                url.searchParams.set('hasScraper', String(raceOrganizerHasScraper === 'yes'));

            const response = await fetch(url, { method: 'GET', headers: adminHeaders() });
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

            raceOrganizersState.status = 'success';
            raceOrganizersState.data = (await response.json()) as AdminRaceOrganizerListItem[];
        } catch (error) {
            raceOrganizersState.status = 'error';
            raceOrganizersState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${raceOrganizersState.message}`);
        }
    }

    async function getRaceOrganizerDetail(organizerKey: string) {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        selectedRaceOrganizerKey = organizerKey;
        selectedRaceOrganizerState.status = 'loading';
        selectedRaceOrganizerState.message = undefined;
        selectedRaceOrganizerState.data = null;

        try {
            const response = await fetch(
                `${config.apiUrl}manage/races/organizers/${encodeURIComponent(organizerKey)}`,
                { method: 'GET', headers: adminHeaders() }
            );
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

            selectedRaceOrganizerState.status = 'success';
            selectedRaceOrganizerState.data = (await response.json()) as AdminRaceOrganizerDetail;
        } catch (error) {
            selectedRaceOrganizerState.status = 'error';
            selectedRaceOrganizerState.message =
                error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${selectedRaceOrganizerState.message}`);
        }
    }

    async function getAssembledRaces() {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        assembledRacesState.status = 'loading';
        assembledRacesState.message = undefined;
        assembledRacesState.data = null;

        try {
            const url = new URL(`${config.apiUrl}manage/races/assembled`);
            if (selectedRaceOrganizerKey)
                url.searchParams.set('organizerKey', selectedRaceOrganizerKey);
            if (assembledRaceSearch.trim())
                url.searchParams.set('search', assembledRaceSearch.trim());
            if (assembledRaceTypeFilter.trim())
                url.searchParams.set('raceType', assembledRaceTypeFilter.trim());

            const response = await fetch(url, { method: 'GET', headers: adminHeaders() });
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

            assembledRacesState.status = 'success';
            assembledRacesState.data = (await response.json()) as AdminAssembledRaceListItem[];
        } catch (error) {
            assembledRacesState.status = 'error';
            assembledRacesState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${assembledRacesState.message}`);
        }
    }

    async function postRaceEvent() {
        if (!$adminKey) return toast.error('Admin key not set');
        raceActionState.status = 'loading';
        try {
            const response = await fetch(`${config.apiUrl}manage/races/events`, {
                method: 'POST',
                headers: { ...adminHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: raceActionUrl.trim(),
                    name: raceActionName.trim() || null,
                    scrape: raceActionScrape,
                }),
            });
            if (!response.ok) throw new Error(await response.text());
            raceActionState.status = 'success';
            toast.success('Manual race event submitted');
            await Promise.all([getRaceOrganizers(), getAssembledRaces()]);
        } catch (error) {
            raceActionState.status = 'error';
            raceActionState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${raceActionState.message}`);
        }
    }

    async function postManualMistralScrape() {
        if (!$adminKey) return toast.error('Admin key not set');
        raceActionState.status = 'loading';
        try {
            const response = await fetch(`${config.apiUrl}manage/races/scrape/mistral`, {
                method: 'POST',
                headers: { ...adminHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: mistralUrl.trim(), name: mistralName.trim() || null }),
            });
            if (!response.ok) throw new Error(await response.text());
            raceActionState.status = 'success';
            toast.success('Manual Mistral scrape queued');
        } catch (error) {
            raceActionState.status = 'error';
            raceActionState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${raceActionState.message}`);
        }
    }

    async function postRaceDiscovery() {
        if (!$adminKey) return toast.error('Admin key not set');
        raceActionState.status = 'loading';
        try {
            const response = await fetch(`${config.apiUrl}manage/races/discovery`, {
                method: 'POST',
                headers: { ...adminHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    agent: discoveryAgent.trim(),
                    pageStart: Number(discoveryPageStart),
                    pageEnd: Number(discoveryPageEnd),
                }),
            });
            if (!response.ok) throw new Error(await response.text());
            const payload = (await response.json()) as PostRaceDiscoveryResponse;
            raceActionState.status = 'success';
            toast.success(`Queued ${payload.messagesEnqueued} discovery message(s)`);
            await getAdminStatus();
        } catch (error) {
            raceActionState.status = 'error';
            raceActionState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${raceActionState.message}`);
        }
    }

    async function rerunDiscoveryAgent(agent: string, pageStart = 1, pageEnd = 1) {
        discoveryAgent = agent;
        discoveryPageStart = String(pageStart);
        discoveryPageEnd = String(pageEnd);
        await postRaceDiscovery();
    }

    async function postManualGpx() {
        if (!$adminKey) return toast.error('Admin key not set');
        raceActionState.status = 'loading';
        try {
            const response = await fetch(`${config.apiUrl}manage/races/gpx`, {
                method: 'POST',
                headers: { ...adminHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: manualGpxUrl.trim(),
                    name: manualGpxName.trim() || null,
                    gpxFiles: [
                        {
                            content: manualGpxContent,
                            name: manualGpxName.trim() || null,
                            distance: manualGpxDistance.trim() || null,
                        },
                    ],
                }),
            });
            if (!response.ok) throw new Error(await response.text());
            raceActionState.status = 'success';
            toast.success('Manual GPX submitted');
            await getRaceOrganizers();
        } catch (error) {
            raceActionState.status = 'error';
            raceActionState.message = error instanceof Error ? error.message : 'Unknown error';
            toast.error(`Error: ${raceActionState.message}`);
        }
    }

    function activityStageLabel(value: boolean) {
        return value ? 'done' : 'pending';
    }

    function accessLabel(value: boolean) {
        return value ? 'granted' : 'missing';
    }

    function accessClass(value: boolean) {
        return value
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200';
    }

    function hasProcessingStatus(activity: AdminRecentUserActivityStatus) {
        return Boolean(
            activity.processingStatus.summitedPeaks ||
            activity.processingStatus.visitedPaths ||
            activity.processingStatus.visitedAreas ||
            activity.processingStatus.lastProcessingError
        );
    }
</script>

<svelte:head>
    <title>Admin Panel - stigar</title>
</svelte:head>

<div class="container mx-auto px-4 py-8">
    <div class="flex items-center justify-between mb-8">
        <div>
            <h1 class="text-3xl font-bold">Admin Panel</h1>
            <p class="mt-1 text-sm text-muted-foreground">Backend status and job controls.</p>
        </div>
        {#if $adminKey}
            <div class="flex gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    onclick={refreshAdminData}
                    disabled={refreshingStatus}
                >
                    <RefreshCw class="w-4 h-4 mr-2" />
                    Refresh
                </Button>
                <Button variant="outline" size="sm" onclick={handleLogout}>
                    <LogOut class="w-4 h-4 mr-2" />
                    Logout
                </Button>
            </div>
        {/if}
    </div>

    {#if !$adminKey}
        <div
            class="bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4 mb-8 flex items-start gap-3"
        >
            <AlertCircle
                class="w-5 h-5 text-yellow-600 dark:text-yellow-400 flex-shrink-0 mt-0.5"
            />
            <div>
                <h3 class="font-semibold text-yellow-900 dark:text-yellow-200">
                    Admin Key Required
                </h3>
                <p class="text-sm text-yellow-800 dark:text-yellow-300">
                    Please enter your admin key to access admin features.
                </p>
            </div>
        </div>
    {:else}
        <div class="grid gap-8">
            <div class="border rounded-lg p-6">
                <div class="flex items-center justify-between gap-4 mb-4">
                    <div>
                        <h2 class="text-2xl font-semibold">Status</h2>
                        <p class="text-sm text-muted-foreground">
                            Live queue and Cosmos counts from `manage/status`.
                        </p>
                    </div>
                </div>

                {#if adminStatus.status === 'success' && adminStatus.data}
                    <div class="space-y-4">
                        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
                            <div
                                class="rounded-lg border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm dark:border-emerald-900/60 dark:from-emerald-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-300"
                                >
                                    Active messages
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(totalActiveQueueMessages())}
                                </div>
                                <div
                                    class="mt-1 text-sm text-emerald-900/70 dark:text-emerald-100/70"
                                >
                                    Ready to process
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm dark:border-amber-900/60 dark:from-amber-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-amber-700 dark:text-amber-300"
                                >
                                    Scheduled
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(totalScheduledQueueMessages())}
                                </div>
                                <div class="mt-1 text-sm text-amber-900/70 dark:text-amber-100/70">
                                    Deferred jobs
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm dark:border-rose-900/60 dark:from-rose-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-rose-700 dark:text-rose-300"
                                >
                                    Dead letters
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(totalDeadLetterQueueMessages())}
                                </div>
                                <div class="mt-1 text-sm text-rose-900/70 dark:text-rose-100/70">
                                    Needs attention
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm dark:border-violet-900/60 dark:from-violet-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-violet-700 dark:text-violet-300"
                                >
                                    Cosmos docs
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(totalCosmosDocuments())}
                                </div>
                                <div
                                    class="mt-1 text-sm text-violet-900/70 dark:text-violet-100/70"
                                >
                                    Across tracked containers
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm dark:border-sky-900/60 dark:from-sky-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-sky-700 dark:text-sky-300"
                                >
                                    Cosmos live RU/s
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {adminStatus.data.liveRuPerSecond !== null
                                        ? adminStatus.data.liveRuPerSecond.toFixed(1)
                                        : '—'}
                                </div>
                                <div class="mt-1 text-sm text-sky-900/70 dark:text-sky-100/70">
                                    {#if adminStatus.data.provisionedThroughput}
                                        / {adminStatus.data.provisionedThroughput.toLocaleString()} provisioned
                                    {:else if adminStatus.data.liveRuPerSecond !== null}
                                        Serverless or uncapped
                                    {:else}
                                        Not configured
                                    {/if}
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-cyan-200 bg-gradient-to-br from-cyan-50 to-white p-4 shadow-sm dark:border-cyan-900/60 dark:from-cyan-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-cyan-700 dark:text-cyan-300"
                                >
                                    New activities 24h
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(adminStatus.data.newActivitiesLast24Hours)}
                                </div>
                                <div class="mt-1 text-sm text-cyan-900/70 dark:text-cyan-100/70">
                                    By activity start time
                                </div>
                            </div>
                            <div
                                class="rounded-lg border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-4 shadow-sm dark:border-teal-900/60 dark:from-teal-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-teal-700 dark:text-teal-300"
                                >
                                    Processed of those
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(
                                        adminStatus.data.processedNewActivitiesLast24Hours
                                    )}
                                </div>
                                <div class="mt-1 text-sm text-teal-900/70 dark:text-teal-100/70">
                                    All 3 stages complete
                                </div>
                            </div>
                        </div>

                        <details
                            class="rounded-lg border bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900"
                        >
                            <summary class="cursor-pointer select-none text-sm font-semibold">
                                Show queue, container, and RU details
                            </summary>

                            <div class="mt-3 grid gap-3 md:grid-cols-2">
                                <div
                                    class="rounded-lg border border-sky-200 bg-background p-3 dark:border-sky-900/60"
                                >
                                    <h3 class="mb-2 flex items-center gap-2 text-sm font-semibold">
                                        <Server class="h-4 w-4" /> Service Bus queues
                                    </h3>
                                    <div class="space-y-2 text-sm">
                                        {#each sortedServiceBusQueues() as queue}
                                            <div class="rounded-md border bg-background p-2.5">
                                                <div
                                                    class="flex items-center justify-between gap-3"
                                                >
                                                    <div class="font-medium">{queue.queueName}</div>
                                                    <div
                                                        class="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
                                                    >
                                                        {formatNumber(totalQueueMessages(queue))} total
                                                    </div>
                                                </div>
                                                <div class="mt-2 grid gap-1.5 sm:grid-cols-3">
                                                    {#each formatQueueSummary(queue) as summary, index}
                                                        <div
                                                            class={`rounded-md px-2 py-1 text-xs font-medium ${index === 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : index === 1 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'}`}
                                                        >
                                                            {summary}
                                                        </div>
                                                    {/each}
                                                </div>
                                            </div>
                                        {/each}
                                    </div>
                                </div>

                                <div
                                    class="rounded-lg border border-violet-200 bg-background p-3 dark:border-violet-900/60"
                                >
                                    <h3 class="mb-2 flex items-center gap-2 text-sm font-semibold">
                                        <Server class="h-4 w-4" /> Cosmos containers
                                    </h3>
                                    <div class="space-y-2 text-sm">
                                        {#each adminStatus.data.cosmosContainers as container}
                                            <div class="rounded-md border bg-background p-2.5">
                                                <div
                                                    class="flex items-center justify-between gap-3"
                                                >
                                                    <div class="font-medium">
                                                        {container.containerName}
                                                    </div>
                                                    <div
                                                        class="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-950/60 dark:text-violet-200"
                                                    >
                                                        {formatNumber(container.documentCount)} docs
                                                    </div>
                                                </div>
                                            </div>
                                        {/each}
                                    </div>
                                </div>
                            </div>
                        </details>
                    </div>
                {:else if adminStatus.status === 'error'}
                    <div
                        class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                    >
                        {adminStatus.message}
                    </div>
                {/if}
            </div>

            <div class="border rounded-lg p-6">
                <div class="flex items-center justify-between gap-4 mb-4">
                    <div>
                        <h2 class="text-2xl font-semibold flex items-center gap-2">
                            <UsersRound class="h-5 w-5 text-indigo-600 dark:text-indigo-300" />
                            Users
                        </h2>
                        <p class="text-sm text-muted-foreground">
                            All users with activity counts and last login timestamps.
                        </p>
                    </div>
                    <div
                        class="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                    >
                        {usersStatus.data ? formatNumber(usersStatus.data.length) : '0'} users
                    </div>
                </div>

                {#if usersStatus.status === 'loading'}
                    <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                        Loading users…
                    </div>
                {:else if usersStatus.status === 'error'}
                    <div
                        class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                    >
                        {usersStatus.message}
                    </div>
                {:else if usersStatus.data && usersStatus.data.length > 0}
                    <div class="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
                        <div class="space-y-3">
                            {#each showAllUsers ? usersStatus.data : usersStatus.data.slice(0, initialUsersVisibleCount) as user}
                                <button
                                    type="button"
                                    class={`w-full rounded-xl border p-4 text-left transition ${selectedUserId === user.userId ? 'border-indigo-400 bg-indigo-50 shadow-sm dark:border-indigo-700 dark:bg-indigo-950/30' : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-indigo-700'}`}
                                    onclick={() => void getUserStats(user.userId)}
                                >
                                    <div class="flex items-start justify-between gap-4">
                                        <div>
                                            <div class="font-medium">
                                                {formatUserDisplayName(user)}
                                            </div>
                                            <div class="mt-1 text-sm text-muted-foreground">
                                                {user.userId}
                                            </div>
                                        </div>
                                        <div class="flex flex-col items-end gap-1 text-sm">
                                            <div
                                                class="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                                            >
                                                {formatNumber(user.activityCount)} activities
                                            </div>
                                            <div
                                                class="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                                            >
                                                <Clock3 class="h-3.5 w-3.5" />
                                                {formatDateTime(user.lastLoggedInAtUtc)}
                                            </div>
                                        </div>
                                    </div>
                                </button>
                            {/each}

                            {#if usersStatus.data.length > initialUsersVisibleCount}
                                <Button
                                    variant="outline"
                                    onclick={() => {
                                        showAllUsers = !showAllUsers;
                                    }}
                                >
                                    {showAllUsers ? 'Show less' : 'Show more'}
                                </Button>
                            {/if}
                        </div>

                        <div
                            class="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 self-start xl:sticky xl:top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto dark:border-indigo-900/60 dark:from-indigo-950/30 dark:to-slate-900"
                        >
                            <div class="mb-4 flex items-start justify-between gap-4">
                                <div>
                                    <h3 class="text-lg font-semibold">
                                        {formatSelectedUserDisplayName()}
                                    </h3>
                                    <p class="text-sm text-muted-foreground">
                                        {#if selectedUserStats.data}
                                            {selectedUserStats.data.userId}
                                        {:else}
                                            Select a user to inspect processing and sync state.
                                        {/if}
                                    </p>
                                </div>
                                {#if selectedUserStats.data}
                                    <div class="flex flex-col items-end gap-2">
                                        <div
                                            class="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                                        >
                                            {formatNumber(selectedUserStats.data.activityCount)} activities
                                        </div>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onclick={() => void refetchSelectedUserActivities()}
                                            disabled={refetchingUserActivities}
                                        >
                                            <RefreshCw class="h-4 w-4 mr-2" />
                                            {refetchingUserActivities
                                                ? 'Queueing…'
                                                : 'Refetch Strava activities'}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onclick={() => void refreshSelectedUserStravaToken()}
                                            disabled={refreshingUserStravaToken}
                                        >
                                            <RefreshCw class="h-4 w-4 mr-2" />
                                            {refreshingUserStravaToken
                                                ? 'Refreshing…'
                                                : 'Refresh Strava token'}
                                        </Button>
                                    </div>
                                {/if}
                            </div>

                            {#if selectedUserStats.status === 'loading'}
                                <div
                                    class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                                >
                                    Loading user details…
                                </div>
                            {:else if selectedUserStats.status === 'error'}
                                <div
                                    class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                                >
                                    {selectedUserStats.message}
                                </div>
                            {:else if selectedUserStats.data}
                                <div class="space-y-4">
                                    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                                        <div
                                            class="rounded-lg border bg-white p-3 dark:border-slate-800 dark:bg-slate-950/50"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-muted-foreground"
                                            >
                                                Last login
                                            </div>
                                            <div class="mt-1 text-sm font-medium">
                                                {formatDateTime(
                                                    selectedUserStats.data.lastLoggedInAtUtc
                                                )}
                                            </div>
                                        </div>
                                        <div
                                            class="rounded-lg border bg-white p-3 dark:border-slate-800 dark:bg-slate-950/50"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-muted-foreground"
                                            >
                                                Synced activities
                                            </div>
                                            <div class="mt-1 text-sm font-medium">
                                                {formatNumber(
                                                    selectedUserStats.data.syncStatus
                                                        .syncedActivities
                                                )}
                                            </div>
                                        </div>
                                        <div
                                            class="rounded-lg border bg-white p-3 dark:border-slate-800 dark:bg-slate-950/50"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-muted-foreground"
                                            >
                                                Total on Strava
                                            </div>
                                            <div class="mt-1 text-sm font-medium">
                                                {selectedUserStats.data.syncStatus
                                                    .totalActivitiesOnStrava ?? '—'}
                                            </div>
                                        </div>
                                        <div
                                            class="rounded-lg border bg-white p-3 dark:border-slate-800 dark:bg-slate-950/50"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-muted-foreground"
                                            >
                                                Sync updated
                                            </div>
                                            <div class="mt-1 text-sm font-medium">
                                                {formatDateTime(
                                                    selectedUserStats.data.syncStatus.updatedAtUtc
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                                        <div
                                            class="rounded-lg border border-sky-200 bg-sky-50 p-3 dark:border-sky-900/60 dark:bg-sky-950/30"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-sky-700 dark:text-sky-300"
                                            >
                                                Activities
                                            </div>
                                            <div class="mt-1 text-2xl font-semibold">
                                                {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .totalActivities
                                                )}
                                            </div>
                                        </div>
                                        <div
                                            class="rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/60 dark:bg-rose-950/30"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-rose-700 dark:text-rose-300"
                                            >
                                                Errors
                                            </div>
                                            <div class="mt-1 text-2xl font-semibold">
                                                {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .withErrors
                                                )}
                                            </div>
                                        </div>
                                        <div
                                            class="rounded-lg border border-violet-200 bg-violet-50 p-3 dark:border-violet-900/60 dark:bg-violet-950/30"
                                        >
                                            <div
                                                class="text-xs uppercase tracking-wide text-violet-700 dark:text-violet-300"
                                            >
                                                Last activity update
                                            </div>
                                            <div class="mt-1 text-sm font-medium">
                                                {formatDateTime(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .lastUpdatedAtUtc
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div
                                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50"
                                    >
                                        <h4 class="mb-3 flex items-center gap-2 font-semibold">
                                            <Activity
                                                class="h-4 w-4 text-orange-600 dark:text-orange-300"
                                            />
                                            Strava auth
                                        </h4>
                                        <div
                                            class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4"
                                        >
                                            <div
                                                class={`rounded-md px-2.5 py-2 font-medium ${accessClass(selectedUserStats.data.stravaAuthStatus.hasRefreshToken)}`}
                                            >
                                                Refresh token {accessLabel(
                                                    selectedUserStats.data.stravaAuthStatus
                                                        .hasRefreshToken
                                                )}
                                            </div>
                                            <div
                                                class={`rounded-md px-2.5 py-2 font-medium ${accessClass(selectedUserStats.data.stravaAuthStatus.hasActivityRead)}`}
                                            >
                                                activity:read {accessLabel(
                                                    selectedUserStats.data.stravaAuthStatus
                                                        .hasActivityRead
                                                )}
                                            </div>
                                            <div
                                                class={`rounded-md px-2.5 py-2 font-medium ${accessClass(selectedUserStats.data.stravaAuthStatus.hasActivityReadAll)}`}
                                            >
                                                private activities {accessLabel(
                                                    selectedUserStats.data.stravaAuthStatus
                                                        .hasActivityReadAll
                                                )}
                                            </div>
                                            <div
                                                class={`rounded-md px-2.5 py-2 font-medium ${accessClass(selectedUserStats.data.stravaAuthStatus.hasActivityWrite)}`}
                                            >
                                                activity:write {accessLabel(
                                                    selectedUserStats.data.stravaAuthStatus
                                                        .hasActivityWrite
                                                )}
                                            </div>
                                        </div>
                                        <div class="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                                            <div class="rounded-md bg-muted/70 p-3">
                                                Access token expires: {formatDateTime(
                                                    selectedUserStats.data.stravaAuthStatus
                                                        .accessTokenExpiresAtUtc
                                                )}
                                                {#if selectedUserStats.data.stravaAuthStatus.accessTokenExpired}
                                                    <span
                                                        class="ml-1 text-rose-600 dark:text-rose-300"
                                                    >
                                                        expired
                                                    </span>
                                                {/if}
                                            </div>
                                            <div class="rounded-md bg-muted/70 p-3">
                                                Scopes: {selectedUserStats.data.stravaAuthStatus
                                                    .scopes.length > 0
                                                    ? selectedUserStats.data.stravaAuthStatus.scopes.join(
                                                          ', '
                                                      )
                                                    : 'unknown'}
                                            </div>
                                        </div>
                                    </div>

                                    <div
                                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50"
                                    >
                                        <h4 class="mb-3 flex items-center gap-2 font-semibold">
                                            <Activity
                                                class="h-4 w-4 text-indigo-600 dark:text-indigo-300"
                                            />
                                            Processing summary
                                        </h4>
                                        <div
                                            class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 text-sm"
                                        >
                                            <div class="rounded-md bg-muted/70 p-3">
                                                Summited peaks: {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .processedSummitedPeaks
                                                )}
                                            </div>
                                            <div class="rounded-md bg-muted/70 p-3">
                                                Visited paths: {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .processedVisitedPaths
                                                )}
                                            </div>
                                            <div class="rounded-md bg-muted/70 p-3">
                                                Visited areas: {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .processedVisitedAreas
                                                )}
                                            </div>
                                            <div class="rounded-md bg-muted/70 p-3">
                                                With status: {formatNumber(
                                                    selectedUserStats.data.activityProcessingSummary
                                                        .withProcessingStatus
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div
                                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50"
                                    >
                                        <h4 class="mb-3 font-semibold">Recent activities</h4>
                                        <div class="space-y-3">
                                            {#each selectedUserStats.data.recentActivities as activity}
                                                <div
                                                    class="rounded-md border p-3 dark:border-slate-800"
                                                >
                                                    <div
                                                        class="flex items-start justify-between gap-3"
                                                    >
                                                        <div>
                                                            <div class="font-medium">
                                                                {activity.activityName}
                                                            </div>
                                                            <div
                                                                class="mt-1 text-xs text-muted-foreground"
                                                            >
                                                                {formatDateTime(
                                                                    activity.startDateLocal
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div class="text-xs text-muted-foreground">
                                                            {activity.activityId}
                                                        </div>
                                                    </div>
                                                    <div
                                                        class="mt-3 grid gap-2 sm:grid-cols-4 text-xs"
                                                    >
                                                        <div
                                                            class={`rounded-md px-2.5 py-1.5 font-medium ${activity.processingStatus.summitedPeaks ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'bg-muted text-muted-foreground'}`}
                                                        >
                                                            Summits {activityStageLabel(
                                                                activity.processingStatus
                                                                    .summitedPeaks
                                                            )}
                                                        </div>
                                                        <div
                                                            class={`rounded-md px-2.5 py-1.5 font-medium ${activity.processingStatus.visitedPaths ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200' : 'bg-muted text-muted-foreground'}`}
                                                        >
                                                            Paths {activityStageLabel(
                                                                activity.processingStatus
                                                                    .visitedPaths
                                                            )}
                                                        </div>
                                                        <div
                                                            class={`rounded-md px-2.5 py-1.5 font-medium ${activity.processingStatus.visitedAreas ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200' : 'bg-muted text-muted-foreground'}`}
                                                        >
                                                            Areas {activityStageLabel(
                                                                activity.processingStatus
                                                                    .visitedAreas
                                                            )}
                                                        </div>
                                                        <div
                                                            class={`rounded-md px-2.5 py-1.5 font-medium ${hasProcessingStatus(activity) && activity.processingStatus.lastProcessingError ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200' : 'bg-muted text-muted-foreground'}`}
                                                        >
                                                            {activity.processingStatus
                                                                .lastProcessingError
                                                                ? 'Error'
                                                                : 'No error'}
                                                        </div>
                                                    </div>
                                                </div>
                                            {/each}
                                        </div>
                                    </div>
                                </div>
                            {:else}
                                <div
                                    class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                                >
                                    Select a user from the list to load detailed stats.
                                </div>
                            {/if}
                        </div>
                    </div>
                {:else}
                    <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                        No users found.
                    </div>
                {/if}
            </div>

            <div class="border rounded-lg p-6">
                <div class="flex items-start justify-between gap-4 mb-4">
                    <div>
                        <h2 class="text-2xl font-semibold">Races</h2>
                        <p class="text-sm text-muted-foreground">
                            Inspect race organizers, discovery state, assembled races, and trigger
                            race actions.
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center justify-end gap-2">
                        <div
                            class="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                        >
                            {adminStatus.data
                                ? formatNumber(adminStatus.data.totalRaceOrganizers)
                                : '0'} organizers
                        </div>
                        <div
                            class="rounded-full bg-fuchsia-100 px-3 py-1 text-sm font-medium text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-200"
                        >
                            {adminStatus.data ? formatNumber(adminStatus.data.totalRaces) : '0'} races
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onclick={() => void getRaceOrganizers()}
                        >
                            <RefreshCw class="w-4 h-4 mr-2" />
                            Organizers
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onclick={() => void getAssembledRaces()}
                        >
                            <RefreshCw class="w-4 h-4 mr-2" />
                            Assembled
                        </Button>
                    </div>
                </div>

                <div class="grid gap-4 lg:grid-cols-2 mb-6">
                    <div
                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-3"
                    >
                        <h3 class="font-semibold">Race Actions</h3>
                        <div class="grid gap-2">
                            <Input placeholder="Race event URL" bind:value={raceActionUrl} />
                            <Input placeholder="Optional race name" bind:value={raceActionName} />
                            <label class="flex items-center gap-2 text-sm">
                                <input type="checkbox" bind:checked={raceActionScrape} />
                                Enqueue scrape
                            </label>
                            <Button onclick={() => void postRaceEvent()}
                                >Add Manual Race Event</Button
                            >
                        </div>

                        <div class="border-t pt-3 grid gap-2">
                            <Input placeholder="Mistral scrape URL" bind:value={mistralUrl} />
                            <Input placeholder="Optional display name" bind:value={mistralName} />
                            <Button
                                variant="outline"
                                onclick={() => void postManualMistralScrape()}
                            >
                                Queue Manual Mistral Scrape
                            </Button>
                        </div>

                        <div class="border-t pt-3 grid gap-2">
                            <Input
                                placeholder="Discovery agent, e.g. mittlopp"
                                bind:value={discoveryAgent}
                            />
                            <div class="grid gap-2 sm:grid-cols-2">
                                <Input placeholder="Page start" bind:value={discoveryPageStart} />
                                <Input placeholder="Page end" bind:value={discoveryPageEnd} />
                            </div>
                            <Button variant="outline" onclick={() => void postRaceDiscovery()}>
                                Queue Race Discovery
                            </Button>
                            <div class="grid gap-2 sm:grid-cols-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onclick={() => void rerunDiscoveryAgent('mittlopp', 1, 1)}
                                >
                                    Rerun Mittlopp
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onclick={() => void rerunDiscoveryAgent('lopplistan', 1, 1)}
                                >
                                    Rerun Lopplistan
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onclick={() => void rerunDiscoveryAgent('skyrunning', 1, 1)}
                                >
                                    Rerun Skyrunning
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onclick={() => void rerunDiscoveryAgent('duv', 1, 1)}
                                >
                                    Rerun DUV
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div
                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-3"
                    >
                        <h3 class="font-semibold">Manual GPX</h3>
                        <Input placeholder="Race URL" bind:value={manualGpxUrl} />
                        <Input placeholder="GPX route name" bind:value={manualGpxName} />
                        <Input
                            placeholder="Optional distance label"
                            bind:value={manualGpxDistance}
                        />
                        <textarea
                            class="min-h-36 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                            bind:value={manualGpxContent}
                            placeholder="Paste GPX XML or base64 GPX content"
                        ></textarea>
                        <Button variant="outline" onclick={() => void postManualGpx()}>
                            Submit Manual GPX
                        </Button>
                        {#if raceActionState.status === 'error'}
                            <div
                                class="rounded border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
                            >
                                {raceActionState.message}
                            </div>
                        {/if}
                    </div>
                </div>

                <div class="grid gap-4 xl:grid-cols-[1.1fr_0.9fr] mb-6">
                    <div
                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-3"
                    >
                        <div class="flex items-center justify-between gap-3">
                            <h3 class="font-semibold">Race Organizers</h3>
                            <div class="text-xs text-muted-foreground">
                                {raceOrganizersState.data
                                    ? `${raceOrganizersState.data.length} loaded`
                                    : '—'}
                            </div>
                        </div>
                        <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                            <Input
                                placeholder="Search organizer/url/source"
                                bind:value={raceOrganizerSearch}
                            />
                            <Input
                                placeholder="Source filter"
                                bind:value={raceOrganizerSourceFilter}
                            />
                            <select
                                class="h-10 rounded-md border border-input bg-background px-3 text-sm"
                                bind:value={raceOrganizerHasDiscovery}
                            >
                                <option value="all">Any discovery</option>
                                <option value="yes">Has discovery</option>
                                <option value="no">No discovery</option>
                            </select>
                            <select
                                class="h-10 rounded-md border border-input bg-background px-3 text-sm"
                                bind:value={raceOrganizerHasScraper}
                            >
                                <option value="all">Any scraper</option>
                                <option value="yes">Has scraper</option>
                                <option value="no">No scraper</option>
                            </select>
                        </div>
                        <div class="flex gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onclick={() => void getRaceOrganizers()}>Apply Filters</Button
                            >
                            <Button
                                variant="ghost"
                                size="sm"
                                onclick={() => {
                                    raceOrganizerSearch = '';
                                    raceOrganizerSourceFilter = '';
                                    raceOrganizerHasDiscovery = 'all';
                                    raceOrganizerHasScraper = 'all';
                                    void getRaceOrganizers();
                                }}>Reset</Button
                            >
                        </div>

                        {#if raceOrganizersState.status === 'loading'}
                            <div
                                class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                            >
                                Loading race organizers…
                            </div>
                        {:else if raceOrganizersState.status === 'error'}
                            <div
                                class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                            >
                                {raceOrganizersState.message}
                            </div>
                        {:else if raceOrganizersState.data && raceOrganizersState.data.length > 0}
                            <div class="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
                                {#each raceOrganizersState.data as organizer}
                                    <button
                                        type="button"
                                        class={`w-full rounded-lg border p-3 text-left transition ${selectedRaceOrganizerKey === organizer.organizerKey ? 'border-sky-400 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/30' : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'}`}
                                        onclick={() =>
                                            void getRaceOrganizerDetail(organizer.organizerKey)}
                                    >
                                        <div class="flex items-start justify-between gap-3">
                                            <div>
                                                <div class="font-medium">
                                                    {organizer.organizerKey}
                                                </div>
                                                <div
                                                    class="mt-1 text-xs text-muted-foreground break-all"
                                                >
                                                    {organizer.url}
                                                </div>
                                                <div class="mt-2 flex flex-wrap gap-1">
                                                    {#each organizer.discoverySources as source}
                                                        <span
                                                            class="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                                                            >{source}</span
                                                        >
                                                    {/each}
                                                    {#each organizer.scraperSources as source}
                                                        <span
                                                            class="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
                                                            >{source}</span
                                                        >
                                                    {/each}
                                                </div>
                                            </div>
                                            <div class="text-right text-xs text-muted-foreground">
                                                <div>
                                                    {organizer.discoveryEntryCount} discoveries
                                                </div>
                                                <div>{organizer.scraperRouteCount} routes</div>
                                            </div>
                                        </div>
                                    </button>
                                {/each}
                            </div>
                        {:else}
                            <div
                                class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                            >
                                No race organizers found.
                            </div>
                        {/if}
                    </div>

                    <div
                        class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-3"
                    >
                        <h3 class="font-semibold">Organizer Detail</h3>
                        {#if selectedRaceOrganizerState.status === 'loading'}
                            <div
                                class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                            >
                                Loading organizer detail…
                            </div>
                        {:else if selectedRaceOrganizerState.status === 'error'}
                            <div
                                class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                            >
                                {selectedRaceOrganizerState.message}
                            </div>
                        {:else if selectedRaceOrganizerState.data}
                            <div class="space-y-3 text-sm">
                                <div>
                                    <div class="font-medium">
                                        {selectedRaceOrganizerState.data.organizerKey}
                                    </div>
                                    <div class="text-muted-foreground break-all">
                                        {selectedRaceOrganizerState.data.url}
                                    </div>
                                </div>
                                <div class="grid gap-2 sm:grid-cols-2 text-xs">
                                    <div class="rounded-md bg-muted/70 p-3">
                                        Last scraped: {formatDateTime(
                                            selectedRaceOrganizerState.data.lastScrapedUtc
                                        )}
                                    </div>
                                    <div class="rounded-md bg-muted/70 p-3">
                                        Last assembled: {formatDateTime(
                                            selectedRaceOrganizerState.data.lastAssembledUtc
                                        )}
                                    </div>
                                </div>
                                <details class="rounded-lg border bg-background p-3">
                                    <summary class="cursor-pointer select-none font-medium"
                                        >Discovery</summary
                                    >
                                    <div class="mt-3 space-y-3">
                                        {#each Object.entries(selectedRaceOrganizerState.data.discovery) as [source, entries]}
                                            <div class="rounded-md border p-3">
                                                <div class="font-medium mb-2">{source}</div>
                                                <div class="space-y-2">
                                                    {#each entries as entry}
                                                        <div
                                                            class="rounded-md bg-muted/60 p-2 text-xs"
                                                        >
                                                            <div class="font-medium">
                                                                {entry.name ?? 'Unnamed'}
                                                            </div>
                                                            <div>
                                                                {entry.date ?? '—'} · {entry.distance ??
                                                                    '—'} · {entry.raceType ?? '—'}
                                                            </div>
                                                            <div>
                                                                Website: {entry.websiteUrl ?? '—'}
                                                            </div>
                                                            <div>
                                                                Price: {entry.startFee ?? '—'}
                                                                {entry.currency ?? ''}
                                                            </div>
                                                        </div>
                                                    {/each}
                                                </div>
                                            </div>
                                        {/each}
                                    </div>
                                </details>
                                <details class="rounded-lg border bg-background p-3">
                                    <summary class="cursor-pointer select-none font-medium"
                                        >Scrapers</summary
                                    >
                                    <div class="mt-3 space-y-2 text-xs">
                                        {#each Object.values(selectedRaceOrganizerState.data.scrapers) as scraper}
                                            <div class="rounded-md bg-muted/60 p-2">
                                                <div class="font-medium">{scraper.scraper}</div>
                                                <div>Routes: {scraper.routeCount}</div>
                                                <div>Website: {scraper.websiteUrl ?? '—'}</div>
                                                <div>
                                                    Price: {scraper.startFee ?? '—'}
                                                    {scraper.currency ?? ''}
                                                </div>
                                            </div>
                                        {/each}
                                    </div>
                                </details>
                            </div>
                        {:else}
                            <div
                                class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                            >
                                Select an organizer to inspect discovery and scraper state.
                            </div>
                        {/if}
                    </div>
                </div>

                <div
                    class="rounded-lg border bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 space-y-3"
                >
                    <div class="flex items-center justify-between gap-3">
                        <h3 class="font-semibold">Assembled Races</h3>
                        <div class="text-xs text-muted-foreground">
                            {assembledRacesState.data
                                ? `${assembledRacesState.data.length} loaded`
                                : '—'}
                        </div>
                    </div>
                    <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                        <Input
                            placeholder="Search assembled race name"
                            bind:value={assembledRaceSearch}
                        />
                        <Input
                            placeholder="Race type filter"
                            bind:value={assembledRaceTypeFilter}
                        />
                        <Button variant="outline" onclick={() => void getAssembledRaces()}
                            >Refresh Assembled Races</Button
                        >
                    </div>

                    {#if assembledRacesState.status === 'loading'}
                        <div
                            class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                        >
                            Loading assembled races…
                        </div>
                    {:else if assembledRacesState.status === 'error'}
                        <div
                            class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                        >
                            {assembledRacesState.message}
                        </div>
                    {:else if assembledRacesState.data && assembledRacesState.data.length > 0}
                        <div class="space-y-2 max-h-[30rem] overflow-y-auto pr-1">
                            {#each assembledRacesState.data as race}
                                <div class="rounded-lg border p-3 text-sm">
                                    <div class="flex items-start justify-between gap-3">
                                        <div>
                                            <div class="font-medium">
                                                {race.name ?? race.featureId}
                                            </div>
                                            <div class="mt-1 text-xs text-muted-foreground">
                                                {race.organizerKey} · {race.featureId}
                                            </div>
                                            <div class="mt-2 text-xs text-muted-foreground">
                                                {race.date ?? '—'} · {race.distance ?? '—'} · {race.raceType ??
                                                    '—'}
                                            </div>
                                            <div class="mt-1 text-xs break-all">
                                                {race.website ?? '—'}
                                            </div>
                                        </div>
                                        <div class="text-right text-xs text-muted-foreground">
                                            <div>{race.startFee ?? '—'} {race.currency ?? ''}</div>
                                            <div>{race.sources.length} source urls</div>
                                        </div>
                                    </div>
                                </div>
                            {/each}
                        </div>
                    {:else}
                        <div
                            class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                        >
                            No assembled races found.
                        </div>
                    {/if}
                </div>
            </div>

            <div class="border rounded-lg p-6">
                <div class="flex items-start justify-between gap-4 mb-4">
                    <div>
                        <h2 class="text-2xl font-semibold">API Browser</h2>
                        <p class="text-sm text-muted-foreground">
                            OpenAPI-backed endpoint explorer for the backend service.
                        </p>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onclick={loadOpenApiSpec}
                        disabled={openApiState.status === 'loading'}
                    >
                        <RefreshCw class="w-4 h-4 mr-2" />
                        Refresh Spec
                    </Button>
                </div>

                {#if openApiState.status === 'loading'}
                    <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                        Loading OpenAPI spec...
                    </div>
                {:else if openApiState.status === 'error'}
                    <div
                        class="rounded p-4 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                    >
                        <div class="font-medium">Could not load API specification</div>
                        <p class="mt-1">{openApiState.message}</p>
                    </div>
                {:else if openApiState.status === 'success' && openApiState.data}
                    <div class="space-y-4">
                        <div
                            class="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900/50"
                        >
                            <div class="font-medium">
                                {openApiState.data.info?.title ?? 'API'}
                                <span class="text-muted-foreground">
                                    v{openApiState.data.info?.version ?? 'unknown'}
                                </span>
                            </div>
                            <div class="mt-1 text-xs text-muted-foreground break-all">
                                Spec source: {openApiState.sourceUrl}
                            </div>
                        </div>

                        <div class="grid gap-3 md:grid-cols-[2fr_1fr]">
                            <Input
                                placeholder="Search paths, methods, tags, summaries..."
                                bind:value={apiBrowserSearch}
                            />

                            <select
                                class="h-10 rounded-md border border-input bg-background px-3 text-sm"
                                bind:value={selectedApiTag}
                            >
                                {#each getApiTags() as tag}
                                    <option value={tag}>{tag}</option>
                                {/each}
                            </select>
                        </div>

                        <div class="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
                            <div class="space-y-2 max-h-[40rem] overflow-y-auto pr-1">
                                {#if getFilteredApiOperations().length === 0}
                                    <div
                                        class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                                    >
                                        No operations match your filters.
                                    </div>
                                {:else}
                                    {#each getFilteredApiOperations() as item}
                                        <button
                                            type="button"
                                            class={`w-full rounded-lg border p-3 text-left transition ${selectedOperationKey === item.key ? 'border-sky-400 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/30' : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'}`}
                                            onclick={() => (selectedOperationKey = item.key)}
                                        >
                                            <div class="flex flex-wrap items-center gap-2">
                                                <span
                                                    class={`rounded px-2 py-0.5 text-xs font-semibold uppercase ${item.method === 'get' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : item.method === 'post' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200' : item.method === 'put' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200' : item.method === 'patch' ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200' : item.method === 'delete' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}
                                                >
                                                    {formatApiMethod(item.method)}
                                                </span>
                                                {#each item.tags as tag}
                                                    <span
                                                        class="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                                    >
                                                        {tag}
                                                    </span>
                                                {/each}
                                            </div>

                                            <div class="mt-2 break-all font-mono text-xs">
                                                {item.path}
                                            </div>

                                            {#if item.operation.summary}
                                                <p class="mt-2 text-sm text-muted-foreground">
                                                    {item.operation.summary}
                                                </p>
                                            {/if}
                                        </button>
                                    {/each}
                                {/if}
                            </div>

                            <div
                                class="rounded-xl border border-slate-200 bg-slate-50/80 p-4 self-start xl:sticky xl:top-24 max-h-[40rem] overflow-y-auto dark:border-slate-800 dark:bg-slate-900/60"
                            >
                                {#if selectedOperation}
                                    <div class="space-y-4 text-sm">
                                        <div>
                                            <div class="flex flex-wrap items-center gap-2">
                                                <span
                                                    class={`rounded px-2 py-0.5 text-xs font-semibold uppercase ${selectedOperation.method === 'get' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : selectedOperation.method === 'post' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200' : selectedOperation.method === 'put' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200' : selectedOperation.method === 'patch' ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200' : selectedOperation.method === 'delete' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}
                                                >
                                                    {formatApiMethod(selectedOperation.method)}
                                                </span>
                                                <span class="break-all font-mono text-xs">
                                                    {selectedOperation.path}
                                                </span>
                                            </div>
                                            {#if selectedOperation.operation.summary}
                                                <h3 class="mt-2 text-lg font-semibold">
                                                    {selectedOperation.operation.summary}
                                                </h3>
                                            {/if}
                                            {#if selectedOperation.operation.description}
                                                <p
                                                    class="mt-1 text-muted-foreground whitespace-pre-wrap"
                                                >
                                                    {selectedOperation.operation.description}
                                                </p>
                                            {/if}
                                        </div>

                                        <div class="rounded-md border bg-background p-3">
                                            <div
                                                class="text-xs uppercase tracking-wide text-muted-foreground"
                                            >
                                                URL
                                            </div>
                                            <div class="mt-1 break-all font-mono text-xs">
                                                {formatApiPath(selectedOperation.path)}
                                            </div>
                                        </div>

                                        <div class="rounded-md border bg-background p-3 space-y-3">
                                            <div class="flex items-center justify-between gap-3">
                                                <h4 class="font-semibold">Try request</h4>
                                                <Button
                                                    size="sm"
                                                    onclick={callSelectedOperation}
                                                    disabled={apiCallState.status === 'loading'}
                                                >
                                                    {apiCallState.status === 'loading'
                                                        ? 'Calling...'
                                                        : 'Call API'}
                                                </Button>
                                            </div>

                                            <div class="rounded bg-muted p-2">
                                                <div
                                                    class="text-[11px] uppercase text-muted-foreground"
                                                >
                                                    Request URL
                                                </div>
                                                <div class="mt-1 break-all font-mono text-[11px]">
                                                    {getRequestPreviewUrl()}
                                                </div>
                                            </div>

                                            {#if getParametersByLocation(selectedOperation, 'path').length > 0}
                                                <div class="space-y-2">
                                                    <div class="text-xs font-medium">
                                                        Path params
                                                    </div>
                                                    {#each getParametersByLocation(selectedOperation, 'path') as parameter}
                                                        <div class="grid gap-1">
                                                            <label
                                                                class="text-xs text-muted-foreground"
                                                                for={getParameterInputId(parameter)}
                                                            >
                                                                {parameter.name}{parameter.required
                                                                    ? ' (required)'
                                                                    : ''}
                                                            </label>
                                                            <Input
                                                                id={getParameterInputId(parameter)}
                                                                value={getParameterValue(parameter)}
                                                                oninput={(event) =>
                                                                    setParameterValue(
                                                                        parameter,
                                                                        event.currentTarget.value
                                                                    )}
                                                                placeholder={parameter.name}
                                                            />
                                                        </div>
                                                    {/each}
                                                </div>
                                            {/if}

                                            {#if getParametersByLocation(selectedOperation, 'query').length > 0}
                                                <div class="space-y-2">
                                                    <div class="text-xs font-medium">
                                                        Query params
                                                    </div>
                                                    {#each getParametersByLocation(selectedOperation, 'query') as parameter}
                                                        <div class="grid gap-1">
                                                            <label
                                                                class="text-xs text-muted-foreground"
                                                                for={getParameterInputId(parameter)}
                                                            >
                                                                {parameter.name}{parameter.required
                                                                    ? ' (required)'
                                                                    : ''}
                                                            </label>
                                                            <Input
                                                                id={getParameterInputId(parameter)}
                                                                value={getParameterValue(parameter)}
                                                                oninput={(event) =>
                                                                    setParameterValue(
                                                                        parameter,
                                                                        event.currentTarget.value
                                                                    )}
                                                                placeholder={parameter.name}
                                                            />
                                                        </div>
                                                    {/each}
                                                </div>
                                            {/if}

                                            {#if getParametersByLocation(selectedOperation, 'header').length > 0}
                                                <div class="space-y-2">
                                                    <div class="text-xs font-medium">Headers</div>
                                                    {#each getParametersByLocation(selectedOperation, 'header') as parameter}
                                                        <div class="grid gap-1">
                                                            <label
                                                                class="text-xs text-muted-foreground"
                                                                for={getParameterInputId(parameter)}
                                                            >
                                                                {parameter.name}{parameter.required
                                                                    ? ' (required)'
                                                                    : ''}
                                                            </label>
                                                            <Input
                                                                id={getParameterInputId(parameter)}
                                                                value={getParameterValue(parameter)}
                                                                oninput={(event) =>
                                                                    setParameterValue(
                                                                        parameter,
                                                                        event.currentTarget.value
                                                                    )}
                                                                placeholder={parameter.name}
                                                            />
                                                        </div>
                                                    {/each}
                                                </div>
                                            {/if}

                                            {#if getRequestContentTypes(selectedOperation).length > 0 && !['get', 'head'].includes(selectedOperation.method)}
                                                <div class="space-y-2">
                                                    <div class="text-xs font-medium">
                                                        Request body
                                                    </div>
                                                    {#if getRequestContentTypes(selectedOperation).length > 1}
                                                        <select
                                                            class="h-10 rounded-md border border-input bg-background px-3 text-sm"
                                                            bind:value={selectedRequestContentType}
                                                        >
                                                            {#each getRequestContentTypes(selectedOperation) as contentType}
                                                                <option value={contentType}>
                                                                    {contentType}
                                                                </option>
                                                            {/each}
                                                        </select>
                                                    {:else}
                                                        <div
                                                            class="rounded bg-muted px-2 py-1 text-[11px]"
                                                        >
                                                            {selectedRequestContentType}
                                                        </div>
                                                    {/if}
                                                    <textarea
                                                        class="min-h-36 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                                                        bind:value={apiCallBody}
                                                        placeholder="Request payload"
                                                    ></textarea>
                                                </div>
                                            {/if}

                                            {#if apiCallState.status === 'error'}
                                                <div
                                                    class="rounded border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
                                                >
                                                    {apiCallState.message}
                                                </div>
                                            {/if}

                                            {#if apiCallState.status === 'success' && apiCallState.data}
                                                <div class="space-y-2">
                                                    <div
                                                        class="flex flex-wrap items-center gap-2 text-xs"
                                                    >
                                                        <span
                                                            class={`rounded px-2 py-1 font-semibold ${apiCallState.data.ok ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'}`}
                                                        >
                                                            {apiCallState.data.status}
                                                            {apiCallState.data.statusText}
                                                        </span>
                                                        <span class="rounded bg-muted px-2 py-1">
                                                            {apiCallState.data.durationMs} ms
                                                        </span>
                                                    </div>
                                                    <div class="rounded bg-muted p-2">
                                                        <div
                                                            class="text-[11px] uppercase text-muted-foreground"
                                                        >
                                                            Response headers
                                                        </div>
                                                        <pre
                                                            class="mt-1 overflow-x-auto text-[11px]">{toJson(
                                                                Object.fromEntries(
                                                                    apiCallState.data
                                                                        .responseHeaders
                                                                )
                                                            )}</pre>
                                                    </div>
                                                    <div class="rounded bg-muted p-2">
                                                        <div
                                                            class="text-[11px] uppercase text-muted-foreground"
                                                        >
                                                            Response body
                                                        </div>
                                                        <pre
                                                            class="mt-1 overflow-x-auto text-[11px]">{apiCallState
                                                                .data.body ||
                                                                '(empty response body)'}</pre>
                                                    </div>
                                                </div>
                                            {/if}
                                        </div>

                                        {#if selectedOperation.operation.parameters && selectedOperation.operation.parameters.length > 0}
                                            <div class="space-y-2">
                                                <h4 class="font-semibold">Parameters</h4>
                                                <div class="space-y-2">
                                                    {#each selectedOperation.operation.parameters as parameter}
                                                        <div
                                                            class="rounded-md border bg-background p-3"
                                                        >
                                                            <div class="flex items-center gap-2">
                                                                <span class="font-medium">
                                                                    {parameter.name}
                                                                </span>
                                                                <span
                                                                    class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                                                >
                                                                    {parameter.in}
                                                                </span>
                                                                {#if parameter.required}
                                                                    <span
                                                                        class="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] text-rose-700 dark:bg-rose-950/60 dark:text-rose-200"
                                                                    >
                                                                        required
                                                                    </span>
                                                                {/if}
                                                            </div>
                                                            {#if parameter.description}
                                                                <p
                                                                    class="mt-1 text-xs text-muted-foreground"
                                                                >
                                                                    {parameter.description}
                                                                </p>
                                                            {/if}
                                                            {#if parameter.schema}
                                                                <pre
                                                                    class="mt-2 overflow-x-auto rounded bg-muted p-2 text-[11px]">{toJson(
                                                                        parameter.schema
                                                                    )}</pre>
                                                            {/if}
                                                        </div>
                                                    {/each}
                                                </div>
                                            </div>
                                        {/if}

                                        {#if selectedOperation.operation.requestBody?.content}
                                            <div class="space-y-2">
                                                <h4 class="font-semibold">Request body</h4>
                                                {#each Object.entries(selectedOperation.operation.requestBody.content) as [contentType, content]}
                                                    <div
                                                        class="rounded-md border bg-background p-3"
                                                    >
                                                        <div class="font-medium">{contentType}</div>
                                                        {#if content.schema}
                                                            <pre
                                                                class="mt-2 overflow-x-auto rounded bg-muted p-2 text-[11px]">{toJson(
                                                                    resolveSchema(content.schema)
                                                                )}</pre>
                                                        {/if}
                                                    </div>
                                                {/each}
                                            </div>
                                        {/if}

                                        {#if selectedOperation.operation.responses}
                                            <div class="space-y-2">
                                                <h4 class="font-semibold">Responses</h4>
                                                {#each Object.entries(selectedOperation.operation.responses) as [status, response]}
                                                    <div
                                                        class="rounded-md border bg-background p-3"
                                                    >
                                                        <div class="font-medium">{status}</div>
                                                        {#if response.description}
                                                            <p
                                                                class="mt-1 text-xs text-muted-foreground"
                                                            >
                                                                {response.description}
                                                            </p>
                                                        {/if}
                                                        {#if response.content}
                                                            <pre
                                                                class="mt-2 overflow-x-auto rounded bg-muted p-2 text-[11px]">{toJson(
                                                                    response.content
                                                                )}</pre>
                                                        {/if}
                                                    </div>
                                                {/each}
                                            </div>
                                        {/if}
                                    </div>
                                {:else}
                                    <div
                                        class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground"
                                    >
                                        Select an endpoint to inspect details.
                                    </div>
                                {/if}
                            </div>
                        </div>
                    </div>
                {:else}
                    <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                        OpenAPI data is not loaded yet.
                    </div>
                {/if}
            </div>
        </div>
    {/if}
</div>

<!-- Admin Key Dialog -->
<Dialog.Root bind:open={showAdminKeyDialog}>
    <Dialog.Content class="sm:max-w-md">
        <Dialog.Header>
            <Dialog.Title>Enter Admin Key</Dialog.Title>
            <Dialog.Description>
                Provide your admin key to access admin features and trigger admin jobs.
            </Dialog.Description>
        </Dialog.Header>

        <div class="space-y-4 py-4">
            <div class="flex items-center gap-2">
                <Input
                    type={showKeyPassword ? 'text' : 'password'}
                    placeholder="Admin key"
                    bind:value={keyInputValue}
                    onkeydown={(e) => {
                        if (e.key === 'Enter') {
                            handleSetAdminKey();
                        }
                    }}
                />
                <Button
                    variant="ghost"
                    size="sm"
                    onclick={() => (showKeyPassword = !showKeyPassword)}
                    class="flex-shrink-0"
                >
                    {#if showKeyPassword}
                        <EyeOff class="w-4 h-4" />
                    {:else}
                        <Eye class="w-4 h-4" />
                    {/if}
                </Button>
            </div>
        </div>

        <Dialog.Footer>
            <Button onclick={handleSetAdminKey} disabled={!keyInputValue.trim()}>
                Set Admin Key
            </Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
