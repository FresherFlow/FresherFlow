import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { getJobs, type JobsQuery, type JobsResponse } from '../cdn/jobs.js';
import { logger } from '../logger.js';

export const JOB_SUMMARY_SHAPE = {
    id: z.string(),
    slug: z.string().nullable(),
    title: z.string(),
    company: z.string(),
    locations: z.array(z.string()),
    employmentTypes: z.array(z.string()),
    workMode: z.string().nullable(),
    category: z.string(),
    recruitmentMethod: z.string(),
    salaryRange: z.string().nullable(),
    salaryPeriod: z.string().nullable(),
    experienceMin: z.number().nullable(),
    experienceMax: z.number().nullable(),
    postedAt: z.string().nullable(),
    expiresAt: z.string().nullable(),
    applyLink: z.string().nullable(),
    companyLogoUrl: z.string().nullable(),
    requiredSkills: z.array(z.string()),
    allowedDegrees: z.array(z.string()),
    allowedPassoutYears: z.array(z.number()),
    updatedAt: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
    jobFunction: z.string().nullable().optional(),
    applicationStatus: z.enum(['OPEN', 'CLOSED']).optional(),
    fresherEligible: z.boolean().nullable().optional(),
    roleFamily: z.string().nullable().optional(),
    lastCheckedAt: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    clusterName: z.string().nullable().optional(),
    pincode: z.string().nullable().optional(),
    landmark: z.string().nullable().optional(),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
    nextDriveAt: z.string().nullable().optional(),
    dates: z.array(z.string()).optional(),
    coordSource: z.enum(['exact', 'cluster', 'none']).nullable().optional(),
    url: z.string().nullable(),
};

/** Tool-input fields buildJobsQuery reads: the JobsQuery dimensions plus
 * response_format, which selects text rendering only and is never forwarded. */
export type GetJobsQueryInput = JobsQuery & { response_format?: 'markdown' | 'json' };

/**
 * Pure JobsQuery construction for get_jobs, lifted verbatim from the handler.
 * Most fields are truthiness-guarded, so '', 0 and false omit the key
 * entirely; passoutYear and maxExperienceYears use !== undefined, so 0
 * survives. fresherOnly forwards the literal true, never the input value.
 */
export function buildJobsQuery(input: GetJobsQueryInput): JobsQuery {
    return {
        ...(input.q ? { q: input.q } : {}),
        ...(input.city ? { city: input.city } : {}),
        ...(input.area ? { area: input.area } : {}),
        ...(input.pincode ? { pincode: input.pincode } : {}),
        ...(input.company ? { company: input.company } : {}),
        ...(input.type ? { type: input.type } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.employmentType ? { employmentType: input.employmentType } : {}),
        ...(input.recruitmentMethod ? { recruitmentMethod: input.recruitmentMethod } : {}),
        ...(input.degree ? { degree: input.degree } : {}),
        ...(input.passoutYear !== undefined ? { passoutYear: input.passoutYear } : {}),
        ...(input.roleFamily ? { roleFamily: input.roleFamily } : {}),
        ...(input.fresherOnly ? { fresherOnly: true } : {}),
        ...(input.maxExperienceYears !== undefined ? { maxExperienceYears: input.maxExperienceYears } : {}),
        ...(input.skill ? { skill: input.skill } : {}),
        ...(input.workMode ? { workMode: input.workMode } : {}),
        ...(input.postedWithinDays ? { postedWithinDays: input.postedWithinDays } : {}),
        ...(input.closesWithinDays ? { closesWithinDays: input.closesWithinDays } : {}),
        ...(input.sort ? { sort: input.sort } : {}),
        ...(input.page ? { page: input.page } : {}),
        ...(input.limit ? { limit: input.limit } : {}),
    };
}

/**
 * Pure text composition for get_jobs results, lifted verbatim from the
 * handler. The preview is built before the json check, exactly as inline;
 * markdown pluralizes by total, caps the preview at five, and adds the
 * hasMore page hint.
 */
export function toJobsListText(result: JobsResponse, responseFormat?: 'markdown' | 'json'): string {
    const preview = result.jobs.slice(0, 5).map(
        (job) => `- ${job.title} at ${job.company}${job.locations.length ? ` (${job.locations.join(', ')})` : ''} — ${job.url ?? job.id}`,
    );
    return responseFormat === 'json'
        ? JSON.stringify(result)
        : result.jobs.length === 0
        ? 'No live FresherFlow listings match those filters.'
        : `${result.total} live listing${result.total === 1 ? '' : 's'} match. First ${result.jobs.slice(0, 5).length}:\n${preview.join('\n')}`
            + (result.hasMore ? `\n(More available — ask for page ${result.page + 1}.)` : '');
}

/**
 * Read tool: browse the live FresherFlow listings.
 *
 * The write tools without this made the connection one-way — an agent could add
 * a job but could not check whether it was already on the platform, look one up
 * for a user, or answer "what fresher roles are open in Hyderabad?".
 *
 * Annotations:
 * - readOnlyHint: true
 * - openWorldHint: false (reads our own bounded service)
 */
export function registerGetJobs(server: McpServer, catalogBaseUrl: string, siteUrl = ''): void {
    server.registerTool(
        'get_jobs',
        {
            title: 'Browse live FresherFlow jobs',
            description:
            'Search live FresherFlow jobs without signing in — fresher jobs, internships, '
                + 'walk-in drives and government vacancies. Use this before submitting to check whether '
                + 'a job is already listed, and whenever a user asks what is open, or what is '
                + 'available in a city. For one named company — “does Infosys have jobs?” — use '
                + 'get_company_jobs instead, which reads that company\'s exact listing set. '
                + 'Filters: `q` matches title or company, `city` matches a listed location by '
                + 'substring (partial city names work; walk-in rows also match drive city, cluster and venue text), `area` matches a walk-in locality (cluster, venue or landmark) and `pincode` its 6-digit PIN, `company` matches the company name by '
                + 'substring, and `type` accepts internship, walk-in or government. '
                + '`category` answers the nine user-facing hubs in one filter: job, internship, remote, '
                + 'full-time, part-time, freelance, off-campus, walk-in, government. These are dimensions, '
                + 'not one enum: an internship can also be a walk-in, a job can be part-time and remote. '
                + 'For precise matching use `employmentType` (FULL_TIME, PART_TIME, FREELANCE, INTERNSHIP, '
                + 'CONTRACT, TEMPORARY, APPRENTICESHIP, VOLUNTEER, PER_DIEM, OTHER) or `recruitmentMethod` '
                + '(REGULAR, ON_CAMPUS, OFF_CAMPUS, POOL_CAMPUS, WALK_IN, REFERRAL). '
                + 'Freelance is an employment type and has no dedicated hub. '
                + 'Eligibility filters: `degree` matches the listing\'s allowed level buckets '
                + '(TENTH, INTER, DIPLOMA, DEGREE, PG), `skill` matches required skills by substring, '
                + '`passoutYear` matches the allowed graduation years when a listing specifies them; '
                + 'listings with no year restriction still match. '
                + '`workMode` is ONSITE, HYBRID or REMOTE, `postedWithinDays` bounds the posting date, '
                + 'and `closesWithinDays` returns only listings whose deadline falls inside that window. '
                + 'A listing with no degree buckets is open to every level, so it still matches. '
                + 'Make ONE call for a natural-language ask like "latest IT jobs": put the role words in `q` — synonyms expand (software is about developer, engineer and programmer), required skills are matched too, and results are relevance-ranked (title hits first, then skills, then company) unless you pass `sort` explicitly. Do not fan out one search per keyword and merge them yourself. `roleFamily` narrows to software-development, data, qa-testing, cloud-devops, cybersecurity, it-support or government (other means unclassified). `fresherOnly` keeps only listings that explicitly require 0 years; `maxExperienceYears` bounds the stated minimum while listings with unspecified experience still match. Every result carries postedAt, publishedAt and updatedAt (FresherFlow listing timestamps), applicationStatus derived from known deadlines (OPEN/CLOSED), fresherEligible (true, false, or null when unknown) and roleFamily. FresherFlow does not re-check employer application pages, so lastCheckedAt is currently null — never present OPEN as independently verified. '
                + 'Results are paginated (default 20, max 50) and sorted by `sort`: `newest` (default) or '
                + '`closing-soon`. Every result carries the canonical FresherFlow listing URL, the apply '
                + 'link, required skills and allowed degree buckets, so one search answers "where do I '
                + 'apply and do I qualify?". The catalog is refreshed continuously, so a just-published '
                + 'job may take a short while to appear. Only published, unexpired listings are returned, '
                + 'so an empty result means nothing live currently matches — it does not mean the site has '
                + 'no jobs.',
            inputSchema: z.object({
                            q: z
                                .string()
                                .trim()
                                .max(100)
                                .optional()
                                .describe('Natural-language search words, e.g. "python developer", "latest IT jobs" or "react intern". Synonyms expand (software ≈ developer ≈ engineer), required skills match too, and results are relevance-ranked unless sort is given'),
                            city: z
                                .string()
                                .trim()
                                .max(80)
                                .optional()
                                .describe('City or location, e.g. "Hyderabad" (aliases like "Bangalore" fold to the canonical city; walk-in rows also match drive city/cluster/venue text)'),
                            area: z
                                .string()
                                .trim()
                                .max(80)
                                .optional()
                                .describe('Walk-in area or locality, e.g. "HITEC City" or "Whitefield". Matches cluster name, venue address and landmark'),
                            pincode: z
                                .string()
                                .trim()
                                .regex(/^[1-9][0-9]{5}$/)
                                .optional()
                                .describe('6-digit Indian PIN code of a walk-in venue, e.g. "500081"'),
                            company: z
                                .string()
                                .trim()
                                .max(100)
                                .optional()
                                .describe('Company name, matched as a case-insensitive substring, e.g. "Infosys" also finds "Infosys Limited"'),
                            type: z
                                .enum(['internship', 'walk-in', 'government'])
                                .optional()
                                .describe('Legacy filter: internship, walk-in or government. Prefer `category` for the full set.'),
                            category: z
                                .enum(['job', 'internship', 'remote', 'full-time', 'part-time', 'freelance', 'off-campus', 'walk-in', 'government'])
                                .optional()
                                .describe('User-facing job hub. job = regular EMPLOYMENT after internships, drives, government and remote are removed.'),
                            employmentType: z
                                .enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'FREELANCE', 'INTERNSHIP', 'APPRENTICESHIP', 'VOLUNTEER', 'PER_DIEM', 'OTHER'])
                                .optional()
                                .describe('Exact EmploymentType stored on the listing'),
                            recruitmentMethod: z
                                .enum(['REGULAR', 'ON_CAMPUS', 'OFF_CAMPUS', 'POOL_CAMPUS', 'WALK_IN', 'REFERRAL'])
                                .optional()
                                .describe('Exact RecruitmentMethod. OFF_CAMPUS, ON_CAMPUS and POOL_CAMPUS are all campus drives.'),
                            degree: z
                                .enum(['TENTH', 'INTER', 'DIPLOMA', 'DEGREE', 'PG'])
                                .optional()
                                .describe('Education level the listing must accept, e.g. DEGREE or PG'),
                            passoutYear: z
                                .number()
                                .int()
                                .min(1950)
                                .max(2100)
                                .optional()
                                .describe('Graduation year the listing must accept, e.g. 2026. Listings with no year restrictions still match.'),
                            roleFamily: z
                                .enum(['software-development', 'data', 'qa-testing', 'cloud-devops', 'cybersecurity', 'it-support', 'government', 'other'])
                                .optional()
                                .describe('Derived role family. software-development, data, qa-testing, cloud-devops, cybersecurity, it-support, government, or other (unclassified)'),
                            fresherOnly: z
                                .boolean()
                                .optional()
                                .describe('Only listings that explicitly require 0 years of experience (fresherEligible true); unknown experience is excluded'),
                            maxExperienceYears: z
                                .number()
                                .min(0)
                                .max(50)
                                .optional()
                                .describe('Only listings whose stated minimum experience is at most this many years; listings with unspecified experience still match'),
                            skill: z
                                .string()
                                .trim()
                                .min(1)
                                .max(60)
                                .optional()
                                .describe('Skill the listing must require, matched as a substring, e.g. "react"'),
                            workMode: z
                                .enum(['ONSITE', 'HYBRID', 'REMOTE'])
                                .optional()
                                .describe('Work mode the listing must have'),
                            postedWithinDays: z
                                .number()
                                .int()
                                .min(1)
                                .max(90)
                                .optional()
                                .describe('Only listings posted in the last N days'),
                            closesWithinDays: z
                                .number()
                                .int()
                                .min(1)
                                .max(90)
                                .optional()
                                .describe('Only listings whose deadline falls within the next N days'),
                            sort: z
                                .enum(['newest', 'closing-soon'])
                                .optional()
                                .describe('Order results: newest first (default), or earliest deadline first'),
                            page: z
                                .number()
                                .int()
                                .min(1)
                                .max(50)
                                .optional()
                                .describe('Page number, starting at 1'),
                            limit: z
                                .number()
                                .int()
                                .min(1)
                                .max(50)
                                .optional()
                                .describe('Results per page, default 20'),
                            response_format: z.enum(['markdown', 'json']).optional()
                                .describe('Text rendering for the result. Structured output is returned in either format.'),
                        }),
            outputSchema: z.object({
                            jobs: z.array(z.object(JOB_SUMMARY_SHAPE)),
                            total: z.number().describe('Total live listings matching the filters'),
                            page: z.number(),
                            limit: z.number(),
                            hasMore: z.boolean(),
                            nextPage: z.number().nullable(),
                        }),
            annotations: {
                readOnlyHint: true,
                openWorldHint: false,
                destructiveHint: false,
            },
        },
        async (input) => {
            let result;
            try {
                result = await getJobs(buildJobsQuery(input), catalogBaseUrl, siteUrl);
            } catch (error) {
                logger.error('Public MCP job search failed', { error });
                return {
                    isError: true,
                    content: [{ type: 'text' as const, text: 'FresherFlow public job data is temporarily unavailable. Retry shortly.' }],
                };
            }

            return {
                structuredContent: result,
                content: [
                    {
                        type: 'text' as const,
                        text: toJobsListText(result, input.response_format),
                    },
                ],
            };
        },
    );
}
