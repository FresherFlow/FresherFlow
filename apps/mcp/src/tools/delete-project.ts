import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { deleteProject, listMyProjects } from '../api/account.js';

const OUTPUT_SCHEMA = z.object({
    found: z.boolean(),
    deleted: z.boolean(),
    requiresConfirmation: z.boolean(),
    title: z.string().nullable(),
    message: z.string(),
});

/** Write tool: delete one portfolio project. Preview (names the project) then confirm. */
export function registerDeleteProject(server: McpServer): void {
    server.registerTool(
        'delete_project',
        {
            title: 'Delete one of my projects',
            description:
                'Delete one portfolio project from THIS signed-in user\'s FresherFlow profile by id '
                + '(from list_my_projects). Two-step: call WITHOUT confirm first — the result names the '
                + 'project that would be deleted and saves nothing; show it to the user, then repeat with '
                + 'confirm: true. Deleting is not undoable here. found: false means no such project.',
            inputSchema: z.object({
                id: z.string().trim().min(1).max(128).describe('Project id from list_my_projects'),
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to delete.'),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true },
        },
        async ({ id, confirm }) => {
            const projects = await listMyProjects();
            const current = projects.find((p) => p.id === id);
            if (!current) {
                const message = `No project with id "${id}" on this profile. Call list_my_projects for current ids.`;
                return {
                    structuredContent: { found: false, deleted: false, requiresConfirmation: false, title: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (confirm !== true) {
                const message = `Not deleted yet. This would delete project "${current.title}". Repeat with confirm: true to delete.`;
                return {
                    structuredContent: { found: true, deleted: false, requiresConfirmation: true, title: current.title, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                await deleteProject(id);
                const message = `Project "${current.title}" deleted.`;
                return {
                    structuredContent: { found: true, deleted: true, requiresConfirmation: false, title: current.title, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { found: true, deleted: false, requiresConfirmation: false, title: current.title, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}