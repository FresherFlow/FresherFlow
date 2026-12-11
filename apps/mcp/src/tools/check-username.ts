import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { checkUsername } from '../api/account.js';

/** Read tool: is a profile username available? Mirrors the web editor's check. */
export function registerCheckUsername(server: McpServer): void {
    server.registerTool(
        'check_username',
        {
            title: 'Check a FresherFlow username',
            description:
                'Check whether a FresherFlow profile username is available for the signed-in user. '
                + 'Usernames are 3-30 characters: letters, digits and underscores. Call this before '
                + 'claim_username, and whenever the user asks what their public profile URL could be.',
            inputSchema: z.object({
                username: z.string().trim().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Letters, digits and underscores only')
                    .describe('The username to check, without any URL'),
            }),
            outputSchema: z.object({
                username: z.string(),
                available: z.boolean(),
                reason: z.string().nullable(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
        },
        async ({ username }) => {
            const result = await checkUsername(username);
            return {
                structuredContent: { username, available: result.available, reason: result.reason },
                content: [{
                    type: 'text' as const,
                    text: result.available
                        ? `Username "${username}" is available.`
                        : `Username "${username}" is not available${result.reason ? ` (${result.reason})` : ''}.`,
                }],
            };
        },
    );
}