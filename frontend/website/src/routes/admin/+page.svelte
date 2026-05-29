<script lang="ts">
    import * as Dialog from '$lib/components/ui/dialog';
    import { Button } from '$lib/components/ui/button';
    import { Input } from '$lib/components/ui/input';
    import { adminKey } from '$lib/stores/admin-key-store';
    import { config } from '$lib/config';
    import {
        AlertCircle,
        Activity,
        Clock3,
        Eye,
        EyeOff,
        LogOut,
        RefreshCw,
        Server,
        Settings2,
        UsersRound,
        Waypoints,
    } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { toast } from 'svelte-sonner';
    import type { UserStravaSyncStatus } from '$lib/stores/session-store';

    let showAdminKeyDialog = $state(false);
    let keyInputValue = $state('');
    let showKeyPassword = $state(false);
    let loading = $state(false);
    let refreshingStatus = $state(false);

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

    type AdminUserStats = {
        userId: string;
        username: string | null;
        firstName: string | null;
        lastName: string | null;
        activityCount: number;
        lastLoggedInAtUtc: string | null;
        syncStatus: UserStravaSyncStatus;
        activityProcessingSummary: AdminActivityProcessingSummary;
        recentActivities: AdminRecentUserActivityStatus[];
    };

    type AdminJob = {
        key: 'summits' | 'visitedPaths' | 'visitedAreas' | 'adminBoundaries';
        label: string;
        description: string;
        endpoint: string;
        method: 'post' | 'delete';
        icon: typeof Waypoints;
    };

    const numberFormatter = new Intl.NumberFormat();

    const adminJobs: AdminJob[] = [
        {
            key: 'summits',
            label: 'Queue summit jobs',
            description:
                'Queues summit recalculation jobs for the selected user or the current session user.',
            endpoint: 'manage/queue/summits',
            method: 'post',
            icon: Waypoints,
        },
        {
            key: 'visitedPaths',
            label: 'Queue visited path jobs',
            description: 'Queues visited path recalculation jobs.',
            endpoint: 'manage/queue/visitedPaths',
            method: 'post',
            icon: Waypoints,
        },
        {
            key: 'visitedAreas',
            label: 'Queue visited area jobs',
            description: 'Queues visited area recalculation jobs.',
            endpoint: 'manage/queue/visitedAreas',
            method: 'post',
            icon: Waypoints,
        },
        {
            key: 'adminBoundaries',
            label: 'Re-enrich admin boundaries',
            description: 'Queues admin boundary documents for re-enrichment.',
            endpoint: 'manage/adminBoundaries/reEnrich',
            method: 'post',
            icon: Settings2,
        },
    ];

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

    let selectedUserId = $state<string | null>(null);

    const selectedUserStats = $state<{
        status: 'idle' | 'loading' | 'success' | 'error';
        message?: string;
        data?: AdminUserStats | null;
    }>({ status: 'idle', data: null });

    onMount(() => {
        // Show dialog if no admin key is set
        if (!$adminKey) {
            showAdminKeyDialog = true;
        } else {
            void refreshAdminData();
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

    async function triggerAdminJob(job: AdminJob) {
        if (!$adminKey) {
            toast.error('Admin key not set');
            return;
        }

        loading = true;
        try {
            const response = await fetch(`${config.apiUrl}${job.endpoint}`, {
                method: job.method.toUpperCase(),
                headers: adminHeaders(),
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const result = (await response.json()) as number;
            toast.success(`${job.label} queued: ${result}`);
            await refreshAdminData();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : `Failed to run ${job.label}`);
        } finally {
            loading = false;
        }
    }

    async function refreshAdminData() {
        refreshingStatus = true;
        try {
            await Promise.all([getAdminStatus(), getUsersStatus()]);
            if (selectedUserId) {
                await getUserStats(selectedUserId);
            }
        } finally {
            refreshingStatus = false;
        }
    }

    function activityStageLabel(value: boolean) {
        return value ? 'done' : 'pending';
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
    <title>Admin Panel - Trailscope</title>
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
                        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                            <div
                                class="rounded-lg border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm dark:border-sky-900/60 dark:from-sky-950/30 dark:to-slate-900"
                            >
                                <div
                                    class="text-xs uppercase tracking-wide text-sky-700 dark:text-sky-300"
                                >
                                    Service Bus queues
                                </div>
                                <div class="mt-2 text-3xl font-semibold">
                                    {formatNumber(adminStatus.data.serviceBusQueues.length)}
                                </div>
                                <div class="mt-1 text-sm text-sky-900/70 dark:text-sky-100/70">
                                    Tracked queue names
                                </div>
                            </div>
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
                        </div>

                        <div class="grid gap-4 md:grid-cols-2">
                            <div
                                class="rounded-lg border border-sky-200 bg-slate-50/80 p-4 dark:border-sky-900/60 dark:bg-slate-900"
                            >
                                <h3 class="mb-3 flex items-center gap-2 font-semibold">
                                    <Server class="h-4 w-4" /> Service Bus queues
                                </h3>
                                <div class="space-y-3 text-sm">
                                    {#each adminStatus.data.serviceBusQueues as queue}
                                        <div class="rounded-md border bg-background p-4">
                                            <div class="flex items-center justify-between gap-3">
                                                <div class="font-medium">{queue.queueName}</div>
                                                <div
                                                    class="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
                                                >
                                                    {formatNumber(totalQueueMessages(queue))} total
                                                </div>
                                            </div>
                                            <div class="mt-3 grid gap-2 sm:grid-cols-3">
                                                {#each formatQueueSummary(queue) as summary, index}
                                                    <div
                                                        class={`rounded-md px-3 py-2 text-xs font-medium ${index === 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : index === 1 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'}`}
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
                                class="rounded-lg border border-violet-200 bg-slate-50/80 p-4 dark:border-violet-900/60 dark:bg-slate-900"
                            >
                                <h3 class="mb-3 flex items-center gap-2 font-semibold">
                                    <Server class="h-4 w-4" /> Cosmos containers
                                </h3>
                                <div class="space-y-3 text-sm">
                                    {#each adminStatus.data.cosmosContainers as container}
                                        <div class="rounded-md border bg-background p-4">
                                            <div class="flex items-center justify-between gap-3">
                                                <div class="font-medium">
                                                    {container.containerName}
                                                </div>
                                                <div
                                                    class="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-700 dark:bg-violet-950/60 dark:text-violet-200"
                                                >
                                                    {formatNumber(container.documentCount)} docs
                                                </div>
                                            </div>
                                        </div>
                                    {/each}
                                </div>

                                <!-- Live RU/s bar -->
                                <div class="mt-4 rounded-md border bg-background p-3">
                                    <div class="mb-2 flex items-center justify-between text-xs">
                                        <span class="font-medium text-muted-foreground"
                                            >Live RU/s</span
                                        >
                                        {#if adminStatus.data.liveRuPerSecond !== null}
                                            <span
                                                class="font-semibold text-amber-700 dark:text-amber-300"
                                            >
                                                {adminStatus.data.liveRuPerSecond.toFixed(1)} RU/s
                                                {#if adminStatus.data.provisionedThroughput}
                                                    / {adminStatus.data.provisionedThroughput.toLocaleString()}
                                                    provisioned
                                                {/if}
                                            </span>
                                        {:else}
                                            <span class="text-muted-foreground">Not configured</span
                                            >
                                        {/if}
                                    </div>
                                    {#if adminStatus.data.liveRuPerSecond !== null && adminStatus.data.provisionedThroughput}
                                        {@const pct = Math.min(
                                            (adminStatus.data.liveRuPerSecond /
                                                adminStatus.data.provisionedThroughput) *
                                                100,
                                            100
                                        )}
                                        <div
                                            class="h-2 overflow-hidden rounded-full bg-amber-100 dark:bg-amber-950/40"
                                        >
                                            <div
                                                class="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-600 transition-all duration-500"
                                                style="width: {pct}%"
                                            ></div>
                                        </div>
                                    {:else if adminStatus.data.liveRuPerSecond !== null}
                                        <div
                                            class="h-2 overflow-hidden rounded-full bg-amber-100 dark:bg-amber-950/40"
                                        >
                                            <div
                                                class="h-full w-full rounded-full bg-gradient-to-r from-amber-200 to-amber-400 opacity-60"
                                            ></div>
                                        </div>
                                        <p class="mt-1 text-xs text-muted-foreground">
                                            Serverless — no fixed throughput cap
                                        </p>
                                    {:else}
                                        <p class="text-xs text-muted-foreground">
                                            Set <code class="font-mono"
                                                >CosmosAccountResourceId</code
                                            > in app settings to enable.
                                        </p>
                                    {/if}
                                </div>
                            </div>
                        </div>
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
                            {#each usersStatus.data as user}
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
                                    <div
                                        class="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                                    >
                                        {formatNumber(selectedUserStats.data.activityCount)} activities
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
                <h2 class="text-2xl font-semibold mb-2">Jobs</h2>
                <p class="text-sm text-muted-foreground mb-4">
                    Trigger the admin job queues exposed by the backend.
                </p>

                <div class="grid gap-3 md:grid-cols-2">
                    {#each adminJobs as job}
                        <div class="rounded-lg border p-4">
                            <div class="flex items-start justify-between gap-3">
                                <div>
                                    <div class="flex items-center gap-2 font-medium">
                                        <job.icon class="h-4 w-4" />
                                        {job.label}
                                    </div>
                                    <p class="mt-1 text-sm text-muted-foreground">
                                        {job.description}
                                    </p>
                                </div>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onclick={() => triggerAdminJob(job)}
                                    disabled={loading}
                                >
                                    Run
                                </Button>
                            </div>
                        </div>
                    {/each}
                </div>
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
