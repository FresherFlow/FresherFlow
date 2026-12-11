import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { listMyProjects, updateProject } from '../api/account.js';
import { PROJECT_SHAPE } from './list-my-projects.js';

const OUTPUT_SCHEMA = z.object({
    found: z.boolean(),
    updated: z.boolean(),
    requiresConfirmation: z.boolean(),
    changedFields: z.array(z.string()),
    project: PROJECT_SHAPE.nullable(),
    message: z.string(),
});

/** Write tool: partial project update. Preview (diff vs current) then confirm. */
export function registerUpdateProject(server: McpServer): void {
    server.registerTool(
        'update_project',
        {
            title: 'Update one of my projects',
            description:
                'Partially update one of THIS signed-in user\'s portfolio projects by id (from list_my_projects): '
                + 'only provided fields change, null clears description/githubUrl/liveUrl. Two-step: call WITHOUT '
                + 'confirm first — the result previews current -> new per field and saves nothing; show it, then '
                + 'repeat with confirm: true. found: false means no project with that id on this profile.',
            inputSchema: z.object({
                id: z.string().trim().min(1).max(128).describe('Project id from list_my_projects'),
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to save.'),
                title: z.string().trim().min(1).max(60).optional(),
                description: z.string().trim().min(1).max(200).nullable().optional(),
                githubUrl: z.string().url().max(2000).nullable().optional(),
                liveUrl: z.string().url().max(2000).nullable().optional(),
                skills: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
                order: z.number().int().min(0).max(1000).optional(),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true, idempotentHint: true },
        },
        async (input) => {
            const projects = await listMyProjects();
            const current = projects.find((p) => p.id === input.id);
            if (!current) {
                const message = `No project with id "${input.id}" on this profile. Call list_my_projects for current ids.`;
                return {
                    structuredContent: { found: false, updated: false, requiresConfirmation: false, changedFields: [], project: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            const fields = ['title', 'description', 'githubUrl', 'liveUrl', 'skills', 'order'] as const;
            const changes: Record<string, unknown> = {};
            const preview: string[] = [];
            for (const field of fields) {
                if (input[field] === undefined) continue;
                const from = current[field];
                const to = input[field];
                if (JSON.stringify(from) === JSON.stringify(to)) continue;
                changes[field] = to;
                preview.push(`- ${field}: ${fmt(from)} -> ${fmt(to)}`);
            }
            if (preview.length === 0) {
                const message = 'No changes: the project already has these values. Nothing was saved.';
                return {
                    structuredContent: { found: true, updated: false, requiresConfirmation: false, changedFields: [], project: current, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (input.confirm !== true) {
                const message = `Not saved yet. Project "${current.title}" would change:\n${preview.join('\n')}\nRepeat with confirm: true to save.`;
                return {
                    structuredContent: { found: true, updated: false, requiresConfirmation: true, changedFields: Object.keys(changes), project: current, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                await updateProject(input.id, changes);
                const refreshed = (await listMyProjects()).find((p) => p.id === input.id) ?? current;
                const message = `Project updated: ${Object.keys(changes).join(', ')}.`;
                return {
                    structuredContent: { found: true, updated: true, requiresConfirmation: false, changedFields: Object.keys(changes), project: refreshed, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { found: true, updated: false, requiresConfirmation: false, changedFields: Object.keys(changes), project: current, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}

function fmt(value: unknown): string {
    if (value === null || value === undefined) return 'null';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '(empty)';
    return String(value);
}