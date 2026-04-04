import { writable } from 'svelte/store';
import type { LibraryRef } from '$lib/logic/library';

export type LibraryDropPosition = 'before' | 'inside' | 'after' | 'root';

export interface LibraryDropTarget {
    refId: LibraryRef | null;
    parentFolderId: string | null;
    position: LibraryDropPosition;
}

export const libraryDragRef = writable<LibraryRef | null>(null);
export const libraryDropTarget = writable<LibraryDropTarget | null>(null);

export function clearLibraryDndState() {
    libraryDragRef.set(null);
    libraryDropTarget.set(null);
}
