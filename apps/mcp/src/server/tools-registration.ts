import type { McpServer } from "@modelcontextprotocol/server";
import type { ConnectionIdentity } from '../identity.js';
import { registerSubmitOpportunity } from '../tools/submit-opportunity.js';
import { registerUpdateListing } from '../tools/update-listing.js';
import { registerGetListing } from '../tools/get-listing.js';
import { registerWhoami } from '../tools/whoami.js';
import { registerGetJobs } from '../tools/get-jobs.js';
import { registerGetJob } from '../tools/get-job.js';
import { registerGetCompanyJobs } from '../tools/get-company-jobs.js';
import { registerGetMyProfile } from '../tools/get-my-profile.js';
import { registerUpdateMyProfile } from '../tools/update-my-profile.js';
import { registerCheckUsername } from '../tools/check-username.js';
import { registerClaimUsername } from '../tools/claim-username.js';
import { registerPublishMyProfile } from '../tools/publish-my-profile.js';
import { registerUpdateMyDemographics } from '../tools/update-my-demographics.js';
import { registerGetPublicProfile } from '../tools/get-public-profile.js';
import { registerListMyProjects } from '../tools/list-my-projects.js';
import { registerAddProject } from '../tools/add-project.js';
import { registerUpdateProject } from '../tools/update-project.js';
import { registerDeleteProject } from '../tools/delete-project.js';
import { registerSearchColleges } from '../tools/search-colleges.js';
import { registerListSavedJobs } from '../tools/list-saved-jobs.js';
import { registerSaveJob } from '../tools/save-job.js';
import { registerListMyApplications } from '../tools/list-my-applications.js';
import { registerListMySubmissions } from '../tools/list-my-submissions.js';
import { registerWithdrawSubmission } from '../tools/withdraw-submission.js';
import { registerReviewQueue } from '../tools/review-queue.js';
import { registerApproveSubmission } from '../tools/approve-submission.js';
import { registerRejectSubmission } from '../tools/reject-submission.js';

/**
 * Tool registration (module: tools-registration).
 * Seam: createFresherFlowMcpServer passes the server instance (plus URLs /
 * identity); which group registers, in which order, is decided by the
 * caller there — this module only holds each group's registration.
 */
/**
 * CDN tools: public catalog files only.
 *
 * Anonymous, read-only, no account state, no API call. These never import
 * `api/*`, so a CDN tool cannot silently start costing an API request.
 */
export function registerCdnTools(
  server: McpServer,
  catalogBaseUrl: string,
  publicSiteUrl: string,
): void {
  registerGetJobs(server, catalogBaseUrl, publicSiteUrl);
  registerGetJob(server, catalogBaseUrl, publicSiteUrl);
  registerGetCompanyJobs(server, catalogBaseUrl, publicSiteUrl);
}

/** Tools scoped to the connected account. */
export function registerAccountTools(server: McpServer, siteUrl: string): void {
  registerWhoami(server);
  // Candidate-side reads, the FresherFlow equivalent of Indeed's get_resume:
  // personalisation and bookmarks are worthless to an employer-only surface.
  registerGetMyProfile(server);
  registerUpdateMyProfile(server);
  registerCheckUsername(server);
  registerClaimUsername(server);
  registerPublishMyProfile(server);
  registerUpdateMyDemographics(server);
  registerGetPublicProfile(server);
  registerListMyProjects(server);
  registerAddProject(server);
  registerUpdateProject(server);
  registerDeleteProject(server);
  registerSearchColleges(server, siteUrl);
  registerListSavedJobs(server, siteUrl);
  registerSaveJob(server);
  registerListMyApplications(server, siteUrl);
  // One creation tool, carrying its own contract. No schema/template/rules
  // discovery calls: those turned one submission into four round trips.
  registerSubmitOpportunity(server);
  registerListMySubmissions(server);
  registerWithdrawSubmission(server);
}

/** Moderation tools, gated by the same RBAC the admin panel edits. */
export function registerModerationTools(server: McpServer, identity: ConnectionIdentity): void {
  if (identity.capabilities.reviewSubmissions) {
    registerReviewQueue(server);
    registerRejectSubmission(server);
  }
  if (identity.capabilities.approveSubmissions) {
    registerApproveSubmission(server);
  }
}

/** Full-listing read and edit. Never creates a row: that is submit_opportunity. */
export function registerListingTools(server: McpServer): void {
  registerUpdateListing(server);
  registerGetListing(server);
}


