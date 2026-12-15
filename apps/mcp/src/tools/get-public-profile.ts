import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { getPublicProfile } from '../api/account.js';
import type { PublicProfileView } from '../api/account.js';

const OUTPUT_SCHEMA = z.object({
    found: z.boolean(),
    username: z.string().nullable(),
    fullName: z.string().nullable(),
    profile: z.record(z.string(), z.unknown()).nullable(),
    projects: z.array(z.record(z.string(), z.unknown())),
});

/**
 * Pure text composition for a public profile, lifted verbatim from the
 * handler. Reads the untyped profile record exactly as the handler did:
 * skills/education/project titles are filtered to strings inline, and
 * projects is mapped without a guard, so malformed projects throw here
 * just as they did inline (the API mapper guarantees records today).
 */
export function toPublicProfileText(view: PublicProfileView, username: string): string {
    const p = view.profile ?? {};
    const skills = Array.isArray(p.skills) ? p.skills.filter((s): s is string => typeof s === 'string') : [];
    const education = [p.gradCourse, p.gradSpecialization, p.gradYear ? `graduating ${p.gradYear}` : null]
        .filter((v): v is string => typeof v === 'string' && v.length > 0).join(' ');
    const projectTitles = view.projects
        .map((row) => row.title)
        .filter((t): t is string => typeof t === 'string' && t.length > 0);
    return [
        `# ${view.fullName ?? view.username ?? username}${view.username ? ` (@${view.username})` : ''}`,
        typeof p.headline === 'string' && p.headline ? p.headline : null,
        typeof p.about === 'string' && p.about ? p.about : null,
        education ? `Education: ${education}` : null,
        skills.length ? `Skills: ${skills.join(', ')}` : null,
        projectTitles.length ? `Projects: ${projectTitles.join('; ')}` : null,
    ].filter((line): line is string => line !== null).join('\n');
}

/**
 * Read tool: a candidate's PUBLIC profile by username (the same allowlist the
 * web public page uses; the API excludes demographics and resumeUrl and hides
 * private profiles as not found). Internal ids are stripped in the API layer.
 */
export function registerGetPublicProfile(server: McpServer): void {
    server.registerTool(
        'get_public_profile',
        {
            title: 'View a public FresherFlow profile',
            description:
                'View a candidate\'s PUBLIC FresherFlow profile by username (with or without "@"): headline, '
                + 'about, education, skills, preferences and portfolio projects, exactly as the public profile '
                + 'page shows them. found: false means no such public profile (private profiles are '
                + 'indistinguishable from missing ones). Use for "show me X\'s profile" or to mirror a '
                + 'profile\'s structure — never to collect another person\'s data beyond what is public.',
            inputSchema: z.object({
                username: z.string().trim().min(3).max(30).regex(/^@?[a-zA-Z0-9_]+$/, 'Letters, digits and underscores only')
                    .describe('The profile username, with or without @'),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
        },
        async ({ username }) => {
            let view = null;
            try {
                view = await getPublicProfile(username.replace(/^@/, ''));
            } catch (error) {
                if (!(error instanceof ApiHttpError && error.status === 404)) throw error;
            }
            if (!view) {
                return {
                    structuredContent: { found: false, username: null, fullName: null, profile: null, projects: [] },
                    content: [{ type: 'text' as const, text: `No public FresherFlow profile found for "${username}". It may not exist or may be private.` }],
                };
            }
            const text = toPublicProfileText(view, username);
            return {
                structuredContent: { found: true, username: view.username, fullName: view.fullName, profile: view.profile, projects: view.projects },
                content: [{ type: 'text' as const, text }],
            };
        },
    );
}