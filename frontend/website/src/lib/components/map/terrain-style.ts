export interface MapTerrainState {
    source: string;
    exaggeration: number;
}

/**
 * Decides whether the terrain DEM source belongs in the style. At pitch 0 the
 * source is unused, yet MapLibre would still fetch its tiles.json at startup.
 */
export function isTerrainActive(terrain: MapTerrainState | null): terrain is MapTerrainState {
    return terrain !== null && terrain.exaggeration > 0;
}

/** Stable key fragment for the parts of the terrain state that affect the style. */
export function terrainStyleKey(terrain: MapTerrainState | null): string {
    return isTerrainActive(terrain)
        ? `terrain:${terrain.source},${terrain.exaggeration}`
        : 'terrain:none,0';
}
