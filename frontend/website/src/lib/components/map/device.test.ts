import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCappedPixelRatio, isPhoneSizedDevice } from './device';

describe('getCappedPixelRatio', () => {
    it('caps device pixel ratios above the limit', () => {
        expect(getCappedPixelRatio(3, 1.5)).toBe(1.5);
        expect(getCappedPixelRatio(3, 2)).toBe(2);
    });

    it('keeps device pixel ratios below the limit', () => {
        expect(getCappedPixelRatio(1, 2)).toBe(1);
        expect(getCappedPixelRatio(1.5, 2)).toBe(1.5);
    });

    it('falls back to 1 for invalid ratios', () => {
        expect(getCappedPixelRatio(0, 2)).toBe(1);
        expect(getCappedPixelRatio(Number.NaN, 2)).toBe(1);
    });
});

describe('isPhoneSizedDevice', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function stubCoarsePointer(coarse: boolean, touchPoints = 5) {
        vi.stubGlobal('window', {
            matchMedia: () => ({ matches: coarse }),
        });
        vi.stubGlobal('navigator', { maxTouchPoints: touchPoints });
    }

    it('treats small coarse-pointer viewports as phones', () => {
        stubCoarsePointer(true);
        expect(isPhoneSizedDevice(390)).toBe(true);
    });

    it('keeps tablets and large screens out of the phone category', () => {
        stubCoarsePointer(true);
        expect(isPhoneSizedDevice(1024)).toBe(false);
        expect(isPhoneSizedDevice(0)).toBe(false);
    });

    it('never treats a fine-pointer device as a phone', () => {
        stubCoarsePointer(false);
        expect(isPhoneSizedDevice(390)).toBe(false);
    });
});
