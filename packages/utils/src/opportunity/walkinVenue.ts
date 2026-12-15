// @fresherflow/utils — walk-in venue derivation (pure helpers, caller-supplied values win)

/**
 * Pure derivation helpers for walk-in venues.
 *
 * A walk-in submission often states only a free-text address ("Acme Office,
 * HITEC City, Hyderabad, Telangana 500081") and a locations list. Without
 * derivation the stored DriveDetails row carries no city, cluster or
 * coordinates, and the Opportunity discovery columns (driveCity/nextDriveAt)
 * stay null — so city pages and "drives near me" can never find the drive.
 *
 * Every function here is pure and conservative: caller-supplied values win,
 * a maps link supplies exact coordinates, a matched tech cluster supplies its
 * centroid, and anything else stays null. City-centre coordinates are never
 * used as a persisted venue pin, and no value is invented.
 */
import { CITY_TO_STATE, INDIAN_CITIES } from '@fresherflow/constants';
import { CITIES_WITH_CLUSTERS, matchTechCluster } from './walkin-clusters.js';

/** Legacy/renamed city names folded onto their canonical taxonomy name. */
const CITY_ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru',
  gurgaon: 'Gurugram',
  secunderabad: 'Hyderabad',
  bombay: 'Mumbai',
  madras: 'Chennai',
  calcutta: 'Kolkata',
  poona: 'Pune',
  cochin: 'Kochi',
  trivandrum: 'Thiruvananthapuram',
  vizag: 'Visakhapatnam',
};

let cityByLowerCache: Map<string, string> | null = null;

function canonicalCityName(lower: string): string | undefined {
  if (!cityByLowerCache) {
    cityByLowerCache = new Map(INDIAN_CITIES.map((name) => [name.toLowerCase(), name]));
  }
  return cityByLowerCache.get(lower);
}

/** First Indian PIN code in the text, or null. Bounded before matching. */
export function extractPincode(text?: string | null): string | null {
  if (!text) return null;
  const match = text.slice(0, 2000).match(/\b[1-9][0-9]{5}\b/);
  return match ? match[0] : null;
}

function titleCaseWords(value: string): string {
  return value
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Resolve one comma-free segment to a canonical city, or null. Tries the whole
 * segment first, then drops trailing words one at a time ("Hyderabad
 * Telangana India" -> "Hyderabad").
 */
function resolveCitySegment(segment: string): string | null {
  const cleaned = segment.replace(/\s+/g, ' ').trim().replace(/[\s,.]+$/, '');
  if (!cleaned) return null;
  const words = cleaned.split(' ');
  if (words.length > 0 && /^[1-9][0-9]{5}$/.test(words[words.length - 1])) words.pop();
  for (let end = words.length; end >= 1; end -= 1) {
    const candidate = words.slice(0, end).join(' ');
    const lower = candidate.toLowerCase();
    const alias = CITY_ALIASES[lower];
    if (alias) return alias;
    const known = canonicalCityName(lower);
    if (known) return known;
    if (CITY_TO_STATE[lower]) return titleCaseWords(candidate);
  }
  return null;
}

function firstResolvedCity(text?: string | null): string | null {
  if (!text) return null;
  for (const segment of text.slice(0, 2000).split(/[,;/|\n]/)) {
    const resolved = resolveCitySegment(segment);
    if (resolved) return resolved;
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.split('').map((ch) => (/[.*+?^()|[\]\\]/.test(ch) ? '\\' + ch : ch)).join('');
}

function containsWord(lowerText: string, needleLower: string): boolean {
  return new RegExp('(^|[^a-z])' + escapeRegExp(needleLower) + '([^a-z]|$)').test(lowerText);
}

/**
 * Canonical city for a caller-supplied city, else detected from fallback text
 * (venue address / locations), else null.
 *
 * Alias-folds through the shared taxonomy first (Bangalore -> Bengaluru,
 * Gurgaon -> Gurugram, Secunderabad -> Hyderabad), then recognises whole
 * segments, then known city names appearing anywhere in the fallback text.
 */
export function canonicalCity(
  input?: string | null,
  fallbackText?: string | string[] | null,
): string | null {
  const fromInput = firstResolvedCity(input);
  if (fromInput) return fromInput;

  const fallback = Array.isArray(fallbackText) ? fallbackText.join(', ') : (fallbackText ?? '');
  if (!fallback.trim()) return null;
  const bounded = fallback.slice(0, 2000);
  const fromSegment = firstResolvedCity(bounded);
  if (fromSegment) return fromSegment;

  const lower = bounded.toLowerCase();
  for (const city of CITIES_WITH_CLUSTERS) {
    if (containsWord(lower, city.toLowerCase())) return city;
  }
  for (const [alias, target] of Object.entries(CITY_ALIASES)) {
    if (containsWord(lower, alias)) return target;
  }
  return null;
}

function toValidCoords(latitude: number, longitude: number): { latitude: number; longitude: number } | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  if (latitude === 0 && longitude === 0) return null;
  return { latitude, longitude };
}

/**
 * Coordinates embedded in a Google Maps link: the exact place pin
 * (!3d...!4d...) wins over the viewport centre in the @lat,lng form.
 * Returns null when the link carries neither (short links, search queries).
 */
export function coordsFromMapsLink(url?: string | null): { latitude: number; longitude: number } | null {
  if (!url) return null;
  const bounded = url.slice(0, 2000);
  const pin = bounded.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (pin) {
    const coords = toValidCoords(Number(pin[1]), Number(pin[2]));
    if (coords) return coords;
  }
  const at = bounded.match(/@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if (at) return toValidCoords(Number(at[1]), Number(at[2]));
  return null;
}

/**
 * Start time of a time-range string when it parses like HH:mm (optionally with
 * AM/PM), e.g. "10:00 AM - 1:00 PM" -> "10:00 AM". The whole range string is
 * never returned as a reporting time.
 */
export function parseTimeRangeStart(timeRange?: string | null): string | null {
  if (!timeRange) return null;
  const match = timeRange.slice(0, 120).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp]\.?[Mm]\.?)?/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3] ? match[3].replace(/\./g, '').toUpperCase() : '';
  if (minute > 59) return null;
  if (meridiem ? hour < 1 || hour > 12 : hour > 23) return null;
  return match[1] + ':' + match[2] + (meridiem ? ' ' + meridiem : '');
}

export interface WalkInVenueInput {
  city?: string | null;
  venueCity?: string | null;
  locations?: string[] | null;
  location?: string | null;
  venueAddress?: string | null;
  venueArea?: string | null;
  landmark?: string | null;
  venueLink?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  pincode?: string | null;
  clusterName?: string | null;
}

export interface DerivedWalkInVenue {
  city: string | null;
  clusterName: string | null;
  latitude: number | null;
  longitude: number | null;
  pincode: string | null;
}

function cleanSuppliedCity(raw?: string | null): string | null {
  if (!raw?.trim()) return null;
  const canonical = canonicalCity(raw, null);
  if (canonical) return canonical;
  const first = raw
    .split(/[,;/|]/)[0]
    .replace(/\s+/g, ' ')
    .replace(/\b[1-9][0-9]{5}\b/g, '')
    .replace(/[\s,.]+$/, '')
    .trim();
  return first ? first.slice(0, 120) : null;
}

function suppliedCoords(latitude?: number | null, longitude?: number | null): { latitude: number; longitude: number } | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

/**
 * Derive the structured venue fields for a walk-in from whatever the caller
 * supplied. Precedence: supplied values > maps-link coordinates >
 * matched tech-cluster centroid > null. Pincode and city are likewise taken
 * from the supplied fields or extracted from the venue text; nothing is
 * invented.
 */
export function deriveWalkInVenue(input: WalkInVenueInput): DerivedWalkInVenue {
  const venueText = [input.venueAddress, input.venueArea, input.landmark]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(', ');
  const fallbackText = [venueText, ...(input.locations ?? []), input.location]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(', ');

  const cluster = matchTechCluster(fallbackText);
  const coords = suppliedCoords(input.latitude, input.longitude)
    ?? coordsFromMapsLink(input.venueLink)
    ?? (cluster ? { latitude: cluster.latitude, longitude: cluster.longitude } : null);

  const city = cleanSuppliedCity(input.city ?? input.venueCity)
    ?? canonicalCity(null, fallbackText)
    ?? cluster?.cluster.city
    ?? null;

  const suppliedPincode = input.pincode?.trim() ?? '';
  const pincode = /^[1-9][0-9]{5}$/.test(suppliedPincode)
    ? suppliedPincode
    : (extractPincode(fallbackText) ?? extractPincode(input.venueLink));

  return {
    city,
    clusterName: input.clusterName?.trim() ? input.clusterName.trim() : (cluster?.cluster.name ?? null),
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    pincode,
  };
}

// ── Drive date-range expansion ────────────────────────────────────────────────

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

const MAX_RANGE_DAYS = 31;
const DAY_MS = 86_400_000;

function monthIndex(name: string): number | undefined {
  const lower = name.toLowerCase();
  return MONTH_INDEX[lower] ?? MONTH_INDEX[lower.slice(0, 3)];
}

function utcDate(year: number, month: number, day: number): Date | null {
  if (day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month, day));
  // Reject overflow (e.g. 31 Feb rolls into March).
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date;
}

function expandInclusive(start: Date | null, end: Date | null): Date[] {
  if (!start || !end) return [];
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (days < 0 || days > MAX_RANGE_DAYS) return [];
  const dates: Date[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) dates.push(new Date(t));
  return dates;
}

function parseMonthNameRange(text: string): Date[] {
  // "4 - 6 Dec 2026"
  let m = text.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    const month = monthIndex(m[3]);
    if (month !== undefined) {
      return expandInclusive(utcDate(Number(m[4]), month, Number(m[1])), utcDate(Number(m[4]), month, Number(m[2])));
    }
    return [];
  }
  // "4 Dec - 6 Dec 2026" / "4 Dec - 6 2026"
  m = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s*-\s*(\d{1,2})(?:\s+([A-Za-z]+))?\s+(\d{4})$/);
  if (m) {
    const endMonth = monthIndex(m[4] ?? m[2]);
    const startMonth = monthIndex(m[2]);
    if (startMonth !== undefined && endMonth !== undefined) {
      return expandInclusive(
        utcDate(Number(m[5]), startMonth, Number(m[1])),
        utcDate(Number(m[5]), endMonth, Number(m[3])),
      );
    }
    return [];
  }
  // "Dec 4 - Dec 6 2026" / "Dec 4 - 6 2026"
  m = text.match(/^([A-Za-z]+)\s+(\d{1,2})\s*-\s*(?:([A-Za-z]+)\s+)?(\d{1,2})\s+(\d{4})$/);
  if (m) {
    const startMonth = monthIndex(m[1]);
    const endMonth = monthIndex(m[3] ?? m[1]);
    if (startMonth !== undefined && endMonth !== undefined) {
      return expandInclusive(
        utcDate(Number(m[5]), startMonth, Number(m[2])),
        utcDate(Number(m[5]), endMonth, Number(m[4])),
      );
    }
    return [];
  }
  // Single day: "4 Dec 2026" / "Dec 4 2026"
  m = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    const month = monthIndex(m[2]);
    const day = month !== undefined ? utcDate(Number(m[3]), month, Number(m[1])) : null;
    return day ? [day] : [];
  }
  m = text.match(/^([A-Za-z]+)\s+(\d{1,2})\s+(\d{4})$/);
  if (m) {
    const month = monthIndex(m[1]);
    const day = month !== undefined ? utcDate(Number(m[3]), month, Number(m[2])) : null;
    return day ? [day] : [];
  }
  return [];
}

/**
 * Drive dates for a walk-in: the caller's parsed dates when present, else the
 * date range expanded day by day ("4th - 6th Dec 2026" -> 4, 5, 6 Dec 2026).
 * A range without an explicit year, an inverted range, or a span over
 * MAX_RANGE_DAYS is ambiguous and yields [] rather than a guessed date.
 */
export function parseDateRangeToDates(
  dateRange?: string | null,
  existing?: readonly Date[],
): Date[] {
  const seen = new Set<number>();
  const fromExisting: Date[] = [];
  for (const value of existing ?? []) {
    if (!(value instanceof Date)) continue;
    const date = value;
    if (Number.isNaN(date.getTime()) || seen.has(date.getTime())) continue;
    seen.add(date.getTime());
    fromExisting.push(date);
  }
  if (fromExisting.length > 0) return fromExisting;
  if (!dateRange?.trim()) return [];

  const text = dateRange
    .slice(0, 120)
    .replace(/(\d+)(?:st|nd|rd|th)\b/gi, '$1')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const isoRange = text.match(/^(\d{4})-(\d{2})-(\d{2})\s*-\s*(\d{4})-(\d{2})-(\d{2})$/);
  if (isoRange) {
    return expandInclusive(
      utcDate(Number(isoRange[1]), Number(isoRange[2]) - 1, Number(isoRange[3])),
      utcDate(Number(isoRange[4]), Number(isoRange[5]) - 1, Number(isoRange[6])),
    );
  }
  const numericRange = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (numericRange) {
    return expandInclusive(
      utcDate(Number(numericRange[3]), Number(numericRange[2]) - 1, Number(numericRange[1])),
      utcDate(Number(numericRange[6]), Number(numericRange[5]) - 1, Number(numericRange[4])),
    );
  }
  const isoSingle = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoSingle) {
    const day = utcDate(Number(isoSingle[1]), Number(isoSingle[2]) - 1, Number(isoSingle[3]));
    return day ? [day] : [];
  }
  return parseMonthNameRange(text);
}