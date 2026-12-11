import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { getMyProfile, updateMyProfile, type MyProfile } from '../api/account.js';
import { whoami } from '../api/identity.js';
import { PROFILE_SHAPE } from './get-my-profile.js';

/**
 * Partial fields the caller may change through the plugin. Deliberately the
 * same field set get_my_profile returns: demographics (date of birth, gender,
 * reservation category) are neither read nor written through MCP.
 */
export type ProfileUpdateInput = {
    headline?: string | null;
    educationLevel?: string;
    tenthYear?: number;
    twelfthYear?: number;
    gradCourse?: string;
    gradSpecialization?: string;
    gradYear?: number;
    pgCourse?: string;
    pgSpecialization?: string;
    pgYear?: number;
    interestedIn?: string[];
    preferredCities?: string[];
    workModes?: string[];
    availability?: string;
    skills?: string[];
    addSkills?: string[];
    removeSkills?: string[];
    about?: string | null;
    githubUrl?: string | null;
    linkedinUrl?: string | null;
    portfolioUrl?: string | null;
    expectedCtc?: number | null;
    openToRecruiters?: boolean;
    collegeName?: string | null;
    collegeState?: string | null;
    collegeId?: string | null;
    firstName?: string;
    lastName?: string;
    currentCity?: string | null;
    avatarUrl?: string | null;
    resumeUrl?: string | null;
    willingToRelocate?: boolean;
};

export type ProfilePreviewEntry = { field: string; from: unknown; to: unknown };

export type ProfileUpdatePlan =
    | { ok: true; payload: Record<string, unknown>; preview: ProfilePreviewEntry[]; changedFields: string[] }
    | { ok: false; message: string };

const SCALAR_FIELDS = [
    'headline', 'educationLevel', 'tenthYear', 'twelfthYear', 'gradCourse', 'gradSpecialization',
    'gradYear', 'pgCourse', 'pgSpecialization', 'pgYear', 'availability', 'resumeUrl', 'willingToRelocate',
    'about', 'githubUrl', 'linkedinUrl', 'portfolioUrl', 'expectedCtc', 'openToRecruiters',
    'collegeName', 'collegeState', 'collegeId', 'firstName', 'lastName', 'currentCity', 'avatarUrl',
] as const;

function cleanList(values: string[] | undefined): string[] | undefined {
    if (!values) return undefined;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const value of values) {
        const trimmed = value.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
    }
    return out;
}

function sameValue(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Pure partial-update planner: merges the request over the current profile and
 * reports exactly which fields would change. Nothing is sent to the API here,
 * which is what makes the preview step safe to show the user before saving.
 */
export function planProfileUpdate(current: MyProfile, input: ProfileUpdateInput): ProfileUpdatePlan {
    if (input.skills !== undefined && (input.addSkills !== undefined || input.removeSkills !== undefined)) {
        return { ok: false, message: 'Use either skills (replace the whole list) or addSkills/removeSkills (merge into the current list), not both.' };
    }

    const payload: Record<string, unknown> = {};
    const preview: ProfilePreviewEntry[] = [];
    const consider = (field: string, next: unknown) => {
        const from = (current as Record<string, unknown>)[field];
        if (!sameValue(from, next)) {
            payload[field] = next;
            preview.push({ field, from, to: next });
        }
    };

    for (const field of SCALAR_FIELDS) {
        if (input[field] !== undefined) consider(field, input[field]);
    }

    const interestedIn = cleanList(input.interestedIn);
    if (interestedIn !== undefined) consider('interestedIn', interestedIn);
    const workModes = cleanList(input.workModes);
    if (workModes !== undefined) consider('workModes', workModes);
    const preferredCities = cleanList(input.preferredCities);
    if (preferredCities !== undefined) {
        if (preferredCities.length > 5) {
            return { ok: false, message: `preferredCities allows at most 5 cities; ${preferredCities.length} were given. Remove some first.` };
        }
        consider('preferredCities', preferredCities);
    }

    let nextSkills: string[] | undefined;
    if (input.skills !== undefined) {
        nextSkills = cleanList(input.skills);
    } else if (input.addSkills !== undefined || input.removeSkills !== undefined) {
        const remove = new Set((cleanList(input.removeSkills) ?? []).map((value) => value.toLowerCase()));
        nextSkills = current.skills.filter((value) => !remove.has(value.toLowerCase()));
        for (const add of cleanList(input.addSkills) ?? []) {
            if (!nextSkills.some((value) => value.toLowerCase() === add.toLowerCase())) nextSkills.push(add);
        }
    }
    if (nextSkills !== undefined) {
        if (nextSkills.length > 10) {
            return { ok: false, message: `Skills are capped at 10; this update would store ${nextSkills.length}. Remove some skills first.` };
        }
        consider('skills', nextSkills);
    }

    return { ok: true, payload, preview, changedFields: preview.map((entry) => entry.field) };
}

function formatValue(value: unknown): string {
    if (value === null || value === undefined) return 'null';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '(empty)';
    return String(value);
}

const OUTPUT_SCHEMA = z.object({
    found: z.boolean().describe('false when this account has no FresherFlow profile yet (complete it on FresherFlow first)'),
    updated: z.boolean().describe('true only when changes were actually saved by this call'),
    requiresConfirmation: z.boolean().describe('true when this call only previewed changes; repeat with confirm: true to save'),
    changedFields: z.array(z.string()),
    preview: z.array(z.object({
        field: z.string(),
        from: z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]),
        to: z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]),
    })).nullable(),
    completionPercentage: z.number(),
    profile: PROFILE_SHAPE.nullable(),
});

/**
 * Write tool: partial profile update with an explicit preview-then-confirm
 * step. The first call (confirm omitted/false) changes nothing and returns a
 * field-by-field preview; the model must show it to the user and only then
 * repeat the same values with confirm: true. destructiveHint: true also lets
 * hosts prompt before the save itself.
 */
export function registerUpdateMyProfile(server: McpServer): void {
    server.registerTool(
        'update_my_profile',
        {
            title: 'Update my FresherFlow profile',
            description:
                'Partially update THIS signed-in user\'s FresherFlow profile — only the fields you provide change; '
                + 'everything omitted stays as it is. Two-step confirmation: call WITHOUT confirm first — nothing is '
                + 'saved and the result previews every change as from -> to. Show that preview to the user, then call '
                + 'again with the SAME values plus confirm: true to save. Use addSkills/removeSkills to merge into the '
                + 'current skills ("add Python and React to my skills"); use skills only to replace the whole list '
                + '(max 10). Guidance: headline stays simple and role-focused (e.g. "Frontend Developer | React", max 120 chars — no location or company spam); about is a short 2-4 line summary of stated facts; skills use canonical names (React, Node.js, Python, SQL) — the strongest 5-10 the evidence supports, not every keyword. preferredCities replaces the list (max 5). Examples that work: change preferred city to '
                + 'Hyderabad, set availability to DAYS_15, or say they are now looking for internships (pass '
                + 'interestedIn ["EMPLOYMENT"] — internships live under employment, filtered at search time). '
                + 'interestedIn uses OpportunityCategory values (EMPLOYMENT, COMPETITION, '
                + 'SCHOLARSHIP, EDUCATION, EVENT). Education fields: educationLevel, gradCourse, gradSpecialization, '
                + 'gradYear, pgCourse, pgSpecialization, pgYear, tenthYear, twelfthYear. resumeUrl accepts an https '
                + 'URL or null to clear it; headline max 120 chars; willingToRelocate is a boolean. '
                + 'RESUME FLOW (preferred over manual form filling — asking field by field wastes time for both sides): when the user uploads a resume/CV in this conversation or pastes one as text, or asks you '
                + 'to complete their profile from it — read the document yourself and extract ONLY facts it states '
                + '(education with years, skills, GitHub/LinkedIn/portfolio links, college, preferred cities/work modes '
                + 'if stated, headline/about summary). Never invent a graduation year, skill, link or CTC the document '
                + 'does not show; leave unstated fields unchanged. Call get_my_profile first (found: false means stop '
                + 'and point to FresherFlow onboarding), then ONE preview call with every confidently extracted field, '
                + 'show the preview, confirm, save. Mapping: a bachelor degree + year is educationLevel DEGREE with '
                + 'gradCourse/gradSpecialization/gradYear (and collegeName); a masters adds the pg* fields too. For college, call search_colleges with the college name from the resume (and state if stated) and follow its match decision rules: confident match passes collegeId+name+state, no confident match keeps that exact name as custom with collegeId: null — never swap in a similar-sounding college. The preview shows the final college before saving. '
                + 'found: false means the account has no profile yet — profile creation stays on FresherFlow; do not '
                + 'invent a profile. Demographic fields (date of birth, gender, category, home state) and account '
                + 'display name are intentionally not editable here. Repeating a confirmed call with the same values is a no-op.',
            inputSchema: z.object({
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only (nothing is saved). Pass true — after the user has seen and approved the preview — to save.'),
                headline: z.string().trim().min(1).max(120).nullable().optional(),
                educationLevel: z.enum(['TENTH', 'INTER', 'DIPLOMA', 'DEGREE', 'PG']).optional(),
                tenthYear: z.number().int().min(1000).max(9999).optional(),
                twelfthYear: z.number().int().min(1000).max(9999).optional(),
                gradCourse: z.string().trim().min(1).max(120).optional(),
                gradSpecialization: z.string().trim().min(1).max(120).optional(),
                gradYear: z.number().int().min(1000).max(9999).optional().describe('Graduation year, e.g. 2026'),
                pgCourse: z.string().trim().min(1).max(120).optional(),
                pgSpecialization: z.string().trim().min(1).max(120).optional(),
                pgYear: z.number().int().min(1000).max(9999).optional(),
                interestedIn: z.array(z.enum(['EMPLOYMENT', 'COMPETITION', 'SCHOLARSHIP', 'EDUCATION', 'EVENT'])).max(5).optional()
                    .describe('Opportunity categories the user wants (replaces the list)'),
                preferredCities: z.array(z.string().trim().min(1).max(80)).max(5).optional()
                    .describe('Preferred cities (replaces the list, max 5)'),
                workModes: z.array(z.enum(['ONSITE', 'HYBRID', 'REMOTE'])).optional(),
                availability: z.enum(['IMMEDIATE', 'DAYS_15', 'MONTH_1']).optional()
                    .describe('When the user can start: IMMEDIATE, DAYS_15 (about 15 days) or MONTH_1 (about a month)'),
                skills: z.array(z.string().trim().min(1).max(60)).max(10).optional()
                    .describe('Replace the ENTIRE skills list (max 10). Do not combine with addSkills/removeSkills'),
                addSkills: z.array(z.string().trim().min(1).max(60)).max(10).optional()
                    .describe('Skills to MERGE into the current list ("add Python to my skills"), case-insensitive dedupe'),
                removeSkills: z.array(z.string().trim().min(1).max(60)).max(10).optional()
                    .describe('Skills to remove from the current list, case-insensitive'),
                about: z.string().trim().min(1).max(2000).nullable().optional()
                    .describe('Professional summary / about text (e.g. extracted from a resume), or null to clear it'),
                githubUrl: z.string().url().max(2000).nullable().optional().describe('GitHub profile URL, or null to clear'),
                linkedinUrl: z.string().url().max(2000).nullable().optional().describe('LinkedIn profile URL, or null to clear'),
                portfolioUrl: z.string().url().max(2000).nullable().optional().describe('Portfolio or personal site URL, or null to clear'),
                expectedCtc: z.number().int().min(0).max(200).nullable().optional()
                    .describe('Expected CTC in LPA per year, or null to clear'),
                openToRecruiters: z.boolean().optional().describe('Whether recruiters may discover this profile'),
                collegeName: z.string().trim().min(1).max(200).nullable().optional(),
                collegeState: z.string().trim().min(1).max(120).nullable().optional(),
                collegeId: z.string().trim().min(1).max(128).nullable().optional()
                    .describe('Institution id from search_colleges — preferred linkage when the college is in the dataset'),
                firstName: z.string().trim().min(1).max(120).optional()
                    .describe('First name, exactly as stated (names are stored as separate first/last fields, never combined by guesswork)'),
                lastName: z.string().trim().min(1).max(120).optional()
                    .describe('Last name, exactly as stated'),
                currentCity: z.string().trim().min(1).max(120).nullable().optional()
                    .describe('City the user lives in now — distinct from preferredCities (where they want to work)'),
                avatarUrl: z.string().url().max(2000).nullable().optional()
                    .describe('Profile photo URL (https), or null to clear'),
                resumeUrl: z.string().url().max(2000).nullable().optional()
                    .describe('Resume URL (https), or null to clear it'),
                willingToRelocate: z.boolean().optional(),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: {
                readOnlyHint: false,
                openWorldHint: false,
                // Overwrites the named fields; hosts may prompt before saving.
                // The confirm step above is the real gate regardless of host.
                destructiveHint: true,
                // Repeating a confirmed call with the same values finds no diff
                // and changes nothing.
                idempotentHint: true,
            },
        },
        async (input) => {
            let current: MyProfile | null;
            try {
                current = await getMyProfile();
            } catch (error) {
                if (error instanceof ApiHttpError && error.status === 404) {
                    return {
                        structuredContent: { found: false, updated: false, requiresConfirmation: false, changedFields: [], preview: null, completionPercentage: 0, profile: null },
                        content: [{ type: 'text' as const, text: 'This account has no FresherFlow profile yet. Ask the user to complete their profile on FresherFlow first — this tool only updates an existing profile.' }],
                    };
                }
                throw error;
            }
            if (!current) {
                return {
                    structuredContent: { found: false, updated: false, requiresConfirmation: false, changedFields: [], preview: null, completionPercentage: 0, profile: null },
                    content: [{ type: 'text' as const, text: 'This account has no FresherFlow profile yet. Ask the user to complete their profile on FresherFlow first — this tool only updates an existing profile.' }],
                };
            }

            // GET /api/profile does not carry the account display name, so a
            // fullName preview diffs against whoami instead of a false null.
            let currentForPlan = current;
            if (input.firstName !== undefined || input.lastName !== undefined) {
                try {
                    const identity = await whoami();
                    currentForPlan = {
                        ...current,
                        firstName: identity.user.firstName ?? null,
                        lastName: identity.user.lastName ?? null,
                    };
                } catch { /* preview from unknown rather than failing the update */ }
            }
            const plan = planProfileUpdate(currentForPlan, input);
            if (!plan.ok) {
                return {
                    isError: true,
                    structuredContent: { found: true, updated: false, requiresConfirmation: false, changedFields: [], preview: null, completionPercentage: current.completionPercentage, profile: current },
                    content: [{ type: 'text' as const, text: plan.message }],
                };
            }
            if (plan.changedFields.length === 0) {
                return {
                    structuredContent: { found: true, updated: false, requiresConfirmation: false, changedFields: [], preview: null, completionPercentage: current.completionPercentage, profile: current },
                    content: [{ type: 'text' as const, text: 'No changes: the profile already has these values. Nothing was saved.' }],
                };
            }
            if (input.confirm !== true) {
                const lines = plan.preview.map((entry) => `- ${entry.field}: ${formatValue(entry.from)} -> ${formatValue(entry.to)}`);
                return {
                    structuredContent: { found: true, updated: false, requiresConfirmation: true, changedFields: plan.changedFields, preview: plan.preview, completionPercentage: current.completionPercentage, profile: current },
                    content: [{
                        type: 'text' as const,
                        text: `Not saved yet. Review these changes with the user:\n${lines.join('\n')}\nThen call update_my_profile again with the same values and confirm: true to save.`,
                    }],
                };
            }

            const updated = await updateMyProfile(plan.payload);
            return {
                structuredContent: { found: true, updated: true, requiresConfirmation: false, changedFields: plan.changedFields, preview: null, completionPercentage: updated.completionPercentage, profile: updated },
                content: [{
                    type: 'text' as const,
                    text: `Profile updated: ${plan.changedFields.join(', ')}. Completion: ${updated.completionPercentage}%.`,
                }],
            };
        },
    );
}