<script lang="ts">
    import * as Dialog from '#lib/components/ui/dialog/index.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Database as DatabaseIcon, RefreshCcw, Trash2 } from '@lucide/svelte';
    import { db } from '#lib/db.js';
    import type Dexie from 'dexie';
    import { toast } from 'svelte-sonner';
    import { liveQuery } from 'dexie';
    import { onDestroy, onMount } from 'svelte';
    import { settings } from '#lib/logic/settings.js';
    import {
        createOfflineBasemapPlan,
        deleteOfflineBasemapPack,
        getOfflineBasemapPackForBasemap,
        offlineTileSelection,
        refreshOfflineBasemapPack,
        retryOfflineBasemapPack,
        saveAndDownloadOfflineBasemapPack,
        startOfflineTileSelectionForBasemap,
        type OfflineMapPack,
    } from '#lib/logic/offline-basemaps.js';
    import { i18n } from '#lib/i18n.svelte.js';

    let { open = $bindable(false) }: { open?: boolean } = $props();

    type StoreInfo = {
        name: string;
        itemCount: number;
        sizeBytes: number;
        schema: string;
        schemaVersion: number;
    };

    const textEncoder = new TextEncoder();

    let stores = $state<StoreInfo[]>([]);
    let offlinePacks = $state<OfflineMapPack[]>([]);
    let loading = $state(false);
    let error = $state<string | null>(null);
    let wipingStoreNames = $state<Set<string>>(new Set());
    let creatingOfflinePack = $state(false);
    let editingOfflinePackBasemapId = $state<string | null>(null);
    let handledTileSelectionCompletion = $state(0);
    let currentBasemapOfflinePack = $state<OfflineMapPack | undefined>();
    let currentBasemapPackLoaded = $state(false);

    const currentBasemap = settings.currentBasemap;

    let offlinePacksSubscription: { unsubscribe: () => void } | undefined;

    onMount(() => {
        offlinePacksSubscription = liveQuery(() => db.offlinemappacks.toArray()).subscribe({
            next: setOfflinePacks,
            error: (cause) => {
                error =
                    cause instanceof Error
                        ? `Failed to load offline map packs: ${cause.message}`
                        : 'Failed to load offline map packs.';
            },
        });

        void refreshOfflinePacks();
    });

    onDestroy(() => {
        offlinePacksSubscription?.unsubscribe();
    });

    $effect(() => {
        if (open) {
            void refreshOfflinePacks();
            void refreshStores();
        } else {
            error = null;
        }
    });

    $effect(() => {
        const completedAt = $offlineTileSelection.completedAt;
        if (completedAt === 0 || completedAt === handledTileSelectionCompletion) return;
        handledTileSelectionCompletion = completedAt;
        editingOfflinePackBasemapId = $offlineTileSelection.basemapId ?? null;
        open = true;
        void createSelectedTileOfflinePack();
    });

    $effect(() => {
        void refreshCurrentBasemapOfflinePack(
            $currentBasemap,
            offlinePacks.map((pack) => `${pack.basemapId}:${pack.updatedAt}`).join('|')
        );
    });

    function setOfflinePacks(packs: OfflineMapPack[]) {
        offlinePacks = [...packs].sort((a, b) => b.createdAt - a.createdAt);
    }

    async function refreshOfflinePacks() {
        try {
            setOfflinePacks(await db.offlinemappacks.toArray());
        } catch (cause) {
            error =
                cause instanceof Error
                    ? `Failed to load offline map packs: ${cause.message}`
                    : 'Failed to load offline map packs.';
        }
    }

    async function refreshCurrentBasemapOfflinePack(basemapId: string, _packKey = '') {
        currentBasemapPackLoaded = false;
        const pack = await getOfflineBasemapPackForBasemap(basemapId);
        if (basemapId !== $currentBasemap) return;
        currentBasemapOfflinePack = pack;
        currentBasemapPackLoaded = true;
    }

    function estimateSize(value: unknown, seen = new WeakSet<object>()): number {
        if (value === null || value === undefined) return 0;
        if (typeof value === 'string') return textEncoder.encode(value).length;
        if (typeof value === 'number') return 8;
        if (typeof value === 'boolean') return 4;
        if (typeof value === 'bigint') return 8;
        if (value instanceof Date) return 8;
        if (value instanceof ArrayBuffer) return value.byteLength;
        if (ArrayBuffer.isView(value)) return value.byteLength;
        if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size;

        if (typeof value !== 'object') return 0;
        if (seen.has(value)) return 0;
        seen.add(value);

        if (Array.isArray(value)) {
            return value.reduce((sum, item) => sum + estimateSize(item, seen), 0);
        }

        if (value instanceof Map) {
            let size = 0;
            for (const [key, item] of value.entries()) {
                size += estimateSize(key, seen);
                size += estimateSize(item, seen);
            }
            return size;
        }

        if (value instanceof Set) {
            let size = 0;
            for (const item of value.values()) {
                size += estimateSize(item, seen);
            }
            return size;
        }

        let size = 0;
        for (const [key, item] of Object.entries(value)) {
            size += textEncoder.encode(key).length;
            size += estimateSize(item, seen);
        }
        return size;
    }

    function getSchemaDescription(table: Dexie.Table<unknown, unknown>): string {
        const primaryKey = table.schema.primKey?.src || 'none';
        const indexes = table.schema.indexes.map((index) => index.src).filter(Boolean);
        return indexes.length > 0
            ? `${primaryKey}; indexes: ${indexes.join(', ')}`
            : `${primaryKey}; indexes: none`;
    }

    function formatBytes(bytes: number): string {
        const abs = Math.abs(bytes);
        if (abs < 1024) {
            return `${bytes} B`;
        }

        const units = ['KB', 'MB', 'GB', 'TB'];
        let value = bytes;
        let unitIndex = -1;

        do {
            value /= 1024;
            unitIndex += 1;
        } while (Math.abs(value) >= 1024 && unitIndex < units.length - 1);

        return `${value.toFixed(2)} ${units[unitIndex]}`;
    }

    async function estimateTableSize(table: Dexie.Table<unknown, unknown>): Promise<number> {
        let sizeBytes = 0;
        await table.each((item) => {
            sizeBytes += estimateSize(item);
        });
        return sizeBytes;
    }

    async function refreshStores() {
        loading = true;
        error = null;

        try {
            const schemaVersion = Math.trunc(db.verno);
            const nextStores = await Promise.all(
                db.tables.map(async (table) => {
                    const [itemCount, sizeBytes] = await Promise.all([
                        table.count(),
                        estimateTableSize(table),
                    ]);
                    return {
                        name: table.name,
                        itemCount,
                        sizeBytes,
                        schema: getSchemaDescription(table),
                        schemaVersion,
                    };
                })
            );

            stores = nextStores.sort((a, b) => a.name.localeCompare(b.name));
        } catch (cause) {
            error = cause instanceof Error ? cause.message : 'Failed to inspect IndexedDB caches.';
        } finally {
            loading = false;
        }
    }

    async function wipeStore(name: string) {
        const nextWiping = new Set(wipingStoreNames);
        nextWiping.add(name);
        wipingStoreNames = nextWiping;

        try {
            await db.table(name).clear();
            toast.success(`Cleared ${name} cache`);
            await refreshStores();
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Unknown error';
            toast.error(`Failed to clear ${name}: ${message}`);
        } finally {
            const updatedWiping = new Set(wipingStoreNames);
            updatedWiping.delete(name);
            wipingStoreNames = updatedWiping;
        }
    }

    async function createSelectedTileOfflinePack() {
        if ($offlineTileSelection.minZoom > $offlineTileSelection.maxZoom) {
            toast.error('Min zoom must be less than or equal to max zoom.');
            return;
        }

        creatingOfflinePack = true;
        try {
            const plan = await createOfflineBasemapPlan({
                basemapId: editingOfflinePackBasemapId ?? $offlineTileSelection.basemapId,
                minZoom: $offlineTileSelection.minZoom,
                maxZoom: $offlineTileSelection.maxZoom,
            });
            offlinePacks = [plan.pack, ...offlinePacks.filter((pack) => pack.id !== plan.pack.id)];
            for (const warning of plan.warnings) {
                toast.warning(warning);
            }
            await saveAndDownloadOfflineBasemapPack(plan);
            await refreshOfflinePacks();
            editingOfflinePackBasemapId = null;
            toast.success(`Started caching ${plan.pack.resourceCount} basemap resources`);
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : 'Failed to create offline map pack.';
            toast.error(message);
        } finally {
            creatingOfflinePack = false;
        }
    }

    async function removeOfflinePack(pack: OfflineMapPack) {
        try {
            await deleteOfflineBasemapPack(pack);
            await refreshOfflinePacks();
            toast.success(`Deleted ${getOfflinePackName(pack)}`);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Unknown error';
            toast.error(`Failed to delete ${getOfflinePackName(pack)}: ${message}`);
        }
    }

    async function retryOfflinePack(pack: OfflineMapPack) {
        try {
            await retryOfflineBasemapPack(pack);
            await refreshOfflinePacks();
            toast.success(`Restarted ${getOfflinePackName(pack)}`);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Unknown error';
            toast.error(`Failed to restart ${getOfflinePackName(pack)}: ${message}`);
        }
    }

    async function refreshOfflinePack(pack: OfflineMapPack) {
        try {
            await refreshOfflineBasemapPack(pack);
            await refreshOfflinePacks();
            toast.success(`Refreshing ${getOfflinePackName(pack)}`);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Unknown error';
            toast.error(`Failed to refresh ${getOfflinePackName(pack)}: ${message}`);
        }
    }

    async function startTileSelection() {
        const { basemapId } = await startOfflineTileSelectionForBasemap($currentBasemap);
        editingOfflinePackBasemapId = basemapId;
        open = false;
    }

    async function startTileSelectionForPack(pack: OfflineMapPack) {
        await startOfflineTileSelectionForBasemap(pack.basemapId);
        editingOfflinePackBasemapId = pack.basemapId;
        open = false;
    }

    function getOfflinePackName(pack: OfflineMapPack) {
        return i18n._(`layers.label.${pack.basemapId}`, pack.name);
    }

    function formatUpdatedAt(pack: OfflineMapPack) {
        return i18n.df.format(new Date(pack.updatedAt));
    }

    function formatMegabytes(bytes: number) {
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Content
        class="w-[calc(100vw-1rem)] sm:max-w-4xl max-h-[85dvh] flex flex-col overflow-y-auto p-3 sm:p-6"
    >
        <Dialog.Header>
            <Dialog.Title class="flex items-center gap-2">
                <DatabaseIcon size={18} />
                Cache management
            </Dialog.Title>
            <Dialog.Description>
                Inspect IndexedDB object stores, estimated storage use, and clear each cache
                individually.
            </Dialog.Description>
        </Dialog.Header>

        <div class="rounded-md border p-3 min-w-0">
            <div class="flex flex-col gap-3">
                <div>
                    <h3 class="font-medium">Offline basemap packs</h3>
                    <p class="text-sm text-muted-foreground">
                        Cache the current basemap for selected z12 map tiles. Existing
                        IndexedDB-backed layers keep using their own caches.
                    </p>
                </div>
                {#if currentBasemapPackLoaded && !currentBasemapOfflinePack}
                    <div class="flex justify-end">
                        <Button
                            variant="outline"
                            size="sm"
                            onclick={() => {
                                void startTileSelection();
                            }}
                            disabled={creatingOfflinePack}
                        >
                            Add current basemap
                        </Button>
                    </div>
                {/if}
                {#if creatingOfflinePack}
                    <p class="text-sm text-muted-foreground">
                        Preparing {$offlineTileSelection.tiles.length} selected tiles...
                    </p>
                {/if}
                <div class="grid gap-2">
                    {#if offlinePacks.length === 0}
                        <div class="rounded-md border p-3 text-sm text-muted-foreground">
                            No offline basemap packs yet.
                        </div>
                    {/if}
                    {#each offlinePacks as pack}
                        <article class="rounded-md border px-3 py-1.5 text-sm">
                            <div
                                class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                            >
                                <div class="min-w-0 space-y-1">
                                    <div class="font-medium">{getOfflinePackName(pack)}</div>
                                    <div
                                        class="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground"
                                    >
                                        <span>{pack.minZoom}-{pack.maxZoom}</span>
                                        <span>
                                            {pack.selectedTiles?.length ?? 0} @ z{pack.selectionZoom ??
                                                12}
                                        </span>
                                        <span>{pack.cachedResourceCount}/{pack.resourceCount}</span>
                                        <span>{formatMegabytes(pack.actualBytes)}</span>
                                        <span>Updated {formatUpdatedAt(pack)}</span>
                                    </div>
                                </div>
                                <div class="flex flex-wrap justify-end gap-1.5 sm:ml-auto">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onclick={() => {
                                            void startTileSelectionForPack(pack);
                                        }}
                                        disabled={creatingOfflinePack}
                                    >
                                        Select tiles
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onclick={() => {
                                            void refreshOfflinePack(pack);
                                        }}
                                        disabled={!pack.selectedTiles ||
                                            pack.selectedTiles.length === 0}
                                    >
                                        Refresh
                                    </Button>
                                    {#if pack.status === 'pending' || pack.status === 'failed'}
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onclick={() => {
                                                void retryOfflinePack(pack);
                                            }}
                                        >
                                            Retry
                                        </Button>
                                    {/if}
                                    <Button
                                        variant="destructive"
                                        size="sm"
                                        onclick={() => {
                                            void removeOfflinePack(pack);
                                        }}
                                    >
                                        <Trash2 size={14} />
                                        Delete
                                    </Button>
                                </div>
                            </div>

                            {#if pack.error}
                                <div class="mt-2 text-xs text-destructive">{pack.error}</div>
                            {/if}
                        </article>
                    {/each}
                </div>
            </div>
        </div>

        <div class="flex justify-end mt-4">
            <Button
                variant="outline"
                size="sm"
                onclick={() => {
                    void refreshStores();
                }}
                disabled={loading}
            >
                <RefreshCcw size={14} />
                Refresh
            </Button>
        </div>

        <div class="mt-3 overflow-auto rounded-md border">
            <table class="w-full text-sm">
                <thead class="bg-muted/40 text-left">
                    <tr>
                        <th class="p-2 font-medium">Store</th>
                        <th class="p-2 font-medium">Items</th>
                        <th class="p-2 font-medium">Size</th>
                        <th class="p-2 font-medium">Schema</th>
                        <th class="p-2 font-medium">Schema version</th>
                        <th class="p-2 font-medium text-right">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    {#if stores.length === 0 && !loading && !error}
                        <tr>
                            <td colspan={6} class="p-3 text-muted-foreground"
                                >No IndexedDB stores found.</td
                            >
                        </tr>
                    {/if}

                    {#each stores as store}
                        <tr class="border-t align-top">
                            <td class="p-2 font-mono">{store.name}</td>
                            <td class="p-2">{store.itemCount}</td>
                            <td class="p-2">
                                <div>{store.sizeBytes} B</div>
                                <div class="text-xs text-muted-foreground">
                                    {formatBytes(store.sizeBytes)}
                                </div>
                            </td>
                            <td class="p-2 font-mono text-xs break-all">{store.schema}</td>
                            <td class="p-2">{store.schemaVersion}</td>
                            <td class="p-2 text-right">
                                <Button
                                    variant="destructive"
                                    size="sm"
                                    onclick={() => {
                                        void wipeStore(store.name);
                                    }}
                                    disabled={wipingStoreNames.has(store.name) || loading}
                                >
                                    <Trash2 size={14} />
                                    {wipingStoreNames.has(store.name) ? 'Wiping...' : 'Wipe'}
                                </Button>
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>

        {#if loading}
            <p class="mt-2 text-sm text-muted-foreground">Reading IndexedDB cache metadata…</p>
        {/if}

        {#if error}
            <p class="mt-2 text-sm text-destructive">{error}</p>
        {/if}
    </Dialog.Content>
</Dialog.Root>
