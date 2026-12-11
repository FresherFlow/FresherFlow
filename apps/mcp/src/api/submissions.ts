import { apiFetch, ApiHttpError, jsonHeaders } from '../http/client.js';
import { asNonBlankText } from '../coerce.js';
import { buildQueryString } from '../http/queryString.js';
import { SubmitOpportunityInput, SubmitOpportunityOutput } from '../schemas.js';

/**
 * Submission life cycle: submit, read your own, withdraw, and — for a moderator
 * — the review queue and its decisions.
 *
 * Two rules this module exists to keep straight:
 *  - the server never fetches `jobUrl` / `sourceUrl`; they are stored as data;
 *  - the status in a response is the database's status, never a guess, because
 *    the agent repeats it to the user.
 */

// ─── submit_opportunity ──────────────────────────────────────────────────────

/**
 * Submit an opportunity. The API decides the outcome from the caller's role:
 * a moderator's submission is published, every other account's is a DRAFT.
 */
export async function submitOpportunity(input: SubmitOpportunityInput): Promise<SubmitOpportunityOutput> {
    const body: Record<string, unknown> = {
        title: input.title,
        companyName: input.companyName,
        jobUrl: input.jobUrl,
    };
    if (input.location) body.location = input.location;
    if (input.locations) body.locations = input.locations;
    if (input.employmentType) body.employmentType = input.employmentType;
    if (input.employmentTypes) body.employmentTypes = input.employmentTypes;
    if (input.category) body.category = input.category;
    if (input.dates) body.dates = input.dates;
    if (input.dateRange) body.dateRange = input.dateRange;
    if (input.timeRange) body.timeRange = input.timeRange;
    if (input.venueAddress) body.venueAddress = input.venueAddress;
    if (input.salary) body.salary = input.salary;
    if (input.description) body.description = input.description;
    if (input.eligibility) body.eligibility = input.eligibility;
    if (input.skills) body.skills = input.skills;
    if (input.passoutYears) body.passoutYears = input.passoutYears;
    if (input.sourceUrl) body.sourceUrl = input.sourceUrl;
    if (input.contactEmail) body.contactEmail = input.contactEmail;
    if (input.companyWebsite) body.companyWebsite = input.companyWebsite;
    if (input.companyLogoUrl) body.companyLogoUrl = input.companyLogoUrl;
    if (input.workMode) body.workMode = input.workMode;
    if (input.salaryPeriod) body.salaryPeriod = input.salaryPeriod;
    if (input.experienceMin !== undefined) body.experienceMin = input.experienceMin;
    if (input.experienceMax !== undefined) body.experienceMax = input.experienceMax;
    if (input.jobFunction) body.jobFunction = input.jobFunction;
    if (input.allowedDegrees) body.allowedDegrees = input.allowedDegrees;
    if (input.allowedCourses) body.allowedCourses = input.allowedCourses;
    if (input.allowedSpecializations) body.allowedSpecializations = input.allowedSpecializations;
    if (input.stipend) body.stipend = input.stipend;
    if (input.incentives) body.incentives = input.incentives;
    if (input.selectionProcess) body.selectionProcess = input.selectionProcess;
    if (input.notesHighlights) body.notesHighlights = input.notesHighlights;
    if (input.tags) body.tags = input.tags;
    if (input.salaryMin !== undefined && input.salaryMin !== null) body.salaryMin = input.salaryMin;
    if (input.salaryMax !== undefined && input.salaryMax !== null) body.salaryMax = input.salaryMax;
    if (input.venueLink) body.venueLink = input.venueLink;
    if (input.reportingTime) body.reportingTime = input.reportingTime;
    if (input.applicationDetails !== undefined) body.applicationDetails = input.applicationDetails;
    if (input.expiresAt) body.expiresAt = input.expiresAt;

    const data = await apiFetch<SubmitOpportunityOutput>('/api/opportunities/mcp-submit', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify(body),
    });

    return SubmitOpportunityOutput.parse(data);
}

// ─── the caller's own submissions ────────────────────────────────────────────

export type OwnSubmission = {
    id: string;
    title: string | null;
    company: string | null;
    sourceUrl: string | null;
    applyUrl: string | null;
    status: string;
    createdAt: string;
    opportunityId: string | null;
    extractedData?: Record<string, unknown> | null;
    opportunity?: {
        id: string;
        slug: string | null;
        status: string;
        deletedAt: string | null;
        deletionReason: string | null;
    } | null;
};

export type SubmissionListResponse = {
    submissions: OwnSubmission[];
    total: number;
    status: string;
};

// Unknown narrowing (asNonBlankText) lives in ../coerce.js, the canonical text
// helper the account mappers use: whitespace-only -> null, survivors untrimmed.

/** A record field, or null when the value is missing or not a record (arrays included). */
function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

/** The object rows of a submissions payload; a non-array payload is an empty list. */
function asSubmissionRows(rows: unknown): Record<string, unknown>[] {
    return Array.isArray(rows)
        ? rows.filter((row): row is Record<string, unknown> => asRecord(row) !== null)
        : [];
}

/** One own-submission row as the tools return it; keys outside the own-submission shape are dropped. */
export function toOwnSubmission(row: Record<string, unknown>): OwnSubmission {
    const opportunity = asRecord(row.opportunity);
    return {
        id: String(row.id ?? ''),
        title: asNonBlankText(row.title),
        company: asNonBlankText(row.company),
        sourceUrl: asNonBlankText(row.sourceUrl),
        applyUrl: asNonBlankText(row.applyUrl),
        status: asNonBlankText(row.status) ?? '',
        createdAt: asNonBlankText(row.createdAt) ?? '',
        opportunityId: asNonBlankText(row.opportunityId),
        extractedData: asRecord(row.extractedData),
        opportunity: opportunity ? {
            id: String(opportunity.id ?? ''),
            slug: asNonBlankText(opportunity.slug),
            status: asNonBlankText(opportunity.status) ?? '',
            deletedAt: asNonBlankText(opportunity.deletedAt),
            deletionReason: asNonBlankText(opportunity.deletionReason),
        } : null,
    };
}

/** One own-submissions page as the tools return it; a missing total falls back to the row count. */
export function toSubmissionListResponse(data: {
    submissions?: unknown;
    total?: unknown;
    status?: unknown;
}): SubmissionListResponse {
    const rows = asSubmissionRows(data.submissions);
    return {
        submissions: rows.map(toOwnSubmission),
        total: typeof data.total === 'number' ? data.total : rows.length,
        status: asNonBlankText(data.status) ?? '',
    };
}

/** A 404 from the authoritative lookup: no record to display. */
export class SubmissionLookupError extends Error {
  constructor(message = 'Submission not found') {
    super(message);
    this.name = 'SubmissionLookupError';
  }
}

export type SubmissionLookup = {
  kind: 'submission-record' | 'public-listing';
  data: Record<string, unknown>;
};

/**
 * Authoritative lookup for show_submission_result. Returns either the caller's
 * own submission row or public opportunity fields — never another user's data.
 */
export async function getMySubmission(id: string): Promise<SubmissionLookup> {
  try {
    const response = await apiFetch<{ success: true; kind: SubmissionLookup['kind']; submission: Record<string, unknown> }>(
      `/api/internal/mcp/submissions/${encodeURIComponent(id)}`,
    );
    return { kind: response.kind, data: response.submission };
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 404) throw new SubmissionLookupError();
    throw error;
  }
}

/** The caller's own submission history, newest first. */
export async function listMySubmissions(status?: string): Promise<SubmissionListResponse> {
    const query = buildQueryString([['status', status || undefined]]);
    const data = await apiFetch<{
        submissions?: unknown;
        total?: unknown;
        status?: unknown;
    }>(`/api/internal/mcp/submissions${query}`);
    return toSubmissionListResponse(data);
}

export type WithdrawResponse = {
    success: boolean;
    submissionId: string;
    listingState: 'archived' | 'none';
    message: string;
};

/**
 * Shared authenticated POST for the three submission actions: withdraw
 * (own submission) and approve/reject (moderation queue). The wire shape is
 * preserved per action: withdraw and approve send no body and no
 * Content-Type header, while reject always sends a JSON body ({} when no
 * reason is given, { reason } otherwise). Errors propagate unchanged from
 * apiFetch.
 */
async function moderateSubmission<T>(
    action: 'withdraw' | 'approve' | 'reject',
    submissionId: string,
    body?: Record<string, unknown>,
): Promise<T> {
    const basePath = action === 'withdraw'
        ? '/api/internal/mcp/submissions'
        : '/api/internal/mcp/review-queue';
    return apiFetch<T>(basePath + '/' + encodeURIComponent(submissionId) + '/' + action, {
        method: 'POST',
        ...(body !== undefined
            ? { headers: jsonHeaders(), body: JSON.stringify(body) }
            : {}),
    });
}

/** Take back a submission that is still awaiting review. */
export async function withdrawSubmission(submissionId: string): Promise<WithdrawResponse> {
    return moderateSubmission<WithdrawResponse>('withdraw', submissionId);
}

// ─── moderation ──────────────────────────────────────────────────────────────

/**
 * A review-queue row, which is moderator-visible and includes the submitter.
 * Its opportunity is the queue shape (title, no deletionReason), unlike the
 * own-history shape above — the backend queue select and the review-queue
 * tool's row shape agree on that.
 */
export type ReviewSubmission = Omit<OwnSubmission, 'opportunity'> & {
    description: string | null;
    submittedBy?: { id: string; username: string | null; fullName: string | null } | null;
    opportunity?: {
        id: string;
        slug: string | null;
        title: string | null;
        status: string;
        deletedAt: string | null;
    } | null;
};

export type ReviewQueueResponse = {
    submissions: ReviewSubmission[];
    pendingCount: number;
    status: string;
};

/** One review-queue row as the tools return it; keys outside the queue row shape are dropped. */
export function toReviewSubmission(row: Record<string, unknown>): ReviewSubmission {
    const opportunity = asRecord(row.opportunity);
    const submittedBy = asRecord(row.submittedBy);
    return {
        id: String(row.id ?? ''),
        title: asNonBlankText(row.title),
        company: asNonBlankText(row.company),
        sourceUrl: asNonBlankText(row.sourceUrl),
        applyUrl: asNonBlankText(row.applyUrl),
        description: asNonBlankText(row.description),
        status: asNonBlankText(row.status) ?? '',
        createdAt: asNonBlankText(row.createdAt) ?? '',
        opportunityId: asNonBlankText(row.opportunityId),
        extractedData: asRecord(row.extractedData),
        submittedBy: submittedBy ? {
            id: String(submittedBy.id ?? ''),
            username: asNonBlankText(submittedBy.username),
            fullName: asNonBlankText(submittedBy.fullName),
        } : null,
        opportunity: opportunity ? {
            id: String(opportunity.id ?? ''),
            slug: asNonBlankText(opportunity.slug),
            title: asNonBlankText(opportunity.title),
            status: asNonBlankText(opportunity.status) ?? '',
            deletedAt: asNonBlankText(opportunity.deletedAt),
        } : null,
    };
}

/** One review-queue page as the tools return it; a missing pendingCount falls back to the row count. */
export function toReviewQueueResponse(data: {
    submissions?: unknown;
    pendingCount?: unknown;
    status?: unknown;
}): ReviewQueueResponse {
    const rows = asSubmissionRows(data.submissions);
    return {
        submissions: rows.map(toReviewSubmission),
        pendingCount: typeof data.pendingCount === 'number' ? data.pendingCount : rows.length,
        status: asNonBlankText(data.status) ?? '',
    };
}

/** The moderation queue. Requires the opportunity.review permission. */
export async function getReviewQueue(status?: string): Promise<ReviewQueueResponse> {
    // The backend reads ?submissionStatus= here, unlike ?status= above — intentional, keep both.
    const query = buildQueryString([['submissionStatus', status || undefined]]);
    const data = await apiFetch<{
        submissions?: unknown;
        pendingCount?: unknown;
        status?: unknown;
    }>(`/api/internal/mcp/review-queue${query}`);
    return toReviewQueueResponse(data);
}

export type ModerationResult = {
    success: boolean;
    submissionId: string;
    opportunityId?: string;
    slug?: string | null;
    published: boolean;
    message: string;
};

/** Publish the linked listing. Requires opportunity.publish. */
export async function approveSubmissionTool(submissionId: string): Promise<ModerationResult> {
    return moderateSubmission<ModerationResult>('approve', submissionId);
}

/** Reject the linked listing with an optional reason. Requires opportunity.review. */
export async function rejectSubmissionTool(
    submissionId: string,
    reason?: string,
): Promise<ModerationResult> {
    return moderateSubmission<ModerationResult>('reject', submissionId, {
        ...(reason ? { reason } : {}),
    });
}
