import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  toListingView,
  toListingWriteResponse,
} = await loadModule('api/listings.ts', 'src');

// --- toListingView: GET /api/internal/mcp/listings/:id listing row -> ListingView ---
// The row shape mirrors the get_listing tool OUTPUT_SCHEMA fields, in order.

test('toListingView: a full row maps every field and drops keys outside the listing view', () => {
  const view = toListingView({
    id: 'opp-1',
    slug: 'software-developer-at-acme',
    status: 'PUBLISHED',
    title: 'Software Developer',
    company: 'Acme',
    sourceLink: 'https://example.com/posting',
    applyLink: 'https://acme.example/apply',
    description: 'A role at Acme',
    locations: ['Bengaluru', 'Remote'],
    workMode: 'HYBRID',
    salaryRange: '6-9 LPA',
    salaryMin: 600000,
    salaryMax: 900000,
    salaryPeriod: 'YEARLY',
    stipend: '25000',
    employmentTypes: ['FULL_TIME'],
    requiredSkills: ['TypeScript', 'Node.js'],
    allowedDegrees: ['B.Tech'],
    allowedCourses: ['CSE'],
    allowedAvailability: ['IMMEDIATE'],
    category: 'SOFTWARE',
    recruitmentMethod: 'DIRECT',
    sector: 'PRIVATE',
    tags: ['node', 'backend'],
    jobFunction: 'Engineering',
    selectionProcess: 'Interview',
    notesHighlights: 'Highlights',
    incentives: 'Bonus',
    experienceMin: 0,
    experienceMax: 2,
    expiresAt: '2026-12-31T00:00:00.000Z',
    driveDetails: { venue: 'Acme Office', city: 'Bengaluru' },
    governmentJobDetails: null,
    eventDetails: { startsAt: '2026-12-20T10:00:00.000Z' },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    // Keys outside the get_listing view are dropped.
    deletedAt: '2026-12-03T00:00:00.000Z',
    internalNotes: 'not for the tool result',
  });
  assert.deepEqual(view, {
    id: 'opp-1',
    slug: 'software-developer-at-acme',
    status: 'PUBLISHED',
    title: 'Software Developer',
    company: 'Acme',
    sourceLink: 'https://example.com/posting',
    applyLink: 'https://acme.example/apply',
    description: 'A role at Acme',
    locations: ['Bengaluru', 'Remote'],
    workMode: 'HYBRID',
    salaryRange: '6-9 LPA',
    salaryMin: 600000,
    salaryMax: 900000,
    salaryPeriod: 'YEARLY',
    stipend: '25000',
    employmentTypes: ['FULL_TIME'],
    requiredSkills: ['TypeScript', 'Node.js'],
    allowedDegrees: ['B.Tech'],
    allowedCourses: ['CSE'],
    allowedAvailability: ['IMMEDIATE'],
    category: 'SOFTWARE',
    recruitmentMethod: 'DIRECT',
    sector: 'PRIVATE',
    tags: ['node', 'backend'],
    jobFunction: 'Engineering',
    selectionProcess: 'Interview',
    notesHighlights: 'Highlights',
    incentives: 'Bonus',
    experienceMin: 0,
    experienceMax: 2,
    expiresAt: '2026-12-31T00:00:00.000Z',
    driveDetails: { venue: 'Acme Office', city: 'Bengaluru' },
    governmentJobDetails: null,
    eventDetails: { startsAt: '2026-12-20T10:00:00.000Z' },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  });
});

test('toListingView: an empty row defaults required text to empty, nullable fields to null and lists to []', () => {
  assert.deepEqual(toListingView({}), {
    id: '',
    slug: '',
    status: '',
    title: null,
    company: null,
    sourceLink: null,
    applyLink: null,
    description: null,
    locations: [],
    workMode: null,
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    salaryPeriod: null,
    stipend: null,
    employmentTypes: [],
    requiredSkills: [],
    allowedDegrees: [],
    allowedCourses: [],
    allowedAvailability: [],
    category: null,
    recruitmentMethod: null,
    sector: null,
    tags: [],
    jobFunction: null,
    selectionProcess: null,
    notesHighlights: null,
    incentives: null,
    experienceMin: null,
    experienceMax: null,
    expiresAt: null,
    driveDetails: null,
    governmentJobDetails: null,
    eventDetails: null,
    createdAt: null,
    updatedAt: null,
  });
});

test('toListingView: a missing or non-object row maps to the empty-row defaults', () => {
  const empty = toListingView({});
  assert.deepEqual(toListingView(null), empty);
  assert.deepEqual(toListingView(undefined), empty);
  assert.deepEqual(toListingView('opp-1'), empty);
  assert.deepEqual(toListingView(42), empty);
  assert.deepEqual(toListingView([]), empty);
});

test('toListingView: numeric id is stringified, non-string slug and status become empty text', () => {
  const view = toListingView({ id: 42, slug: 7, status: null });
  assert.equal(view.id, '42');
  assert.equal(view.slug, '');
  assert.equal(view.status, '');
  assert.equal(toListingView({ id: null }).id, '');
  assert.equal(toListingView({ slug: '   ', status: '  ' }).slug, '');
  assert.equal(toListingView({ slug: '   ', status: '  ' }).status, '');
});

test('toListingView: nullable text is non-blank text — whitespace-only is null, survivors stay untrimmed', () => {
  const view = toListingView({
    title: '   ',
    company: '  Acme  ',
    workMode: 42,
    description: '',
    expiresAt: 123,
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(view.title, null);
  assert.equal(view.company, '  Acme  ');
  assert.equal(view.workMode, null);
  assert.equal(view.description, null);
  assert.equal(view.expiresAt, null);
  assert.equal(view.createdAt, '2026-12-01T00:00:00.000Z');
});

test('toListingView: numbers pass only finite numbers — numeric strings, NaN and Infinity are null, zero is kept', () => {
  const view = toListingView({
    salaryMin: '600000',
    salaryMax: Number.NaN,
    experienceMin: 0,
    experienceMax: Infinity,
  });
  assert.equal(view.salaryMin, null);
  assert.equal(view.salaryMax, null);
  assert.equal(view.experienceMin, 0);
  assert.equal(view.experienceMax, null);
  assert.equal(toListingView({ salaryMin: 0 }).salaryMin, 0);
  assert.equal(toListingView({ salaryMin: null }).salaryMin, null);
});

test('toListingView: text lists keep only string elements verbatim, a non-array list is empty', () => {
  const view = toListingView({
    locations: 'Bengaluru',
    tags: ['node', 42, '', '  ', null, 'backend'],
    requiredSkills: null,
    employmentTypes: [],
  });
  assert.deepEqual(view.locations, []);
  assert.deepEqual(view.tags, ['node', '', '  ', 'backend']);
  assert.deepEqual(view.requiredSkills, []);
  assert.deepEqual(view.employmentTypes, []);
});

test('toListingView: nested detail records pass through verbatim, anything else becomes null', () => {
  const view = toListingView({
    driveDetails: { venue: 'Hall 1', nested: { floor: 2 }, when: ['2026-12-20'] },
    governmentJobDetails: ['not', 'a', 'record'],
    eventDetails: 'raw',
  });
  assert.deepEqual(view.driveDetails, { venue: 'Hall 1', nested: { floor: 2 }, when: ['2026-12-20'] });
  assert.equal(view.governmentJobDetails, null);
  assert.equal(view.eventDetails, null);
  assert.deepEqual(toListingView({ driveDetails: {} }).driveDetails, {});
  assert.equal(toListingView({ driveDetails: null }).driveDetails, null);
  assert.equal(toListingView({ governmentJobDetails: 42 }).governmentJobDetails, null);
});

// --- toListingWriteResponse: PUT /api/internal/mcp/listings/:id response -> ListingWriteResponse ---

test('toListingWriteResponse: a full response maps every field and drops keys outside the write response', () => {
  assert.deepEqual(toListingWriteResponse({
    success: true,
    created: true,
    updatedExisting: false,
    published: true,
    message: 'Listing updated',
    listing: { id: 'opp-1', slug: 'software-developer-at-acme', status: 'PUBLISHED' },
    listingId: 'dropped',
  }), {
    success: true,
    created: true,
    updatedExisting: false,
    published: true,
    message: 'Listing updated',
    listing: { id: 'opp-1', slug: 'software-developer-at-acme', status: 'PUBLISHED' },
  });
});

test('toListingWriteResponse: an empty response defaults flags to false, message to empty and listing to an empty record', () => {
  const response = toListingWriteResponse({});
  assert.deepEqual(response, {
    success: false,
    published: false,
    message: '',
    listing: {},
  });
  assert.equal('created' in response, false);
  assert.equal('updatedExisting' in response, false);
});

test('toListingWriteResponse: only strict true is a true flag, false booleans are kept', () => {
  const response = toListingWriteResponse({ success: 'true', published: 1, message: 'Saved', listing: { id: 'opp-1' } });
  assert.equal(response.success, false);
  assert.equal(response.published, false);
  assert.deepEqual(
    toListingWriteResponse({ success: false, published: false, created: false, updatedExisting: true }),
    { success: false, created: false, updatedExisting: true, published: false, message: '', listing: {} },
  );
});

test('toListingWriteResponse: created and updatedExisting are included only when boolean', () => {
  const response = toListingWriteResponse({ created: 'yes', updatedExisting: 1 });
  assert.equal('created' in response, false);
  assert.equal('updatedExisting' in response, false);
  assert.deepEqual(toListingWriteResponse({ created: null }).created, undefined);
});

test('toListingWriteResponse: message is non-blank text with an empty-text default', () => {
  assert.equal(toListingWriteResponse({ message: '  Updated  ' }).message, '  Updated  ');
  assert.equal(toListingWriteResponse({ message: '   ' }).message, '');
  assert.equal(toListingWriteResponse({ message: 42 }).message, '');
  assert.equal(toListingWriteResponse({ message: null }).message, '');
});

test('toListingWriteResponse: listing passes a record through verbatim and anything else becomes an empty record', () => {
  assert.deepEqual(toListingWriteResponse({ listing: { id: 'opp-1', nested: { a: [1, null] } } }).listing,
    { id: 'opp-1', nested: { a: [1, null] } });
  assert.deepEqual(toListingWriteResponse({ listing: {} }).listing, {});
  assert.deepEqual(toListingWriteResponse({ listing: null }).listing, {});
  assert.deepEqual(toListingWriteResponse({ listing: 'opp-1' }).listing, {});
  assert.deepEqual(toListingWriteResponse({ listing: ['opp-1'] }).listing, {});
  assert.deepEqual(toListingWriteResponse({ listing: 42 }).listing, {});
});
