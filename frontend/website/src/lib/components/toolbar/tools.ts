import { writable, type Writable } from 'svelte/store';
import { mountOverlay } from '#lib/components/map/overlay-controller.js';

export enum Tool {
    ROUTING,
    WAYPOINT,
    VISITED_HIGHWAYS_STATS,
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
        if (value === Tool.ROUTING || value === Tool.VISITED_HIGHWAYS_STATS) {
            mountOverlay('trails');
        }

        currentToolStore.set(value);
    },
    update(updater) {
        currentToolStore.update((value) => {
            const nextValue = updater(value);
            if (nextValue === Tool.ROUTING || nextValue === Tool.VISITED_HIGHWAYS_STATS) {
                mountOverlay('trails');
            }

            return nextValue;
        });
    },
};
