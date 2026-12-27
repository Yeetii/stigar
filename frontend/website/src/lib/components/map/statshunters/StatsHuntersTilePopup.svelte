<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';

    type StatsHuntersTilePopupItem = {
        _type: 'statshunters-tile';
        x: number;
        y: number;
        z: number;
        lat: number;
        lon: number;
        clusterSize: number;
        connectedTileCount: number;
        maxSquareSize: number;
        maxSquareTileCount: number;
    };

    let { tile }: { tile: PopupItem<StatsHuntersTilePopupItem> } = $props();

    const rows = $derived.by(() => [
        [
            'Cluster size',
            `${tile.item.clusterSize} ${tile.item.clusterSize === 1 ? 'tile' : 'tiles'}`,
        ],
        [
            'Connected tiles',
            `${tile.item.connectedTileCount} ${tile.item.connectedTileCount === 1 ? 'tile' : 'tiles'}`,
        ],
        [
            'Max square',
            `${tile.item.maxSquareSize} x ${tile.item.maxSquareSize} (${tile.item.maxSquareTileCount} ${tile.item.maxSquareTileCount === 1 ? 'tile' : 'tiles'})`,
        ],
    ]);
</script>

<Card.Root class="border-none shadow-md text-base p-2 min-w-56 max-w-[50dvw] gap-0">
    <Card.Header class="p-0 gap-0">
        <Card.Title class="text-md flex flex-col">
            <p>Explored tile</p>
            <div class="text-muted-foreground text-xs font-normal">
                z{tile.item.z} / {tile.item.x} / {tile.item.y}
            </div>
        </Card.Title>
    </Card.Header>
    <Card.Content class="p-0 pt-2">
        <div class="grid grid-cols-[auto_auto] gap-x-3 text-sm">
            {#each rows as [label, value] (label)}
                <span class="font-mono text-muted-foreground">{label}</span>
                <span class="font-medium">{value}</span>
            {/each}
        </div>
    </Card.Content>
</Card.Root>
