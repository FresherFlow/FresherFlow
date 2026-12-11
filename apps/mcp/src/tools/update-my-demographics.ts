import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import { ApiHttpError } from '../http/client.js';
import { updateDemographics, type DemographicsChanges } from '../api/account.js';

const OUTPUT_SCHEMA = z.object({
    updated: z.boolean(),
    requiresConfirmation: z.boolean(),
    changedFields: z.array(z.string()),
    message: z.string(),
});

const FIELDS = ['dob', 'gender', 'category', 'isPwBD', 'isExServicemen', 'homeState'] as const;

/**
 * Write tool: government-eligibility demographics (PUT /api/profile/demographics).
 * Write-only through MCP: get_my_profile never reads these fields back, so the
 * preview cannot show current values — it shows exactly what will be sent.
 * Values must come from the user themselves (their message or their resume as
 * stated text); inference from name/context is forbidden in the description.
 */
export function registerUpdateMyDemographics(server: McpServer): void {
    server.registerTool(
        'update_my_demographics',
        {
            title: 'Update my eligibility demographics',
            description:
                'Update government-exam eligibility demographics on THIS signed-in user\'s FresherFlow profile: '
                + 'date of birth, gender, reservation category (GENERAL/OBC/SC/ST/EWS), PwBD status, '
                + 'ex-servicemen status, home state. STRICT RULE: only pass values the user explicitly stated '
                + 'in their message or resume text — never infer gender, category or disability from a name, '
                + 'photo or context, and omit any field the document does not state. Two-step: call WITHOUT '
                + 'confirm first (nothing is saved; current values are not shown because MCP never reads '
                + 'demographics back), show the preview, then repeat with confirm: true. Passing null clears a field.',
            inputSchema: z.object({
                confirm: z.boolean().optional()
                    .describe('Omit or false to preview only. Pass true — after the user approves — to save.'),
                dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional()
                    .describe('Date of birth, YYYY-MM-DD'),
                gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
                category: z.enum(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']).nullable().optional()
                    .describe('Reservation category as stated by the user'),
                isPwBD: z.boolean().nullable().optional().describe('Person with benchmark disability, as stated'),
                isExServicemen: z.boolean().nullable().optional(),
                homeState: z.string().trim().min(1).max(100).nullable().optional(),
            }),
            outputSchema: OUTPUT_SCHEMA,
            annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true, idempotentHint: true },
        },
        async (input) => {
            const changes: DemographicsChanges = {};
            for (const field of FIELDS) {
                if (input[field] !== undefined) changes[field] = input[field] as never;
            }
            const changedFields = Object.keys(changes);
            if (changedFields.length === 0) {
                const message = 'No demographic fields provided. Pass at least one field the user stated, or null to clear one.';
                return {
                    structuredContent: { updated: false, requiresConfirmation: false, changedFields, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            if (input.confirm !== true) {
                const lines = changedFields.map((field) => `- ${field}: -> ${formatVal(changes[field as keyof DemographicsChanges])}`);
                const message = `Not saved yet. Current demographic values are never read back through MCP, so there is no "from" to diff. This would send:\n${lines.join('\n')}\nRepeat with confirm: true to save.`;
                return {
                    structuredContent: { updated: false, requiresConfirmation: true, changedFields, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            }
            try {
                await updateDemographics(changes);
                const message = `Demographics updated: ${changedFields.join(', ')}.`;
                return {
                    structuredContent: { updated: true, requiresConfirmation: false, changedFields, message },
                    content: [{ type: 'text' as const, text: message }],
                };
            } catch (error) {
                if (error instanceof ApiHttpError && error.status !== 401) {
                    return {
                        isError: true,
                        structuredContent: { updated: false, requiresConfirmation: false, changedFields, message: error.message },
                        content: [{ type: 'text' as const, text: error.message }],
                    };
                }
                throw error;
            }
        },
    );
}

function formatVal(value: unknown): string {
    if (value === null || value === undefined) return 'null (clear)';
    return String(value);
}