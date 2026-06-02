<script lang="ts">
    import { onDestroy } from 'svelte';
    import { get } from 'svelte/store';
    import { map } from '$lib/components/map/map';
    import { mapCursor, MapCursorState } from '$lib/logic/map-cursor';
    import {
        beginRectangleInteraction,
        clearRectangleSelection,
        createRectangleSelectionState,
        endRectangleInteraction,
        hasRectangleArea,
        updateRectangleInteraction,
        type RectangleGeographicBounds,
        type RectanglePixelBounds,
        type RectanglePoint,
        type RectangleSelectionResult,
    } from './rectangle-selection';

    type ClientRect = RectanglePixelBounds;

    let {
        active = true,
        requireShiftKey = false,
        allowTouch = true,
        showCrosshairCursor = false,
        persistedBounds = null,
        onSelectionStart,
        onSelectionComplete,
    }: {
        active?: boolean;
        requireShiftKey?: boolean;
        allowTouch?: boolean;
        showCrosshairCursor?: boolean;
        persistedBounds?: RectangleGeographicBounds | null;
        onSelectionStart?: () => void;
        onSelectionComplete?: (selection: RectangleSelectionResult) => void;
    } = $props();

    let canvas: HTMLCanvasElement | null = null;
    let isDragging = $state(false);
    let boxSelectActive = $state(false);
    let dragPanDisabledForSelection = $state(false);
    let startClientX = $state(0);
    let startClientY = $state(0);
    let currentClientX = $state(0);
    let currentClientY = $state(0);
    let currentBoxRect = $state<ClientRect | null>(null);
    let persistedBoxRect = $state<ClientRect | null>(null);
    let selectionState = $state(createRectangleSelectionState());

    function buildRectFromPoints(start: RectanglePoint, end: RectanglePoint): ClientRect {
        const left = Math.min(start.x, end.x);
        const top = Math.min(start.y, end.y);
        const right = Math.max(start.x, end.x);
        const bottom = Math.max(start.y, end.y);
        return {
            left,
            top,
            right,
            bottom,
            width: right - left,
            height: bottom - top,
        };
    }

    function syncClientRectFromSelection() {
        if (selectionState.rectangleCoordinates.length !== 2) {
            currentBoxRect = null;
            return;
        }

        const [start, end] = selectionState.rectangleCoordinates;
        startClientX = start.x;
        startClientY = start.y;
        currentClientX = end.x;
        currentClientY = end.y;
        currentBoxRect = hasRectangleArea(selectionState.rectangleCoordinates)
            ? buildRectFromPoints(start, end)
            : null;
    }

    function updatePersistedBoxRect() {
        const _map = get(map);
        if (!_map || !persistedBounds) {
            persistedBoxRect = null;
            return;
        }

        const northWest = _map.project([persistedBounds.west, persistedBounds.north]);
        const southEast = _map.project([persistedBounds.east, persistedBounds.south]);
        persistedBoxRect = {
            left: Math.min(northWest.x, southEast.x),
            top: Math.min(northWest.y, southEast.y),
            right: Math.max(northWest.x, southEast.x),
            bottom: Math.max(northWest.y, southEast.y),
            width: Math.abs(southEast.x - northWest.x),
            height: Math.abs(southEast.y - northWest.y),
        };
    }

    $effect(() => {
        persistedBounds;
        updatePersistedBoxRect();
    });

    $effect(() => {
        if (!showCrosshairCursor || !active) {
            return;
        }

        mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, true);
        return () => {
            mapCursor.notify(MapCursorState.TOOL_WITH_CROSSHAIR, false);
        };
    });

    function disableMapPan() {
        if (dragPanDisabledForSelection) {
            return;
        }

        const _map = get(map);
        _map?.dragPan.disable();
        dragPanDisabledForSelection = true;
    }

    function enableMapPan() {
        if (!dragPanDisabledForSelection) {
            return;
        }

        const _map = get(map);
        _map?.dragPan.enable();
        dragPanDisabledForSelection = false;
    }

    function removeMouseListeners() {
        window.removeEventListener('mousemove', onMouseMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('mouseup', onMouseUp);
    }

    function removeTouchListeners() {
        window.removeEventListener('touchmove', onTouchMove, {
            capture: true,
        } as EventListenerOptions);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchCancel);
    }

    function suppressNextClick() {
        canvas?.addEventListener(
            'click',
            (event) => {
                event.stopPropagation();
            },
            { capture: true, once: true }
        );
    }

    function buildSelectionResult(): RectangleSelectionResult | null {
        const _map = get(map);
        if (!_map || !currentBoxRect) {
            return null;
        }

        const containerRect = _map.getContainer().getBoundingClientRect();
        const pixelBounds = {
            left: currentBoxRect.left - containerRect.left,
            top: currentBoxRect.top - containerRect.top,
            right: currentBoxRect.right - containerRect.left,
            bottom: currentBoxRect.bottom - containerRect.top,
            width: currentBoxRect.width,
            height: currentBoxRect.height,
        };
        const topLeft = _map.unproject([pixelBounds.left, pixelBounds.top]);
        const bottomRight = _map.unproject([pixelBounds.right, pixelBounds.bottom]);

        return {
            pixelBounds,
            geographicBounds: {
                west: Math.min(topLeft.lng, bottomRight.lng),
                south: Math.min(topLeft.lat, bottomRight.lat),
                east: Math.max(topLeft.lng, bottomRight.lng),
                north: Math.max(topLeft.lat, bottomRight.lat),
            },
        };
    }

    function finalizeSelection() {
        syncClientRectFromSelection();
        enableMapPan();
        boxSelectActive = false;

        if (!hasRectangleArea(selectionState.rectangleCoordinates)) {
            currentBoxRect = null;
            return;
        }

        const selection = buildSelectionResult();
        if (!selection) {
            currentBoxRect = null;
            return;
        }

        onSelectionComplete?.(selection);
        suppressNextClick();
        currentBoxRect = null;
    }

    function onMouseDown(event: MouseEvent) {
        if (!active || event.button !== 0) return;
        if (requireShiftKey && !event.shiftKey) return;

        onSelectionStart?.();
        selectionState = beginRectangleInteraction(
            selectionState,
            {
                x: event.clientX,
                y: event.clientY,
            },
            'mouse'
        );
        syncClientRectFromSelection();
        isDragging = true;
        boxSelectActive = false;

        window.addEventListener('mousemove', onMouseMove, { capture: true });
        window.addEventListener('mouseup', onMouseUp);
    }

    function onMouseMove(event: MouseEvent) {
        if (!isDragging) return;

        selectionState = updateRectangleInteraction(selectionState, {
            x: event.clientX,
            y: event.clientY,
        });
        syncClientRectFromSelection();

        if (!boxSelectActive) {
            const dx = event.clientX - startClientX;
            const dy = event.clientY - startClientY;
            if (Math.abs(dx) >= 5 || Math.abs(dy) >= 5) {
                boxSelectActive = true;
                disableMapPan();
            } else {
                event.stopPropagation();
            }
        }
    }

    function onMouseUp() {
        if (!isDragging) return;

        isDragging = false;
        selectionState = endRectangleInteraction(selectionState);
        removeMouseListeners();
        finalizeSelection();
    }

    function onTouchStart(event: TouchEvent) {
        if (!active || !allowTouch || event.touches.length !== 1) return;

        const touch = event.touches[0];
        onSelectionStart?.();
        selectionState = beginRectangleInteraction(
            selectionState,
            {
                x: touch.clientX,
                y: touch.clientY,
            },
            'touch'
        );
        startClientX = touch.clientX;
        startClientY = touch.clientY;
        currentClientX = touch.clientX;
        currentClientY = touch.clientY;
        currentBoxRect = null;
        isDragging = true;
        boxSelectActive = false;

        window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
        window.addEventListener('touchend', onTouchEnd);
        window.addEventListener('touchcancel', onTouchCancel);
    }

    function onTouchMove(event: TouchEvent) {
        if (!isDragging || event.touches.length !== 1) return;

        const touch = event.touches[0];
        const dx = touch.clientX - startClientX;
        const dy = touch.clientY - startClientY;

        if (!boxSelectActive) {
            if (Math.abs(dx) >= 5 || Math.abs(dy) >= 5) {
                boxSelectActive = true;
                disableMapPan();
            } else {
                return;
            }
        }

        event.preventDefault();
        selectionState = updateRectangleInteraction(selectionState, {
            x: touch.clientX,
            y: touch.clientY,
        });
        syncClientRectFromSelection();
    }

    function onTouchEnd() {
        if (!isDragging) return;

        isDragging = false;
        selectionState = endRectangleInteraction(selectionState);
        removeTouchListeners();
        finalizeSelection();
    }

    function onTouchCancel() {
        if (!isDragging) return;

        isDragging = false;
        removeTouchListeners();
        enableMapPan();
        boxSelectActive = false;
        selectionState = clearRectangleSelection(selectionState);
        currentBoxRect = null;
    }

    map.onLoad((map_) => {
        canvas = map_.getCanvas();
        canvas.addEventListener('mousedown', onMouseDown, { capture: true });
        if (allowTouch) {
            canvas.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
        }
        map_.on('move', updatePersistedBoxRect);
        updatePersistedBoxRect();
    });

    onDestroy(() => {
        if (canvas) {
            canvas.removeEventListener('mousedown', onMouseDown, {
                capture: true,
            } as EventListenerOptions);
            if (allowTouch) {
                canvas.removeEventListener('touchstart', onTouchStart, {
                    capture: true,
                } as EventListenerOptions);
            }
        }

        const _map = get(map);
        _map?.off('move', updatePersistedBoxRect);

        removeMouseListeners();
        removeTouchListeners();
        enableMapPan();
        isDragging = false;
        boxSelectActive = false;
    });
</script>

{#if boxSelectActive && currentBoxRect && (currentBoxRect.width > 2 || currentBoxRect.height > 2)}
    <div
        class="pointer-events-none fixed z-[9999] border-2 border-blue-500 bg-blue-500/20"
        style="left: {currentBoxRect.left}px; top: {currentBoxRect.top}px; width: {currentBoxRect.width}px; height: {currentBoxRect.height}px;"
    ></div>
{/if}

{#if persistedBoxRect && !boxSelectActive}
    <div
        class="pointer-events-none fixed z-[9998] border-2 border-emerald-400 bg-emerald-400/15 shadow-[0_0_0_1px_rgba(16,185,129,0.15)]"
        style="left: {persistedBoxRect.left}px; top: {persistedBoxRect.top}px; width: {persistedBoxRect.width}px; height: {persistedBoxRect.height}px;"
    ></div>
{/if}
