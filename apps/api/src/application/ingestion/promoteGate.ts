/**
 * The promote gates: freshness window and the walk-in drive gate.
 *
 * Extracted verbatim from promote.ts. checkDriveGate is re-exported by
 * the promote facade; resolveMaxAgeDays/isFresh are used by the cycle.
 * Nothing here may import from promote.ts.
 */

import { env, isPlausibleVenueAddress } from '@fresherflow/utils';
import type { DriveFacts, PromoteHoldReason } from './promoteShared';

/** The placeholder the processor writes when a drive has no parsed date. */
const SYNTHETIC_DATE_LABEL = 'active walk-in';

/** Contact names that mean "nobody" and therefore are not a contact. */
const GENERIC_CONTACT_NAMES = new Set([
    'hr', 'admin', 'administrator', 'team', 'company', 'support', 'recruiter',
    'talent acquisition', 'human resources', 'office', 'management', 'staff',
    'hr team', 'recruitment team', 'n a', 'na', 'none', 'tbd',
]);

export function resolveMaxAgeDays(explicit?: number): number {
    if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) {
        return Math.floor(explicit);
    }
    const fromEnv = Number.parseInt(env.PROMOTE_MAX_AGE_DAYS ?? '', 10);
    if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
    return 14;
}

export function isFresh(timestamp: Date | string | null | undefined, maxAgeDays: number): boolean {
    if (!timestamp) return false;
    const parsed = timestamp instanceof Date ? timestamp : new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) return false;
    const ageMs = Date.now() - parsed.getTime();
    // A row dated in the future is treated as fresh (clock skew, re-import).
    if (ageMs < 0) return true;
    return ageMs <= maxAgeDays * 24 * 60 * 60 * 1000;
}

/**
 * Is the contact block a real contact?
 *
 * A generic name ("HR Team") is not a contact: it tells a fresher nothing
 * about who to ask for when they arrive.
 */
function hasUsableContact(drive: DriveFacts): boolean {
    const phone = drive.contactPhone?.replace(/[^0-9+]/g, '') ?? '';
    if (phone.replace(/\D/g, '').length >= 10) return true;

    const person = drive.contactPerson?.trim();
    if (!person) return false;
    const normalized = person.toLowerCase().replace(/\s+/g, ' ').replace(/\./g, '');
    if (GENERIC_CONTACT_NAMES.has(normalized)) return false;
    // A single letter or a pure placeholder is not a person.
    if (normalized.length < 3) return false;
    return true;
}

/**
 * Does the drive carry a date that was actually stated?
 *
 * `parseWalkInDetails` invents an expiry ("now + 3 days at 5:00 PM") when the
 * source has no date, and labels the drive "Active Walk-in". A date that
 * exists only because of that fallback is not a real date, so a drive whose
 * only date label is the placeholder is treated as dateless.
 */
function hasRealDriveDate(drive: DriveFacts): boolean {
    if (drive.dates.length === 0) return false;
    const label = drive.dateRange?.trim().toLowerCase();
    if (!label) return false;
    if (label === SYNTHETIC_DATE_LABEL || label === 'active' || label === 'active drive') {
        return false;
    }
    return true;
}

/** A row that looks like a drive must pass the drive gate. */
export function checkDriveGate(
    drive: DriveFacts,
    city: string | null,
): PromoteHoldReason | null {
    if (!hasRealDriveDate(drive)) return 'drive-without-date';
    if (!isPlausibleVenueAddress(drive.venueAddress, city)) return 'drive-without-venue';
    if (!hasUsableContact(drive)) return 'drive-without-contact';
    return null;
}
