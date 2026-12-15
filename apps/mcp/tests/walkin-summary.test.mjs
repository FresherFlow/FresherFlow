import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

/**
 * Characterization of the find_walkins tool's inline shaping, lifted
 * verbatim from the handler in src/tools/find-walkins.ts.
 *
 * Seam: toWalkinSummary(row, siteUrl) per upstream row, and
 * toWalkinLines(shapedWalkins) for the text preview. The handler keeps the
 * findWalkins fetch, its error-to-isError mapping, and the return envelope.
 *
 * Deliberately NOT the canonical coerce helpers, as the original comment in
 * the handler documents: String(...) preserves non-string upstream values
 * (42 -> '42', a null list element -> 'null') and typeof-number checks pass
 * NaN/Infinity, where asText/asTextList drop them and asNumber rejects
 * non-finite. These tests pin that malformed-payload behaviour.
 */

const { toWalkinSummary, toWalkinLines } = await loadModule('tools/find-walkins.ts', 'src');

const SITE = 'https://fresherflow.in';

const fullRow = () => ({
  id: 'w1',
  slug: 'acme-drive',
  title: 'Acme Hiring Drive',
  company: 'Acme',
  locations: ['Hyderabad'],
  recruitmentMethod: 'WALK_IN',
  dates: ['2026-10-04'],
  dateRange: '4 Oct',
  timeRange: '10am',
  reportingTime: '9:30am',
  venueAddress: '1 Main Street',
  venueLink: 'https://maps.example/acme',
  city: 'Hyderabad',
  landmark: 'Near Metro',
  clusterName: 'HITEC City',
  latitude: 17.44,
  longitude: 78.35,
  transitInfo: 'Metro',
  pincode: '500081',
  coordSource: 'exact',
  nextDriveAt: '2026-10-04T00:00:00.000Z',
  requiredDocuments: ['Resume'],
  contactPerson: 'Rao',
  contactPhone: '123',
  selectionProcess: 'Interview',
  distanceKm: 2.34,
  score: 7,
  matchReasons: ['skill match'],
  extraKey: 'preserved',
});

test('toWalkinSummary: a full row passes through field-for-field, extras preserved, url built from siteUrl + raw slug', () => {
  const summary = toWalkinSummary(fullRow(), SITE);
  assert.deepEqual(summary, {
    ...fullRow(),
    url: 'https://fresherflow.in/drives/walk-in/acme-drive',
  });
});

test('toWalkinSummary: url is siteUrl + /drives/walk-in/ + raw slug, unencoded; empty siteUrl stays relative', () => {
  assert.equal(
    toWalkinSummary({ slug: 'a b/c' }, SITE).url,
    'https://fresherflow.in/drives/walk-in/a b/c',
  );
  assert.equal(toWalkinSummary({ slug: 'acme-drive' }, '').url, '/drives/walk-in/acme-drive');
  // No trailing-slash handling, as implemented.
  assert.equal(
    toWalkinSummary({ slug: 'acme-drive' }, 'https://fresherflow.in/').url,
    'https://fresherflow.in//drives/walk-in/acme-drive',
  );
});

test('toWalkinSummary: missing fields default to empty string / empty list / null / score 0', () => {
  const summary = toWalkinSummary({}, SITE);
  assert.deepEqual(summary, {
    id: '',
    slug: '',
    title: '',
    company: '',
    locations: [],
    recruitmentMethod: null,
    dates: [],
    dateRange: null,
    timeRange: null,
    reportingTime: null,
    venueAddress: null,
    venueLink: null,
    city: null,
    landmark: null,
    clusterName: null,
    pincode: null,
    coordSource: 'none',
    nextDriveAt: null,
    latitude: null,
    longitude: null,
    transitInfo: null,
    requiredDocuments: [],
    contactPerson: null,
    contactPhone: null,
    selectionProcess: null,
    distanceKm: null,
    score: 0,
    matchReasons: [],
    // Raw slug is undefined here: the template renders it literally.
    url: 'https://fresherflow.in/drives/walk-in/undefined',
  });
});

test('toWalkinSummary: non-string scalars are String()-coerced, including inside lists', () => {
  const summary = toWalkinSummary({
    id: 42,
    slug: 123,
    title: 0,
    company: false,
    locations: [null, 'Hyderabad', 42],
    recruitmentMethod: 7,
    dates: '2026-10-04',
    city: 0,
  }, SITE);
  assert.equal(summary.id, '42');
  assert.equal(summary.slug, '123');
  assert.equal(summary.title, '0');
  assert.equal(summary.company, 'false');
  assert.deepEqual(summary.locations, ['null', 'Hyderabad', '42']);
  assert.equal(summary.recruitmentMethod, '7');
  // A bare string is not an array: dates default to [].
  assert.deepEqual(summary.dates, []);
  assert.equal(summary.city, '0');
  assert.equal(summary.url, 'https://fresherflow.in/drives/walk-in/123');
});

test('toWalkinSummary: coordSource passes through when valid, else derives from coords/cluster', () => {
  assert.equal(toWalkinSummary({ coordSource: 'cluster', latitude: 17.44, longitude: 78.35 }, SITE).coordSource, 'cluster');
  assert.equal(toWalkinSummary({ coordSource: 'bogus', latitude: 17.44, longitude: 78.35 }, SITE).coordSource, 'exact');
  assert.equal(toWalkinSummary({ clusterName: 'HITEC City' }, SITE).coordSource, 'cluster');
  assert.equal(toWalkinSummary({ pincode: 500081 }, SITE).pincode, '500081');
  assert.equal(toWalkinSummary({ nextDriveAt: '2026-10-04' }, SITE).nextDriveAt, '2026-10-04');
});

test('toWalkinSummary: null and undefined nullable fields become null; other falsy values are kept', () => {
  const summary = toWalkinSummary({
    recruitmentMethod: null,
    dateRange: undefined,
    city: '',
    venueAddress: 0,
  }, SITE);
  assert.equal(summary.recruitmentMethod, null);
  assert.equal(summary.dateRange, null);
  // == null only matches null/undefined: '' and 0 survive String().
  assert.equal(summary.city, '');
  assert.equal(summary.venueAddress, '0');
});

test('toWalkinSummary: numeric fields keep NaN/Infinity (typeof number) and drop non-numbers', () => {
  const summary = toWalkinSummary({
    latitude: NaN,
    longitude: '78.35',
    distanceKm: Infinity,
    score: '9',
  }, SITE);
  assert.equal(Number.isNaN(summary.latitude), true);
  assert.equal(summary.longitude, null);
  assert.equal(summary.distanceKm, Infinity);
  assert.equal(summary.score, 0);

  const nanScore = toWalkinSummary({ score: NaN }, SITE);
  assert.equal(Number.isNaN(nanScore.score), true);
});

// --- toWalkinLines ------------------------------------------------------------

const shaped = (overrides = {}) => ({
  title: 'Acme Hiring Drive',
  company: 'Acme',
  dateRange: '4 Oct',
  dates: ['2026-10-04'],
  venueAddress: '1 Main Street',
  city: 'Hyderabad',
  distanceKm: 2.34,
  url: 'https://fresherflow.in/drives/walk-in/acme-drive',
  ...overrides,
});

test('toWalkinLines: composes title — company — when — where — distance — url, distance to one decimal', () => {
  assert.deepEqual(toWalkinLines([shaped()]), [
    'Acme Hiring Drive — Acme — 4 Oct — 1 Main Street — ~2.3 km — https://fresherflow.in/drives/walk-in/acme-drive',
  ]);
});

test('toWalkinLines: when/where fall back dateRange -> dates[0] -> text, venueAddress -> city -> text', () => {
  assert.deepEqual(toWalkinLines([shaped({ dateRange: '', venueAddress: '' })]), [
    'Acme Hiring Drive — Acme — 2026-10-04 — Hyderabad — ~2.3 km — https://fresherflow.in/drives/walk-in/acme-drive',
  ]);
  assert.deepEqual(toWalkinLines([shaped({ dateRange: null, dates: [], venueAddress: null, city: null, distanceKm: null })]), [
    'Acme Hiring Drive — Acme — dates not shared — venue not shared — https://fresherflow.in/drives/walk-in/acme-drive',
  ]);
});

test('toWalkinLines: distance is omitted only for null; 0 renders 0.0 and NaN renders NaN', () => {
  assert.equal(toWalkinLines([shaped({ distanceKm: 0 })])[0].includes(' — ~0.0 km — '), true);
  assert.equal(toWalkinLines([shaped({ distanceKm: NaN })])[0].includes(' — ~NaN km — '), true);
});

test('toWalkinLines: preview caps at 10 lines; an empty list gets the no-matches line', () => {
  const many = Array.from({ length: 12 }, (_, i) => shaped({ title: 'Drive ' + (i + 1) }));
  const lines = toWalkinLines(many);
  assert.equal(lines.length, 10);
  assert.equal(lines[0].startsWith('Drive 1 — '), true);
  assert.equal(lines[9].startsWith('Drive 10 — '), true);

  assert.deepEqual(toWalkinLines([]), [
    'No live walk-in drives matched these filters. A just-published drive can take about 30 seconds to appear.',
  ]);
});
