import { get, writable } from 'svelte/store';
import type { LibraryRef } from '#lib/logic/library.js';

export const libraryCopied = writable<LibraryRef[] | undefined>(undefined);
export const libraryCut = writable<boolean>(false);

type LibrarySelectionState = {
    selectedRefs: LibraryRef[];
    selectedRefsSet: Set<LibraryRef>;
    anchorRef: LibraryRef | null;
};

function uniqueRefs(refs: LibraryRef[]) {
    return Array.from(new Set(refs));
}

function makeState(
    selectedRefs: LibraryRef[],
    anchorRef: LibraryRef | null
): LibrarySelectionState {
    return { selectedRefs, selectedRefsSet: new Set(selectedRefs), anchorRef };
}

function createLibrarySelection() {
    const store = writable<LibrarySelectionState>(makeState([], null));

    return {
        subscribe: store.subscribe,
        clear() {
            store.set(makeState([], null));
        },
        has(refId: LibraryRef) {
            return get(store).selectedRefsSet.has(refId);
        },
        selectOnly(refId: LibraryRef) {
            store.set(makeState([refId], refId));
        },
        toggle(refId: LibraryRef) {
            store.update((state) => {
                const exists = state.selectedRefsSet.has(refId);
                const newRefs = exists
                    ? state.selectedRefs.filter((selectedRef) => selectedRef !== refId)
                    : [...state.selectedRefs, refId];
                return makeState(newRefs, refId);
            });
        },
        selectRange(refId: LibraryRef, orderedRefs: LibraryRef[]) {
            const state = get(store);
            const anchorRef = state.anchorRef ?? state.selectedRefs.at(-1) ?? refId;
            const anchorIndex = orderedRefs.indexOf(anchorRef);
            const currentIndex = orderedRefs.indexOf(refId);

            if (anchorIndex === -1 || currentIndex === -1) {
                store.set(makeState([refId], refId));
                return;
            }

            const start = Math.min(anchorIndex, currentIndex);
            const end = Math.max(anchorIndex, currentIndex);
            store.set(makeState(uniqueRefs(orderedRefs.slice(start, end + 1)), anchorRef));
        },
        selectMultiple(refs: LibraryRef[]) {
            const unique = uniqueRefs(refs);
            store.set(makeState(unique, unique[0] ?? null));
        },
        getOrderedSelection(orderedRefs: LibraryRef[]) {
            const selectedSet = get(store).selectedRefsSet;
            return orderedRefs.filter((refId) => selectedSet.has(refId));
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

export function selectAllVisibleLibraryRefs() {
    const allRefs = getVisibleLibraryRefs();
    if (allRefs.length === 0) {
        return;
    }

    librarySelection.selectOnly(allRefs[0]);
    if (allRefs.length > 1) {
        librarySelection.selectRange(allRefs[allRefs.length - 1], allRefs);
    }
}

export const librarySelection = createLibrarySelection();
