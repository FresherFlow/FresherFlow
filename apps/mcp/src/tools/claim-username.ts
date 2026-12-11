import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { checkUsername, claimUsername } from '../api/account.js';
import { whoami } from '../api/identity.js';

const OUTPUT_SCHEMA = z.object({
    claimed: z.boolean(),
    requiresConfirmation: z.boolean(),
    username: z.string().nullable(),
    message: z.string(),
});

/**
 * Write tool: claim the public-profile username. Two-step like
 * update_my_profile: preview first (availability checked, nothing claimed),
 * then confirm: true to claim. The API enforces a cooldown between changes,
 * so the preview names that consequence before anything is saved.
 */
export function registerClaimUsername(server: McpServer): void {
    server.registerTool(
        'claim_username',
        {
            title: 'Claim my FresherFlow username',
            description:
                'Claim a username for this signed-in user\'s public FresherFlow profile URL. Two-step: '
                + 'call WITHOUT confirm first — this checks availability and previews only, nothing is '
                + 'claimed. Show the user the result, then repeat with confirm: true to claim. Warning to '
                + 'preview: changing username later is subject to the API cooldown (30 days), so pick '
                + 'carefully — usernames are assigned once, so confirm it is exactly right with the user before claiming. '
                + 'Use check_username first when the user is comparing options.',
            inputSchema: z.object({
                username: z.string().trim().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Letters, digits and underscores only'),
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to claim.'),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true },
        },
        async ({ username, confirm }) => {
            // Once-only: an account that already has a username never re-claims.
            const identity = await whoami();
            if (identity.user.username) {
                const message = "Username already set to @" + identity.user.username + ". Usernames are assigned once — nothing was claimed.";
                return {
                    structuredContent: { claimed: false, requiresConfirmation: false, username: identity.user.username, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            const availability = await checkUsername(username);
            if (!availability.available) {
                const message = `Username "${username}" is not available${availability.reason ? ` (${availability.reason})` : ''}. Nothing was claimed.`;
                return {
                    structuredContent: { claimed: false, requiresConfirmation: false, username, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (confirm !== true) {
                const message = `Username "${username}" is available. Not claimed yet — claiming sets the public profile URL and later changes are cooldown-limited. Repeat with confirm: true to claim it.`;
                return {
                    structuredContent: { claimed: false, requiresConfirmation: true, username, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                const claimed = await claimUsername(username);
                const message = claimed.message ?? `Username "${claimed.username}" claimed.`;
                return {
                    structuredContent: { claimed: true, requiresConfirmation: false, username: claimed.username, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { claimed: false, requiresConfirmation: false, username, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}