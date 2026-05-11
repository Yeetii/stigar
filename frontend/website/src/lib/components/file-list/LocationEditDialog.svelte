<script lang="ts">
    import { Button } from '$lib/components/ui/button';
    import { Input } from '$lib/components/ui/input';
    import { Textarea } from '$lib/components/ui/textarea';
    import { Label } from '$lib/components/ui/label';
    import * as Dialog from '$lib/components/ui/dialog';
    import * as Select from '$lib/components/ui/select';
    import { Trash2 } from '@lucide/svelte';
    import { i18n } from '$lib/i18n.svelte';
    import { getSymbolKey, resolveWaypointSymbol, symbols } from '$lib/assets/symbols';

    function parseCoordinates(input: string): { lat: number; lon: number } | null {
        const trimmed = input.trim();
        if (!trimmed) return null;

        function dms(deg: number, min: number, sec: number, dir: string): number {
            const value = deg + min / 60 + sec / 3600;
            return dir === 'S' || dir === 'W' ? -value : value;
        }

        function isValidLatLon(lat: number, lon: number) {
            return (
                Number.isFinite(lat) &&
                Number.isFinite(lon) &&
                lat >= -90 &&
                lat <= 90 &&
                lon >= -180 &&
                lon <= 180
            );
        }

        const dmsMatch = trimmed.match(
            /(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+)[''′]\s*(\d+(?:[.,]\d+)?)["""″]\s*([EWew])/i
        );
        if (dmsMatch) {
            const lat = dms(
                +dmsMatch[1],
                +dmsMatch[2],
                +dmsMatch[3].replace(',', '.'),
                dmsMatch[4].toUpperCase()
            );
            const lon = dms(
                +dmsMatch[5],
                +dmsMatch[6],
                +dmsMatch[7].replace(',', '.'),
                dmsMatch[8].toUpperCase()
            );
            if (isValidLatLon(lat, lon)) return { lat, lon };
        }

        const dmMatch = trimmed.match(
            /(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([NSns])[,;\s]+(\d+)[°d]\s*(\d+(?:[.,]\d+)?)[''′]\s*([EWew])/i
        );
        if (dmMatch) {
            const lat = dms(
                +dmMatch[1],
                +dmMatch[2].replace(',', '.'),
                0,
                dmMatch[3].toUpperCase()
            );
            const lon = dms(
                +dmMatch[4],
                +dmMatch[5].replace(',', '.'),
                0,
                dmMatch[6].toUpperCase()
            );
            if (isValidLatLon(lat, lon)) return { lat, lon };
        }

        const decDirMatch = trimmed.match(
            /([NSns]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([NSns]?)\s*[,;\s]+\s*([EWew]?)\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*([EWew]?)/i
        );
        if (decDirMatch) {
            const latDir = (decDirMatch[1] || decDirMatch[3] || '').toUpperCase();
            const lonDir = (decDirMatch[4] || decDirMatch[6] || '').toUpperCase();
            let lat = +decDirMatch[2].replace(',', '.');
            let lon = +decDirMatch[5].replace(',', '.');
            if (latDir === 'S') lat = -Math.abs(lat);
            if (lonDir === 'W') lon = -Math.abs(lon);
            if (isValidLatLon(lat, lon)) return { lat, lon };
        }

        const parts = trimmed.replace(/[,;]/, ' ').trim().split(/\s+/);
        if (parts.length >= 2) {
            const lat = parseFloat(parts[0].replace(',', '.'));
            const lon = parseFloat(parts[1].replace(',', '.'));
            if (isValidLatLon(lat, lon)) return { lat, lon };
        }

        return null;
    }

    let {
        open = $bindable(false),
        title = 'Edit point of interest',
        initialName = '',
        initialDesc = '',
        initialCoordinates = '',
        initialSym = '',
        initialLink = '',
        initialImage = '',
        onSave,
        onDelete,
    }: {
        open: boolean;
        title?: string;
        initialName?: string;
        initialDesc?: string;
        initialCoordinates?: string;
        initialSym?: string;
        initialLink?: string;
        initialImage?: string;
        onSave: (values: {
            name: string;
            desc: string;
            coordinates: string;
            latitude: number;
            longitude: number;
            sym: string;
            link: string;
            image: string;
        }) => void;
        onDelete?: () => void;
    } = $props();

    let name = $state('');
    let desc = $state('');
    let coordinates = $state('');
    let coordinateError = $state(false);
    let sym = $state('');
    let link = $state('');
    let image = $state('');

    let symbolKey = $derived(getSymbolKey(sym));
    let resolvedSymbol = $derived(resolveWaypointSymbol(sym));

    let sortedSymbols = $derived(
        Object.entries(symbols).sort((a, b) =>
            i18n._(`gpx.symbol.${a[0]}`).localeCompare(i18n._(`gpx.symbol.${b[0]}`), i18n.lang)
        )
    );

    $effect(() => {
        if (open) {
            name = initialName;
            desc = initialDesc;
            coordinates = initialCoordinates;
            coordinateError = false;
            sym = initialSym;
            link = initialLink;
            image = initialImage ?? '';
        }
    });

    function save() {
        const parsedCoordinates = parseCoordinates(coordinates);
        if (!parsedCoordinates) {
            coordinateError = true;
            return;
        }

        coordinateError = false;
        onSave({
            name: name.trim(),
            desc: desc.trim(),
            coordinates: `${parsedCoordinates.lat.toFixed(6)}, ${parsedCoordinates.lon.toFixed(6)}`,
            latitude: parseFloat(parsedCoordinates.lat.toFixed(6)),
            longitude: parseFloat(parsedCoordinates.lon.toFixed(6)),
            sym: sym.trim(),
            link: link.trim(),
            image: image.trim(),
        });
        open = false;
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Trigger class="hidden" />
    <Dialog.Content class="sm:max-w-md">
        <Dialog.Header>
            <Dialog.Title>{title}</Dialog.Title>
        </Dialog.Header>
        <div class="flex flex-col gap-3">
            <div class="flex flex-col gap-1.5">
                <Label for="loc-name">{i18n._('menu.metadata.name')}</Label>
                <Input
                    id="loc-name"
                    bind:value={name}
                    autofocus
                    onkeydown={(e) => e.key === 'Enter' && save()}
                />
            </div>
            <div class="flex flex-col gap-1.5">
                <Label for="loc-desc">{i18n._('menu.metadata.description')}</Label>
                <Textarea id="loc-desc" bind:value={desc} class="min-h-8 h-16 py-1 px-3 text-sm" />
            </div>
            <div class="flex flex-col gap-1.5">
                <Label for="loc-coordinates">Coordinates</Label>
                <Input
                    id="loc-coordinates"
                    bind:value={coordinates}
                    class="h-8 font-mono text-xs {coordinateError ? 'border-destructive' : ''}"
                    onkeydown={(e) => e.key === 'Enter' && save()}
                />
                {#if coordinateError}
                    <p class="text-xs text-destructive">Could not parse coordinates</p>
                {/if}
            </div>
            <div class="flex flex-col gap-1.5">
                <Label for="loc-sym">{i18n._('toolbar.waypoint.icon')}</Label>
                <Select.Root bind:value={sym} type="single">
                    <Select.Trigger id="loc-sym" size="sm" class="w-full">
                        <span class="flex flex-row gap-1.5 items-center">
                            {#if symbolKey}
                                {#if symbols[symbolKey].icon}
                                    {@const Component = symbols[symbolKey].icon}
                                    <Component size="14" />
                                {/if}
                                {i18n._(`gpx.symbol.${symbolKey}`)}
                            {:else if resolvedSymbol?.emoji}
                                <span class="text-base leading-none">{resolvedSymbol.emoji}</span>
                            {:else if sym}
                                {sym}
                            {:else}
                                <span class="text-muted-foreground">—</span>
                            {/if}
                        </span>
                    </Select.Trigger>
                    <Select.Content class="max-h-60 overflow-y-scroll">
                        <Select.Item value="">
                            <span class="text-muted-foreground">— None —</span>
                        </Select.Item>
                        {#each sortedSymbols as [key, symbol]}
                            <Select.Item value={symbol.value}>
                                <span>
                                    {#if symbol.icon}
                                        {@const Component = symbol.icon}
                                        <Component size="14" class="inline-block align-sub" />
                                    {:else}
                                        <span class="w-4 inline-block"></span>
                                    {/if}
                                    {i18n._(`gpx.symbol.${key}`)}
                                </span>
                            </Select.Item>
                        {/each}
                    </Select.Content>
                </Select.Root>
            </div>
            <div class="flex flex-col gap-1.5">
                <Label for="loc-link">{i18n._('toolbar.waypoint.link')}</Label>
                <Input
                    id="loc-link"
                    bind:value={link}
                    class="h-8"
                    placeholder="https://"
                    onkeydown={(e) => e.key === 'Enter' && save()}
                />
            </div>
            <div class="flex flex-col gap-1.5">
                <Label for="loc-image">Image URL</Label>
                <Input
                    id="loc-image"
                    bind:value={image}
                    class="h-8"
                    placeholder="https://"
                    onkeydown={(e) => e.key === 'Enter' && save()}
                />
            </div>
        </div>
        <Dialog.Footer class="flex-row justify-end">
            {#if onDelete}
                <Button
                    variant="destructive"
                    class="mr-auto"
                    onclick={() => {
                        onDelete!();
                        open = false;
                    }}
                >
                    <Trash2 size="16" />
                    Delete
                </Button>
            {/if}
            <Button onclick={save}>{i18n._('menu.metadata.save')}</Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
