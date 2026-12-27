import { writable } from 'svelte/store';
import type { LibraryRef } from '#lib/logic/library.js';

export type LibraryDropPosition = 'before' | 'inside' | 'after' | 'root';

export interface LibraryDropTarget {
    refId: LibraryRef | null;
    parentFolderId: string | null;
    position: LibraryDropPosition;
}

export const libraryDragRefs = writable<LibraryRef[]>([]);
export const libraryDropTarget = writable<LibraryDropTarget | null>(null);

export function clearLibraryDndState() {
    libraryDragRefs.set([]);
    libraryDropTarget.set(null);
}
