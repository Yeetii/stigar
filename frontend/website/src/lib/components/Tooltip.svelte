<script lang="ts">
    import { onDestroy } from 'svelte';
    import { writable } from 'svelte/store';
    import * as Tooltip from '$lib/components/ui/tooltip/index.js';
    import type { Snippet } from 'svelte';

    const DEFAULT_TOUCH_TOOLTIP_HOLD_DELAY_MS = 600;
    const TOUCH_OPEN_SUPPRESSION_MS = 350;

    type TouchTooltipChildArgs = {
        props: Record<string, unknown>;
        handleClick: (event: MouseEvent, onclick?: (event: MouseEvent) => void) => void;
    };

    function createTouchTooltipHold(delayMs = DEFAULT_TOUCH_TOOLTIP_HOLD_DELAY_MS) {
        let holdTimeout: ReturnType<typeof setTimeout> | undefined;
        let touchPressActive = false;
        let suppressTouchOpenUntil = 0;
        let suppressNextClick = false;
        const open = writable(false);

        const clearHoldTimeout = () => {
            if (holdTimeout !== undefined) {
                clearTimeout(holdTimeout);
                holdTimeout = undefined;
            }
        };

        const isTouchLikePointer = (event: PointerEvent) =>
            event.pointerType === 'touch' || event.pointerType === 'pen';

        const endTouchPress = () => {
            clearHoldTimeout();

            if (touchPressActive) {
                suppressTouchOpenUntil = Date.now() + TOUCH_OPEN_SUPPRESSION_MS;
            }

            touchPressActive = false;

            if (suppressNextClick) {
                open.set(false);
            }
        };

        return {
            open,
            onTriggerPointerDown: (event: PointerEvent) => {
                if (!isTouchLikePointer(event)) {
                    clearHoldTimeout();
                    return;
                }

                touchPressActive = true;
                suppressNextClick = false;
                suppressTouchOpenUntil = Date.now() + delayMs + TOUCH_OPEN_SUPPRESSION_MS;
                clearHoldTimeout();

                holdTimeout = setTimeout(() => {
                    holdTimeout = undefined;
                    if (!touchPressActive) {
                        return;
                    }

                    suppressTouchOpenUntil = 0;
                    suppressNextClick = true;
                    open.set(true);
                }, delayMs);
            },
            onTriggerPointerUp: (event: PointerEvent) => {
                if (!isTouchLikePointer(event)) {
                    return;
                }

                endTouchPress();
            },
            onTriggerPointerCancel: (event: PointerEvent) => {
                if (!isTouchLikePointer(event)) {
                    return;
                }

                endTouchPress();
            },
            onTriggerPointerLeave: (event: PointerEvent) => {
                if (!isTouchLikePointer(event)) {
                    return;
                }

                endTouchPress();
            },
            onOpenChange: (nextOpen: boolean) => {
                if (nextOpen && Date.now() < suppressTouchOpenUntil) {
                    return;
                }

                open.set(nextOpen);
            },
            onTriggerClick: (event: MouseEvent) => {
                if (!suppressNextClick) {
                    return false;
                }

                suppressNextClick = false;
                event.preventDefault();
                event.stopPropagation();
                return true;
            },
            destroy: clearHoldTimeout,
        };
    }

    let {
        label,
        side = 'top',
        children,
        extra,
        touchHold = false,
        class: className = '',
    }: {
        label: string;
        side?: 'top' | 'right' | 'bottom' | 'left';
        children?: Snippet | Snippet<[TouchTooltipChildArgs]>;
        extra?: Snippet;
        touchHold?: boolean;
        class?: string;
    } = $props();

    const plainChildren = () => children as Snippet | undefined;
    const touchChildren = () => children as Snippet<[TouchTooltipChildArgs]> | undefined;

    const touchTooltip = createTouchTooltipHold();
    const tooltipOpen = touchTooltip.open;

    onDestroy(() => touchTooltip.destroy());

    function handleTouchTriggerClick(event: MouseEvent, onclick?: (event: MouseEvent) => void) {
        if (touchTooltip.onTriggerClick(event)) {
            return;
        }

        onclick?.(event);
    }
</script>

<Tooltip.Provider>
    <Tooltip.Root
        open={touchHold ? $tooltipOpen : undefined}
        ignoreNonKeyboardFocus={touchHold ? true : undefined}
        onOpenChange={touchHold ? touchTooltip.onOpenChange : undefined}
    >
        <Tooltip.Trigger
            class={className}
            aria-label={label}
            onpointerdown={touchHold ? touchTooltip.onTriggerPointerDown : undefined}
            onpointerup={touchHold ? touchTooltip.onTriggerPointerUp : undefined}
            onpointercancel={touchHold ? touchTooltip.onTriggerPointerCancel : undefined}
            onpointerleave={touchHold ? touchTooltip.onTriggerPointerLeave : undefined}
        >
            <!-- eslint-disable-next-line @typescript-eslint/no-unused-vars -->
            {#snippet child(trigger: { props: Record<string, unknown> })}
                {#if touchHold}
                    {@render touchChildren()?.({
                        props: trigger.props,
                        handleClick: handleTouchTriggerClick,
                    })}
                {:else}
                    {@render plainChildren()?.()}
                {/if}
            {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content {side}>
            <div class="flex flex-row items-center gap-2">
                <span>{label}</span>
                {@render extra?.()}
            </div>
        </Tooltip.Content>
    </Tooltip.Root>
</Tooltip.Provider>
