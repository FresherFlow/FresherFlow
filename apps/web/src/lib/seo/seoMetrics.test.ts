import { describe, expect, it } from 'vitest';
import {
    SERP_LIMITS,
    estimateTitlePixelWidth,
    truncateDescription,
    truncateTitleByPixels,
} from './seoMetrics';

/**
 * These functions decide the visible <title> and meta description. Getting them
 * wrong is not a cosmetic bug: Google truncates mid-word or drops the location,
 * which is the part that makes the result relevant to a searcher.
 */
describe('estimateTitlePixelWidth', () => {
    it('returns 0 for an empty string', () => {
        expect(estimateTitlePixelWidth('')).toBe(0);
    });

    it('widens with wide glyphs and narrows with thin ones', () => {
        expect(estimateTitlePixelWidth('WWW')).toBeGreaterThan(estimateTitlePixelWidth('iii'));
    });

    it('is monotonic as text grows', () => {
        const short = estimateTitlePixelWidth('Software Engineer');
        const long = estimateTitlePixelWidth('Software Engineer at Acme Systems');
        expect(long).toBeGreaterThan(short);
    });
});

describe('truncateTitleByPixels', () => {
    it('leaves a title that already fits untouched', () => {
        expect(truncateTitleByPixels('SDE at Acme')).toBe('SDE at Acme');
    });

    it('never returns more than the budget, plus the ellipsis', () => {
        const title = 'Senior Principal Software Development Engineer at Acme Systems Private Limited, India';
        expect(estimateTitlePixelWidth(title)).toBeGreaterThan(SERP_LIMITS.mobile.title);
        const cut = truncateTitleByPixels(title, SERP_LIMITS.mobile.title);
        // The search budget is measured against the rendered result, ellipsis included.
        expect(estimateTitlePixelWidth(cut)).toBeLessThanOrEqual(SERP_LIMITS.mobile.title);
        expect(cut.length).toBeLessThan(title.length);
    });

    it('truncates to a prefix of the original and marks it with an ellipsis', () => {
        const title = 'Senior Principal Software Development Engineer at Acme Systems Private Limited, India';
        expect(estimateTitlePixelWidth(title)).toBeGreaterThan(SERP_LIMITS.desktop.title);
        const cut = truncateTitleByPixels(title, SERP_LIMITS.desktop.title);
        expect(cut).toMatch(/\.\.\.$/);
        expect(title.startsWith(cut.slice(0, -3))).toBe(true);
        expect(cut.length).toBeLessThan(title.length);
    });
});

describe('truncateDescription', () => {
    it('keeps a short description intact', () => {
        const text = 'Current opening at Acme in Bengaluru.';
        expect(truncateDescription(text)).toBe(text);
    });

    it('bounds a long description and ends with an ellipsis', () => {
        const text = 'x '.repeat(400);
        const cut = truncateDescription(text);
        expect(cut.length).toBeLessThan(text.length);
        expect(cut.endsWith('...')).toBe(true);
    });
});
