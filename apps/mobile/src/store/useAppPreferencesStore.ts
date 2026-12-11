import { create } from 'zustand';
import { getString, setString } from '@/utils/storage';

export type TabId = 'Feed' | 'Explore' | 'Share' | 'Saved' | 'Profile';
export type FeedTabId = string;

export interface CustomFeedTab {
  id: string; // e.g. 'walkins', '2024', '2025'
  label: string; // e.g. 'Walk-ins', '2024 Batch', '2025 Batch'
  skills?: string[]; // e.g. ['React', 'TypeScript']
}

/** Bump this whenever TabId or FeedTabId values are renamed/added/removed.
 *  A version mismatch on hydration will reset prefs to defaults, preventing
 *  hidden-tab bugs caused by stale string IDs from old app versions. */
const PREFS_VERSION = '6';

interface AppPreferencesState {
  hiddenTabs: TabId[];
  hiddenFeedTabs: FeedTabId[];
  feedTabsOrder: FeedTabId[];
  customFeedTabs: CustomFeedTab[];
  bottomNavStyle: 'classic' | 'floating';
  /** Retired feed-card style: classic JobCard is the only style. Kept as a
   *  legacy field so persisted values hydrate inertly (see hydrate). */
  feedCardStyle: 'classic';
  hasHydrated: boolean;
  toggleTabVisibility: (tabId: TabId) => void;
  toggleFeedTabVisibility: (tabId: FeedTabId) => void;
  setFeedTabsOrder: (order: FeedTabId[]) => void;
  addCustomFeedTab: (tab: CustomFeedTab) => void;
  removeCustomFeedTab: (id: string) => void;
  setBottomNavStyle: (style: 'classic' | 'floating') => void;
  setFeedCardStyle: (style: 'classic') => void;
  hydrate: () => void;
}

export const useAppPreferencesStore = create<AppPreferencesState>((set, get) => ({
  hiddenTabs: [],
  hiddenFeedTabs: ['walkins'],
  feedTabsOrder: [],
  customFeedTabs: [],
  bottomNavStyle: 'floating',
  feedCardStyle: 'classic',
  hasHydrated: false,

  toggleTabVisibility: (tabId) => {
    // We don't allow hiding Profile because it contains settings
    if (tabId === 'Profile') return;

    const { hiddenTabs } = get();
    const newTabs = hiddenTabs.includes(tabId)
      ? hiddenTabs.filter(id => id !== tabId)
      : [...hiddenTabs, tabId];

    setString('hidden_tabs_pref', JSON.stringify(newTabs));
    set({ hiddenTabs: newTabs });
  },

  toggleFeedTabVisibility: (tabId) => {
    // We don't allow hiding 'for_you'
    if (tabId === 'for_you') return;

    const { hiddenFeedTabs } = get();
    const newTabs = hiddenFeedTabs.includes(tabId)
      ? hiddenFeedTabs.filter(id => id !== tabId)
      : [...hiddenFeedTabs, tabId];

    setString('hidden_feed_tabs_pref', JSON.stringify(newTabs));
    set({ hiddenFeedTabs: newTabs });
  },

  setFeedTabsOrder: (order) => {
    setString('feed_tabs_order_pref', JSON.stringify(order));
    set({ feedTabsOrder: order });
  },

  addCustomFeedTab: (tab) => {
    const { customFeedTabs } = get();
    if (customFeedTabs.some(t => t.id === tab.id)) return;
    const newTabs = [...customFeedTabs, tab];
    setString('custom_feed_tabs_pref', JSON.stringify(newTabs));
    set({ customFeedTabs: newTabs });
  },

  removeCustomFeedTab: (id) => {
    const { customFeedTabs, hiddenFeedTabs } = get();
    const newTabs = customFeedTabs.filter(t => t.id !== id);
    const newHidden = hiddenFeedTabs.filter(t => t !== id);
    setString('custom_feed_tabs_pref', JSON.stringify(newTabs));
    setString('hidden_feed_tabs_pref', JSON.stringify(newHidden));
    set({ customFeedTabs: newTabs, hiddenFeedTabs: newHidden });
  },

  setBottomNavStyle: (style) => {
    setString('bottom_nav_style_pref', style);
    set({ bottomNavStyle: style });
  },

  setFeedCardStyle: (style) => {
    // Only 'classic' exists anymore; the value is kept for persistence
    // compatibility and always stored/read back as 'classic'.
    const normalized = 'classic' as const;
    void style;
    setString('feed_card_style_pref', normalized);
    set({ feedCardStyle: normalized });
  },

  hydrate: () => {
    try {
      // Schema version guard: if stored version doesn't match, reset to defaults.
      // Prevents stale TabId/FeedTabId strings from corrupting preferences after app updates.
      const storedVersion = getString('pref_version');
      if (storedVersion !== PREFS_VERSION) {
        setString('pref_version', PREFS_VERSION);
        setString('hidden_tabs_pref', JSON.stringify([]));
        setString('hidden_feed_tabs_pref', JSON.stringify(['walkins']));
        setString('feed_tabs_order_pref', JSON.stringify([]));
        setString('custom_feed_tabs_pref', JSON.stringify([]));
        setString('bottom_nav_style_pref', 'floating');
        setString('feed_card_style_pref', 'classic');
        set({ hiddenTabs: [], hiddenFeedTabs: ['walkins'], feedTabsOrder: [], customFeedTabs: [], bottomNavStyle: 'floating', feedCardStyle: 'classic', hasHydrated: true });
        return;
      }

      const storedTabs = getString('hidden_tabs_pref');
      const parsedTabs = storedTabs ? JSON.parse(storedTabs) : [];

      const storedFeedTabs = getString('hidden_feed_tabs_pref');
      const parsedFeedTabs = storedFeedTabs ? JSON.parse(storedFeedTabs) : ['walkins'];

      const storedOrder = getString('feed_tabs_order_pref');
      const parsedOrder = storedOrder ? JSON.parse(storedOrder) : [];

      const storedCustomTabs = getString('custom_feed_tabs_pref');
      const parsedCustomTabs = storedCustomTabs ? JSON.parse(storedCustomTabs) : [];

      const storedBottomNavStyle = getString('bottom_nav_style_pref');
      const parsedBottomNavStyle = (storedBottomNavStyle === 'classic' || storedBottomNavStyle === 'floating') ? storedBottomNavStyle : 'floating';

      const storedFeedCardStyle = getString('feed_card_style_pref');
      // Legacy stored values (including the retired alternate style) are
      // inert: classic is the only feed card style, so coerce without
      // crashing and rewrite the stored value once.
      const parsedFeedCardStyle = 'classic' as const;
      if (storedFeedCardStyle && storedFeedCardStyle !== 'classic') {
        setString('feed_card_style_pref', 'classic');
      }

      set({
        hiddenTabs: Array.isArray(parsedTabs) ? parsedTabs : [],
        hiddenFeedTabs: Array.isArray(parsedFeedTabs) ? parsedFeedTabs : [],
        feedTabsOrder: Array.isArray(parsedOrder) ? parsedOrder : [],
        customFeedTabs: Array.isArray(parsedCustomTabs) ? parsedCustomTabs : [],
        bottomNavStyle: parsedBottomNavStyle,
        feedCardStyle: parsedFeedCardStyle,
        hasHydrated: true,
      });
    } catch {
      set({ hiddenTabs: [], hiddenFeedTabs: ['walkins'], feedTabsOrder: [], customFeedTabs: [], bottomNavStyle: 'floating', feedCardStyle: 'classic', hasHydrated: true });
    }
  },
}));
