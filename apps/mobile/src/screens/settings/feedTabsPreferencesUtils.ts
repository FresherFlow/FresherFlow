import type * as React from 'react';
import Clock from 'lucide-react-native/dist/esm/icons/clock';
import TrendingUp from 'lucide-react-native/dist/esm/icons/trending-up';
import Wifi from 'lucide-react-native/dist/esm/icons/wifi';
import Calendar from 'lucide-react-native/dist/esm/icons/calendar';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Building2 from 'lucide-react-native/dist/esm/icons/building-2';
import MapPin from 'lucide-react-native/dist/esm/icons/map-pin';
import CreditCard from 'lucide-react-native/dist/esm/icons/credit-card';

import type { FeedTabId } from '@/store/useAppPreferencesStore';

export const alpha = (color: string, opacity: number) => {
    if (color.startsWith('rgba')) return color;
    return `${color}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
};

export type TabItem = {
  id: FeedTabId;
  title: string;
  description: string;
  icon: React.ElementType;
};

export const PRIVATE_TABS: TabItem[] = [
  { id: 'latest', title: 'Latest', description: 'Most recent opportunities', icon: Clock },
  { id: 'closing_soon', title: 'Closing Soon', description: 'Deadlines approaching', icon: Calendar },
  { id: 'trending', title: 'Trending', description: 'Popular right now', icon: TrendingUp },
  { id: 'remote', title: 'Remote', description: 'Work from anywhere', icon: Wifi },
  { id: '2026', title: '2026 Batch', description: 'For 2026 graduates', icon: Calendar },
  { id: 'internships', title: 'Internships', description: 'Entry-level internships', icon: Briefcase },
  { id: 'walkins', title: 'Walk-ins', description: 'Walk-in recruitment drives', icon: Briefcase },
];

export const GOVT_TABS: TabItem[] = [
  { id: 'latest', title: 'Latest', description: 'Most recent opportunities', icon: Clock },
  { id: 'closing_soon', title: 'Closing Soon', description: 'Deadlines approaching', icon: Calendar },
  { id: 'central', title: 'Central Govt', description: 'Central Government jobs', icon: Building2 },
  { id: 'state', title: 'State Govt', description: 'State Government jobs', icon: MapPin },
  { id: 'banking', title: 'Banking', description: 'IBPS, SBI & bank exams', icon: CreditCard },
];

export const isProtected = (id: FeedTabId) => id === 'for_you';
