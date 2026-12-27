import type { ListItem } from '#lib/components/file-list/file-list.js';

export const mapContextMenuRequest: {
    item: ListItem | null;
    x: number;
    y: number;
} = $state({ item: null, x: 0, y: 0 });
