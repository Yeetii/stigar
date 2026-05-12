import { writable, type Writable } from 'svelte/store';
import { mountOverlay } from '$lib/components/map/overlay-controller';

export enum Tool {
    ROUTING,
    WAYPOINT,
    SCISSORS,
    TIME,
    MERGE,
    EXTRACT,
    ELEVATION,
    REDUCE,
    CLEAN,
}

const currentToolStore = writable<Tool | null>(null);

export const currentTool: Writable<Tool | null> = {
    subscribe: currentToolStore.subscribe,
    set(value) {
        if (value === Tool.ROUTING) {
            mountOverlay('trails');
        }

        currentToolStore.set(value);
    },
    update(updater) {
        currentToolStore.update((value) => {
            const nextValue = updater(value);
            if (nextValue === Tool.ROUTING) {
                mountOverlay('trails');
            }

            return nextValue;
        });
    },
};
