export const SYNC_CLIENT_STATE_KEY = 'syncClientState';
const SYNC_DEVICE_ID_STORAGE_KEY = 'trailscope.syncDeviceId';
const SYNC_IP_ADDRESS_STORAGE_KEY = 'trailscope.syncPublicIpAddress';

export type SyncDeviceType = 'desktop' | 'tablet' | 'mobile';

export type SyncClientState = {
    syncedAt: number;
    deviceId: string;
    deviceLabel: string;
    ipAddress: string | null;
    browser: string;
    platform: string;
    deviceType: SyncDeviceType;
    language: string;
    userAgent: string;
};

export async function createSyncClientState(now = Date.now()): Promise<SyncClientState> {
    const navigatorInfo =
        typeof navigator !== 'undefined'
            ? navigator
            : ({ userAgent: '', language: 'unknown', platform: 'unknown' } as Navigator);
    const userAgent = navigatorInfo.userAgent || 'unknown';
    const browser = detectBrowser(userAgent);
    const platform = detectPlatform(navigatorInfo, userAgent);
    const deviceType = detectDeviceType(userAgent);
    const ipAddress = await getPublicIpAddress();

    return {
        syncedAt: now,
        deviceId: getOrCreateSyncDeviceId(),
        deviceLabel: formatDeviceLabel(browser, platform, deviceType),
        ipAddress,
        browser,
        platform,
        deviceType,
        language: navigatorInfo.language || 'unknown',
        userAgent,
    };
}

export function normalizeSyncClientState(value: unknown): SyncClientState | null {
    if (!value || typeof value !== 'object') {
        return null;
    }

    const record = value as Record<string, unknown>;
    const syncedAt = Number(record.syncedAt);
    const deviceId = typeof record.deviceId === 'string' ? record.deviceId : '';
    const browser = typeof record.browser === 'string' ? record.browser : 'Unknown browser';
    const platform = typeof record.platform === 'string' ? record.platform : 'Unknown platform';
    const deviceType =
        record.deviceType === 'mobile' || record.deviceType === 'tablet'
            ? record.deviceType
            : 'desktop';

    if (!Number.isFinite(syncedAt) || deviceId.length === 0) {
        return null;
    }

    return {
        syncedAt,
        deviceId,
        browser,
        platform,
        deviceType,
        ipAddress:
            typeof record.ipAddress === 'string' && record.ipAddress.trim() !== ''
                ? record.ipAddress
                : null,
        language: typeof record.language === 'string' ? record.language : 'unknown',
        userAgent: typeof record.userAgent === 'string' ? record.userAgent : 'unknown',
        deviceLabel:
            typeof record.deviceLabel === 'string' && record.deviceLabel.trim() !== ''
                ? record.deviceLabel
                : formatDeviceLabel(browser, platform, deviceType),
    };
}

export function formatSyncClientSource(value: SyncClientState | null): string {
    if (!value) {
        return 'Unknown device';
    }

    return value.deviceLabel;
}

export function isCurrentSyncClient(value: SyncClientState | null): boolean {
    return value !== null && value.deviceId === getOrCreateSyncDeviceId();
}

function getOrCreateSyncDeviceId(): string {
    const storage = getLocalStorage();
    const existingValue = storage?.getItem(SYNC_DEVICE_ID_STORAGE_KEY);
    if (existingValue && existingValue.length > 0) {
        return existingValue;
    }

    const nextValue =
        globalThis.crypto?.randomUUID?.() ??
        `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    storage?.setItem(SYNC_DEVICE_ID_STORAGE_KEY, nextValue);
    return nextValue;
}

function getLocalStorage(): Storage | null {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

async function getPublicIpAddress(): Promise<string | null> {
    const storage = getLocalStorage();
    const cachedValue = storage?.getItem(SYNC_IP_ADDRESS_STORAGE_KEY);
    if (cachedValue && cachedValue.length > 0) {
        return cachedValue;
    }

    if (typeof fetch === 'undefined') {
        return null;
    }

    try {
        const response = await fetch('https://api.ipify.org?format=json', {
            method: 'GET',
            mode: 'cors',
            cache: 'no-store',
        });

        if (!response.ok) {
            return null;
        }

        const payload = (await response.json()) as { ip?: unknown };
        const ipAddress =
            typeof payload.ip === 'string' && payload.ip.trim() !== '' ? payload.ip : null;
        if (ipAddress) {
            storage?.setItem(SYNC_IP_ADDRESS_STORAGE_KEY, ipAddress);
        }
        return ipAddress;
    } catch {
        return null;
    }
}

function detectBrowser(userAgent: string): string {
    const normalizedUserAgent = userAgent.toLowerCase();

    if (normalizedUserAgent.includes('edg/')) {
        return 'Edge';
    }
    if (normalizedUserAgent.includes('firefox/')) {
        return 'Firefox';
    }
    if (normalizedUserAgent.includes('chrome/') && !normalizedUserAgent.includes('edg/')) {
        return 'Chrome';
    }
    if (normalizedUserAgent.includes('safari/') && !normalizedUserAgent.includes('chrome/')) {
        return 'Safari';
    }

    return 'Unknown browser';
}

function detectPlatform(navigatorInfo: Navigator, userAgent: string): string {
    const userAgentDataPlatform = (
        navigatorInfo as Navigator & { userAgentData?: { platform?: string } }
    ).userAgentData?.platform;
    const platformSource = userAgentDataPlatform || navigatorInfo.platform || userAgent;
    const normalizedPlatform = platformSource.toLowerCase();

    if (normalizedPlatform.includes('mac')) {
        return 'macOS';
    }
    if (normalizedPlatform.includes('win')) {
        return 'Windows';
    }
    if (normalizedPlatform.includes('iphone') || normalizedPlatform.includes('ipad')) {
        return 'iOS';
    }
    if (normalizedPlatform.includes('android')) {
        return 'Android';
    }
    if (normalizedPlatform.includes('linux')) {
        return 'Linux';
    }

    return 'Unknown platform';
}

function detectDeviceType(userAgent: string): SyncDeviceType {
    const normalizedUserAgent = userAgent.toLowerCase();

    if (normalizedUserAgent.includes('ipad') || normalizedUserAgent.includes('tablet')) {
        return 'tablet';
    }
    if (normalizedUserAgent.includes('mobi') || normalizedUserAgent.includes('iphone')) {
        return 'mobile';
    }

    return 'desktop';
}

function formatDeviceLabel(browser: string, platform: string, deviceType: SyncDeviceType): string {
    const typeLabel = deviceType === 'desktop' ? 'desktop' : deviceType;
    return `${browser} on ${platform} (${typeLabel})`;
}
