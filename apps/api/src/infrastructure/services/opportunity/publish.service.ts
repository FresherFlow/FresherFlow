import { Opportunity } from '@fresherflow/types';
import { sendNewJobAlerts } from '../alerts/notification.service';
import { invalidatePublicOpportunityCache } from './publicOpportunityCache.service';
import { logger } from '@fresherflow/utils';
import { enqueueListingJson } from '@fresherflow/queue';
import { refreshOpportunityOgImages } from './ogImage.service';
import { refreshFeedsAndAnnounce } from './feedRefresh';
import TelegramService from '../alerts/telegram.service';
import { enqueueSocialPosts } from '../alerts/social/socialPost.service';
import { nextSocialSlotDelayMs } from '../alerts/social/caption.service';
import { slugify } from '@fresherflow/utils';

export function getGranularTagsForOpportunity(opportunity: Partial<Opportunity>): string[] {
  const tags: string[] = ['homepage-feed'];
  if (opportunity.company) tags.push(`company-${slugify(opportunity.company)}`);
  // Hubs are derived from independent dimensions, not one mixed `type` enum:
  //   - jobs         -> category = EMPLOYMENT
  //   - internships  -> employmentTypes contains INTERNSHIP
  //   - walk-ins     -> recruitmentMethod = WALK_IN (a drive, not a category)
  //   - government   -> sector = GOVERNMENT
  if (opportunity.category === 'EMPLOYMENT') tags.push('hub-jobs');
  if (Array.isArray(opportunity.employmentTypes) && opportunity.employmentTypes.includes('INTERNSHIP' as never)) {
    tags.push('hub-internships');
  }
  if (opportunity.recruitmentMethod === 'WALK_IN') tags.push('hub-walkins');
  if (opportunity.sector === 'GOVERNMENT') tags.push('hub-government');

  if (Array.isArray(opportunity.locations)) {
    opportunity.locations.forEach(loc => tags.push(`location-${slugify(loc)}`));
  }
  if (Array.isArray(opportunity.requiredSkills)) {
    opportunity.requiredSkills.forEach(skill => tags.push(`skill-${slugify(skill)}`));
  }
  if (Array.isArray(opportunity.allowedPassoutYears)) {
    opportunity.allowedPassoutYears.forEach(year => tags.push(`batch-${year}`));
  }
  const role = opportunity.normalizedRole || opportunity.title;
  if (role) tags.push(`role-${slugify(role)}`);
  return tags;
}

/**
 * Service to handle all business side-effects when an opportunity is published.
 * Consolidates Telegram, User Alerts, Social Posting, and Cache Invalidation.
 * 
 * MIRRORS ISSUE #9 in ISSUES.md: Decoupling publish effects from route handlers.
 */
export async function handleOpportunityPublished(
  opportunity: Opportunity, 
  options: { isNew?: boolean, oldSlug?: string } = {}
) {
  const { isNew = true, oldSlug } = options;

  logger.info('[publish] Handling publish side-effects', { 
    opportunityId: opportunity.id, 
    isNew, 
    slug: opportunity.slug 
  });

  const announceDelayMs = nextSocialSlotDelayMs(opportunity.id);

  // 1. Telegram Notifications (to admin/internal monitoring channels)
  TelegramService.notifyNewJob(
    opportunity.title, 
    opportunity.company, 
    opportunity.id, 
    isNew
  ).catch((err) => {
    logger.error('[publish] Telegram notify failed', { 
      opportunityId: opportunity.id, 
      error: err instanceof Error ? err.message : String(err) 
    });
  });

  if (isNew) {
    TelegramService.broadcastNewOpportunity(
      opportunity.id, 
      opportunity.title, 
      opportunity.company, 
      opportunity.category, 
      opportunity.locations, 
      opportunity.slug,
      undefined,
      announceDelayMs,
    ).catch((err) => {
      logger.error('[publish] Telegram broadcast failed', { 
        opportunityId: opportunity.id, 
        error: err instanceof Error ? err.message : String(err) 
      });
    });
  }

  // 3. User alerts (Instant Email/Push/App)
  sendNewJobAlerts(opportunity.id).catch((err) => {
    logger.error('[publish] User alerts dispatch failed', { 
      opportunityId: opportunity.id, 
      error: err instanceof Error ? err.message : String(err) 
    });
  });

  // 3b. Saved-search matching (Phase 7 gate): a matching opportunity produces
  // exactly one intended notification per (user, search, opportunity) via the
  // central dispatcher (dedupeKey + dispatch log). Fire-and-forget, same policy
  // as the generic alerts above.
  import('../alerts/savedSearchAlert.service')
    .then(({ notifySavedSearchMatches }) => notifySavedSearchMatches(opportunity.id))
    .catch((err) => {
      logger.error('[publish] Saved-search alerts dispatch failed', {
        opportunityId: opportunity.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

  // 5. Cache Invalidation
  const invalidationIds = [opportunity.id, opportunity.slug];
  if (oldSlug && oldSlug !== opportunity.slug) {
    invalidationIds.push(oldSlug);
  }

  const tags = getGranularTagsForOpportunity(opportunity);

  invalidatePublicOpportunityCache({
    idsOrSlugs: invalidationIds,
    purgeFeed: true,
    type: (opportunity.category ?? undefined) as string,
    tags,
  }).catch((err) => {
    logger.error('[publish] Cache invalidation failed', { 
      opportunityId: opportunity.id, 
      error: err instanceof Error ? err.message : String(err) 
    });
  });

  // 6. Debounced Feed Refresh
  //
  // The list feeds are the source of truth for every hub page, and only
  // StaticFeedService.refresh() produces them. Step 5 above invalidates cached
  // COPIES (Next tags, Redis); without this line there is nothing new to copy,
  // so a published job never appeared on /jobs no matter how often anyone
  // clicked "Refresh cache". Debounced + fire-and-forget: a bulk publish
  // collapses into one rebuild, and the publish response does not wait on it.
  void refreshFeedsAndAnnounce('publish');

  // 6b + 7. R2 JSON artifacts: the per-job shard (keeps /jobs/[slug] and
  // split-view panes resolvable at the CDN edge) and the metadata append.
  // Both are worker jobs now: the API only enqueues the id, and the worker
  // re-reads the committed row so a concurrent edit cannot leave a stale
  // artifact behind. Fire-and-forget, same policy as the feed rebuild.
  enqueueListingJson(opportunity.id, true).catch((err) => {
    logger.error("[publish] Failed to enqueue listing JSON artifacts", {
      opportunityId: opportunity.id,
      error: err instanceof Error ? err.message : String(err),
    });
  });

  // 8. Re-render the static OG cards in the worker and overwrite their R2 keys.
  // This makes the Vercel OG routes irrelevant — zero render cost per crawl.
  // Runs on publish AND on every edit of a live listing (listingWrite calls the
  // same helper): the key is stable, so the re-render is what replaces the old
  // card. Only employment listings are job-shaped; competitions are not.
  refreshOpportunityOgImages({
    id: opportunity.id,
    company: opportunity.company,
    category: opportunity.category,
  }).catch((err) => {
    logger.error('[publish] OG image generation failed', {
      opportunityId: opportunity.id,
      error: err instanceof Error ? err.message : String(err),
    });
  });

  // 9. Social announcement (X/LinkedIn/Facebook via Buffer). Existing
  // dedupeKey + env/admin switches inside enqueueSocialPosts decide
  // whether it posts or records DISABLED; the worker gates the actual
  // post on OG image + listing shard readiness.
  if (isNew) {
    void enqueueSocialPosts({
      id: opportunity.id,
      title: opportunity.title,
      company: opportunity.company,
      sector: opportunity.sector,
      category: opportunity.category,
      locations: opportunity.locations,
      applyLink: opportunity.applyLink ?? null,
      sourceLink: opportunity.sourceLink ?? null,
      salaryRange: opportunity.salaryRange ?? null,
      applicationDeadline: opportunity.applicationDeadline ?? null,
      slug: opportunity.slug,
    }, announceDelayMs).catch((err) => {
      logger.error('[publish] Social announce enqueue failed', {
        opportunityId: opportunity.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }
}
