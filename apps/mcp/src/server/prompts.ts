import type { McpServer } from "@modelcontextprotocol/server";
import { z } from 'zod';
import type { ConnectionIdentity } from '../identity.js';

/**
 * Prompt registration (module: prompts).
 * Seam: createFresherFlowMcpServer passes the server instance and the
 * resolved identity; which prompts exist for that identity lives here.
 */
/**
 * Prompts: the user-facing entry points.
 *
 * Tools are capabilities; a prompt is what a person actually picks in the
 * client ("find me a job", "add this job"). Each one names the tools and the
 * rules so the workflow does not depend on the model guessing a sequence.
 */
export function registerPrompts(server: McpServer, identity: ConnectionIdentity | null): void {
  server.registerPrompt(
    'find_jobs',
    {
      title: 'Find fresher jobs',
      description: 'Guided search over live FresherFlow listings.',
      argsSchema: z.object({
        city: z.string().optional().describe('City to search, e.g. Hyderabad'),
        company: z.string().optional().describe('Company to check, e.g. Infosys'),
        role: z.string().optional().describe('Role or keyword, e.g. data analyst'),
      }),
    },
    async ({ city, company, role }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Find live FresherFlow jobs for me.',
            company ? `Company: ${company}` : null,
            city ? `City: ${city}` : null,
            role ? `Role/keyword: ${role}` : null,
            '',
            'Steps:',
            company
              ? '1. Call get_company_jobs for the company and say whether it has live jobs.'
              : '1. Call get_jobs with the filters that apply.',
            '2. Call get_job for any listing I want to open.',
            '3. Give me titles, companies, locations and canonical links.',
            'Only call a listing live if a tool result says so. An empty result means nothing live matches — not that FresherFlow has no jobs.',
          ].filter((line): line is string => line !== null).join('\n'),
        },
      }],
    }),
  );

  if (!identity) return;

  server.registerPrompt(
    'find_jobs_for_me',
    {
      title: 'Find jobs for me',
      description: 'Personalised search from the connected FresherFlow profile.',
      argsSchema: z.object({
        role: z.string().optional().describe('Optional role or keyword to narrow the search'),
      }),
    },
    async ({ role }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Find me FresherFlow jobs that fit my profile.',
            '',
            'Steps:',
            '1. Call get_my_profile. If there is no profile, ask me to complete it instead of guessing.',
            '2. Call get_jobs with my degree, pass-out year, preferred city, skills and work mode as filters,',
            '   plus the role keyword if I gave one:',
            role ? `   role: ${role}` : '   role: (none — use my profile)',
            '3. For the best 2-3 matches call get_job and check the eligibility fields against my profile:',
            '   allowedDegrees, allowedCourses, allowedPassoutYears, experienceMin/Max, locations and deadlines.',
            '4. Give me a short list with title, company, location, deadline, apply link and a one-line',
            '   reason each is a fit — and name any requirement I do not meet.',
            '5. Do not call save_job or apply anything unless I ask.',
          ].join('\n'),
        },
      }],
    }),
  );

  server.registerPrompt(
    'find_walkins_for_me',
    {
      title: 'Find walk-in drives for me',
      description: 'Personalised walk-in drive search from the connected FresherFlow profile.',
      argsSchema: z.object({
        city: z.string().optional().describe('City or area, e.g. Hyderabad'),
        withinDays: z.number().int().min(1).max(90).optional().describe('Only drives within this many days'),
      }),
    },
    async ({ city, withinDays }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Find me FresherFlow walk-in drives that fit my profile.',
            '',
            'Steps:',
            '1. Call get_my_profile. If there is no profile, ask me to complete it instead of guessing my batch or degree.',
            `2. Call find_walkins with the city/area ${city ? `${city}` : 'I gave (or a preferred city from my profile)'},`,
            withinDays ? `   withinDays: ${withinDays},` : '   and a date window if I asked for one,',
            '   and my skills. Keep coordinates out unless I give them.',
            '3. For the best 2-3 drives call get_job and check allowedDegrees, allowedPassoutYears,',
            '   requiredSkills and the real drive dates and venue.',
            '4. Give me a short list with role, company, date, venue, canonical link and one line on why',
            '   it fits. Name any requirement I do not meet. Say "dates not shared" rather than guessing.',
            '5. Do not save or apply to anything unless I ask.',
          ].join('\n'),
        },
      }],
    }),
  );

  server.registerPrompt(
    'submit_job',
    {
      title: 'Add a job to FresherFlow',
      description: 'Turn a posting (link or pasted text) into one complete submission.',
      argsSchema: z.object({
        posting: z.string().describe('The job link or the pasted posting text'),
      }),
    },
    async ({ posting }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Add this job to FresherFlow: ${posting}`,
            '',
            'Steps:',
            '1. Read the posting yourself; FresherFlow stores the URL as data and never fetches it.',
            '2. Check get_jobs (or get_company_jobs) for a duplicate.',
            '3. Call submit_opportunity once with the full contract in its description. Never invent salary, skills, venue or dates.',
            '4. Report exactly what the response says: a DRAFT is not live; only published: true means live.',
          ].join('\n'),
        },
      }],
    }),
  );

  if (!identity.capabilities.reviewSubmissions) return;

  server.registerPrompt(
    'review_submissions',
    {
      title: 'Review pending submissions',
      description: 'Work the FresherFlow moderation queue safely.',
      argsSchema: z.object({
        limit: z.number().int().min(1).max(20).optional().describe('How many queue rows to summarize'),
      }),
    },
    async ({ limit }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Show me what needs review on FresherFlow, then wait for my instruction.',
            limit ? `Summarize up to ${limit} rows.` : 'Summarize the newest rows.',
            '',
            'Steps:',
            '1. Call review_queue and summarize each row with its submission id and real status.',
            '2. Do not approve or reject anything until I name the submission.',
            '3. approve_submission publishes immediately; reject_submission needs a concrete reason.',
          ].join('\n'),
        },
      }],
    }),
  );
}
