import { alpha } from '@/theme';
import type { AppTheme } from '@/contexts/ThemeContext';
import { getDomainInfo } from '../discovery/detailUtils';

export { getDomainFromUrl, getDomainInfo } from '../discovery/detailUtils';

// Derive colour from URL or resource type (resources-family policy: any
// *.youtube.com host counts as YouTube, and an explicit item type overrides
// the URL). Kept distinct from the discovery getColorByUrl variants, which
// take the URL alone as the single source of truth.
export const getColorByUrl = (url: string, type: string | undefined, opacity: number = 1, currentTheme: AppTheme) => {
  const { host, pathname } = getDomainInfo(url);
  // Exempt: per-resource-type data colours (video/pdf/roadmap/file/other); no token matches in both modes.
  let hex = currentTheme.colors.primary;
  if (type === 'YOUTUBE' || host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') hex = '#EF4444';
  else if (type === 'PDF' || pathname.endsWith('.pdf')) hex = '#EA580C';
  else if (type === 'ROADMAP' || host === 'roadmap.sh' || host.endsWith('.roadmap.sh')) hex = '#3B82F6';
  else if (
    type === 'FOLDER' ||
    type === 'FILE' ||
    host === 'drive.google.com' || host.endsWith('.drive.google.com') ||
    host === 'dropbox.com' || host.endsWith('.dropbox.com') ||
    host.split('.').includes('onedrive') ||
    host === 'box.com' || host.endsWith('.box.com') ||
    host.split('.').includes('sharepoint')
  ) hex = '#10B981';
  else hex = '#8B5CF6';
  return alpha(hex, opacity);
};