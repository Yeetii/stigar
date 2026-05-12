import { writable } from 'svelte/store';
import type { RectangleGeographicBounds } from '$lib/components/map/rectangle-selection';

export const cleanSelectionBounds = writable<RectangleGeographicBounds | null>(null);
