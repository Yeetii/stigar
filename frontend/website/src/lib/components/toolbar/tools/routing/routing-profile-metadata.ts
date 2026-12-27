import {
    Bike,
    Footprints,
    Mountain,
    Snowflake,
    Trees,
    Route,
    TrainFront,
    Kayak,
    Motorbike,
} from '@lucide/svelte';

export type RoutingProfile = {
    engine: 'graphhopper' | 'brouter';
    profile: string;
};

type RoutingProfileDefinition = RoutingProfile & {
    icon: typeof Route;
    labelKey: string;
    fallbackLabel: string;
};

export const routingProfileDefinitions = {
    foot: {
        engine: 'graphhopper',
        profile: 'foot',
        icon: Footprints,
        labelKey: 'toolbar.routing.activities.foot',
        fallbackLabel: 'Run',
    },
    hike: {
        engine: 'graphhopper',
        profile: 'foot',
        icon: Trees,
        labelKey: 'toolbar.routing.activities.hike',
        fallbackLabel: 'Trail run',
    },
    winter_running: {
        engine: 'graphhopper',
        profile: 'foot',
        icon: Snowflake,
        labelKey: 'toolbar.routing.activities.winter_running',
        fallbackLabel: 'Winter run',
    },
    bike: {
        engine: 'graphhopper',
        profile: 'bike',
        icon: Bike,
        labelKey: 'toolbar.routing.activities.bike',
        fallbackLabel: 'Bike',
    },
    racing_bike: {
        engine: 'graphhopper',
        profile: 'racingbike',
        icon: Bike,
        labelKey: 'toolbar.routing.activities.racing_bike',
        fallbackLabel: 'Racing Bike',
    },
    gravel_bike: {
        engine: 'graphhopper',
        profile: 'gravelbike',
        icon: Bike,
        labelKey: 'toolbar.routing.activities.gravel_bike',
        fallbackLabel: 'Gravel Bike',
    },
    mountain_bike: {
        engine: 'graphhopper',
        profile: 'mtb',
        icon: Mountain,
        labelKey: 'toolbar.routing.activities.mountain_bike',
        fallbackLabel: 'Mountain Bike',
    },
    motorbike: {
        engine: 'graphhopper',
        profile: 'motorbike',
        icon: Motorbike,
        labelKey: 'toolbar.routing.activities.motorbike',
        fallbackLabel: 'Motorbike',
    },
    water: {
        engine: 'brouter',
        profile: 'river',
        icon: Kayak,
        labelKey: 'toolbar.routing.activities.water',
        fallbackLabel: 'Water',
    },
    railway: {
        engine: 'brouter',
        profile: 'rail',
        icon: TrainFront,
        labelKey: 'toolbar.routing.activities.railway',
        fallbackLabel: 'Railway',
    },
} satisfies Record<string, RoutingProfileDefinition>;

export const routingProfileOptions = Object.keys(routingProfileDefinitions);

export const routingProfiles: Record<string, RoutingProfile> = Object.fromEntries(
    Object.entries(routingProfileDefinitions).map(([profile, definition]) => [
        profile,
        {
            engine: definition.engine,
            profile: definition.profile,
        },
    ])
);

const cyclingRoutingProfiles = new Set(['bike', 'racing_bike', 'gravel_bike', 'mountain_bike']);
const runningRoutingProfiles = new Set(['foot', 'hike', 'winter_running']);

export function isCyclingRoutingProfile(profile: string | undefined): boolean {
    return profile != null && cyclingRoutingProfiles.has(profile);
}

export function isRunningRoutingProfile(profile: string | undefined): boolean {
    return profile != null && runningRoutingProfiles.has(profile);
}

export function getRoutingProfileIcon(profile: string | undefined) {
    if (profile && profile in routingProfileDefinitions) {
        return routingProfileDefinitions[profile as keyof typeof routingProfileDefinitions].icon;
    }

    if (!profile) {
        return Route;
    }

    if (profile.includes('bike')) {
        return Bike;
    }

    if (profile.includes('water')) {
        return Kayak;
    }

    if (profile.includes('railway')) {
        return TrainFront;
    }

    return Route;
}

export function formatRoutingProfileLabel(
    profile: string,
    translate: (key: string) => string
): string {
    const definition = routingProfileDefinitions[profile as keyof typeof routingProfileDefinitions];

    if (!definition) {
        return profile
            .split('_')
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(' ');
    }

    const translated = translate(definition.labelKey);
    if (translated && translated !== definition.labelKey) {
        return translated;
    }

    return definition.fallbackLabel;
}
