'use client';

import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import AccountTab from '@/features/settings/components/tabs/AccountTab';
import AppearanceTab from '@/features/settings/components/tabs/AppearanceTab';
import ProfileEditor from '@/features/profile/components/editor/ProfileEditor';
import { SETTINGS_TABS, type SettingsTabKey } from '@/features/settings/settingsTabs';
import FeedbackTab from '@/features/settings/components/tabs/FeedbackTab';
import ReferralTab from '@/features/settings/components/tabs/ReferralTab';
import AccountOverview from '@/features/settings/AccountOverview';
import ConnectedAppsTab from '@/features/settings/components/tabs/ConnectedAppsTab';

const TAB_COMPONENTS: Record<SettingsTabKey, React.ComponentType> = {
    profile: ProfileEditor,
    settings: AccountTab,
    appearance: AppearanceTab,
    connected: ConnectedAppsTab,
    referral: ReferralTab,
    feedback: FeedbackTab,
};

/**
 * /account without ?tab= is its own page (account hub linking every
 * section). A ?tab= value renders that section directly; unknown values
 * fall back to the hub, never to a wrong section.
 */
export default function SettingsTabsClient() {
    const searchParams = useSearchParams();
    const key = searchParams.get('tab');
    const TabContent =
        key != null && key in TAB_COMPONENTS
            ? TAB_COMPONENTS[key as SettingsTabKey]
            : null;

    if (!TabContent) return <AccountOverview />;
    return <TabContent />;
}
