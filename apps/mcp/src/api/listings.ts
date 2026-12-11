import { apiFetch, jsonHeaders } from '../http/client.js';
import { asNonBlankText, asNumber, asTextList } from '../coerce.js';

/**
 * Full listing surface (`/api/internal/mcp/listings`).
 *
 * Moderator-only at the API: `update_listing` needs `opportunity.edit` (or
 * `opportunity.create`) and `get_listing` needs `opportunity.review`. The server
 * registers these tools only for a caller that holds the write grant.
 *
 * Type aliases, not interfaces: the MCP SDK requires `structuredContent` to
 * satisfy `{ [x: string]: unknown }`, which an interface does not.
 */

export type ListingWriteResponse = {
    success: boolean;
    created?: boolean;
    updatedExisting?: boolean;
    published: boolean;
    message: string;
    listing: Record<string, unknown>;
};

// Unknown narrowing (asNonBlankText / asNumber / asTextList) lives in ../coerce.js,
// the canonical helpers the account and submission mappers use. asRecord is not
// in coerce.js; it is the submissions mappers' local record guard, kept local here.

/** A record field, or null when the value is missing or not a record (arrays included). */
function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

/** One write response as the update_listing tool returns it; created/updatedExisting only when boolean. */
export function toListingWriteResponse(data: {
    success?: unknown;
    created?: unknown;
    updatedExisting?: unknown;
    published?: unknown;
    message?: unknown;
    listing?: unknown;
}): ListingWriteResponse {
    return {
        success: data.success === true,
        ...(typeof data.created === 'boolean' ? { created: data.created } : {}),
        ...(typeof data.updatedExisting === 'boolean' ? { updatedExisting: data.updatedExisting } : {}),
        published: data.published === true,
        message: asNonBlankText(data.message) ?? '',
        listing: asRecord(data.listing) ?? {},
    };
}

/** One listing row as the get_listing tool returns it; mirrors that tool's OUTPUT_SCHEMA fields. */
export type ListingView = {
    id: string;
    slug: string;
    status: string;
    title: string | null;
    company: string | null;
    sourceLink: string | null;
    applyLink: string | null;
    description: string | null;
    locations: string[];
    workMode: string | null;
    salaryRange: string | null;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryPeriod: string | null;
    stipend: string | null;
    employmentTypes: string[];
    requiredSkills: string[];
    allowedDegrees: string[];
    allowedCourses: string[];
    allowedAvailability: string[];
    category: string | null;
    recruitmentMethod: string | null;
    sector: string | null;
    tags: string[];
    jobFunction: string | null;
    selectionProcess: string | null;
    notesHighlights: string | null;
    incentives: string | null;
    experienceMin: number | null;
    experienceMax: number | null;
    expiresAt: string | null;
    driveDetails: Record<string, unknown> | null;
    governmentJobDetails: Record<string, unknown> | null;
    eventDetails: Record<string, unknown> | null;
    createdAt: string | null;
    updatedAt: string | null;
};

/** One listing row as the tools return it; required text defaults to '', nullable fields to null, lists to []. */
export function toListingView(row: unknown): ListingView {
    const record = asRecord(row) ?? {};
    return {
        id: String(record.id ?? ''),
        slug: asNonBlankText(record.slug) ?? '',
        status: asNonBlankText(record.status) ?? '',
        title: asNonBlankText(record.title),
        company: asNonBlankText(record.company),
        sourceLink: asNonBlankText(record.sourceLink),
        applyLink: asNonBlankText(record.applyLink),
        description: asNonBlankText(record.description),
        locations: asTextList(record.locations),
        workMode: asNonBlankText(record.workMode),
        salaryRange: asNonBlankText(record.salaryRange),
        salaryMin: asNumber(record.salaryMin),
        salaryMax: asNumber(record.salaryMax),
        salaryPeriod: asNonBlankText(record.salaryPeriod),
        stipend: asNonBlankText(record.stipend),
        employmentTypes: asTextList(record.employmentTypes),
        requiredSkills: asTextList(record.requiredSkills),
        allowedDegrees: asTextList(record.allowedDegrees),
        allowedCourses: asTextList(record.allowedCourses),
        allowedAvailability: asTextList(record.allowedAvailability),
        category: asNonBlankText(record.category),
        recruitmentMethod: asNonBlankText(record.recruitmentMethod),
        sector: asNonBlankText(record.sector),
        tags: asTextList(record.tags),
        jobFunction: asNonBlankText(record.jobFunction),
        selectionProcess: asNonBlankText(record.selectionProcess),
        notesHighlights: asNonBlankText(record.notesHighlights),
        incentives: asNonBlankText(record.incentives),
        experienceMin: asNumber(record.experienceMin),
        experienceMax: asNumber(record.experienceMax),
        expiresAt: asNonBlankText(record.expiresAt),
        driveDetails: asRecord(record.driveDetails),
        governmentJobDetails: asRecord(record.governmentJobDetails),
        eventDetails: asRecord(record.eventDetails),
        createdAt: asNonBlankText(record.createdAt),
        updatedAt: asNonBlankText(record.updatedAt),
    };
}

// The field contract lives in the `update_listing` tool description, not in a
// separate schema tool. The API still serves GET /api/internal/mcp/schema for
// non-MCP callers.

// There is deliberately no `createListing` here. Adding a job goes through
// `submit_opportunity`; the POST /api/internal/mcp/listings route exists for the
// pipeline's service key, not for an AI client. One creation path keeps the two
// write contracts from colliding.

/** Full replace of an existing listing. Sends the complete payload, not a diff. */
export async function updateListing(
    idOrSlug: string,
    payload: Record<string, unknown>,
): Promise<ListingWriteResponse> {
    const data = await apiFetch<{
        success?: unknown;
        created?: unknown;
        updatedExisting?: unknown;
        published?: unknown;
        message?: unknown;
        listing?: unknown;
    }>(
        `/api/internal/mcp/listings/${encodeURIComponent(idOrSlug)}`,
        {
            method: 'PUT',
            headers: jsonHeaders(),
            body: JSON.stringify(payload),
        },
    );
    return toListingWriteResponse(data);
}

/** Read a listing back, to verify what was actually stored. */
export async function getListing(idOrSlug: string): Promise<ListingView> {
    const data = await apiFetch<{ success: boolean; listing?: unknown }>(
        `/api/internal/mcp/listings/${encodeURIComponent(idOrSlug)}`,
        { headers: jsonHeaders() },
    );
    return toListingView(data.listing);
}
