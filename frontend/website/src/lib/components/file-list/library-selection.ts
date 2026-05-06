import { get, writable } from 'svelte/store';
import type { LibraryRef } from '$lib/logic/library';

export const libraryCopied = writable<LibraryRef[] | undefined>(undefined);
export const libraryCut = writable<boolean>(false);

type LibrarySelectionState = {
    selectedRefs: LibraryRef[];
    anchorRef: LibraryRef | null;
};

function uniqueRefs(refs: LibraryRef[]) {
    return Array.from(new Set(refs));
}

function createLibrarySelection() {
    const store = writable<LibrarySelectionState>({
        selectedRefs: [],
        anchorRef: null,
    });

    return {
        subscribe: store.subscribe,
        clear() {
            store.set({ selectedRefs: [], anchorRef: null });
        },
        has(refId: LibraryRef) {
            return get(store).selectedRefs.includes(refId);
        },
        selectOnly(refId: LibraryRef) {
            store.set({ selectedRefs: [refId], anchorRef: refId });
        },
        toggle(refId: LibraryRef) {
            store.update((state) => {
                const exists = state.selectedRefs.includes(refId);
                return {
                    selectedRefs: exists
                        ? state.selectedRefs.filter((selectedRef) => selectedRef !== refId)
                        : [...state.selectedRefs, refId],
                    anchorRef: refId,
                };
            });
        },
        selectRange(refId: LibraryRef, orderedRefs: LibraryRef[]) {
            const state = get(store);
            const anchorRef = state.anchorRef ?? state.selectedRefs.at(-1) ?? refId;
            const anchorIndex = orderedRefs.indexOf(anchorRef);
            const currentIndex = orderedRefs.indexOf(refId);

            if (anchorIndex === -1 || currentIndex === -1) {
                store.set({ selectedRefs: [refId], anchorRef: refId });
                return;
            }

            const start = Math.min(anchorIndex, currentIndex);
            const end = Math.max(anchorIndex, currentIndex);
            store.set({
                selectedRefs: uniqueRefs(orderedRefs.slice(start, end + 1)),
                anchorRef,
            });
        },
        selectMultiple(refs: LibraryRef[]) {
            store.set({ selectedRefs: uniqueRefs(refs), anchorRef: refs[0] ?? null });
        },
        getOrderedSelection(orderedRefs: LibraryRef[]) {
            const selectedRefs = new Set(get(store).selectedRefs);
            return orderedRefs.filter((refId) => selectedRefs.has(refId));
        },
    };
}

export function getVisibleLibraryRefs(): LibraryRef[] {
    if (typeof document === 'undefined') {
        return [];
    }

    return uniqueRefs(
        Array.from(document.querySelectorAll<HTMLElement>('[data-library-ref]'))
            .map((element) => element.dataset.libraryRef as LibraryRef | undefined)
            .filter((refId): refId is LibraryRef => refId !== undefined)
    );
}

export const librarySelection = createLibrarySelection();
