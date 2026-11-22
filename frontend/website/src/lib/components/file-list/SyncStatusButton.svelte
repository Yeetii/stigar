<script lang="ts">
    import { buttonVariants } from '#lib/components/ui/button/index.js';
    import * as Popover from '#lib/components/ui/popover/index.js';
    import SyncStateIcon from '#lib/components/file-list/SyncStateIcon.svelte';
    import type { GPXFile } from 'gpx';
    import { formatSyncClientSource, isCurrentSyncClient } from '#lib/logic/sync-client-state.js';
    import { fileStateCollection } from '#lib/logic/file-state.js';
    import { library } from '#lib/logic/library.js';
    import { getSyncOverview } from '#lib/logic/sync-status.js';
    import { settings } from '#lib/logic/settings.js';
    import * as Switch from '#lib/components/ui/switch/index.js';
    import { syncClientState } from '#lib/stores/sync-client-state-store.js';
    import { activeSession } from '#lib/stores/session-store.js';
    import { syncMetadata } from '#lib/stores/sync-metadata-store.js';

    const cloudSyncEnabled = settings.cloudSyncEnabled;

    let files = $state<GPXFile[]>([]);

    $effect(() => {
        const fileStateMap = $fileStateCollection;
        const unsubscribeById = new Map<string, () => void>();
        const nextFiles = new Map<string, GPXFile>();

        const syncFiles = () => {
            files = Array.from(nextFiles.values());
        };

        fileStateMap.forEach((fileState, fileId) => {
            unsubscribeById.set(
                fileId,
                fileState.subscribe((value) => {
                    if (value?.file) {
                        nextFiles.set(fileId, value.file);
                    } else {
                        nextFiles.delete(fileId);
                    }
                    syncFiles();
                })
            );
        });

        syncFiles();

        return () => {
            unsubscribeById.forEach((unsubscribe) => unsubscribe());
        };
    });

    let poiCount = $derived(Object.keys($library.locations).length);
    let overview = $derived(getSyncOverview(files, poiCount, $syncMetadata, $activeSession));
    let displayState = $derived($cloudSyncEnabled ? overview.state : 'offline');
    let buttonLabel = $derived.by(() => {
        if (!$cloudSyncEnabled) {
            return 'Sync is paused';
        }

        if (overview.state === 'offline') {
            return 'Sync unavailable';
        }

        if (overview.state === 'pending') {
            return 'Changes waiting to sync';
        }

        return 'All changes synced';
    });
    let lastSyncedLabel = $derived.by(() => {
        const timestamp = $syncClientState?.syncedAt ?? overview.lastSyncedAt;

        if (timestamp <= 0) {
            return 'Not synced yet';
        }

        return new Date(timestamp).toLocaleString();
    });
    let lastSyncSource = $derived(formatSyncClientSource($syncClientState));
    let lastSyncSourceCaption = $derived.by(() => {
        if (!$syncClientState) {
            return 'This appears after the first cloud sync.';
        }

        return isCurrentSyncClient($syncClientState)
            ? 'This device performed the latest cloud sync.'
            : 'Another device performed the latest cloud sync.';
    });
</script>

<Popover.Root>
    <Popover.Trigger
        class={buttonVariants({
            variant: 'ghost',
            size: 'icon-sm',
            class: 'text-muted-foreground hover:text-foreground',
        })}
        aria-label="Sync status"
        title="Sync status"
    >
        <SyncStateIcon state={displayState} label={buttonLabel} side="bottom" size={16} />
    </Popover.Trigger>
    <Popover.Content side="bottom" align="end" class="w-64 p-3">
        <div class="flex items-center gap-3">
            <SyncStateIcon
                state={displayState}
                label={buttonLabel}
                side="bottom"
                size={16}
                showTooltip={false}
            />
            <div class="min-w-0 flex-1">
                <p class="text-sm font-medium">Cloud sync</p>
                <p class="text-xs text-muted-foreground">{buttonLabel}</p>
            </div>
            <Switch.Root
                bind:checked={$cloudSyncEnabled}
                aria-label="Cloud sync"
                title={$cloudSyncEnabled ? 'Turn cloud sync off' : 'Turn cloud sync on'}
            />
        </div>
        <div class="mt-3 space-y-2 text-sm">
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">Connection</span>
                <span>{$activeSession ? 'Connected' : 'Disconnected'}</span>
            </div>
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">Routes</span>
                <span>{overview.routes.synced}/{overview.routes.total} synced</span>
            </div>
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">Routes pending</span>
                <span>{overview.routes.pending}</span>
            </div>
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">Points of interest</span>
                <span>{overview.pois.synced}/{overview.pois.total} synced</span>
            </div>
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">POIs pending</span>
                <span>{overview.pois.pending}</span>
            </div>
            <div class="flex items-center justify-between gap-4 border-t pt-2">
                <span class="text-muted-foreground">Last cloud sync</span>
                <span class="max-w-[9rem] text-right text-xs">{lastSyncedLabel}</span>
            </div>
            <div class="flex items-start justify-between gap-4">
                <span class="text-muted-foreground">Last synced from</span>
                <span class="max-w-[9rem] text-right text-xs">{lastSyncSource}</span>
            </div>
            <div class="flex items-center justify-between gap-4">
                <span class="text-muted-foreground">IP address</span>
                <span class="max-w-[9rem] text-right text-xs"
                    >{$syncClientState?.ipAddress ?? 'Unavailable'}</span
                >
            </div>
            <p class="border-t pt-2 text-xs text-muted-foreground">{lastSyncSourceCaption}</p>
        </div>
    </Popover.Content>
</Popover.Root>
