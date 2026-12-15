// @fresherflow/utils — Opportunity Data Normalization
// Merged logic from Web and Parser for ultimate consistency.

import type { Opportunity, ParsedJob } from '@fresherflow/types';
import { generateSlug } from '@fresherflow/utils';

// ── Shared Constants ─────────────────────────────────────────────────────────

const MONTH_INDEX: Record<string, number> = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11,
};

import { COUNTRY_LIST, getStateForCity, isStateName } from '@fresherflow/constants';

export { getStateForCity, isStateName };

// ── Salary Normalization ──────────────────────────────────────────────────────

export interface NormalizedSalary {
    min?: number;
    max?: number;
    period?: 'MONTHLY' | 'YEARLY';
    range?: string;
}

export function normalizeSalary(text: string): NormalizedSalary {
    if (text.length > 500) text = text.substring(0, 500);
    const textLower = text.toLowerCase();
    const period =
        textLower.includes('per month') || textLower.includes('/ month') ||
        textLower.includes('monthly') || /\bpm\b/.test(textLower)
            ? 'MONTHLY'
            : 'YEARLY';

    // "6-8 LPA"
    const lpaMatch = text.match(/([\d.]+)\s*(?:-|to)\s*([\d.]+)\s*(?:lac|lacs|lpa|l\.p\.a\.?|p\.a\.)/i);
    if (lpaMatch) {
        const min = parseFloat(lpaMatch[1]);
        const max = parseFloat(lpaMatch[2]);
        return { min, max, period: 'YEARLY', range: `${min}-${max} LPA` };
    }

    // "5 LPA"
    const singleLpaMatch = text.match(/([\d.]+)\s*(?:lac|lacs|lpa)/i);
    if (singleLpaMatch) {
        const val = parseFloat(singleLpaMatch[1]);
        return { min: val, period: 'YEARLY', range: `${val} LPA` };
    }

    // "₹30,000/month"
    const monthlyMatch = text.match(/(?:₹|rs)?\s*([\d,]+)k?\s*(?:\/\s*month|per\s+month|pm\b)/i);
    if (monthlyMatch) {
        const raw = monthlyMatch[1].replace(/,/g, '');
        const isK = monthlyMatch[0].toLowerCase().includes('k');
        const val = parseInt(raw) * (isK ? 1000 : 1);
        const kVal = val / 1000;
        return {
            min: val,
            period: 'MONTHLY',
            range: `${Number.isInteger(kVal) ? kVal.toFixed(0) : kVal.toFixed(1)}k/month`
        };
    }

    return { period: period as 'MONTHLY' | 'YEARLY' };
}

/**
 * Normalizes salary input for display compatibility.
 */
export const normalizeSalaryString = (raw?: string | number | null): string | null => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') {
        if (raw <= 0) return null;
        if (raw >= 100000) {
            const lpa = raw / 100000;
            return `${lpa % 1 === 0 ? lpa.toFixed(0) : lpa.toFixed(1)} LPA`;
        }
        const k = raw / 1000;
        return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k/month`;
    }
    return normalizeSalary(raw).range || null;
};

// ── Location Normalization ───────────────────────────────────────────────────

export interface NormalizedLocation {
    shortLabel: string;
    fullLabel: string;
    cities: string[];
    isRemote: boolean;
}

export const normalizeLocations = (locations?: string[] | null): NormalizedLocation => {
    if (!locations || locations.length === 0) {
        return { shortLabel: 'Remote', fullLabel: 'Remote', cities: [], isRemote: true };
    }

    const rawTokens = locations.flatMap(l => l.split(',')).map(t => t.trim().toLowerCase()).filter(Boolean);
    const REMOTE_ALIASES = ['remote', 'work from home', 'wfh', 'pan india', 'anywhere'];

    if (rawTokens.some(t => REMOTE_ALIASES.includes(t))) {
        return { shortLabel: 'Remote', fullLabel: 'Remote', cities: [], isRemote: true };
    }

    const cities: string[] = [];
    let state: string | undefined;

    rawTokens.forEach(t => {
        const mappedState = getStateForCity(t);
        const formatted = t.charAt(0).toUpperCase() + t.slice(1);
        if (mappedState) {
            cities.push(formatted);
            if (!state) state = mappedState;
        } else {
            cities.push(formatted);
        }
    });

    const uniqueCities = Array.from(new Set(cities));
    const label = uniqueCities[0] ?? 'Various Locations';

    return {
        shortLabel: uniqueCities.length > 1 ? `${label} +${uniqueCities.length - 1}` : label,
        fullLabel: uniqueCities.join(', '),
        cities: uniqueCities,
        isRemote: false,
    };
};

const COUNTRY_NAMES = new Set(COUNTRY_LIST.map((country) => country.name.toLowerCase()));

/**
 * Strip trailing state/country/PINCODE tokens from one location entry.
 * Never strips the whole entry: a standalone state/country segment is
 * handled by the caller (dropped when a city entry exists).
 */
function stripTrailingLocationSuffix(value: string): string {
    let cleaned = value.replace(/[\s,]*\b[1-9][0-9]{5}\b[\s,.]*$/, '').trim();
    for (;;) {
        const words = cleaned.split(' ');
        let stripped = false;
        for (let take = Math.min(3, words.length - 1); take >= 1; take -= 1) {
            const suffix = words.slice(-take).join(' ').toLowerCase().replace(/\.+$/, '');
            const prefix = words.slice(0, words.length - take).join(' ');
            // A state name is only stripped when what remains is a known
            // city ("New Delhi" keeps its last word; "Hyderabad Telangana"
            // does not). Countries are always safe to strip.
            if (COUNTRY_NAMES.has(suffix) || (isStateName(suffix) && getStateForCity(prefix.toLowerCase()) !== undefined)) {
                cleaned = words.slice(0, words.length - take).join(' ').replace(/[\s,.]+$/, '').trim();
                stripped = true;
                break;
            }
        }
        if (!stripped) return cleaned;
    }
}

/**
 * Turn what a submitter sends into one entry per location.
 *
 * Agents and humans put several cities in one string: "Hyderabad and
 * Bangalore", "Hyderabad, Bangalore", "Hyderabad / Bangalore" or
 * "Hyderabad;Bangalore". Storing that verbatim creates a single location that
 * no city filter can ever match, and the card renders "Hyderabad and
 * Bangalore" as one city. Split first, then dedupe case-insensitively.
 *
 * Trailing state/country/PINCODE words are stripped from each entry
 * ("Hyderabad Telangana India 500081" -> "Hyderabad"); the full address
 * lives only in venueAddress. A segment that is nothing but a state or
 * country is dropped unless it is all the caller sent.
 *
 * Bounded before matching: the column caps each entry at 120 chars and a
 * listing at 15 locations, and untrusted input never reaches an unbounded
 * split.
 */
export function splitSubmittedLocations(input: {
    locations?: string[] | null;
    location?: string | null;
}): string[] {
    const raw = [
        ...(input.locations ?? []),
        ...(input.location ? [input.location] : []),
    ];
    const seen = new Set<string>();
    const result: string[] = [];
    const skipped: string[] = [];

    for (const value of raw) {
        if (typeof value !== 'string') continue;
        // Bound before the regex runs.
        const bounded = value.slice(0, 500);
        for (const part of bounded.split(/[,;|/]|\s+(?:and|&)\s+/i)) {
            const rawCleaned = part.replace(/\s+/g, ' ').trim();
            if (!rawCleaned) continue;
            const cleaned = stripTrailingLocationSuffix(rawCleaned).slice(0, 120);
            if (!cleaned) continue;
            const lower = cleaned.toLowerCase();
            // A name that is both a state and a city (Delhi) stays a city.
            if (getStateForCity(lower) === undefined && (isStateName(lower) || COUNTRY_NAMES.has(lower) || /^[1-9][0-9]{5}$/.test(cleaned))) {
                skipped.push(cleaned);
                continue;
            }
            const key = cleaned.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            result.push(cleaned);
            if (result.length >= 15) return result;
        }
    }

    if (result.length === 0 && skipped.length > 0) {
        return Array.from(new Set(skipped)).slice(0, 15);
    }

    return result;
}

// ── Date Normalization ────────────────────────────────────────────────────────

function toLocalInputString(date: Date): string {
    const tzOffset = date.getTimezoneOffset() * 60000;
    const local = new Date(date.getTime() - tzOffset);
    return local.toISOString().slice(0, 16);
}

export const normalizeExpiry = (text: string): string | undefined => {
    if (text.length > 1000) text = text.substring(0, 1000);
    const patterns = [
        /(?:apply\s+by|last\s+date\s+to\s+apply|last\s+date|deadline)\s*(?:[:-]\s*)?(\d{1,2}(?:st|nd|rd|th)?\s+[a-zA-Z]{3,9}(?:\s+\d{4})?)/i,
        /(?:apply\s+before)\s*(?:[:-]\s*)?(\d{1,2}(?:st|nd|rd|th)?\s+[a-zA-Z]{3,9}(?:\s+\d{4})?)/i,
        /(?:apply\s+by|last\s+date|deadline)\s*(?:[:-]\s*)?(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i,
    ];
    for (const p of patterns) {
        const m = text.match(p);
        if (!m) continue;
        const raw = m[1];
        if (/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(raw)) {
            const parts = raw.replace(/-/g, '/').split('/').map(Number);
            if (parts.length === 3) {
                const [d, mo, y] = parts;
                const year = y < 100 ? 2000 + y : y;
                const date = new Date(year, mo - 1, d, 23, 59, 0, 0);
                if (!Number.isNaN(date.getTime())) return toLocalInputString(date);
            }
            continue;
        }

        // Month name parsing
        const cleaned = raw.trim()
            .replace(/\b(\d+)st\b/gi, '$1')
            .replace(/\b(\d+)nd\b/gi, '$1')
            .replace(/\b(\d+)rd\b/gi, '$1')
            .replace(/\b(\d+)th\b/gi, '$1');
        const dMatch = cleaned.match(/(\d{1,2})\s+([a-zA-Z]{3,9})(?:\s+(\d{4}))?/);
        if (dMatch) {
            const day = Number(dMatch[1]);
            const month = MONTH_INDEX[dMatch[2].toLowerCase()];
            if (Number.isFinite(day) && month !== undefined) {
                const year = dMatch[3] ? Number(dMatch[3]) : new Date().getFullYear();
                const date = new Date(year, month, day, 23, 59, 0, 0);
                return toLocalInputString(date);
            }
        }
    }
    return undefined;
};

/**
 * Legacy Alias: Normalizes salary input for display.
 */
export const normalizeSalaryInput = normalizeSalaryString;

// ── Ingestion Pipeline Alignment ─────────────────────────────────────────────

/**
 * Maps ParsedJob output from extraction layer into a Domain Opportunity layout template.
 */
export function normalizeOpportunity(raw: ParsedJob): Partial<Opportunity> {
    return {
        title: raw.title || '',
        company: raw.company || '',
        requiredSkills: raw.skills || [],
        locations: raw.locations || [],
        workMode: raw.workMode,
        allowedPassoutYears: raw.allowedPassoutYears || [],
        salaryRange: raw.salaryRange,
    };
}

/**
 * Generates a content-based fingerprint for duplicate detection (Phase 2).
 * Normalizes title, company, and location to create a deterministic key.
 */
export function generateContentFingerprint(data: {
    title: string;
    company: string;
    locations?: string[];
    workMode?: string;
}): string {
    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

    const title = normalize(data.title);
    const company = normalize(data.company);
    const loc = normalizeLocations(data.locations).shortLabel.toLowerCase();
    const mode = (data.workMode || '').toLowerCase();

    return `${company}|${title}|${loc}|${mode}`;
}

/**
 * Generates a URL-friendly slug for an opportunity.
 */
export function generateOpportunitySlug(company: string, title: string): string {
    return generateSlug(title, company);
}
