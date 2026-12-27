/**
 * Device capability helpers shared by the map runtime.
 * Kept free of MapLibre imports so they can be tested in isolation.
 */

export function isCoarsePointerDevice(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints ?? 0) > 0;
}

/**
 * Phones are coarse-pointer devices with a small shortest viewport side;
 * tablets keep the classic touch-pitch gesture. Uses the shorter side so a
 * rotated phone is still recognized.
 */
export function isPhoneSizedDevice(shortestViewportSide: number): boolean {
    return isCoarsePointerDevice() && shortestViewportSide > 0 && shortestViewportSide < 640;
}

export function getDeviceMemory(): number | undefined {
    if (typeof navigator === 'undefined') return undefined;
    return 'deviceMemory' in navigator
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
}

export function prefersReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Touch devices with a coarse pointer are mobile phones/tablets. Even
 * high-end phones throttle under sustained 3D/globe rendering and run
 * noticeably hot, so they are treated as low-power.
 */
export function isLowPowerDevice(): boolean {
    if (typeof window === 'undefined') return false;
    const deviceMemory = getDeviceMemory();
    return (
        isCoarsePointerDevice() ||
        prefersReducedMotion() ||
        (deviceMemory !== undefined && deviceMemory <= 2) ||
        (typeof navigator !== 'undefined' &&
            navigator.hardwareConcurrency !== undefined &&
            navigator.hardwareConcurrency <= 2)
    );
}

/**
 * Keeps the map's pixel ratio capped when the device pixel ratio changes
 * (browser zoom, moving a desktop window between monitors). Returns a
 * cleanup function that removes the listener.
 */
export function watchCappedPixelRatio(
    map: { setPixelRatio: (ratio: number) => void },
    maxPixelRatio: number
): () => void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
    }
    let mediaQuery: MediaQueryList | null = null;
    const onChange = () => {
        map.setPixelRatio(getCappedPixelRatio(window.devicePixelRatio, maxPixelRatio));
        register();
    };
    const register = () => {
        mediaQuery?.removeEventListener('change', onChange);
        mediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        mediaQuery.addEventListener('change', onChange);
    };
    register();
    return () => {
        mediaQuery?.removeEventListener('change', onChange);
        mediaQuery = null;
    };
}

/**
 * Caps the MapLibre canvas pixel ratio. High-DPR phones (3x+) render 9x the
 * pixels of a 1x canvas, which is a major thermal cost for little visible gain.
 */
export function getCappedPixelRatio(devicePixelRatio: number, maxPixelRatio: number): number {
    const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.min(ratio, maxPixelRatio);
}
