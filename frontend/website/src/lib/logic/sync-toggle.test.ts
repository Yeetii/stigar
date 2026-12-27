import { describe, expect, it } from 'vitest';
import {
    CLOUD_SYNC_ENABLED_KEY,
    isUserSyncSettingKey,
    normalizeCloudSyncEnabled,
} from '#lib/logic/sync-metadata.js';
import { canRunCloudSync } from '#lib/logic/cosmos-sync.js';

describe('cloud sync toggle', () => {
    it('is a local-only setting so the toggle itself never syncs', () => {
        expect(CLOUD_SYNC_ENABLED_KEY).toBe('cloudSyncEnabled');
        expect(isUserSyncSettingKey(CLOUD_SYNC_ENABLED_KEY)).toBe(false);
    });

    it('defaults to enabled when nothing has been stored', () => {
        expect(normalizeCloudSyncEnabled(undefined)).toBe(true);
        expect(normalizeCloudSyncEnabled(null)).toBe(true);
    });

    it('honours an explicitly disabled value', () => {
        expect(normalizeCloudSyncEnabled(false)).toBe(false);
    });

    it('falls back to enabled for persisted garbage', () => {
        expect(normalizeCloudSyncEnabled('false')).toBe(true);
        expect(normalizeCloudSyncEnabled(0)).toBe(true);
        expect(normalizeCloudSyncEnabled({})).toBe(true);
    });

    it('never runs sync after the user turns it off, even with an active session', () => {
        expect(canRunCloudSync(true, true)).toBe(true);
        expect(canRunCloudSync(true, false)).toBe(false);
        expect(canRunCloudSync(false, true)).toBe(false);
    });
});
