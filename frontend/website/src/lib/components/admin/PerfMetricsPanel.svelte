<script lang="ts">
    import { onMount } from 'svelte';
    import { toast } from 'svelte-sonner';
    import { AlertCircle, RefreshCw, Trash2 } from '@lucide/svelte';
    import { Button } from '#lib/components/ui/button/index.js';
    import { config } from '#lib/config.js';
    import { adminKey } from '#lib/stores/admin-key-store.js';
    import {
        buildPerfChartData,
        formatPerfBytes,
        formatPerfDuration,
        normalizePerfReportsResponse,
        summarizePerfReport,
        type PerfReportView,
    } from '#lib/logic/admin-perf.js';
    import PerfLineChart from '#lib/components/admin/PerfLineChart.svelte';

    let reports = $state<PerfReportView[]>([]);
    let loading = $state(false);
    let deleting = $state(false);
    let confirmingDelete = $state(false);
    let errorMessage = $state<string | null>(null);
    let selectedReportId = $state<number | null>(null);

    let selectedReport = $derived(
        reports.find((report) => report.id === selectedReportId) ?? reports[0] ?? null
    );
    let selectedSummary = $derived(selectedReport ? summarizePerfReport(selectedReport) : null);
    let chartData = $derived(selectedReport ? buildPerfChartData(selectedReport) : null);
    let selectedContext = $derived(
        selectedReport?.buckets[selectedReport.buckets.length - 1]?.context ?? null
    );
    let selectedBucketCount = $derived(selectedReport?.buckets.length ?? 0);

    function reportsEndpoint(): string {
        return `${config.apiUrl.replace(/\/+$/, '')}/manage/perf/reports`;
    }

    async function loadReports() {
        if (!$adminKey) {
            reports = [];
            return;
        }
        loading = true;
        errorMessage = null;
        try {
            const response = await fetch(`${reportsEndpoint()}?limit=200`, {
                headers: { 'x-admin-key': $adminKey },
            });
            if (response.status === 401) {
                throw new Error('Admin key was rejected by the backend.');
            }
            if (!response.ok) {
                throw new Error((await response.text()) || `HTTP ${response.status}`);
            }
            const normalized = normalizePerfReportsResponse(await response.json());
            reports = normalized;
            if (!normalized.some((report) => report.id === selectedReportId)) {
                selectedReportId = normalized[0]?.id ?? null;
            }
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Failed to load perf reports';
            toast.error(errorMessage);
        } finally {
            loading = false;
        }
    }

    async function deleteAllReports() {
        if (!$adminKey) return;
        deleting = true;
        try {
            const response = await fetch(reportsEndpoint(), {
                method: 'DELETE',
                headers: { 'x-admin-key': $adminKey },
            });
            if (!response.ok) {
                throw new Error((await response.text()) || `HTTP ${response.status}`);
            }
            reports = [];
            selectedReportId = null;
            confirmingDelete = false;
            toast.success('Deleted all performance reports');
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to delete reports';
            errorMessage = message;
            toast.error(message);
        } finally {
            deleting = false;
        }
    }

    function formatDateTime(value: string | null) {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
    }

    function formatTime(value: string) {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? value
            : date.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
              });
    }

    function formatNumber(value: number | null, suffix = '') {
        if (value === null || !Number.isFinite(value)) return '—';
        return `${Number.isInteger(value) ? value : value.toFixed(1)}${suffix}`;
    }

    function deviceSummary(report: PerfReportView) {
        const device = report.device;
        const parts = [
            `${device.viewportWidth}×${device.viewportHeight} @${device.devicePixelRatio}x`,
        ];
        if (device.hardwareConcurrency !== null) {
            parts.push(`${device.hardwareConcurrency} cores`);
        }
        if (device.deviceMemoryGb !== null) {
            parts.push(`${device.deviceMemoryGb} GB`);
        }
        if (device.coarsePointer) parts.push('touch');
        return parts.join(' · ');
    }

    function bucketContextLabel(bucket: PerfReportView['buckets'][number]) {
        const context = bucket.context;
        const parts = [context.basemap];
        if (context.zoom !== null) parts.push(`z${context.zoom}`);
        if (context.pitch !== null && context.pitch > 0) parts.push(`p${context.pitch}`);
        if (context.terrainActive) parts.push('terrain');
        if (context.showWeatherRadar) parts.push('radar');
        if (context.showExploredTrails) parts.push('explored');
        if (!context.visible) parts.push('hidden');
        return parts.join(' · ');
    }

    function topOperations(bucket: PerfReportView['buckets'][number]) {
        return Object.entries(bucket.operations)
            .sort(([, a], [, b]) => b.totalMs - a.totalMs)
            .slice(0, 3)
            .map(([name, stats]) => `${name} ×${stats.count} (${stats.totalMs.toFixed(1)}ms)`)
            .join(', ');
    }

    onMount(() => {
        if ($adminKey) {
            void loadReports();
        }
    });
</script>

<div class="border rounded-lg p-6 space-y-6">
    <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
            <h2 class="text-2xl font-semibold">Mobile performance</h2>
            <p class="text-sm text-muted-foreground">
                Client-reported frame timing, main-thread work, map rendering and device context
                from the app.
            </p>
        </div>
        <div class="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onclick={loadReports} disabled={loading}>
                <RefreshCw class="w-4 h-4 mr-2" />
                {loading ? 'Loading…' : 'Refresh'}
            </Button>
            {#if !confirmingDelete}
                <Button
                    variant="outline"
                    size="sm"
                    onclick={() => (confirmingDelete = true)}
                    disabled={deleting || reports.length === 0}
                >
                    <Trash2 class="w-4 h-4 mr-2" />
                    Delete all
                </Button>
            {:else}
                <Button
                    variant="destructive"
                    size="sm"
                    onclick={deleteAllReports}
                    disabled={deleting}
                >
                    {deleting ? 'Deleting…' : 'Confirm delete all'}
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    onclick={() => (confirmingDelete = false)}
                    disabled={deleting}
                >
                    Cancel
                </Button>
            {/if}
        </div>
    </div>

    {#if !$adminKey}
        <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            Enter the admin key to inspect performance reports.
        </div>
    {:else if errorMessage}
        <div
            class="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
            <AlertCircle class="h-4 w-4 mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
        </div>
    {/if}

    {#if $adminKey}
        <div class="text-sm text-muted-foreground">
            {reports.length} report{reports.length === 1 ? '' : 's'} loaded.
        </div>

        {#if reports.length > 0}
            <div class="overflow-x-auto rounded-lg border">
                <table class="w-full text-sm">
                    <thead class="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                        <tr>
                            <th class="px-3 py-2">Inspect</th>
                            <th class="px-3 py-2">Received</th>
                            <th class="px-3 py-2">Session</th>
                            <th class="px-3 py-2">Device</th>
                            <th class="px-3 py-2">Version</th>
                            <th class="px-3 py-2">Duration</th>
                            <th class="px-3 py-2">Avg FPS</th>
                            <th class="px-3 py-2">p95 gap</th>
                            <th class="px-3 py-2">Jank</th>
                            <th class="px-3 py-2">Renders/s</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#each reports as report (report.id)}
                            {@const summary = summarizePerfReport(report)}
                            <tr
                                class={report.id === selectedReport?.id
                                    ? 'border-t bg-muted/30'
                                    : 'border-t'}
                            >
                                <td class="px-3 py-2">
                                    <Button
                                        variant={report.id === selectedReport?.id
                                            ? 'default'
                                            : 'outline'}
                                        size="sm"
                                        onclick={() => (selectedReportId = report.id)}
                                    >
                                        #{report.id}
                                    </Button>
                                </td>
                                <td class="px-3 py-2 whitespace-nowrap">
                                    {formatDateTime(report.receivedAt)}
                                </td>
                                <td class="px-3 py-2 font-mono text-xs">
                                    {report.sessionId.slice(0, 8)}
                                </td>
                                <td class="px-3 py-2 whitespace-nowrap">
                                    {deviceSummary(report)}
                                </td>
                                <td class="px-3 py-2">{report.appVersion ?? '—'}</td>
                                <td class="px-3 py-2 whitespace-nowrap">
                                    {formatPerfDuration(summary.durationMs)}
                                </td>
                                <td class="px-3 py-2">{formatNumber(summary.avgFps)}</td>
                                <td class="px-3 py-2">
                                    {formatNumber(summary.p95FrameGapMs, ' ms')}
                                </td>
                                <td class="px-3 py-2">{formatNumber(summary.jankPct, '%')}</td>
                                <td class="px-3 py-2">
                                    {formatNumber(summary.mapRendersPerSec)}
                                </td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        {:else if !loading}
            <div class="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                No performance reports received yet. Open the app on a phone and interact with the
                map; reports upload every 30 seconds.
            </div>
        {/if}

        {#if selectedReport && selectedSummary && chartData}
            <div class="space-y-4 border-t pt-6">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                        <h3 class="text-xl font-semibold">
                            Report #{selectedReport.id}
                            <span class="font-mono text-sm text-muted-foreground">
                                {selectedReport.sessionId}
                            </span>
                        </h3>
                        <p class="text-sm text-muted-foreground">
                            {formatDateTime(selectedReport.startedAt)} → {formatDateTime(
                                selectedReport.endedAt
                            )} · {selectedBucketCount} bucket{selectedBucketCount === 1 ? '' : 's'}
                            · {formatPerfDuration(selectedSummary.durationMs)}
                            of which {formatPerfDuration(selectedSummary.visibleMs)} visible
                        </p>
                    </div>
                    {#if selectedReport.appVersion}
                        <span class="text-xs text-muted-foreground">
                            app {selectedReport.appVersion}
                        </span>
                    {/if}
                </div>

                <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">Avg FPS</div>
                        <div class="mt-1 text-2xl font-semibold">
                            {formatNumber(selectedSummary.avgFps)}
                        </div>
                        <div class="text-xs text-muted-foreground">
                            {selectedSummary.sampledFrames} sampled frames
                        </div>
                    </div>
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">p95 frame gap</div>
                        <div class="mt-1 text-2xl font-semibold">
                            {formatNumber(selectedSummary.p95FrameGapMs, ' ms')}
                        </div>
                        <div class="text-xs text-muted-foreground">
                            {formatNumber(selectedSummary.jankPct, '%')} jank (&gt;50ms)
                        </div>
                    </div>
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">Map renders</div>
                        <div class="mt-1 text-2xl font-semibold">
                            {formatNumber(selectedSummary.mapRendersPerSec, '/s')}
                        </div>
                        <div class="text-xs text-muted-foreground">
                            {selectedSummary.mapRenders} total
                        </div>
                    </div>
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">Long tasks</div>
                        <div class="mt-1 text-2xl font-semibold">
                            {formatNumber(selectedSummary.longTaskMsPerMin, ' ms/min')}
                        </div>
                        <div class="text-xs text-muted-foreground">
                            {selectedSummary.longTaskCount} tasks · {formatNumber(
                                selectedSummary.longTaskTotalMs,
                                ' ms'
                            )}
                        </div>
                    </div>
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">Viewport</div>
                        <div class="mt-1 text-lg font-semibold">
                            {selectedReport.device.viewportWidth}×{selectedReport.device
                                .viewportHeight}
                        </div>
                        <div class="text-xs text-muted-foreground">
                            DPR {selectedReport.device.devicePixelRatio} · screen {selectedReport
                                .device.screenWidth}×{selectedReport.device.screenHeight}
                        </div>
                    </div>
                    <div class="rounded-lg border p-4">
                        <div class="text-xs uppercase text-muted-foreground">Hardware</div>
                        <div class="mt-1 text-lg font-semibold">
                            {selectedReport.device.hardwareConcurrency ?? '—'} cores
                        </div>
                        <div class="text-xs text-muted-foreground">
                            {selectedReport.device.deviceMemoryGb !== null
                                ? `${selectedReport.device.deviceMemoryGb} GB memory`
                                : 'memory n/a'}{selectedReport.device.batterySupported
                                ? ' · battery yes'
                                : ''}
                        </div>
                    </div>
                </div>

                <div class="grid gap-4 lg:grid-cols-2">
                    <div class="rounded-lg border p-4">
                        <h4 class="font-medium">Frame rate</h4>
                        <PerfLineChart
                            labels={chartData.labels}
                            series={chartData.frameSeries}
                            yTitle="FPS"
                        />
                    </div>
                    <div class="rounded-lg border p-4">
                        <h4 class="font-medium">Map activity &amp; main-thread work</h4>
                        <PerfLineChart
                            labels={chartData.labels}
                            series={chartData.activitySeries}
                            yTitle="per second"
                        />
                    </div>
                </div>

                <div class="grid gap-4 lg:grid-cols-2">
                    <div class="rounded-lg border p-4">
                        <h4 class="mb-2 font-medium">Device</h4>
                        <dl class="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
                            <dt class="text-muted-foreground">User agent</dt>
                            <dd class="break-all text-xs">
                                {selectedReport.device.userAgent || '—'}
                            </dd>
                            <dt class="text-muted-foreground">Platform</dt>
                            <dd>{selectedReport.device.platform || '—'}</dd>
                            <dt class="text-muted-foreground">WebGL renderer</dt>
                            <dd class="break-all text-xs">
                                {selectedReport.device.webglRenderer ?? '—'}
                                {#if selectedReport.device.webglVendor}
                                    <span class="text-muted-foreground">
                                        ({selectedReport.device.webglVendor})
                                    </span>
                                {/if}
                            </dd>
                            <dt class="text-muted-foreground">Input</dt>
                            <dd>
                                {selectedReport.device.touchPoints} touch points ·
                                {selectedReport.device.coarsePointer ? 'coarse' : 'fine'} pointer
                                {#if selectedReport.device.reducedMotion}
                                    · reduced motion
                                {/if}
                            </dd>
                            <dt class="text-muted-foreground">Display mode</dt>
                            <dd>
                                {selectedReport.device.standaloneDisplayMode
                                    ? 'standalone PWA'
                                    : 'browser'}
                            </dd>
                        </dl>
                    </div>

                    <div class="rounded-lg border p-4">
                        <h4 class="mb-2 font-medium">Latest bucket context</h4>
                        {#if selectedContext}
                            <dl class="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
                                <dt class="text-muted-foreground">Path</dt>
                                <dd class="font-mono text-xs">{selectedContext.path || '—'}</dd>
                                <dt class="text-muted-foreground">Basemap</dt>
                                <dd>{selectedContext.basemap}</dd>
                                <dt class="text-muted-foreground">Overlays</dt>
                                <dd>
                                    {selectedContext.activeOverlayPackages.length > 0
                                        ? selectedContext.activeOverlayPackages.join(', ')
                                        : 'none'}
                                </dd>
                                <dt class="text-muted-foreground">Terrain</dt>
                                <dd>
                                    {selectedContext.terrainActive
                                        ? selectedContext.terrainSource
                                        : 'off'}
                                </dd>
                                <dt class="text-muted-foreground">Layers</dt>
                                <dd>
                                    radar {selectedContext.showWeatherRadar ? 'on' : 'off'} · explored
                                    trails {selectedContext.showExploredTrails ? 'on' : 'off'} · peaks
                                    {selectedContext.showPeaks ? 'on' : 'off'}
                                    · protected {selectedContext.showProtectedAreas ? 'on' : 'off'}
                                </dd>
                                <dt class="text-muted-foreground">Camera</dt>
                                <dd>
                                    zoom {formatNumber(selectedContext.zoom)} · pitch
                                    {formatNumber(selectedContext.pitch)}° · bearing
                                    {formatNumber(selectedContext.bearing)}° ·
                                    {selectedContext.projection ?? '—'}
                                </dd>
                                <dt class="text-muted-foreground">Runtime</dt>
                                <dd>
                                    {selectedContext.visible ? 'visible' : 'hidden'} ·
                                    {selectedContext.online ? 'online' : 'offline'} · SW
                                    {selectedContext.serviceWorkerControlled
                                        ? 'active'
                                        : 'not controlling'}
                                </dd>
                            </dl>
                        {:else}
                            <p class="text-sm text-muted-foreground">
                                No bucket context available.
                            </p>
                        {/if}
                    </div>
                </div>

                {#if selectedSummary.operations.length > 0}
                    <div class="rounded-lg border p-4">
                        <h4 class="mb-2 font-medium">Instrumented operations (selected report)</h4>
                        <div class="overflow-x-auto">
                            <table class="w-full text-sm">
                                <thead class="text-left text-xs uppercase text-muted-foreground">
                                    <tr>
                                        <th class="px-2 py-1">Operation</th>
                                        <th class="px-2 py-1">Count</th>
                                        <th class="px-2 py-1">Total ms</th>
                                        <th class="px-2 py-1">Max ms</th>
                                        <th class="px-2 py-1">ms/s</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {#each selectedSummary.operations as operation (operation.name)}
                                        <tr class="border-t">
                                            <td class="px-2 py-1 font-mono text-xs">
                                                {operation.name}
                                            </td>
                                            <td class="px-2 py-1">{operation.count}</td>
                                            <td class="px-2 py-1">
                                                {formatNumber(operation.totalMs)}
                                            </td>
                                            <td class="px-2 py-1">
                                                {formatNumber(operation.maxMs)}
                                            </td>
                                            <td class="px-2 py-1">
                                                {formatNumber(operation.msPerSec)}
                                            </td>
                                        </tr>
                                    {/each}
                                </tbody>
                            </table>
                        </div>
                    </div>
                {/if}

                <div class="rounded-lg border p-4">
                    <h4 class="mb-2 font-medium">Buckets</h4>
                    <div class="overflow-x-auto">
                        <table class="w-full text-xs">
                            <thead class="text-left uppercase text-muted-foreground">
                                <tr>
                                    <th class="px-2 py-1">Time</th>
                                    <th class="px-2 py-1">Dur</th>
                                    <th class="px-2 py-1">Context</th>
                                    <th class="px-2 py-1">Frames</th>
                                    <th class="px-2 py-1">FPS p50</th>
                                    <th class="px-2 py-1">FPS p95</th>
                                    <th class="px-2 py-1">Jank</th>
                                    <th class="px-2 py-1">Renders</th>
                                    <th class="px-2 py-1">Long tasks</th>
                                    <th class="px-2 py-1">Input</th>
                                    <th class="px-2 py-1">Memory / battery</th>
                                    <th class="px-2 py-1">Top operations</th>
                                </tr>
                            </thead>
                            <tbody>
                                {#each selectedReport.buckets as bucket (bucket.start)}
                                    <tr class="border-t">
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {formatTime(bucket.start)}
                                        </td>
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {formatPerfDuration(bucket.durationMs)}
                                        </td>
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {bucketContextLabel(bucket)}
                                        </td>
                                        <td class="px-2 py-1">{bucket.frames.count}</td>
                                        <td class="px-2 py-1">
                                            {bucket.frames.p50 > 0
                                                ? (1000 / bucket.frames.p50).toFixed(1)
                                                : '—'}
                                        </td>
                                        <td class="px-2 py-1">
                                            {bucket.frames.p95 > 0
                                                ? (1000 / bucket.frames.p95).toFixed(1)
                                                : '—'}
                                        </td>
                                        <td class="px-2 py-1">
                                            {bucket.frames.count > 0
                                                ? `${((bucket.frames.jank50 / bucket.frames.count) * 100).toFixed(1)}%`
                                                : '—'}
                                        </td>
                                        <td class="px-2 py-1">
                                            {bucket.map.renders}
                                            <span class="text-muted-foreground">
                                                ({bucket.map.moveEvents} move)
                                            </span>
                                        </td>
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {bucket.longTasks.count} ·
                                            {bucket.longTasks.totalMs.toFixed(1)}ms
                                        </td>
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {bucket.interactions.pointer +
                                                bucket.interactions.key +
                                                bucket.interactions.wheel}
                                        </td>
                                        <td class="px-2 py-1 whitespace-nowrap">
                                            {#if bucket.memory}
                                                {formatPerfBytes(bucket.memory.usedJSHeapSize)}
                                            {:else}
                                                —
                                            {/if}
                                            {#if bucket.battery}
                                                · {Math.round(bucket.battery.level * 100)}%
                                                {bucket.battery.charging ? '⚡' : ''}
                                            {/if}
                                        </td>
                                        <td
                                            class="px-2 py-1 max-w-xs truncate"
                                            title={topOperations(bucket)}
                                        >
                                            {topOperations(bucket) || '—'}
                                        </td>
                                    </tr>
                                {/each}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        {/if}
    {/if}
</div>
