-- Hot-path indexes identified in the performance review. Indexes only;
-- no data changes. Apply through the normal migration pipeline.

-- Public recruiter directory: openToRecruiters/visibility filters plus
-- profilePublishedAt ordering, and skills has-any matching.
CREATE INDEX "Profile_recruiter_visibility_published_perf_idx"
    ON "Profile" ("openToRecruiters", "visibility", "profilePublishedAt" DESC);
CREATE INDEX "Profile_skills_perf_idx" ON "Profile" USING GIN ("skills");

-- Listing writes dedupe on applyLink on every create/update.
CREATE INDEX "Opportunity_applyLink_perf_idx" ON "Opportunity" ("applyLink");

-- Standalone FK predicates used by delete/count/update sweeps.
CREATE INDEX "SavedOpportunity_opportunityId_perf_idx" ON "SavedOpportunity" ("opportunityId");
CREATE INDEX "OpportunityApplication_currentStageId_perf_idx" ON "OpportunityApplication" ("currentStageId");
CREATE INDEX "ListingFeedback_opportunityId_perf_idx" ON "ListingFeedback" ("opportunityId");
CREATE INDEX "Notification_opportunityId_perf_idx" ON "Notification" ("opportunityId");
CREATE INDEX "ResourceCollection_addedByUserId_perf_idx" ON "ResourceCollection" ("addedByUserId");
