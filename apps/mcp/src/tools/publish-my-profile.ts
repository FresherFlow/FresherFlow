import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { getMyProfile, publishMyProfile } from '../api/account.js';

const OUTPUT_SCHEMA = z.object({
    found: z.boolean(),
    published: z.boolean(),
    requiresConfirmation: z.boolean(),
    publishedAt: z.string().nullable(),
    boostedUntil: z.string().nullable(),
    message: z.string(),
});

/**
 * Write tool: publish the caller's public profile (POST /api/profile/publish).
 * Publishing is permanent (the URL keeps working; the listing boost renews).
 * Preview-then-confirm; an already-published profile is a no-op here — boost
 * renewal stays on FresherFlow.
 */
export function registerPublishMyProfile(server: McpServer): void {
    server.registerTool(
        'publish_my_profile',
        {
            title: 'Publish my FresherFlow profile',
            description:
                'Publish this signed-in user\'s public FresherFlow profile: creates the permanent public '
                + 'profile URL and a recruiter-directory boost window. Two-step: call WITHOUT confirm '
                + 'first — nothing is published and the result previews the consequences. Show it to the '
                + 'user, then repeat with confirm: true to publish. An already-published profile returns '
                + 'published: true without re-publishing (renew the boost on FresherFlow). '
                + 'found: false means the account has no profile yet; complete it on FresherFlow first. '
                + 'Requires a verified account — if the API rejects with a verification message, relay it.',
            inputSchema: z.object({
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to publish.'),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true },
        },
        async ({ confirm }) => {
            let current;
            try {
                current = await getMyProfile();
            } catch (error) {
                if (error instanceof ApiHttpError && error.status === 404) {
                    const message = 'This account has no FresherFlow profile yet. Complete it on FresherFlow first.';
                    return {
                        structuredContent: { found: false, published: false, requiresConfirmation: false, publishedAt: null, boostedUntil: null, message },
                        content: [{ type: 'text' as const, text: message }],
                    };
                }
                throw error;
            }
            if (!current) {
                const message = 'This account has no FresherFlow profile yet. Complete it on FresherFlow first.';
                return {
                    structuredContent: { found: false, published: false, requiresConfirmation: false, publishedAt: null, boostedUntil: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (current.profilePublishedAt) {
                const message = `Profile is already published (since ${current.profilePublishedAt}). Renew the listing boost on FresherFlow.`;
                return {
                    structuredContent: { found: true, published: true, requiresConfirmation: false, publishedAt: current.profilePublishedAt, boostedUntil: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (confirm !== true) {
                const message = 'Not published yet. Publishing creates the permanent public profile URL and lists the profile in the recruiter directory for a boost window. Repeat with confirm: true to publish.';
                return {
                    structuredContent: { found: true, published: false, requiresConfirmation: true, publishedAt: null, boostedUntil: null, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                const result = await publishMyProfile();
                const message = `Profile published at ${result.publishedAt}${result.boostedUntil ? `; listed in the recruiter directory until ${result.boostedUntil}` : ''}.`;
                return {
                    structuredContent: { found: true, published: true, requiresConfirmation: false, publishedAt: result.publishedAt, boostedUntil: result.boostedUntil, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { found: true, published: false, requiresConfirmation: false, publishedAt: null, boostedUntil: null, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}