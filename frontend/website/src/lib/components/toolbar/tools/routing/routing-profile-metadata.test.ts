import { describe, expect, it } from 'vitest';
import { isCyclingRoutingProfile, isRunningRoutingProfile } from './routing-profile-metadata';

describe('isCyclingRoutingProfile', () => {
    it('returns true for all cycling profiles', () => {
        expect(isCyclingRoutingProfile('bike')).toBe(true);
        expect(isCyclingRoutingProfile('racing_bike')).toBe(true);
        expect(isCyclingRoutingProfile('gravel_bike')).toBe(true);
        expect(isCyclingRoutingProfile('mountain_bike')).toBe(true);
    });

    it('returns false for non-cycling profiles', () => {
        expect(isCyclingRoutingProfile('foot')).toBe(false);
        expect(isCyclingRoutingProfile('hike')).toBe(false);
        expect(isCyclingRoutingProfile('motorbike')).toBe(false);
        expect(isCyclingRoutingProfile(undefined)).toBe(false);
    });
});

describe('isRunningRoutingProfile', () => {
    it('returns true for all running profiles', () => {
        expect(isRunningRoutingProfile('foot')).toBe(true);
        expect(isRunningRoutingProfile('hike')).toBe(true);
        expect(isRunningRoutingProfile('winter_running')).toBe(true);
    });

    it('returns false for non-running profiles', () => {
        expect(isRunningRoutingProfile('bike')).toBe(false);
        expect(isRunningRoutingProfile('mountain_bike')).toBe(false);
        expect(isRunningRoutingProfile('motorbike')).toBe(false);
        expect(isRunningRoutingProfile(undefined)).toBe(false);
    });
});
