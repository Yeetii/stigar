<script lang="ts">
    import * as Card from '#lib/components/ui/card/index.js';
    import type { PopupItem } from '#lib/components/map/map-popup.js';

    type WebcamItem = {
        _type: 'webcam';
        id: string;
        name: string | null;
        lat: number;
        lon: number;
        url: string;
    };

    let { webcam }: { webcam: PopupItem<WebcamItem> } = $props();
</script>

<Card.Root class="border-none shadow-md text-base p-2 max-w-[min(90dvw,420px)] gap-0">
    <Card.Header class="p-0 gap-0 pb-2">
        <Card.Title class="text-md">
            <p class="truncate">{webcam.item.name ?? 'Webcam'}</p>
            <div class="text-muted-foreground text-xs font-normal">
                {webcam.item.lat.toFixed(4)}&deg; {webcam.item.lon.toFixed(4)}&deg;
            </div>
        </Card.Title>
    </Card.Header>
    <Card.Content class="p-0">
        <a href={webcam.item.url} target="_blank" rel="noopener noreferrer">
            <img
                src={webcam.item.url}
                alt={webcam.item.name ?? 'Webcam image'}
                class="w-full rounded-md"
                loading="lazy"
            />
        </a>
    </Card.Content>
</Card.Root>
