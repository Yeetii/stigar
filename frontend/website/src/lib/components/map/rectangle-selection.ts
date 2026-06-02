export type RectanglePoint = {
    x: number;
    y: number;
};

export type RectangleSelectionState = {
    rectangleCoordinates: RectanglePoint[];
    pendingTapCorner: RectanglePoint | null;
    interactionStart: RectanglePoint | null;
    interactionKind: 'mouse' | 'touch' | null;
    touchMoved: boolean;
};

export type RectangleGeographicBounds = {
    west: number;
    south: number;
    east: number;
    north: number;
};

export type RectanglePixelBounds = {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
};

export type RectangleSelectionResult = {
    pixelBounds: RectanglePixelBounds;
    geographicBounds: RectangleGeographicBounds;
};

export function createRectangleSelectionState(): RectangleSelectionState {
    return {
        rectangleCoordinates: [],
        pendingTapCorner: null,
        interactionStart: null,
        interactionKind: null,
        touchMoved: false,
    };
}

export function beginRectangleInteraction(
    state: RectangleSelectionState,
    point: RectanglePoint,
    interactionKind: 'mouse' | 'touch'
): RectangleSelectionState {
    return {
        ...state,
        interactionStart: point,
        interactionKind,
        touchMoved: false,
        rectangleCoordinates:
            interactionKind === 'mouse' ? [point, point] : state.rectangleCoordinates,
    };
}

export function updateRectangleInteraction(
    state: RectangleSelectionState,
    point: RectanglePoint
): RectangleSelectionState {
    if (!state.interactionStart || !state.interactionKind) {
        return state;
    }

    return {
        ...state,
        touchMoved: state.interactionKind === 'touch' ? true : state.touchMoved,
        rectangleCoordinates: [state.interactionStart, point],
    };
}

export function endRectangleInteraction(state: RectangleSelectionState): RectangleSelectionState {
    if (!state.interactionStart || !state.interactionKind) {
        return state;
    }

    if (state.interactionKind === 'mouse') {
        return {
            ...state,
            interactionStart: null,
            interactionKind: null,
            touchMoved: false,
        };
    }

    if (state.touchMoved) {
        return {
            ...state,
            pendingTapCorner: null,
            interactionStart: null,
            interactionKind: null,
            touchMoved: false,
        };
    }

    if (!state.pendingTapCorner) {
        return {
            ...state,
            rectangleCoordinates: [],
            pendingTapCorner: state.interactionStart,
            interactionStart: null,
            interactionKind: null,
            touchMoved: false,
        };
    }

    return {
        ...state,
        rectangleCoordinates: [state.pendingTapCorner, state.interactionStart],
        pendingTapCorner: null,
        interactionStart: null,
        interactionKind: null,
        touchMoved: false,
    };
}

export function clearRectangleSelection(state: RectangleSelectionState): RectangleSelectionState {
    return {
        ...state,
        rectangleCoordinates: [],
        pendingTapCorner: null,
        interactionStart: null,
        interactionKind: null,
        touchMoved: false,
    };
}

export function hasRectangleArea(rectangleCoordinates: RectanglePoint[]): boolean {
    if (rectangleCoordinates.length !== 2) {
        return false;
    }

    return (
        rectangleCoordinates[0].x !== rectangleCoordinates[1].x ||
        rectangleCoordinates[0].y !== rectangleCoordinates[1].y
    );
}
