/** The account sections, in one list. Used by the account tabs and the header account menu. */
export const SETTINGS_TABS = [
    { key: 'profile', label: 'Profile', href: '/profile' },
    { key: 'settings', label: 'Settings', href: '/account?tab=settings' },
    { key: 'appearance', label: 'Appearance', href: '/account?tab=appearance' },
    { key: 'connected', label: 'Connected apps', href: '/account?tab=connected' },
    { key: 'referral', label: 'Referrals', href: '/account?tab=referral' },
    { key: 'feedback', label: 'Feedback', href: '/account?tab=feedback' },
] as const;

export type SettingsTabKey = (typeof SETTINGS_TABS)[number]['key'];
