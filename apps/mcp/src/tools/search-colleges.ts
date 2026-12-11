import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { searchColleges } from '../api/account.js';

const COLLEGE_SHAPE = z.object({
    id: z.string().nullable(),
    name: z.string(),
    district: z.string().nullable(),
    type: z.string().nullable(),
    state: z.string().nullable(),
    match: z.enum(['exact', 'acronym', 'prefix', 'contains', 'district', 'listed'])
        .describe('Match quality vs your query: exact > acronym > prefix > contains > district; listed when no query was given'),
});

/**
 * Read tool: search the same college dataset the web profile editor uses
 * (public site route backed by the per-state college files). Results feed
 * update_my_profile collegeId/collegeName/collegeState.
 */
export function registerSearchColleges(server: McpServer, siteUrl: string): void {
    server.registerTool(
        'search_colleges',
        {
            title: 'Search colleges',
            description:
                'Search FresherFlow\'s college dataset (the same source the web profile editor uses) by name, '
                + 'district or acronym, optionally narrowed to one state. Returns id, name, district, type and '
                + 'state per college — pass the chosen college\'s id/name/state to update_my_profile as '
                + 'collegeId/collegeName/collegeState. Provide q (at least 2 characters) or a state. '
                + 'DECISION RULES (from a resume or the user naming their college): search first, then — '
                + 'match "exact", or a single "acronym" hit: confident, pass that college id/name/state. '
                + '"prefix"/"contains" where the result state matches the state the user/resume stated: probable — '
                + 'pass id/name/state; the update preview shows the matched college for confirmation before saving. '
                + 'No results, only "district" matches, or several same-name colleges with no stated state to '
                + 'disambiguate: CUSTOM — pass collegeId: null and keep the exact collegeName as named (plus state '
                + 'only if stated). Never substitute a similar-sounding different college.',
            inputSchema: z.object({
                q: z.string().trim().max(80).optional().describe('College name, district or acronym fragment, e.g. "NIT Trichy" or "iit"'),
                state: z.string().trim().max(80).optional().describe('Indian state name, e.g. "Tamil Nadu"'),
                limit: z.number().int().min(1).max(50).optional().describe('Max results, default 15'),
            }),
            outputSchema: z.object({
                colleges: z.array(COLLEGE_SHAPE),
                total: z.number(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
        },
        async (input) => {
            if (!input.state && (!input.q || input.q.trim().length < 2)) {
                const message = 'Provide a search text of at least 2 characters, or a state.';
                return {
                    isError: true,
                    structuredContent: { colleges: [], total: 0 },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                const colleges = await searchColleges(input, siteUrl);
                const lines = colleges.map((c) => `- ${c.name}${c.district ? ` (${c.district})` : ''}${c.state ? ` — ${c.state}` : ''}${c.type ? ` · ${c.type}` : ''}`);
                return {
                    structuredContent: { colleges, total: colleges.length },
                    content: [{
                        type: 'text' as const,
                        text: colleges.length ? `Colleges:\n${lines.join('\n')}` : 'No colleges match that search.',
                    }],
                };
            } catch (error) {
                const message = error instanceof Error ? error.message : 'College search failed.';
                return {
                    isError: true,
                    structuredContent: { colleges: [], total: 0 },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
        },
    );
}