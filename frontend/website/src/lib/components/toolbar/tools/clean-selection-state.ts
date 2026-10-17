import { writable } from 'svelte/store';
import type { RectangleGeographicBounds } from '#lib/components/map/rectangle-selection.js';

export const cleanSelectionBounds = writable<RectangleGeographicBounds | null>(null);
