import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { AppTheme } from '@/contexts/ThemeContext';

export const getExpiryInfo = (
    opportunity: { expiresAt?: Date | string | null } | null | undefined,
    currentTheme: AppTheme,
) => {
  if (!opportunity?.expiresAt) return null;
  const expiryDate = new Date(opportunity.expiresAt);
  if (isNaN(expiryDate.getTime())) return null;

  const diffDays = differenceInCalendarDays(expiryDate, new Date());

  if (diffDays < 0) {
      return { label: 'expired', color: currentTheme.colors.error, type: 'EXPIRED' };
  }
  if (diffDays === 0) {
      return { label: 'expires today', color: currentTheme.colors.warning, type: 'URGENT' };
  }
  if (diffDays === 1) {
      return { label: 'expires tomorrow', color: currentTheme.colors.warning, type: 'URGENT' };
  }
  if (diffDays > 30) {
      return null; // Don't show banner for far-future expiries (e.g. 350 days)
  }

  return {
      label: `expires in ${diffDays} days`,
      color: diffDays <= 3 ? currentTheme.colors.warning : currentTheme.colors.textMuted,
      type: diffDays <= 3 ? 'URGENT' : 'NORMAL'
  };
};

export const getDomainInfo = (urlStr: string) => {
    try {
        const normalized = urlStr.indexOf('://') !== -1 ? urlStr : `https://${urlStr}`;
        const parsed = new URL(normalized);
        return {
            host: parsed.hostname.toLowerCase(),
            pathname: parsed.pathname.toLowerCase(),
            search: parsed.search.toLowerCase()
        };
    } catch {
        return { host: '', pathname: '', search: '' };
    }
};

export const getDomainFromUrl = (url: string): string => {
    try {
        return url.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
    } catch {
        return 'link';
    }
};
