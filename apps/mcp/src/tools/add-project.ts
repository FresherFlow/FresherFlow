import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { addProject } from '../api/account.js';
import { PROJECT_SHAPE } from './list-my-projects.js';

const OUTPUT_SCHEMA = z.object({
    created: z.boolean(),
    requiresConfirmation: z.boolean(),
    project: PROJECT_SHAPE.nullable(),
    message: z.string(),
});

/** Write tool: add one portfolio project. Preview-then-confirm like other profile writes. */
export function registerAddProject(server: McpServer): void {
    server.registerTool(
        'add_project',
        {
            title: 'Add a project to my profile',
            description:
                'Add one portfolio project to THIS signed-in user\'s FresherFlow profile. Two-step: call '
                + 'WITHOUT confirm first (nothing is saved; the result previews the project), show it to the user, '
                + 'then repeat with confirm: true. title is required (max 60 chars server-side); description max '
                + '200 chars; githubUrl/liveUrl are https URLs or null; skills max 10. From a resume: one preview '
                + 'call per project with only facts the resume states.',
            inputSchema: z.object({
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to save.'),
                title: z.string().trim().min(1).max(60),
                description: z.string().trim().min(1).max(200).nullable().optional(),
                githubUrl: z.string().url().max(2000).nullable().optional(),
                liveUrl: z.string().url().max(2000).nullable().optional(),
                skills: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
                order: z.number().int().min(0).max(1000).optional().describe('Display order (lower first); default 0'),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false },
        },
        async (input) => {
            const payload = {
                title: input.title,
                ...(input.description !== undefined ? { description: input.description } : {}),
                ...(input.githubUrl !== undefined ? { githubUrl: input.githubUrl } : {}),
                ...(input.liveUrl !== undefined ? { liveUrl: input.liveUrl } : {}),
                ...(input.skills !== undefined ? { skills: input.skills } : {}),
                ...(input.order !== undefined ? { order: input.order } : {}),
            };
            if (input.confirm !== true) {
                const message = `Not saved yet. This would add project "${input.title}"${input.skills?.length ? ` with skills ${input.skills.join(', ')}` : ''}. Repeat with confirm: true to save.`;
                return {
                    structuredContent: { created: false, requiresConfirmation: true, project: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                const project = await addProject(payload);
                const message = `Project "${project.title}" added.`;
                return {
                    structuredContent: { created: true, requiresConfirmation: false, project, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { created: false, requiresConfirmation: false, project: null, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}