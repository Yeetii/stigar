export const OVERLAY_QUICK_SWITCH_CONFIG = [
    { key: 'q', packageId: 'visited', keyboardCode: 'KeyQ', label: 'Visited' },
    { key: 'w', packageId: 'peaks-parks', keyboardCode: 'KeyW', label: 'Peaks & Parks' },
    { key: 'e', packageId: 'poi', keyboardCode: 'KeyE', label: 'POI' },
    { key: 'r', packageId: 'races', keyboardCode: 'KeyR', label: 'Races' },
    { key: 't', packageId: 'trails', keyboardCode: 'KeyT', label: 'Trails' },
    { key: 'y', packageId: 'statshunters', keyboardCode: 'KeyY', label: 'Stats Hunters' },
    { key: 'u', packageId: 'weather', keyboardCode: 'KeyU', label: 'Weather' },
    { key: 'p', packageId: 'meshcore', keyboardCode: 'KeyP', label: 'MeshCore' },
] as const;

export type OverlayQuickSwitchKey = (typeof OVERLAY_QUICK_SWITCH_CONFIG)[number]['key'];
export type OverlayPackageId = (typeof OVERLAY_QUICK_SWITCH_CONFIG)[number]['packageId'];
export type OverlayQuickSwitchBindings = Partial<Record<OverlayQuickSwitchKey, OverlayPackageId>>;

export const OVERLAY_QUICK_SWITCH_KEYS: OverlayQuickSwitchKey[] = OVERLAY_QUICK_SWITCH_CONFIG.map(
    ({ key }) => key
);

export const OVERLAY_PACKAGE_IDS: OverlayPackageId[] = OVERLAY_QUICK_SWITCH_CONFIG.map(
    ({ packageId }) => packageId
);

export const OVERLAY_PACKAGE_LABELS: Record<OverlayPackageId, string> = Object.fromEntries(
    OVERLAY_QUICK_SWITCH_CONFIG.map(({ packageId, label }) => [packageId, label])
) as Record<OverlayPackageId, string>;

export const OVERLAY_CODE_TO_KEY: Partial<Record<string, OverlayQuickSwitchKey>> =
    Object.fromEntries(
        OVERLAY_QUICK_SWITCH_CONFIG.map(({ keyboardCode, key }) => [keyboardCode, key])
    ) as Partial<Record<string, OverlayQuickSwitchKey>>;

export const DEFAULT_OVERLAY_QUICK_SWITCHES: OverlayQuickSwitchBindings = Object.fromEntries(
    OVERLAY_QUICK_SWITCH_CONFIG.map(({ key, packageId }) => [key, packageId])
) as OverlayQuickSwitchBindings;

export function normalizeOverlayQuickSwitchBindings(
    value: Record<string, string> | null | undefined
): OverlayQuickSwitchBindings {
    const filtered: OverlayQuickSwitchBindings = {};

    for (const [key, packageId] of Object.entries(value ?? {})) {
        if (
            OVERLAY_QUICK_SWITCH_KEYS.includes(key as OverlayQuickSwitchKey) &&
            OVERLAY_PACKAGE_IDS.includes(packageId as OverlayPackageId)
        ) {
            filtered[key as OverlayQuickSwitchKey] = packageId as OverlayPackageId;
        }
    }

    for (const { key, packageId } of OVERLAY_QUICK_SWITCH_CONFIG) {
        if (!Object.values(filtered).includes(packageId)) {
            filtered[key] = packageId;
        }
    }

    return filtered;
}
