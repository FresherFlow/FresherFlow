import { alpha } from '@/theme';
import type { Opportunity, SharedResource } from '@fresherflow/types';
import type { AppTheme } from '@/contexts/ThemeContext';
import { getDomainInfo } from './detailUtils';

export { getDomainInfo };

export const getMatchedResources = (
    opportunity: Pick<Opportunity, 'company' | 'requiredSkills'> | null | undefined,
    resources: SharedResource[],
) => {
  if (!opportunity) return [];

  const companyName = (opportunity.company || '').toLowerCase().trim();
  const jobSkills = (opportunity.requiredSkills || []).map((s: string) => s.toLowerCase().trim());

  const matched: typeof resources = [];
  const matchedIds = new Set<string>();

  // 1. Prioritize company-matched collection (limit 1)
  if (companyName) {
    const companyRes = resources.find(res => 
      res.company && res.company.toLowerCase().trim() === companyName
    );
    if (companyRes) {
      matched.push(companyRes);
      matchedIds.add(companyRes.id);
    }
  }

  // 2. Map other collections, limit to at most 1 collection per skill
  for (const skill of jobSkills) {
    if (matched.length >= 3) break; // Capped at 3 collections total

    const skillRes = resources.find(res => 
      !matchedIds.has(res.id) &&
      res.skills.some((s: string) => s.toLowerCase().trim() === skill)
    );

    if (skillRes) {
      matched.push(skillRes);
      matchedIds.add(skillRes.id);
    }
  }

  return matched;
};

// Derive colour from URL — URL is the single source of truth
export const getColorByUrl = (url: string, opacity: number = 1, currentTheme: AppTheme) => {
  const { host, pathname } = getDomainInfo(url);
  const hostParts = host.split('.');
  // Exempt: per-resource-type data colours (video/pdf/roadmap/file/other); no token matches in both modes.
  let hex = currentTheme.colors.primary;
  if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'youtu.be') {
    hex = '#EF4444';
  } else if (pathname.endsWith('.pdf')) {
    hex = '#EA580C';
  } else if (host === 'roadmap.sh' || host.endsWith('.roadmap.sh')) {
    hex = '#3B82F6';
  } else if (
    host === 'drive.google.com' || host.endsWith('.drive.google.com') ||
    host === 'dropbox.com' || host.endsWith('.dropbox.com') ||
    hostParts.includes('onedrive') ||
    host === 'box.com' || host.endsWith('.box.com') ||
    hostParts.includes('sharepoint')
  ) {
    hex = '#10B981';
  } else {
    hex = '#8B5CF6';
  }
  return alpha(hex, opacity);
};
