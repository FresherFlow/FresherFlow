import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { listMyProjects } from '../api/account.js';

export const PROJECT_SHAPE = z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    githubUrl: z.string().nullable(),
    liveUrl: z.string().nullable(),
    skills: z.array(z.string()),
    order: z.number(),
});

/** Read tool: the signed-in user's own portfolio projects, in display order. */
export function registerListMyProjects(server: McpServer): void {
    server.registerTool(
        'list_my_projects',
        {
            title: 'List my FresherFlow projects',
            description:
                'List THIS signed-in user\'s portfolio projects on FresherFlow, in display order. '
                + 'Call this before add_project/update_project/delete_project so ids and current values are exact.',
            inputSchema: z.object({}),
            outputSchema: z.object({
                projects: z.array(PROJECT_SHAPE),
                total: z.number(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
        },
        async () => {
            const projects = await listMyProjects();
            const lines = projects.map((p, i) => `${i + 1}. ${p.title}${p.skills.length ? ` — ${p.skills.join(', ')}` : ''}${p.githubUrl ? ` — ${p.githubUrl}` : ''}`);
            return {
                structuredContent: { projects, total: projects.length },
                content: [{
                    type: 'text' as const,
                    text: projects.length ? `Projects (${projects.length}):\n${lines.join('\n')}` : 'No projects on this profile yet.',
                }],
            };
        },
    );
}