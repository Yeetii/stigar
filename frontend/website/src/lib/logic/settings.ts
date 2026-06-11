import { type Database } from '$lib/db';
import { liveQuery } from 'dexie';
import {
    basemaps,
    defaultBasemap,
    defaultBasemapTree,
    defaultOpacities,
    defaultOverlays,
    defaultOverlayTree,
    defaultOverpassQueries,
    defaultOverpassTree,
    defaultTerrainSource,
    overpassTree,
    type BasemapId,
    type CustomLayer,
    type LayerTreeType,
} from '$lib/assets/layers';
import { browser } from '$app/environment';
import { get, writable, type Writable } from 'svelte/store';
import {
    isSyncMetadataSuppressed,
    isUserSyncSettingKey,
    markSettingsUpdated,
} from '$lib/logic/sync-metadata';
import { getDefaultCurrency, supportedCurrencies } from '$lib/logic/currency';
import type { CurrencyCode } from '$lib/logic/currency';
import {
    DEFAULT_OVERLAY_QUICK_SWITCHES,
    normalizeOverlayQuickSwitchBindings,
    OVERLAY_PACKAGE_IDS,
    type OverlayPackageId,
    type OverlayQuickSwitchBindings,
} from '$lib/components/map/overlay-quick-switch-config';

export class Setting<V> {
    private _db: Database | null = null;
    private _subscription: { unsubscribe: () => void } | null = null;
    private _key: string;
    private _value: Writable<V>;
    private _validator?: (value: V) => V;
    private _hasPersistedValue = false;

    constructor(key: string, initial: V, validator?: (value: V) => V) {
        this._key = key;
        this._value = writable(initial);
        this._validator = validator;
    }

    connectToDatabase(db: Database) {
        if (this._db) return;
        this._db = db;

        let first = true;
        this._subscription = liveQuery(() => db.settings.get(this._key)).subscribe((value) => {
            this._hasPersistedValue = value !== undefined;
            if (value === undefined) {
                if (!first) {
                    this._value.set(value);
                }
            } else {
                if (this._validator) {
                    value = this._validator(value);
                }
                this._value.set(value);
            }
            first = false;
        });
    }

    disconnectFromDatabase() {
        this._subscription?.unsubscribe();
        this._subscription = null;
        this._db = null;
    }

    subscribe(run: (value: V) => void, invalidate?: (value?: V) => void) {
        return this._value.subscribe(run, invalidate);
    }

    set(value: V) {
        if (this._validator) {
            value = this._validator(value);
        }
        if (typeof value === 'object' || value !== get(this._value)) {
            this._value.set(value);
            if (this._db) {
                const db = this._db;
                void db.transaction('rw', db.settings, async () => {
                    await db.settings.put(value, this._key);
                    if (!isSyncMetadataSuppressed() && isUserSyncSettingKey(this._key)) {
                        await markSettingsUpdated(db, [this._key]);
                    }
                });
            }
        }
    }

    update(callback: (value: any) => any) {
        this.set(callback(get(this._value)));
    }

    hasPersistedValue() {
        return this._hasPersistedValue;
    }

    /**
     * Update only the in-memory value without writing to the database.
     * Used by the sync engine after it has already written a value directly
     * to the DB, so that reactive subscribers see the fresh value before the
     * Dexie liveQuery notification arrives.
     */
    setInMemory(value: V) {
        if (this._validator) {
            value = this._validator(value);
        }
        this._value.set(value);
    }
}

export class SettingInitOnFirstRead<V> {
    private _db: Database | null = null;
    private _subscription: { unsubscribe: () => void } | null = null;
    private _key: string;
    private _value: Writable<V | undefined>;
    private _initial: V;
    private _validator?: (value: V) => V;
    private _hasPersistedValue = false;

    constructor(key: string, initial: V, validator?: (value: V) => V) {
        this._key = key;
        this._value = writable(undefined);
        this._initial = initial;
        this._validator = validator;
    }

    connectToDatabase(db: Database) {
        if (this._db) return;
        this._db = db;

        let first = true;
        this._subscription = liveQuery(() => db.settings.get(this._key)).subscribe((value) => {
            this._hasPersistedValue = value !== undefined;
            if (value === undefined) {
                if (first) {
                    this._value.set(this._initial);
                } else {
                    this._value.set(value);
                }
            } else {
                if (this._validator) {
                    value = this._validator(value);
                }
                this._value.set(value);
            }
            first = false;
        });
    }

    initialize() {
        this.set(this._initial);
    }

    disconnectFromDatabase() {
        this._subscription?.unsubscribe();
        this._subscription = null;
        this._db = null;
    }

    subscribe(run: (value: V | undefined) => void, invalidate?: (value?: V | undefined) => void) {
        return this._value.subscribe(run, invalidate);
    }

    set(value: V) {
        if (this._validator) {
            value = this._validator(value);
        }
        if (typeof value === 'object' || value !== get(this._value)) {
            this._value.set(value);
            if (this._db) {
                const db = this._db;
                void db.transaction('rw', db.settings, async () => {
                    await db.settings.put(value, this._key);
                    if (!isSyncMetadataSuppressed() && isUserSyncSettingKey(this._key)) {
                        await markSettingsUpdated(db, [this._key]);
                    }
                });
            }
        }
    }

    update(callback: (value: any) => any) {
        this.set(callback(get(this._value)));
    }

    hasPersistedValue() {
        return this._hasPersistedValue;
    }
}

function getValueValidator<V>(allowed: V[], fallback: V) {
    const dict = new Set<V>(allowed);
    return (value: V) => (dict.has(value) ? value : fallback);
}

function getArrayValidator<V>(allowed: V[]) {
    const dict = new Set<V>(allowed);
    return (value: V[]) => value.filter((v) => dict.has(v));
}

function getLayerValidator<T extends string>(allowed: Record<string, any>, fallback: T) {
    return (layer: string): T =>
        allowed.hasOwnProperty(layer) ||
        layer.startsWith('custom-') ||
        layer.startsWith('extension-')
            ? (layer as T)
            : fallback;
}

function getBasemapQuickSwitchValidator(allowed: Record<string, any>) {
    const allowedDigits = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    return (value: Record<string, string>) => {
        const filtered: Record<string, string> = {};

        for (const [key, layer] of Object.entries(value ?? {})) {
            if (!allowedDigits.has(key)) continue;
            if (
                allowed.hasOwnProperty(layer) ||
                layer.startsWith('custom-') ||
                layer.startsWith('extension-')
            ) {
                filtered[key] = layer;
            }
        }

        return filtered;
    };
}

function getOverlayQuickSwitchValidator() {
    return normalizeOverlayQuickSwitchBindings;
}

function filterLayerTree(t: LayerTreeType, allowed: LayerTreeType | undefined): LayerTreeType {
    const filtered: LayerTreeType = {};
    const values = Object.values(t);
    if (values.length == 0) return filtered;
    if (typeof values[0] === 'boolean') {
        if (allowed) {
            Object.keys(allowed).forEach((key) => {
                if (Object.hasOwn(t, key)) {
                    filtered[key] = t[key];
                } else {
                    filtered[key] = allowed[key];
                }
            });
        }
        Object.entries(t).forEach(([key, value]) => {
            if (
                !Object.hasOwn(filtered, key) &&
                (key.startsWith('custom-') || key.startsWith('extension-'))
            ) {
                filtered[key] = value;
            }
        });
    } else {
        if (allowed) {
            Object.keys(allowed).forEach((key) => {
                if (typeof t[key] !== 'object') {
                    if (typeof allowed[key] === 'object') {
                        filtered[key] = filterLayerTree({}, allowed[key]);
                    }
                    return;
                }

                filtered[key] = filterLayerTree(
                    t[key],
                    typeof allowed[key] === 'object' ? allowed[key] : undefined
                );
            });
        } else {
            Object.entries(t).forEach(([key, value]) => {
                if (typeof value === 'object') {
                    filtered[key] = filterLayerTree(value, undefined);
                }
            });
        }

        Object.entries(t).forEach(([key, value]) => {
            if (
                typeof value === 'object' &&
                !Object.hasOwn(filtered, key) &&
                (key.startsWith('custom-') || key.startsWith('extension-'))
            ) {
                filtered[key] = value;
            }
        });
    }
    return filtered;
}

function getLayerTreeValidator(allowed: LayerTreeType) {
    return (value: LayerTreeType) => filterLayerTree(value, allowed);
}

type DistanceUnits = 'metric' | 'imperial' | 'nautical';
type VelocityUnits = 'speed' | 'pace';
type TemperatureUnits = 'celsius' | 'fahrenheit';
type AdditionalDataset = 'speed' | 'hr' | 'cad' | 'atemp' | 'power';
type ElevationFill = 'slope' | 'surface' | 'highway' | 'unexplored' | undefined;

function getElevationFillValidator() {
    const validator = getValueValidator<ElevationFill>(
        ['slope', 'surface', 'highway', 'unexplored', undefined],
        undefined
    );
    return (value: ElevationFill) => {
        const validated = validator(value);
        return validated === 'highway' ? 'surface' : validated;
    };
}

type RoutingProfile =
    | 'bike'
    | 'racing_bike'
    | 'gravel_bike'
    | 'mountain_bike'
    | 'foot'
    | 'hike'
    | 'motorbike'
    | 'water'
    | 'railway';
type TerrainSource = 'maptiler-dem' | 'mapterhorn';
type StreetViewSource = 'mapillary' | 'google';
type DebugOverlaySource =
    | 'admin'
    | 'admin-regions'
    | 'protected'
    | 'highways'
    | 'peaks'
    | 'races-vector'
    | 'none';

function normalizeDebugOverlaySource(value: unknown): DebugOverlaySource {
    if (value === 'paths') {
        return 'highways';
    }

    return getValueValidator<DebugOverlaySource>(
        ['admin', 'admin-regions', 'protected', 'highways', 'peaks', 'races-vector', 'none'],
        'none'
    )(value as DebugOverlaySource);
}
export type BasemapQuickSwitchKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type BasemapQuickSwitchBindings = Partial<
    Record<BasemapQuickSwitchKey, BasemapId | `custom-${string}` | `extension-${string}`>
>;

export type RaceFilters = {
    raceTypes: string[];
    dateFrom: string;
    dateTo: string;
    distanceMin: number | null;
    distanceMax: number | null;
    elevationMin: number | null;
    elevationMax: number | null;
    minStones: number | null;
    minItraPoints: number | null;
    maxFee: number | null;
};

function todayString(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getRaceFiltersValidator(): (value: RaceFilters) => RaceFilters {
    return (value: RaceFilters) => {
        const defaults = defaultRaceFilters();
        if (!value || typeof value !== 'object') return defaults;
        return {
            raceTypes: Array.isArray(value.raceTypes)
                ? value.raceTypes.filter((t) => typeof t === 'string')
                : [],
            dateFrom: typeof value.dateFrom === 'string' ? value.dateFrom : defaults.dateFrom,
            dateTo: typeof value.dateTo === 'string' ? value.dateTo : defaults.dateTo,
            distanceMin: typeof value.distanceMin === 'number' ? value.distanceMin : null,
            distanceMax: typeof value.distanceMax === 'number' ? value.distanceMax : null,
            elevationMin: typeof value.elevationMin === 'number' ? value.elevationMin : null,
            elevationMax: typeof value.elevationMax === 'number' ? value.elevationMax : null,
            minStones: typeof value.minStones === 'number' ? value.minStones : null,
            minItraPoints: typeof value.minItraPoints === 'number' ? value.minItraPoints : null,
            maxFee: typeof value.maxFee === 'number' ? value.maxFee : null,
        };
    };
}

function defaultRaceFilters(): RaceFilters {
    return {
        raceTypes: [],
        dateFrom: todayString(),
        dateTo: '',
        distanceMin: null,
        distanceMax: null,
        elevationMin: null,
        elevationMax: null,
        minStones: null,
        minItraPoints: null,
        maxFee: null,
    };
}

export const settings = {
    currency: new Setting<CurrencyCode>(
        'currency',
        getDefaultCurrency(),
        getValueValidator<CurrencyCode>(supportedCurrencies, 'EUR')
    ),
    distanceUnits: new Setting<DistanceUnits>(
        'distanceUnits',
        'metric',
        getValueValidator<DistanceUnits>(['metric', 'imperial', 'nautical'], 'metric')
    ),
    velocityUnits: new Setting<VelocityUnits>(
        'velocityUnits',
        'speed',
        getValueValidator<VelocityUnits>(['speed', 'pace'], 'speed')
    ),
    temperatureUnits: new Setting<TemperatureUnits>(
        'temperatureUnits',
        'celsius',
        getValueValidator<TemperatureUnits>(['celsius', 'fahrenheit'], 'celsius')
    ),
    elevationProfile: new Setting<boolean>('elevationProfile', true),
    additionalDatasets: new Setting<AdditionalDataset[]>(
        'additionalDatasets',
        [],
        getArrayValidator<AdditionalDataset>(['speed', 'hr', 'cad', 'atemp', 'power'])
    ),
    elevationFill: new Setting<ElevationFill>(
        'elevationFill',
        undefined,
        getElevationFillValidator()
    ),
    treeFileView: new Setting<boolean>('fileView', false),
    minimizeRoutingMenu: new Setting('minimizeRoutingMenu', false),
    routing: new Setting('routing', true),
    routingProfile: new Setting<RoutingProfile>(
        'routingProfile',
        'bike',
        getValueValidator<RoutingProfile>(
            [
                'bike',
                'racing_bike',
                'gravel_bike',
                'mountain_bike',
                'foot',
                'hike',
                'motorbike',
                'water',
                'railway',
            ],
            'bike'
        )
    ),
    privateRoads: new Setting('privateRoads', false),
    currentBasemap: new Setting<BasemapId>(
        'currentBasemap',
        defaultBasemap,
        getLayerValidator(basemaps, defaultBasemap)
    ),
    previousBasemap: new Setting<BasemapId>(
        'previousBasemap',
        defaultBasemap,
        getLayerValidator(basemaps, defaultBasemap)
    ),
    selectedBasemapTree: new Setting(
        'selectedBasemapTree',
        defaultBasemapTree,
        getLayerTreeValidator(defaultBasemapTree)
    ),
    basemapQuickSwitches: new Setting<BasemapQuickSwitchBindings>(
        'basemapQuickSwitches',
        {
            '1': 'openStreetMap',
            '2': 'nationalTopo',
            '3': 'nationalAerial',
        },
        getBasemapQuickSwitchValidator(basemaps)
    ),
    overlayQuickSwitches: new Setting<OverlayQuickSwitchBindings>(
        'overlayQuickSwitches',
        DEFAULT_OVERLAY_QUICK_SWITCHES,
        getOverlayQuickSwitchValidator()
    ),
    activeOverlayPackages: new Setting<OverlayPackageId[]>(
        'activeOverlayPackages',
        [],
        getArrayValidator<OverlayPackageId>([...OVERLAY_PACKAGE_IDS])
    ),
    raceFilters: new Setting<RaceFilters>(
        'raceFilters',
        defaultRaceFilters(),
        getRaceFiltersValidator()
    ),
    currentOverlays: new SettingInitOnFirstRead(
        'currentOverlays',
        defaultOverlays,
        getLayerTreeValidator(defaultOverlayTree)
    ),
    previousOverlays: new Setting(
        'previousOverlays',
        defaultOverlays,
        getLayerTreeValidator(defaultOverlayTree)
    ),
    selectedOverlayTree: new Setting(
        'selectedOverlayTree',
        defaultOverlayTree,
        getLayerTreeValidator(defaultOverlayTree)
    ),
    currentOverpassQueries: new SettingInitOnFirstRead(
        'currentOverpassQueries',
        defaultOverpassQueries,
        getLayerTreeValidator(overpassTree)
    ),
    selectedOverpassTree: new Setting(
        'selectedOverpassTree',
        defaultOverpassTree,
        getLayerTreeValidator(overpassTree)
    ),
    opacities: new Setting('opacities', defaultOpacities),
    customLayers: new Setting<Record<string, CustomLayer>>('customLayers', {}),
    customBasemapOrder: new Setting<string[]>('customBasemapOrder', []),
    customOverlayOrder: new Setting<string[]>('customOverlayOrder', []),
    terrainSource: new Setting<TerrainSource>(
        'terrainSource',
        defaultTerrainSource,
        getValueValidator(['maptiler-dem', 'mapterhorn'], defaultTerrainSource)
    ),
    directionMarkers: new Setting('directionMarkers', false),
    distanceMarkers: new Setting('distanceMarkers', false),
    showRouteWaterCrossings: new Setting('showRouteWaterCrossings', false),
    streetViewSource: new Setting<StreetViewSource>(
        'streetViewSource',
        'mapillary',
        getValueValidator<StreetViewSource>(['mapillary', 'google'], 'mapillary')
    ),
    showPeaks: new Setting('showPeaks', true),
    showExploredTrails: new Setting('showExploredTrails', false),
    showHighwaysOverlay: new Setting('showPathsOverlay', false),
    showProtectedAreas: new Setting('showProtectedAreas', false),
    showRaces: new Setting('showRaces', false),
    showVisitedCountryRegionFills: new Setting('showVisitedCountryRegionFills', false),
    debugOverlaySource: new Setting<DebugOverlaySource>(
        'debugOverlaySource',
        'none',
        normalizeDebugOverlaySource
    ),
    showStatshuntersTiles: new Setting('showStatshuntersTiles', false),
    showWeatherStations: new Setting('showWeatherStations', true),
    showWebcams: new Setting('showWebcams', true),
    showWeatherRadar: new Setting('showWeatherRadar', false),
    manualRadarFrameIndex: new Setting<number | null>('manualRadarFrameIndex', null, (value) =>
        typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
    ),
    statshuntersApiKey: new Setting('statshuntersApiKey', ''),
    libraryData: new Setting<any>('libraryData', {
        version: 2,
        rootIds: [],
        folderChildren: {},
        folders: {},
        savedPaths: {},
        locations: {},
    }),
    fileOrder: new Setting<string[]>('fileOrder', []),
    defaultOpacity: new Setting('defaultOpacity', 0.7),
    defaultWidth: new Setting('defaultWidth', browser && window.innerWidth < 600 ? 8 : 5),
    bottomPanelSize: new Setting('bottomPanelSize', 170),
    rightPanelSize: new Setting(
        'rightPanelSize',
        browser && window.innerWidth >= 1280
            ? 300
            : browser && window.innerWidth >= 1024
              ? 270
              : 240
    ),
    connectToDatabase(db: Database) {
        for (const key in settings) {
            const setting = (settings as any)[key];
            if (setting instanceof Setting || setting instanceof SettingInitOnFirstRead) {
                setting.connectToDatabase(db);
            }
        }
    },
    disconnectFromDatabase() {
        for (const key in settings) {
            const setting = (settings as any)[key];
            if (setting instanceof Setting || setting instanceof SettingInitOnFirstRead) {
                setting.disconnectFromDatabase();
            }
        }
    },
    initialize() {
        for (const key in settings) {
            const setting = (settings as any)[key];
            if (setting instanceof SettingInitOnFirstRead) {
                setting.initialize();
            }
        }
    },
};

export { supportedCurrencies };
