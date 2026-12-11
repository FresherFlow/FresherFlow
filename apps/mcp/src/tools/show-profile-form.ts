import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { JOB_CARDS_URI } from '../widget/job-cards-resource.js';

const formShape = {
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  headline: z.string().optional(),
  about: z.string().optional(),
  skills: z.array(z.string()).optional(),
  preferredCities: z.array(z.string()).optional(),
  currentCity: z.string().optional(),
  workModes: z.array(z.enum(['ONSITE', 'HYBRID', 'REMOTE'])).optional(),
  availability: z.enum(['IMMEDIATE', 'DAYS_15', 'MONTH_1']).optional(),
  educationLevel: z.enum(['TENTH', 'INTER', 'DIPLOMA', 'DEGREE', 'PG']).optional(),
  gradCourse: z.string().optional(),
  gradSpecialization: z.string().optional(),
  gradYear: z.number().optional(),
  collegeName: z.string().optional(),
  collegeState: z.string().optional(),
  githubUrl: z.string().optional(),
  linkedinUrl: z.string().optional(),
  portfolioUrl: z.string().optional(),
  resumeUrl: z.string().optional(),
  expectedCtc: z.number().optional(),
  willingToRelocate: z.boolean().optional(),
  usernameMissing: z.boolean().optional()
    .describe('True when the account has no username yet (from whoami) — the form then offers username suggestions'),
  usernameSuggestions: z.array(z.string()).optional()
    .describe('Username suggestions you propose from the user\'s name/resume for them to pick from'),
};

const inputSchema = z.object(formShape);
const outputSchema = z.object({
  displayed: z.literal(true),
  view: z.literal('profile-form'),
});

/**
 * Display-only profile form (MCP Apps widget). The model passes the current
 * profile (from get_my_profile/whoami) plus any username suggestions; the user
 * edits fields in the widget and submits — submission arrives back in the
 * conversation as a message, and the model then runs the normal
 * preview->confirm update tools. This tool itself writes nothing.
 */
export function registerShowProfileForm(server: McpServer): void {
  server.registerTool(
    'show_profile_form',
    {
      title: 'Show FresherFlow profile form',
      description:
        'Show an editable profile form prefilled from a get_my_profile result (pass its fields through unchanged, '
        + 'plus firstName/lastName from whoami when editing the name). Use when the user wants to fill or fix their '
        + 'profile visually, for first-run onboarding right after login, or from an uploaded resume to review extracted '
        + 'values before saving. Fetches nothing and saves nothing — submitting the form sends the values back as a chat '
        + 'message, after which you preview with update_my_profile/update_my_demographics/claim_username and confirm '
        + 'with the user before saving. Prefer resume extraction first when a resume is available — this form reviews/corrects afterwards. Skip it when plain text is enough, and do not restate the form contents in text.',
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      _meta: { ui: { resourceUri: JOB_CARDS_URI } },
    },
    async (data: z.infer<typeof inputSchema>) => ({
      structuredContent: { displayed: true as const, view: 'profile-form' as const },
      content: [{ type: 'text' as const, text: 'Showing your profile form. Edit the fields and submit — I will preview the changes with you before saving.' }],
      _meta: { fresherflowWidget: { view: 'profile-form', kind: 'tool-result', data } },
    }),
  );
}