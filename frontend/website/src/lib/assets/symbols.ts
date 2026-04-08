import {
    Landmark,
    Shell,
    Bike,
    Building,
    Tent,
    Car,
    Wrench,
    ShoppingBasket,
    Droplet,
    DoorOpen,
    Trees,
    Fuel,
    House,
    Info,
    TreeDeciduous,
    CircleParking,
    Cross,
    Utensils,
    Construction,
    BrickWall,
    ShowerHead,
    Mountain,
    Phone,
    TrainFront,
    Bed,
    Binoculars,
    TriangleAlert,
    Anchor,
    Toilet,
    X,
    type IconProps,
} from '@lucide/svelte';
import {
    Landmark as LandmarkSvg,
    Shell as ShellSvg,
    Bike as BikeSvg,
    Building as BuildingSvg,
    Tent as TentSvg,
    Car as CarSvg,
    Wrench as WrenchSvg,
    ShoppingBasket as ShoppingBasketSvg,
    Droplet as DropletSvg,
    DoorOpen as DoorOpenSvg,
    Trees as TreesSvg,
    Fuel as FuelSvg,
    House as HouseSvg,
    Info as InfoSvg,
    TreeDeciduous as TreeDeciduousSvg,
    CircleParking as CircleParkingSvg,
    Cross as CrossSvg,
    Utensils as UtensilsSvg,
    Construction as ConstructionSvg,
    BrickWall as BrickWallSvg,
    ShowerHead as ShowerHeadSvg,
    Mountain as MountainSvg,
    Phone as PhoneSvg,
    TrainFront as TrainFrontSvg,
    Bed as BedSvg,
    Binoculars as BinocularsSvg,
    TriangleAlert as TriangleAlertSvg,
    Anchor as AnchorSvg,
    Toilet as ToiletSvg,
    X as XSvg,
} from 'lucide-static';
import type { Component } from 'svelte';

export type Symbol = {
    value: string;
    icon?: Component<IconProps>;
    iconSvg?: string;
};

export type ResolvedWaypointSymbol = {
    raw: string;
    key?: string;
    emoji?: string;
    id?: string;
};

export const symbols: { [key: string]: Symbol } = {
    alert: { value: 'Alert', icon: TriangleAlert, iconSvg: TriangleAlertSvg },
    anchor: { value: 'Anchor', icon: Anchor, iconSvg: AnchorSvg },
    bank: { value: 'Bank', icon: Landmark, iconSvg: LandmarkSvg },
    beach: { value: 'Beach', icon: Shell, iconSvg: ShellSvg },
    bike_trail: { value: 'Bike Trail', icon: Bike, iconSvg: BikeSvg },
    binoculars: { value: 'Binoculars', icon: Binoculars, iconSvg: BinocularsSvg },
    bridge: { value: 'Bridge' },
    building: { value: 'Building', icon: Building, iconSvg: BuildingSvg },
    campground: { value: 'Campground', icon: Tent, iconSvg: TentSvg },
    car: { value: 'Car', icon: Car, iconSvg: CarSvg },
    car_repair: { value: 'Car Repair', icon: Wrench, iconSvg: WrenchSvg },
    convenience_store: {
        value: 'Convenience Store',
        icon: ShoppingBasket,
        iconSvg: ShoppingBasketSvg,
    },
    crossing: {
        value: 'Crossing',
        icon: X,
        iconSvg: XSvg,
    },
    department_store: {
        value: 'Department Store',
        icon: ShoppingBasket,
        iconSvg: ShoppingBasketSvg,
    },
    drinking_water: { value: 'Drinking Water', icon: Droplet, iconSvg: DropletSvg },
    exit: { value: 'Exit', icon: DoorOpen, iconSvg: DoorOpenSvg },
    lodge: { value: 'Lodge', icon: House, iconSvg: HouseSvg },
    lodging: { value: 'Lodging', icon: Bed, iconSvg: BedSvg },
    forest: { value: 'Forest', icon: Trees, iconSvg: TreesSvg },
    gas_station: { value: 'Gas Station', icon: Fuel, iconSvg: FuelSvg },
    ground_transportation: {
        value: 'Ground Transportation',
        icon: TrainFront,
        iconSvg: TrainFrontSvg,
    },
    hotel: { value: 'Hotel', icon: Bed, iconSvg: BedSvg },
    house: { value: 'House', icon: House, iconSvg: HouseSvg },
    information: { value: 'Information', icon: Info, iconSvg: InfoSvg },
    park: { value: 'Park', icon: TreeDeciduous, iconSvg: TreeDeciduousSvg },
    parking_area: { value: 'Parking Area', icon: CircleParking, iconSvg: CircleParkingSvg },
    pharmacy: { value: 'Pharmacy', icon: Cross, iconSvg: CrossSvg },
    picnic_area: { value: 'Picnic Area', icon: Utensils, iconSvg: UtensilsSvg },
    restaurant: { value: 'Restaurant', icon: Utensils, iconSvg: UtensilsSvg },
    restricted_area: { value: 'Restricted Area', icon: Construction, iconSvg: ConstructionSvg },
    restroom: { value: 'Restroom', icon: Toilet, iconSvg: ToiletSvg },
    road: { value: 'Road', icon: BrickWall, iconSvg: BrickWallSvg },
    scenic_area: { value: 'Scenic Area', icon: Binoculars, iconSvg: BinocularsSvg },
    shelter: { value: 'Shelter', icon: Tent, iconSvg: TentSvg },
    shopping_center: { value: 'Shopping Center', icon: ShoppingBasket },
    shower: { value: 'Shower', icon: ShowerHead, iconSvg: ShowerHeadSvg },
    summit: { value: 'Summit', icon: Mountain, iconSvg: MountainSvg },
    telephone: { value: 'Telephone', icon: Phone, iconSvg: PhoneSvg },
    tunnel: { value: 'Tunnel' },
    water_source: { value: 'Water Source', icon: Droplet, iconSvg: DropletSvg },
};

const exactSymbolAliases: Record<string, string> = {
    'building 24': 'building',
    'restaurant 24': 'restaurant',
    'campsite 24': 'campground',
    'camp site 24': 'campground',
    'red pin down': 'information',
    'orange pin': 'information',
    cave: 'scenic_area',
    cliff: 'scenic_area',
    hotspring: 'water_source',
    'hot spring': 'water_source',
};

function normalizeSymbolValue(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .replace(/\.(png|svg|jpg|jpeg|webp)$/u, '')
        .replace(/[_-]+/gu, ' ')
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim();
}

function findExactSymbolKey(value: string): string | undefined {
    if (symbols[value]) {
        return value;
    }

    const normalized = normalizeSymbolValue(value).replace(/\s+/gu, '_');
    if (symbols[normalized]) {
        return normalized;
    }

    return Object.keys(symbols).find(
        (key) => symbols[key].value.toLowerCase() === value.trim().toLowerCase()
    );
}

function getMappedSymbolKey(value: string): string | undefined {
    const normalized = normalizeSymbolValue(value);

    if (exactSymbolAliases[normalized]) {
        return exactSymbolAliases[normalized];
    }

    if (normalized.includes('restaurant')) {
        return 'restaurant';
    }
    if (normalized.includes('camp')) {
        return 'campground';
    }
    if (normalized.includes('shelter')) {
        return 'shelter';
    }
    if (normalized.includes('building')) {
        return 'building';
    }
    if (normalized.includes('house')) {
        return 'house';
    }
    if (normalized.includes('binocular')) {
        return 'binoculars';
    }
    if (
        normalized.includes('scenic') ||
        normalized.includes('viewpoint') ||
        normalized.includes('cliff') ||
        normalized.includes('cave')
    ) {
        return 'scenic_area';
    }
    if (normalized.includes('water') || normalized.includes('spring')) {
        return 'water_source';
    }
    if (normalized.includes('parking')) {
        return 'parking_area';
    }
    if (normalized.includes('road')) {
        return 'road';
    }
    if (normalized.includes('hotel')) {
        return 'hotel';
    }
    if (normalized.includes('lodge') || normalized.includes('hut')) {
        return 'lodge';
    }
    if (normalized.includes('info') || normalized.includes('pin')) {
        return 'information';
    }

    return undefined;
}

function getEmojiValue(value: string): string | undefined {
    const emojiPrefixMatch = value.trim().match(/^emoji[-:_\s]*(.+)$/u);
    const candidate = emojiPrefixMatch?.[1]?.trim() ?? value.trim();
    return /\p{Extended_Pictographic}/u.test(candidate) ? candidate : undefined;
}

function getEmojiId(value: string): string {
    return Array.from(value)
        .map((char) => char.codePointAt(0)?.toString(16) ?? '')
        .join('-');
}

export function resolveWaypointSymbol(
    value: string | undefined
): ResolvedWaypointSymbol | undefined {
    if (value === undefined || value.trim() === '') {
        return undefined;
    }

    const raw = value.trim();
    const key = findExactSymbolKey(raw) ?? getMappedSymbolKey(raw);
    if (key) {
        return { raw, key, id: key };
    }

    const emoji = getEmojiValue(raw);
    if (emoji) {
        return { raw, emoji, id: `emoji-${getEmojiId(emoji)}` };
    }

    return { raw };
}

export function getSymbolKey(value: string | undefined): string | undefined {
    return resolveWaypointSymbol(value)?.key;
}
