import { describe, expect, it } from 'vitest';
import {
    formatSyncClientSource,
    normalizeSyncClientState,
    type SyncClientState,
} from '#lib/logic/sync-client-state.js';

const sampleState: SyncClientState = {
    syncedAt: 42,
    deviceId: 'device-1',
    deviceLabel: 'Safari on macOS (desktop)',
    ipAddress: '203.0.113.4',
    browser: 'Safari',
    platform: 'macOS',
    deviceType: 'desktop',
    language: 'en-US',
    userAgent: 'Mozilla/5.0',
};

describe('normalizeSyncClientState', () => {
    it('returns null for invalid values', () => {
        expect(normalizeSyncClientState(undefined)).toBeNull();
        expect(normalizeSyncClientState({ syncedAt: 'bad' })).toBeNull();
    });

    it('fills in a derived device label when missing', () => {
        expect(
            normalizeSyncClientState({
                syncedAt: 42,
                deviceId: 'device-1',
                ipAddress: '203.0.113.4',
                browser: 'Chrome',
                platform: 'Windows',
                deviceType: 'desktop',
            })
        ).toMatchObject({
            deviceLabel: 'Chrome on Windows (desktop)',
            ipAddress: '203.0.113.4',
        });
    });

    it('normalizes missing ip addresses to null', () => {
        expect(
            normalizeSyncClientState({
                syncedAt: 42,
                deviceId: 'device-1',
                browser: 'Chrome',
                platform: 'Windows',
                deviceType: 'desktop',
            })
        ).toMatchObject({
            ipAddress: null,
        });
    });
});

describe('formatSyncClientSource', () => {
    it('returns a friendly label for known device metadata', () => {
        expect(formatSyncClientSource(sampleState)).toBe('Safari on macOS (desktop)');
    });

    it('falls back when there is no device metadata yet', () => {
        expect(formatSyncClientSource(null)).toBe('Unknown device');
    });
});
