import { alpha } from '@/theme';
import type { GovernmentJobDetails } from '@fresherflow/types';
import type { AppTheme } from '@/contexts/ThemeContext';

// governmentJobDetails.vacancyBreakdown is loosely typed in @fresherflow/types;
// narrow it at this boundary. Cells render via String(cell) downstream, so
// they stay unknown rather than assuming string | number.
export interface VacancyTableData {
  columns: string[];
  rows: unknown[][];
  notes?: string;
}

type LegacyVacancyRow = Record<string, unknown>;

export const buildVacancyTableData = (
    govt: { vacancyBreakdown?: unknown } | null | undefined,
): VacancyTableData | null => {
  if (!govt) return null;
  const raw: unknown = govt.vacancyBreakdown;
  if (!raw) return null;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    Array.isArray((parsed as { columns?: unknown }).columns) &&
    Array.isArray((parsed as { rows?: unknown }).rows)
  ) {
    return parsed as VacancyTableData;
  } else if (Array.isArray(parsed) && parsed.length > 0) {
    const firstRow: unknown = parsed[0];
    const keys = firstRow == null ? [] : Object.keys(firstRow as Record<string, unknown>);
    const columns = keys.map((k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim());
    const rows = parsed.map((item: unknown) => keys.map((k) => (item as LegacyVacancyRow | null | undefined)?.[k] ?? '-'));
    return { columns, rows, notes: undefined };
  }
  return null;
};

export const getPhaseAction = (
    govt: GovernmentJobDetails | null | undefined,
    opportunity: { applyLink?: string | null } | null | undefined,
    expiryInfo: { type: string } | null | undefined,
    currentTheme: AppTheme,
) => {
  // Fix: an expired posting is Closed even when govt details are absent;
  // without this check the !govt fallback below returned enabled Apply Now.
  if (!govt && expiryInfo?.type === 'EXPIRED') {
      return { label: 'Closed', url: null, enabled: false, color: currentTheme.colors.textMuted };
  }
  if (!govt) {
      return { label: 'Apply Now', url: opportunity?.applyLink || null, enabled: true, color: currentTheme.colors.primary };
  }
  const status = govt.applicationStatus;
  if (status === 'ADMIT_CARD_RELEASED' && govt.admitCardUrl) {
      return { label: 'Admit Card Out', url: govt.admitCardUrl, enabled: true, color: currentTheme.colors.primary };
  }
  if (status === 'ANSWER_KEY_RELEASED' && govt.answerKeyUrl) {
      return { label: 'Answer Key Out', url: govt.answerKeyUrl, enabled: true, color: currentTheme.colors.primary };
  }
  if (status === 'RESULT_DECLARED' && govt.resultUrl) {
      return { label: 'Result Declared', url: govt.resultUrl, enabled: true, color: currentTheme.colors.warning };
  }
  if (status === 'COUNSELLING' || status === 'DOCUMENT_VERIFICATION') {
      return { label: 'Visit Portal', url: govt.officialWebsiteUrl || opportunity?.applyLink || null, enabled: true, color: currentTheme.colors.success };
  }
  if (status === 'UPCOMING') {
      return { label: 'Not Started', url: null, enabled: false, color: alpha(currentTheme.colors.primary, 0.1) };
  }
  if (status === 'CLOSED' || status === 'CANCELLED' || status === 'COMPLETED' || expiryInfo?.type === 'EXPIRED') {
      return { label: 'Closed', url: null, enabled: false, color: currentTheme.colors.textMuted };
  }
  return { label: 'Apply Now', url: opportunity?.applyLink || null, enabled: true, color: currentTheme.colors.primary };
};
