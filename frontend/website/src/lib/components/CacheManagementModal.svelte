<script lang="ts">
    import * as Dialog from '$lib/components/ui/dialog';
    import { Button } from '$lib/components/ui/button';
    import { Database as DatabaseIcon, RefreshCcw, Trash2 } from '@lucide/svelte';
    import { db } from '$lib/db';
    import type Dexie from 'dexie';
    import { toast } from 'svelte-sonner';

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
    let loading = $state(false);
    let error = $state<string | null>(null);
    let wipingStoreNames = $state<Set<string>>(new Set());

    $effect(() => {
        if (open) {
            void refreshStores();
        } else {
            error = null;
        }
    });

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
</script>

<Dialog.Root bind:open>
    <Dialog.Content class="sm:max-w-4xl max-h-[85dvh] flex flex-col">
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

        <div class="flex justify-end">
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
