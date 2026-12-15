import { env, logger } from '@fresherflow/utils';
import { prisma } from '@fresherflow/database';
import { SocialPlatform, SocialPostStatus } from '@prisma/client';
import { Sector, OpportunityCategory } from '@fresherflow/types';

import { buildCaption } from './caption.service';
import { enqueueSocialPost } from '@fresherflow/queue';
import { buildSocialOpportunityUrl } from '../../../../utils/share';
import { getCanonicalShareOrigin } from '../../../../utils/runtimeConfig';
import { getAdminDeliveryControls } from '../../platform/adminDeliveryControl.service';

/** Minimal interface for social posting logic to avoid tight coupling */

/**
 * Human-readable labels for social captions. The caption shows a friendly
 * noun, never the raw enum member, so keep this map in sync with
 * OpportunityCategory.
 */
const OPPORTUNITY_CATEGORY_LABELS: Record<OpportunityCategory, string> = {
  EMPLOYMENT: 'Job',
  COMPETITION: 'Competition',
  SCHOLARSHIP: 'Scholarship',
  EDUCATION: 'Education',
  EVENT: 'Event',
};

export interface SocialOpportunity {
  id: string;
  title: string;
  company: string;
  sector: Sector;
  category: OpportunityCategory;
  locations: string[];
  applyLink?: string | null;
  sourceLink?: string | null;
  salaryRange?: string | null;
  applicationDeadline?: string | Date | null;
  slug: string;
}

const PLATFORM_ENV: Record<SocialPlatform, string> = {
  X: 'SOCIAL_X_ENABLED',
  LINKEDIN: 'SOCIAL_LINKEDIN_ENABLED',
  FACEBOOK: 'SOCIAL_FACEBOOK_ENABLED',
};

function getPlatformDisabledState(platform: SocialPlatform, socialAutoPostingEnabled: boolean): 'disabled_by_admin' | 'disabled_by_env' | null {
  if (!socialAutoPostingEnabled) return 'disabled_by_admin';
  if (env.SOCIAL_AUTO_POST_ENABLED !== 'true') return 'disabled_by_env';
  if (process.env[PLATFORM_ENV[platform]] !== 'true') return 'disabled_by_env';
  return null;
}

/**
 * Handle individual platform posting by creating a record and enqueuing a background job.
 * This follows the "Telegram Thing" pattern for reliability and retries.
 */
async function postOnePlatform(
  opportunity: SocialOpportunity,
  platform: SocialPlatform,
  socialAutoPostingEnabled: boolean,
  delayMs = 0,
): Promise<void> {
  const dedupeKey = `${platform}:${opportunity.id}`;

  const baseUrl = getCanonicalShareOrigin();
  
  // Use the standardized share utility (Issue #7 cleanup)
  const socialLink = buildSocialOpportunityUrl({
    frontendOrigin: baseUrl,
    slug: opportunity.slug,
    platform: platform === 'LINKEDIN' ? 'linkedin' : platform === 'X' ? 'x' : 'facebook',
    sector: opportunity.sector,
  });

  const text = buildCaption(
    {
      title: opportunity.title,
      company: opportunity.company,
      // Caption wants a human label, not an enum member.
      type: OPPORTUNITY_CATEGORY_LABELS[opportunity.category] ?? 'Opportunity',
      locations: opportunity.locations,
      applyLink: socialLink,
      salaryRange: opportunity.salaryRange,
      deadlineLabel: opportunity.applicationDeadline
        ? `Apply by ${new Date(opportunity.applicationDeadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : null,
    },
    platform,
  );

  const existing = await prisma.socialPost.findUnique({ where: { dedupeKey } });

  const disabledState = getPlatformDisabledState(platform, socialAutoPostingEnabled);

  if (disabledState) {
    if (!existing) {
      await prisma.socialPost.create({
        data: {
          platform,
          opportunityId: opportunity.id,
          dedupeKey,
          status: SocialPostStatus.DISABLED,
          payload: { text, configState: disabledState },
        }
      });
    } else {
      await prisma.socialPost.update({
        where: { id: existing.id as string },
        data: {
          payload: { ...(typeof existing.payload === 'object' && existing.payload ? existing.payload : {}), text, configState: disabledState },
          status: SocialPostStatus.DISABLED,
        }
      });
    }
    return;
  }

  // Atomically create or update to PENDING status
  const record = await prisma.socialPost.upsert({
    where: { dedupeKey },
    update: { 
      payload: { ...(typeof existing?.payload === 'object' && existing.payload ? existing.payload : {}), text, configState: 'enabled' },
      status: SocialPostStatus.PENDING,
      retryCount: { increment: 1 }
    },
    create: { 
      platform, 
      opportunityId: opportunity.id, 
      dedupeKey, 
      payload: { text, configState: 'enabled' },
      status: SocialPostStatus.PENDING,
      retryCount: 1
    },
  });

  if (record.status === SocialPostStatus.PUBLISHED) {
     return;
  }

  // Enqueue for background processing (The "Hurdle-proof" Worker Thing)
  await enqueueSocialPost({ socialPostId: record.id as string }, delayMs);
}

export async function enqueueSocialPosts(opportunity: SocialOpportunity, delayMs = 0): Promise<void> {
  const deliveryControls = await getAdminDeliveryControls();
  const platforms: SocialPlatform[] = ['X', 'LINKEDIN', 'FACEBOOK'];
  const results = await Promise.allSettled(platforms.map((p) => postOnePlatform(opportunity, p, deliveryControls.socialAutoPostingEnabled, delayMs)));
  // Fix: log settled rejections instead of swallowing them silently — a
  // platform enqueue failure must be visible, while still never throwing
  // into the publish flow.
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.error('[social] Failed to enqueue social post', {
        platform: platforms[index],
        opportunityId: opportunity.id,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  });
}

export async function retrySocialPost(socialPostId: string): Promise<void> {
  const post = await prisma.socialPost.findUniqueOrThrow({
    where: { id: socialPostId },
    include: { opportunity: true },
  });

  // Re-enqueue the existing record
  await prisma.socialPost.update({
    where: { id: socialPostId },
    data: { status: SocialPostStatus.PENDING }
  });

  await enqueueSocialPost({ socialPostId: post.id as string });
}

export async function listSocialPosts(params: {
  platform?: SocialPlatform;
  status?: SocialPostStatus;
  page?: number;
}) {
  const { platform, status, page = 1 } = params;
  // Fix: clamp page like other list reads — page <= 0 produced a negative
  // Prisma skip.
  const safePage = Math.max(page, 1);
  const pageSize = 20;
  const where = {
    ...(platform ? { platform } : {}),
    ...(status ? { status } : {}),
  };

  const [posts, total, grouped] = await Promise.all([
    prisma.socialPost.findMany({
      where,
      include: { opportunity: { select: { id: true, title: true, company: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
    }),
    prisma.socialPost.count({ where }),
    prisma.socialPost.groupBy({
      where,
      by: ['status'],
      _count: { _all: true },
    }),
  ]);

  const summary = {
    pending: 0,
    published: 0,
    failed: 0,
    disabled: 0,
    dryRun: 0,
  };

  for (const row of grouped) {
    if (row.status === SocialPostStatus.PENDING) summary.pending = row._count._all;
    if (row.status === SocialPostStatus.PUBLISHED) summary.published = row._count._all;
    if (row.status === SocialPostStatus.FAILED) summary.failed = row._count._all;
    if (row.status === SocialPostStatus.DISABLED) summary.disabled = row._count._all;
    if (row.status === SocialPostStatus.DRY_RUN) summary.dryRun = row._count._all;
  }

  return {
    posts,
    total,
    summary,
  };
}
