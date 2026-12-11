import { FIND_WALKINS_TOOL_NAME } from '../tools/find-walkins.js';

/**
 * Declared tool surface (module: tool-surface).
 * Seam: TOOL_GROUPS is the one declaration every registration is checked
 * against; assertToolSurfaceHasNoDuplicates runs at module load, so a
 * duplicate name is a startup error.
 */
/**
 * The tool surface, grouped by data source.
 *
 * Two kinds of tool, and they never overlap:
 *  - `catalog` reads the published-listing snapshot. No account, no API call,
 *    and only fields a logged-out visitor can see.
 *  - `account`, `moderation` and `listing` call the authenticated API as the
 *    connected account, so the API's RBAC stays the only permission system.
 *
 * One name belongs to exactly one group. Keeping the surface declared here is
 * what stops a second `get_jobs`-style tool from appearing next to the first:
 * a duplicate name is a startup error, not a silently longer tool list.
 */
export const TOOL_GROUPS = {
  // CDN: public files, anonymous, zero API cost.
  cdn: ['get_jobs', 'get_job', 'get_company_jobs'],
  // Read-only, but calls the typed walk-in API (not a CDN file), so it is a
  // group of its own. Registered on both endpoints, anonymous included.
  walkins: [FIND_WALKINS_TOOL_NAME],
  // API: authenticated, authoritative, billed per call.
  account: [
    'whoami',
    'get_my_profile',
    'update_my_profile',
    'check_username',
    'claim_username',
    'publish_my_profile',
    'update_my_demographics',
    'search_colleges',
    'get_public_profile',
    'list_my_projects',
    'add_project',
    'update_project',
    'delete_project',
    'save_job',
    'list_saved_jobs',
    'list_my_applications',
    'submit_opportunity',
    'list_my_submissions',
    'withdraw_submission',
  ],
  moderation: ['review_queue', 'approve_submission', 'reject_submission'],
  listing: ['get_listing', 'update_listing'],
  // Display-only widget tools: registered only for MCP Apps clients, but
  // declared here so a duplicate registration still fails at startup.
  widget: ['show_job_cards', 'show_job_detail', 'show_company', 'show_submission_result', 'show_profile_form'],
} as const;

export function assertToolSurfaceHasNoDuplicates(): void {
  const seen = new Map<string, string>();
  for (const [group, names] of Object.entries(TOOL_GROUPS)) {
    for (const name of names) {
      const existing = seen.get(name);
      if (existing) {
        throw new Error(`MCP tool "${name}" is declared in both "${existing}" and "${group}"`);
      }
      seen.set(name, group);
    }
  }
}

assertToolSurfaceHasNoDuplicates();
