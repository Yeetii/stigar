/**
 * Tiled visited-path data loader.
 *
 * Replaces the bulk /visitedPaths endpoint with per-tile requests at z=12:
 *   GET /api/visitedPaths/12/{x}/{y}  →  [{ osmId, timesVisited }]
 *
 * Tiles are cached in IndexedDB (VISITED_TILE_TTL). As tiles load, their data
 * is accumulated into visitedTileCounts / visitedTileIds for downstream
 * consumers (map overlay, unexplored %, area selection, elevation profile).
 */

import type maplibregl from 'maplibre-gl';
import { writable } from 'svelte/store';
import { browser } from '$app/environment';
import { get } from 'svelte/store';
import { config } from '#lib/config.js';
import { db } from '#lib/db.js';
import { apiFetch } from '#lib/logic/session-auth.js';
import { activeSession } from '#lib/stores/session-store.js';

export const VISITED_TILES_Z = 12;
export const VISITED_TILE_TTL = 60 * 60 * 1000; // 1 hour
// Maximum number of z=12 tiles to load per viewport refresh.
// Prevents fan-out at very wide zoom levels.
const MAX_VISITED_TILES_PER_VIEWPORT = 100;

type VisitedPathDto = {
    osmId: string;
    timesVisited: number;
};

// ---- ID normalization (mirrors the logic from the old visited-paths.ts) ----

const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const UINT64_MAX = (1n << 64n) - 1n;
const UINT64_MOD = 1n << 64n;

function normalizeOsmId(osmId: unknown): string | null {
    if (typeof osmId !== 'string') return null;
    const trimmed = osmId.trim();
    if (!trimmed) return null;
    return trimmed.startsWith('way:') ? trimmed.slice(4) : trimmed;
}

function applyVariants(
    counts: Map<string, number>,
    ids: Set<string>,
    id: string,
    count: number
): void {
    const add = (key: string) => {
        counts.set(key, Math.max(counts.get(key) ?? 0, count));
        ids.add(key);
    };
    add(id);
    if (!/^-?\d+$/.test(id)) return;
    const n = BigInt(id);
    if (n >= 0n && n <= UINT64_MAX) {
        if (n > INT64_MAX) add((n - UINT64_MOD).toString());
        return;
    }
    if (n >= INT64_MIN && n < 0n) add((n + UINT64_MOD).toString());
}

// ---- Stores (mutable-in-place for performance) ----
//
// We maintain one Map and one Set as module-level singletons that are mutated
// in place. Calling writable.set() with the same reference still notifies all
// subscribers (Svelte stores don't compare by value). This avoids the O(n)
// full-copy cost of spreading large Maps on every tile update.

const _counts = new Map<string, number>();
const _ids = new Set<string>();

/** Accumulated visit counts from all loaded tiles. osmId → timesVisited. */
export const visitedTileCounts = writable<Map<string, number>>(_counts);

/** Accumulated visited osmId set. Used by unexplored %, area selection, etc. */
export const visitedTileIds = writable<Set<string>>(_ids);

// ---- Tile loading ----

const _loadingTiles = new Set<string>(); // currently in-flight requests
const _loadedTiles = new Set<string>(); // tiles merged into _counts this session

export async function loadVisitedTile(x: number, y: number): Promise<void> {
    if (!get(activeSession)) return;
    const key = `${x},${y}`;
    if (_loadingTiles.has(key) || _loadedTiles.has(key)) return;
    _loadingTiles.add(key);

    try {
        const cached = await db.visitedtiles.get([x, y]);
        let items: VisitedPathDto[];

        if (cached && Date.now() - cached.time < VISITED_TILE_TTL) {
            items = cached.data;
        } else {
            const res = await apiFetch(`${config.apiUrl}visitedPaths/${VISITED_TILES_Z}/${x}/${y}`);
            if (res.status === 401) return;
            if (!res.ok) return;
            items = (await res.json()) as VisitedPathDto[];
            await db.visitedtiles.put({ x, y, time: Date.now(), data: items });
        }

        // Mark as loaded (even if empty) so we don't re-read IDB this session.
        _loadedTiles.add(key);

        if (items.length === 0) return;

        let changed = false;
        for (const item of items) {
            const id = normalizeOsmId(item.osmId);
            if (!id) continue;
            const count = Math.max(1, Math.floor(item.timesVisited ?? 1));
            if (!_counts.has(id)) changed = true;
            applyVariants(_counts, _ids, id, count);
        }

        if (changed) {
            visitedTileCounts.set(_counts);
            visitedTileIds.set(_ids);
        }
    } catch {
        // Ignore — tiles remain uncolored; will retry on next viewport refresh.
    } finally {
        _loadingTiles.delete(key);
    }
}

// ---- Viewport tile computation ----

function lngToTileX(lng: number, z: number): number {
    return Math.floor(((lng + 180) / 360) * 2 ** z);
}

function latToTileY(lat: number, z: number): number {
    const latRad = (lat * Math.PI) / 180;

    return Math.floor(
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * 2 ** z
    );
}

/**
 * Kick off loadVisitedTile for all z=12 tiles visible in the current viewport.
 * No-ops for tiles already loaded this session (fast path after warm-up).
 * Skips if the viewport spans more than MAX_VISITED_TILES_PER_VIEWPORT tiles
 * (prevents fan-out when zoomed out very far).
 */
export function loadVisitedTilesForViewport(map: maplibregl.Map): void {
    if (!get(activeSession)) return;
    const bounds = map.getBounds();
    const z = VISITED_TILES_Z;
    const maxTile = 2 ** z - 1;
    const xMin = Math.max(0, lngToTileX(bounds.getWest(), z));
    const xMax = Math.min(maxTile, lngToTileX(bounds.getEast(), z));
    const yMin = Math.max(0, latToTileY(bounds.getNorth(), z));
    const yMax = Math.min(maxTile, latToTileY(bounds.getSouth(), z));

    if ((xMax - xMin + 1) * (yMax - yMin + 1) > MAX_VISITED_TILES_PER_VIEWPORT) return;

    for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
            void loadVisitedTile(x, y);
        }
    }
}

// ---- Session cleanup ----

export function resetVisitedTiles(): void {
    _counts.clear();
    _ids.clear();
    _loadingTiles.clear();
    _loadedTiles.clear();
    visitedTileCounts.set(_counts);
    visitedTileIds.set(_ids);
}

if (browser) {
    activeSession.subscribe((active) => {
        if (!active) resetVisitedTiles();
    });
}
