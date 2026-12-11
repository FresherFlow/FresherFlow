import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from '../scripts/load-widget-module.mjs';

const {
  toOwnSubmission,
  toSubmissionListResponse,
  toReviewSubmission,
  toReviewQueueResponse,
} = await loadModule('api/submissions.ts', 'src');

// --- toOwnSubmission: GET /api/internal/mcp/submissions row -> OwnSubmission ---

test('toOwnSubmission: a full row maps every field and drops keys outside the own-submission view', () => {
  const row = toOwnSubmission({
    id: 'sub-1',
    title: 'Software Developer',
    company: 'Acme',
    sourceUrl: 'https://example.com/posting',
    applyUrl: 'https://acme.example/apply',
    status: 'PENDING_REVIEW',
    createdAt: '2026-12-01T00:00:00.000Z',
    opportunityId: 'opp-1',
    extractedData: { missingFields: ['salary'], score: 3 },
    opportunity: {
      id: 'opp-1',
      slug: 'software-developer-acme',
      status: 'DRAFT',
      deletedAt: null,
      deletionReason: null,
      // The own-history select also carries expiresAt; the tool shape drops it.
      expiresAt: '2026-12-20T00:00:00.000Z',
    },
    // Queue-only and internal keys are not part of this view.
    description: 'A role at Acme',
    submittedBy: { id: 'user-1', username: 'asha', fullName: 'Asha Rao' },
    submittedById: 'user-1',
  });
  assert.deepEqual(row, {
    id: 'sub-1',
    title: 'Software Developer',
    company: 'Acme',
    sourceUrl: 'https://example.com/posting',
    applyUrl: 'https://acme.example/apply',
    status: 'PENDING_REVIEW',
    createdAt: '2026-12-01T00:00:00.000Z',
    opportunityId: 'opp-1',
    extractedData: { missingFields: ['salary'], score: 3 },
    opportunity: {
      id: 'opp-1',
      slug: 'software-developer-acme',
      status: 'DRAFT',
      deletedAt: null,
      deletionReason: null,
    },
  });
});

test('toOwnSubmission: an empty row defaults nullable fields to null and required text to empty', () => {
  assert.deepEqual(toOwnSubmission({}), {
    id: '',
    title: null,
    company: null,
    sourceUrl: null,
    applyUrl: null,
    status: '',
    createdAt: '',
    opportunityId: null,
    extractedData: null,
    opportunity: null,
  });
});

test('toOwnSubmission: null fields stay null, non-string fields are rejected, numeric id is stringified', () => {
  const row = toOwnSubmission({
    id: 42,
    title: null,
    company: 7,
    sourceUrl: undefined,
    applyUrl: true,
    status: 9,
    createdAt: null,
    opportunityId: 3,
  });
  assert.deepEqual(row, {
    id: '42',
    title: null,
    company: null,
    sourceUrl: null,
    applyUrl: null,
    status: '',
    createdAt: '',
    opportunityId: null,
    extractedData: null,
    opportunity: null,
  });
});

test('toOwnSubmission: whitespace-only text is null, survivors stay untrimmed', () => {
  const row = toOwnSubmission({ title: '   ', company: '  Acme  ', status: ' PENDING_REVIEW ' });
  assert.equal(row.title, null);
  assert.equal(row.company, '  Acme  ');
  assert.equal(row.status, ' PENDING_REVIEW ');
});

test('toOwnSubmission: extractedData passes a record through verbatim and anything else becomes null', () => {
  assert.deepEqual(toOwnSubmission({ extractedData: { a: 1, nested: { b: [true, null] } } }).extractedData,
    { a: 1, nested: { b: [true, null] } });
  assert.deepEqual(toOwnSubmission({ extractedData: {} }).extractedData, {});
  assert.equal(toOwnSubmission({ extractedData: null }).extractedData, null);
  assert.equal(toOwnSubmission({}).extractedData, null);
  assert.equal(toOwnSubmission({ extractedData: 'raw' }).extractedData, null);
  assert.equal(toOwnSubmission({ extractedData: 42 }).extractedData, null);
  assert.equal(toOwnSubmission({ extractedData: ['a'] }).extractedData, null);
});

test('toOwnSubmission: opportunity is null when missing or not a record, and maps partial rows with defaults', () => {
  assert.equal(toOwnSubmission({ opportunity: null }).opportunity, null);
  assert.equal(toOwnSubmission({ opportunity: 'opp-1' }).opportunity, null);
  assert.equal(toOwnSubmission({ opportunity: 42 }).opportunity, null);
  assert.equal(toOwnSubmission({ opportunity: ['opp-1'] }).opportunity, null);
  assert.deepEqual(toOwnSubmission({ opportunity: {} }).opportunity, {
    id: '', slug: null, status: '', deletedAt: null, deletionReason: null,
  });
  assert.deepEqual(
    toOwnSubmission({ opportunity: { id: 9, slug: '  ', status: 3, deletedAt: '2026-12-02T00:00:00.000Z', deletionReason: 'Duplicate' } }).opportunity,
    { id: '9', slug: null, status: '', deletedAt: '2026-12-02T00:00:00.000Z', deletionReason: 'Duplicate' },
  );
});

// --- toSubmissionListResponse: own-history payload -> SubmissionListResponse ---

test('toSubmissionListResponse: rows map through toOwnSubmission, numeric total and status are kept', () => {
  const page = toSubmissionListResponse({
    submissions: [
      { id: 'sub-1', title: 'Developer', status: 'PUBLISHED', createdAt: '2026-12-01T00:00:00.000Z' },
      { id: 'sub-2', title: null, status: 'REJECTED', createdAt: '2026-11-01T00:00:00.000Z', description: 'dropped' },
    ],
    total: 7,
    status: 'ALL',
  });
  assert.deepEqual(page, {
    submissions: [
      {
        id: 'sub-1', title: 'Developer', company: null, sourceUrl: null, applyUrl: null,
        status: 'PUBLISHED', createdAt: '2026-12-01T00:00:00.000Z', opportunityId: null,
        extractedData: null, opportunity: null,
      },
      {
        id: 'sub-2', title: null, company: null, sourceUrl: null, applyUrl: null,
        status: 'REJECTED', createdAt: '2026-11-01T00:00:00.000Z', opportunityId: null,
        extractedData: null, opportunity: null,
      },
    ],
    total: 7,
    status: 'ALL',
  });
});

test('toSubmissionListResponse: missing payload defaults to an empty list, row-count total and empty status', () => {
  assert.deepEqual(toSubmissionListResponse({}), { submissions: [], total: 0, status: '' });
  assert.deepEqual(toSubmissionListResponse({ submissions: [] }), { submissions: [], total: 0, status: '' });
});

test('toSubmissionListResponse: a non-array submissions payload is an empty list', () => {
  assert.deepEqual(toSubmissionListResponse({ submissions: null, total: 5, status: 'ALL' }).submissions, []);
  assert.deepEqual(toSubmissionListResponse({ submissions: 'sub-1' }).submissions, []);
  assert.deepEqual(toSubmissionListResponse({ submissions: { id: 'sub-1' } }).submissions, []);
});

test('toSubmissionListResponse: a missing or non-numeric total falls back to the row count, numeric zero is kept', () => {
  const rows = [{ id: 'a' }, { id: 'b' }];
  assert.equal(toSubmissionListResponse({ submissions: rows }).total, 2);
  assert.equal(toSubmissionListResponse({ submissions: rows, total: '3' }).total, 2);
  assert.equal(toSubmissionListResponse({ submissions: rows, total: null }).total, 2);
  assert.equal(toSubmissionListResponse({ submissions: rows, total: 0 }).total, 0);
  assert.equal(toSubmissionListResponse({ submissions: rows, total: 9 }).total, 9);
});

test('toSubmissionListResponse: non-object rows are dropped, an empty-object row maps to defaults', () => {
  const page = toSubmissionListResponse({
    submissions: [{ id: 'a' }, null, 'junk', 42, ['x'], {}],
  });
  assert.deepEqual(page.submissions.map((row) => row.id), ['a', '']);
  assert.equal(page.total, 2);
});

test('toSubmissionListResponse: a non-string status becomes empty text', () => {
  assert.equal(toSubmissionListResponse({ status: 42 }).status, '');
  assert.equal(toSubmissionListResponse({ status: '   ' }).status, '');
  assert.equal(toSubmissionListResponse({ status: null }).status, '');
});

// --- toReviewSubmission: review-queue row -> ReviewSubmission ---

test('toReviewSubmission: a full row maps the queue view, including description, submitter and opportunity title', () => {
  const row = toReviewSubmission({
    id: 'sub-9',
    title: 'QA Engineer',
    company: 'Beta',
    sourceUrl: 'https://example.com/qa',
    applyUrl: null,
    description: 'Test role at Beta',
    status: 'PENDING_REVIEW',
    createdAt: '2026-12-03T00:00:00.000Z',
    opportunityId: 'opp-9',
    extractedData: { missingFields: [] },
    submittedBy: { id: 'user-2', username: 'ravi', fullName: 'Ravi Kumar', email: 'ravi@example.com' },
    opportunity: {
      id: 'opp-9',
      slug: 'qa-engineer-beta',
      title: 'QA Engineer',
      status: 'DRAFT',
      deletedAt: null,
      // Own-history-only keys are not part of the queue opportunity shape.
      deletionReason: 'Duplicate',
      expiresAt: '2026-12-20T00:00:00.000Z',
    },
    submittedById: 'user-2',
  });
  assert.deepEqual(row, {
    id: 'sub-9',
    title: 'QA Engineer',
    company: 'Beta',
    sourceUrl: 'https://example.com/qa',
    applyUrl: null,
    description: 'Test role at Beta',
    status: 'PENDING_REVIEW',
    createdAt: '2026-12-03T00:00:00.000Z',
    opportunityId: 'opp-9',
    extractedData: { missingFields: [] },
    submittedBy: { id: 'user-2', username: 'ravi', fullName: 'Ravi Kumar' },
    opportunity: {
      id: 'opp-9',
      slug: 'qa-engineer-beta',
      title: 'QA Engineer',
      status: 'DRAFT',
      deletedAt: null,
    },
  });
});

test('toReviewSubmission: an empty row defaults description, submittedBy and opportunity with the base fields', () => {
  assert.deepEqual(toReviewSubmission({}), {
    id: '',
    title: null,
    company: null,
    sourceUrl: null,
    applyUrl: null,
    description: null,
    status: '',
    createdAt: '',
    opportunityId: null,
    extractedData: null,
    submittedBy: null,
    opportunity: null,
  });
});

test('toReviewSubmission: description follows the same non-blank text rule as the other nullable fields', () => {
  assert.equal(toReviewSubmission({ description: null }).description, null);
  assert.equal(toReviewSubmission({ description: '   ' }).description, null);
  assert.equal(toReviewSubmission({ description: 42 }).description, null);
  assert.equal(toReviewSubmission({ description: '  Role  ' }).description, '  Role  ');
});

test('toReviewSubmission: submittedBy is null when missing or not a record, and partial rows default', () => {
  assert.equal(toReviewSubmission({ submittedBy: null }).submittedBy, null);
  assert.equal(toReviewSubmission({ submittedBy: 'user-2' }).submittedBy, null);
  assert.equal(toReviewSubmission({ submittedBy: ['user-2'] }).submittedBy, null);
  assert.deepEqual(toReviewSubmission({ submittedBy: {} }).submittedBy, {
    id: '', username: null, fullName: null,
  });
  assert.deepEqual(
    toReviewSubmission({ submittedBy: { id: 5, username: '  ', fullName: 9 } }).submittedBy,
    { id: '5', username: null, fullName: null },
  );
});

test('toReviewSubmission: queue opportunity is null when missing or not a record, and partial rows default', () => {
  assert.equal(toReviewSubmission({ opportunity: null }).opportunity, null);
  assert.equal(toReviewSubmission({ opportunity: 'opp-9' }).opportunity, null);
  assert.deepEqual(toReviewSubmission({ opportunity: {} }).opportunity, {
    id: '', slug: null, title: null, status: '', deletedAt: null,
  });
  assert.deepEqual(
    toReviewSubmission({ opportunity: { id: 'opp-9', title: 42, slug: 'qa-role', status: 'PUBLISHED', deletedAt: '2026-12-04T00:00:00.000Z' } }).opportunity,
    { id: 'opp-9', slug: 'qa-role', title: null, status: 'PUBLISHED', deletedAt: '2026-12-04T00:00:00.000Z' },
  );
});

test('toReviewSubmission: extractedData handling matches the own-submission view', () => {
  assert.deepEqual(toReviewSubmission({ extractedData: { source: 'share' } }).extractedData, { source: 'share' });
  assert.equal(toReviewSubmission({ extractedData: null }).extractedData, null);
  assert.equal(toReviewSubmission({ extractedData: 'raw' }).extractedData, null);
  assert.equal(toReviewSubmission({ extractedData: ['a'] }).extractedData, null);
});

// --- toReviewQueueResponse: review-queue payload -> ReviewQueueResponse ---

test('toReviewQueueResponse: rows map through toReviewSubmission, numeric pendingCount and status are kept', () => {
  const queue = toReviewQueueResponse({
    submissions: [
      { id: 'sub-9', title: 'QA Engineer', status: 'PENDING_REVIEW', createdAt: '2026-12-03T00:00:00.000Z', description: 'Role' },
    ],
    pendingCount: 12,
    status: 'PENDING_REVIEW',
  });
  assert.deepEqual(queue, {
    submissions: [
      {
        id: 'sub-9', title: 'QA Engineer', company: null, sourceUrl: null, applyUrl: null,
        description: 'Role', status: 'PENDING_REVIEW', createdAt: '2026-12-03T00:00:00.000Z',
        opportunityId: null, extractedData: null, submittedBy: null, opportunity: null,
      },
    ],
    pendingCount: 12,
    status: 'PENDING_REVIEW',
  });
});

test('toReviewQueueResponse: missing payload defaults to an empty queue, row-count pendingCount and empty status', () => {
  assert.deepEqual(toReviewQueueResponse({}), { submissions: [], pendingCount: 0, status: '' });
  assert.deepEqual(toReviewQueueResponse({ submissions: [] }), { submissions: [], pendingCount: 0, status: '' });
});

test('toReviewQueueResponse: a non-array submissions payload is an empty queue', () => {
  assert.deepEqual(toReviewQueueResponse({ submissions: null, pendingCount: 4, status: 'PENDING_REVIEW' }).submissions, []);
  assert.deepEqual(toReviewQueueResponse({ submissions: 'sub-9' }).submissions, []);
  assert.deepEqual(toReviewQueueResponse({ submissions: { id: 'sub-9' } }).submissions, []);
});

test('toReviewQueueResponse: a missing or non-numeric pendingCount falls back to the row count, numeric zero is kept', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(toReviewQueueResponse({ submissions: rows }).pendingCount, 3);
  assert.equal(toReviewQueueResponse({ submissions: rows, pendingCount: '3' }).pendingCount, 3);
  assert.equal(toReviewQueueResponse({ submissions: rows, pendingCount: null }).pendingCount, 3);
  assert.equal(toReviewQueueResponse({ submissions: rows, pendingCount: 0 }).pendingCount, 0);
  assert.equal(toReviewQueueResponse({ submissions: rows, pendingCount: 8 }).pendingCount, 8);
});

test('toReviewQueueResponse: non-object rows are dropped, an empty-object row maps to defaults', () => {
  const queue = toReviewQueueResponse({
    submissions: [{ id: 'a' }, null, 'junk', 42, ['x'], {}],
  });
  assert.deepEqual(queue.submissions.map((row) => row.id), ['a', '']);
  assert.equal(queue.pendingCount, 2);
});

test('toReviewQueueResponse: a non-string status becomes empty text', () => {
  assert.equal(toReviewQueueResponse({ status: 42 }).status, '');
  assert.equal(toReviewQueueResponse({ status: '   ' }).status, '');
  assert.equal(toReviewQueueResponse({ status: null }).status, '');
});
