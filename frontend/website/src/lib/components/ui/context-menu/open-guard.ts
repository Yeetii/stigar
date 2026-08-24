import { getContext, setContext } from 'svelte';

const CONTEXT_MENU_OPEN_GUARD = Symbol('context-menu-open-guard');
const CONTEXT_MENU_OPEN_COOLDOWN_MS = 80;

type ContextMenuOpenGuard = {
    openedAt: number;
};

export function createContextMenuOpenGuard() {
    const guard: ContextMenuOpenGuard = {
        openedAt: performance.now(),
    };

    setContext(CONTEXT_MENU_OPEN_GUARD, guard);
    return guard;
}

export function getContextMenuOpenGuard() {
    return getContext<ContextMenuOpenGuard | undefined>(CONTEXT_MENU_OPEN_GUARD);
}

export function isWithinContextMenuOpenCooldown(openedAt: number) {
    return performance.now() - openedAt < CONTEXT_MENU_OPEN_COOLDOWN_MS;
}
