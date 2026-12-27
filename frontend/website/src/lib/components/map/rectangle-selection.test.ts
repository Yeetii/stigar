import { describe, expect, it } from 'vitest';
import {
    beginRectangleInteraction,
    clearRectangleSelection,
    createRectangleSelectionState,
    endRectangleInteraction,
    hasRectangleArea,
    updateRectangleInteraction,
} from './rectangle-selection';

describe('rectangle-selection', () => {
    it('creates a rectangle from two taps on touch devices', () => {
        let state = createRectangleSelectionState();

        state = beginRectangleInteraction(state, { x: 10, y: 20 }, 'touch');
        state = endRectangleInteraction(state);

        expect(state.pendingTapCorner).toEqual({ x: 10, y: 20 });
        expect(state.rectangleCoordinates).toEqual([]);
        expect(hasRectangleArea(state.rectangleCoordinates)).toBe(false);

        state = beginRectangleInteraction(state, { x: 30, y: 40 }, 'touch');
        state = endRectangleInteraction(state);

        expect(state.pendingTapCorner).toBeNull();
        expect(state.rectangleCoordinates).toEqual([
            { x: 10, y: 20 },
            { x: 30, y: 40 },
        ]);
        expect(hasRectangleArea(state.rectangleCoordinates)).toBe(true);
    });

    it('keeps drag selection working on touch devices', () => {
        let state = createRectangleSelectionState();

        state = beginRectangleInteraction(state, { x: 10, y: 20 }, 'touch');
        state = updateRectangleInteraction(state, { x: 30, y: 40 });
        state = endRectangleInteraction(state);

        expect(state.pendingTapCorner).toBeNull();
        expect(state.rectangleCoordinates).toEqual([
            { x: 10, y: 20 },
            { x: 30, y: 40 },
        ]);
        expect(hasRectangleArea(state.rectangleCoordinates)).toBe(true);
    });

    it('treats zero-area selections as incomplete', () => {
        let state = createRectangleSelectionState();

        state = beginRectangleInteraction(state, { x: 10, y: 20 }, 'mouse');
        state = endRectangleInteraction(state);

        expect(hasRectangleArea(state.rectangleCoordinates)).toBe(false);

        state = clearRectangleSelection(state);

        expect(state.rectangleCoordinates).toEqual([]);
        expect(state.pendingTapCorner).toBeNull();
    });
});
