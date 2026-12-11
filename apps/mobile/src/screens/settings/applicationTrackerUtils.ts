import type { AppTheme } from '@/contexts/ThemeContext';
import { alpha } from '@/theme';

const STATUS_LABEL: Record<string, string> = {
    PLANNED: 'Planned',
    APPLIED: 'Applied',
    OA: 'Assessed',
    INTERVIEWED: 'Interview',
    SELECTED: 'Offer',
    REJECTED: 'Rejected',
};

export const getStatusLabel = (status: string, isGovt: boolean): string => {
    if (isGovt) {
        const GOVT_STATUS_LABEL: Record<string, string> = {
            PLANNED: 'Notified',
            APPLIED: 'Applied',
            OA: 'Written Exam',
            INTERVIEWED: 'Interview/DV',
            SELECTED: 'Merit List',
            REJECTED: 'Not Qualified',
        };
        return GOVT_STATUS_LABEL[status] || status;
    }
    return STATUS_LABEL[status] || status;
};

export const STATUS_COLORS = (theme: AppTheme) => ({
    PLANNED: {
        bg: alpha(theme.colors.textMuted, 0.08),
        text: theme.colors.textMuted,
        border: alpha(theme.colors.textMuted, 0.15),
    },
    APPLIED: {
        bg: alpha(theme.colors.indigo, 0.1),
        text: theme.colors.indigo,
        border: alpha(theme.colors.indigo, 0.2),
    },
    OA: {
        bg: alpha(theme.colors.accent, 0.1),
        text: theme.colors.accent,
        border: alpha(theme.colors.accent, 0.2),
    },
    INTERVIEWED: {
        bg: alpha(theme.colors.warning, 0.12),
        text: theme.colors.warning,
        border: alpha(theme.colors.warning, 0.25),
    },
    SELECTED: {
        bg: alpha(theme.colors.success, 0.12),
        text: theme.colors.success,
        border: alpha(theme.colors.success, 0.25),
    },
    REJECTED: {
        bg: alpha(theme.colors.error, 0.08),
        text: theme.colors.error,
        border: alpha(theme.colors.error, 0.18),
    },
});

export const getRelativeTime = (dateInput: string | Date | undefined) => {
    if (!dateInput) return '';
    try {
        const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
        const now = new Date();
        const diffMs = now.getTime() - date.getTime();
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 7) return `${diffDays}d ago`;
        return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch {
        return '';
    }
};
