import { SocialPlatform } from '@prisma/client';
import { buildSocialCaption } from '@fresherflow/utils';

interface CaptionInput {
  title: string;
  company: string;
  type: string;
  locations: string[];
  applyLink: string;
  salaryRange?: string | null;
  deadlineLabel?: string | null;
}

// Single-job post captions share one voice across every bot
// (@fresherflow/utils/social). Stored SocialPost text follows it too —
// salary/type lines from the old format are intentionally retired.
const PLATFORM_MAP: Record<SocialPlatform, 'x' | 'linkedin' | 'facebook'> = {
  X: 'x',
  LINKEDIN: 'linkedin',
  FACEBOOK: 'facebook',
};

export function nextSocialSlotDelayMs(seedId: string, now: Date = new Date()): number {
  const IST_OFFSET_MS = (5 * 60 + 30) * 60000;
  const hashHex = (seedId.replace(/[^0-9a-f]/gi, '').slice(0, 6) || '0');
  const spreadMin = parseInt(hashHex, 16) % 45;
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  for (let addDays = 0; addDays < 2; addDays++) {
    for (const hour of [9, 13, 19]) {
      const candIst = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + addDays, hour, spreadMin, 0);
      const candUtc = candIst - IST_OFFSET_MS;
      if (candUtc > now.getTime() + 60000) return candUtc - now.getTime();
    }
  }
  return 3600000;
}

export function buildCaption(input: CaptionInput, platform: SocialPlatform): string {
  return buildSocialCaption(
    {
      title: input.title,
      company: input.company,
      locations: input.locations,
      applyLink: input.applyLink,
      salaryRange: input.salaryRange,
      deadlineLabel: input.deadlineLabel,
    },
    PLATFORM_MAP[platform],
  );
}
