'use client';

import dynamic from 'next/dynamic';
import { useInstallPrompt } from '@/lib/providers/InstallPromptContext';

// The banner only shows for returning authed visitors (showBanner gates on
// visit count); anonymous first visits never see it, so its chunk should
// not download on those pages. This gate must sit inside
// InstallPromptProvider.
const InstallAppBanner = dynamic(() => import('./InstallAppBanner'), { ssr: false });

export function DeferredInstallBanner() {
    const { showBanner } = useInstallPrompt();
    return showBanner ? <InstallAppBanner /> : null;
}