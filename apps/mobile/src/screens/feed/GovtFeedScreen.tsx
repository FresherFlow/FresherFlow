import React, { useCallback, memo, useRef, useState, useMemo, useEffect } from 'react';
import { MotiView } from 'moti';
import { FlashList } from '@shopify/flash-list';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  TextInput,
  InteractionManager,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import PagerView from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Shield from 'lucide-react-native/dist/esm/icons/shield';
import Search from 'lucide-react-native/dist/esm/icons/search';
import X from 'lucide-react-native/dist/esm/icons/x';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Landmark from 'lucide-react-native/dist/esm/icons/landmark';
import { useSaved } from '@fresherflow/frontend-core';

import { useGovtFeed, GOVT_FEED_TABS } from '@/hooks/useGovtFeed';
import { useFeedStore } from '@/store/useFeedStore';

import { useFeedScreenLogic } from './hooks/useFeedScreenLogic';
import { useFeedListScroll } from './hooks/useFeedListScroll';
import { alpha } from './feedUtils';
import {
  buildGovtFeedListData,
  createGovtSearchIndex,
  filterGovtOpportunities,
  type GovtFeedItem,
} from './govtFeedScreenUtils';

import { Opportunity } from '@fresherflow/types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@/navigation/types';

import { Screen } from '@/system/layout/Layout';
import { PremiumRefreshControl, ScrollToTopButton } from '@/system/components/PremiumPrimitives';
import { GovtJobCard } from '@/system/components/GovtJobCard';
import { TopBar } from '@/system/components/chrome/TopBar';
import { PillSegmentedControl } from '@/system/components/PillSegmentedControl';
import { SectorSheet, SectorSheetRef } from '@/system/components/sheets/SectorSheet';
import { mScale, SPACING, RADIUS, SCREEN_WIDTH } from '@/system/constants/dimensions';
import { useTheme } from '@/contexts/ThemeContext';
import { useToast } from '@/contexts/ToastContext';
import { useUI } from '@/contexts/UIContext';
import { useSectorStore } from '@/store/useSectorStore';
import { haptic } from '@/utils/haptics';
import { formatRelativeAge } from '@/utils/formatters';
import { FEED_CACHE_STALE_AFTER_MS } from '@/utils/cache/offlineCache';

type Props = NativeStackScreenProps<RootStackParamList, 'FeedList'>;

interface FeedTabContentProps {
    tabId: string | null;
    navigation: NativeStackScreenProps<RootStackParamList, 'FeedList'>['navigation'];
    isSaved: (id: string) => boolean;
    toggleSave: (opportunity: Opportunity) => void;
    handleScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    searchQuery: string;
}

const GovtFeedTabContent = memo(({ tabId, navigation, isSaved, toggleSave, handleScroll, searchQuery }: FeedTabContentProps) => {
  const insets = useSafeAreaInsets();
  const { currentTheme } = useTheme();
  const { updateNavLabelVisibilityForScroll } = useUI();

  const { listRef, showScrollTop, localHandleScroll, scrollOffset, smoothScrollToTop } =
    useFeedListScroll<GovtFeedItem>(handleScroll);

  // Same scroll-stream wiring as the private feed's FeedTabContent: this
  // wraps the existing onScroll handler (which propagates to
  // useFeedScreenLogic.handleScroll for tab-bar hide/show) and also feeds
  // the FloatingNav label-collapse fraction in UIContext.
  const handleListScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
      updateNavLabelVisibilityForScroll(event.nativeEvent.contentOffset.y);
      localHandleScroll(event);
  }, [localHandleScroll, updateNavLabelVisibilityForScroll]);

  const govtOpportunities = useGovtFeed(tabId);
  const { isBootstrapping, isRefreshing, performSync, refreshBehavioralData, isSyncing, openedIds } = useFeedStore();

  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fuseIndex = useMemo(
    () => createGovtSearchIndex(govtOpportunities, debouncedSearchQuery),
    [govtOpportunities, debouncedSearchQuery]
  );

  const filteredOpportunities = useMemo(
    () => filterGovtOpportunities(govtOpportunities, searchQuery, debouncedSearchQuery, fuseIndex),
    [govtOpportunities, searchQuery, debouncedSearchQuery, fuseIndex]
  );

  const handleRefresh = useCallback(() => {
      if (scrollOffset.current > 10) return;
      void refreshBehavioralData();
      void performSync(true, true);
  }, [performSync, refreshBehavioralData]);



  const listData = useMemo(
    () => buildGovtFeedListData({
      isBootstrapping,
      filteredOpportunities,
      isRefreshing,
      isSyncing,
    }),
    [isBootstrapping, filteredOpportunities, isRefreshing, isSyncing]
  );
  const handleJobPress = useCallback((opportunity: Opportunity) => {
      void useFeedStore.getState().markAsOpened(opportunity.id);
      navigation.navigate('GovtJobDetail', { opportunity, opportunityId: opportunity.id });
  }, [navigation]);

  const handleJobSave = useCallback((opportunity: Opportunity) => {
      toggleSave(opportunity);
  }, [toggleSave]);

  const renderItem = useCallback(({ item }: { item: GovtFeedItem }) => {
    switch (item.type) {
      case 'opportunity':
        return (
            <GovtJobCard
                opportunity={item.data}
                index={item.index}
                onPress={handleJobPress}
                onSave={handleJobSave}
                isSaved={isSaved(item.data.id)}
                isViewed={openedIds.has(item.data.id)}
            />
        );
      case 'skeleton':
        return (
            <MotiView
                from={{ opacity: 0.4 }}
                animate={{ opacity: 0.8 }}
                transition={{
                    type: 'timing',
                    duration: 1000,
                    loop: true,
                }}
                style={[styles.skeletonCard, { backgroundColor: currentTheme.colors.surfaceDarkSubtle }]}
            >
                {/* Badge Row */}
                <View style={styles.skeletonBadgeRow}>
                    <View style={[styles.skeletonLine, { width: 60, height: 18, borderRadius: 4, backgroundColor: alpha(currentTheme.colors.text, 0.05) }]} />
                    <View style={[styles.skeletonLine, { width: 80, height: 18, borderRadius: 4, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                </View>

                {/* Company & Title Row */}
                <View style={styles.skeletonHeader}>
                    <View style={[styles.skeletonLogo, { backgroundColor: alpha(currentTheme.colors.text, 0.05) }]} />
                    <View style={{ flex: 1, gap: 6 }}>
                        <View style={[styles.skeletonLine, { width: '85%', height: 16, backgroundColor: alpha(currentTheme.colors.text, 0.05) }]} />
                        <View style={[styles.skeletonLine, { width: '45%', height: 12, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                    </View>
                    <View style={[styles.skeletonCircleSmall, { backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                </View>

                {/* Meta Row */}
                <View style={[styles.skeletonMetaRow, { borderColor: alpha(currentTheme.colors.text, 0.05) }]}>
                    <View style={[styles.skeletonLine, { width: 100, height: 12, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                    <View style={[styles.skeletonLine, { width: 60, height: 12, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                    <View style={[styles.skeletonLine, { width: 80, height: 12, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                </View>

                {/* Footer Mirror */}
                <View style={[styles.skeletonFooter, { borderColor: alpha(currentTheme.colors.text, 0.05) }]}>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                        <View style={[styles.skeletonLine, { width: 40, height: 14, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                        <View style={[styles.skeletonLine, { width: 40, height: 14, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                    </View>
                    <View style={[styles.skeletonLine, { width: 80, height: 14, backgroundColor: alpha(currentTheme.colors.text, 0.03) }]} />
                </View>
            </MotiView>
        );
      case 'empty': {
        const title = searchQuery ? "No results found" : "No government exams right now";
        const sub = searchQuery ? `We couldn't find anything matching "${searchQuery}".` : "Check back later for newly announced notifications.";

        return (
            <View style={styles.emptyContainer}>
                <Shield size={mScale(48)} color={currentTheme.colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: currentTheme.colors.text, textAlign: 'center' }]}>
                    {title}
                </Text>
                <Text style={[styles.emptySub, { color: currentTheme.colors.textMuted, textAlign: 'center' }]}>
                    {sub}
                </Text>
            </View>
        );
      }
      default:
        return null;
    }
  }, [currentTheme, navigation, isSaved, toggleSave, isBootstrapping, searchQuery, openedIds]);

  // Memoized so unrelated renders do not repaint every visible cell.
  const extraData = useMemo(
    () => ({ searchQuery, govtOpportunities, openedIds }),
    [searchQuery, govtOpportunities, openedIds]
  );

  return (
    <View style={{ width: SCREEN_WIDTH, flex: 1 }}>
        <FlashList<GovtFeedItem>
            ref={listRef}
            data={listData}
            renderItem={renderItem}
            extraData={extraData}
            keyExtractor={(item) => item.key}
            // @ts-expect-error - FlashList typing bug with estimatedItemSize
            estimatedItemSize={180}
            getItemType={(item) => item.type}
            drawDistance={800}
            showsVerticalScrollIndicator={false}

            contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + mScale(60) }]}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
                <PremiumRefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
            }
        />

        <ScrollToTopButton visible={showScrollTop} onPress={smoothScrollToTop} />
    </View>
  );
});

const GovtFeedScreen: React.FC<Props> = memo(({ navigation }: Props) => {
  const insets = useSafeAreaInsets();
  const { currentTheme } = useTheme();
  const { showSuccess } = useToast();
  const { isSaved, toggleSave } = useSaved();
  const sectorSheetRef = useRef<SectorSheetRef>(null);
  const sector = useSectorStore((s) => s.sector);
  const feedBuiltAt = useFeedStore((s) => s.feedBuiltAt);
  const feedCachedAt = useFeedStore((s) => s.feedCachedAt);

  // Government-specific focus work, historically on this screen (the
  // private feed refreshes behavioral data per tab content instead):
  // refresh behavioral data after interactions, cancel on blur.
  const handleGovtFocus = useCallback(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      void useFeedStore.getState().refreshBehavioralData();
    });
    return () => task.cancel();
  }, []);

  const {
    activeTab,
    pagerRef,
    searchQuery,
    setSearchQuery,
    isSearching,
    searchInputRef,
    toggleSearch,
    feeds: visibleTabs,
    handleScroll,
    handlePageSelected,
    handleTabPress,
  } = useFeedScreenLogic({
    tabs: GOVT_FEED_TABS,
    alwaysShowNullTab: true,
    trackAnalytics: false,
    clearUnseenOnFocus: false,
    onFocus: handleGovtFocus,
  });

  // Same freshness subtitle as the private Home header: the feed store's
  // built/cached timestamps are sector-aware (hydrated via
  // getFeedBuiltAtSync(sector) and set by performSync), and govt rows come
  // from the same cachedItems snapshot filtered to government jobs.
  const dataTimestamp = feedBuiltAt ?? feedCachedAt;
  const dataAge = formatRelativeAge(dataTimestamp);
  const isStale = dataTimestamp !== null && Date.now() - dataTimestamp > FEED_CACHE_STALE_AFTER_MS;
  const freshnessLabel = dataAge
    ? (isStale ? 'Showing jobs updated ' + dataAge : 'Jobs updated ' + dataAge)
    : null;

  const isPrivate = sector !== 'GOVERNMENT';
  const segmentedOptions = visibleTabs.map((feed, index) => ({
    id: (feed.id ?? 'all') + '-' + index,
    label: feed.label,
  }));

  const handleSectorPress = () => {
    haptic.light();
    sectorSheetRef.current?.present();
  };

  const handleToggleSave = useCallback((opportunity: Opportunity) => {
    const wasSaved = isSaved(opportunity.id);
    toggleSave(opportunity);
    showSuccess(wasSaved ? 'Opportunity removed from saved' : 'Opportunity saved successfully!');
  }, [isSaved, toggleSave, showSuccess]);

  return (
    <Screen safe={false}>
      <View style={{ backgroundColor: currentTheme.colors.background, paddingTop: insets.top }}>
        <TopBar
          title={isSearching ? undefined : 'Government Jobs'}
          subtitle={isSearching ? undefined : freshnessLabel ?? undefined}
          leftSlot={
            isSearching ? (
              <View style={[styles.searchContainer, { backgroundColor: alpha(currentTheme.colors.text, 0.05) }]}>
                <Search size={18} color={currentTheme.colors.textMuted} />
                <TextInput
                  ref={searchInputRef}
                  style={[styles.searchInput, { color: currentTheme.colors.text }]}
                  placeholder="Search exams, recruiting bodies..."
                  placeholderTextColor={currentTheme.colors.textMuted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  autoCorrect={false}
                  autoFocus={false}
                />
                {searchQuery.length > 0 && (
                  <Pressable
                    onPress={() => setSearchQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={8}
                  >
                    <X size={18} color={currentTheme.colors.textMuted} />
                  </Pressable>
                )}
              </View>
            ) : undefined
          }
          rightSlot={
            <View style={styles.headerActions}>
              <Pressable
                onPress={toggleSearch}
                accessibilityRole="button"
                accessibilityLabel={isSearching ? 'Cancel search' : 'Search jobs'}
                style={styles.actionBtn}
              >
                {isSearching ? (
                  <Text style={[styles.cancelText, { color: currentTheme.colors.primary }]}>Cancel</Text>
                ) : (
                  <Search size={24} color={currentTheme.colors.text} />
                )}
              </Pressable>
            </View>
          }
          style={styles.topBar}
        />

        <View style={styles.segmentedRow}>
          <View style={styles.segmentedFlex}>
            <PillSegmentedControl
              options={segmentedOptions}
              selectedIndex={activeTab}
              onPress={(_id, index) => handleTabPress(index)}
            />
          </View>
          <Pressable
            onPress={handleSectorPress}
            accessibilityRole="button"
            accessibilityLabel={'Sector: ' + (isPrivate ? 'Private jobs' : 'Government exams') + '. Change sector'}
            hitSlop={8}
            style={({ pressed }) => [
              styles.sectorChip,
              {
                backgroundColor: currentTheme.colors.surface,
                borderColor: currentTheme.colors.borderHairline,
              },
              pressed && styles.pressed,
            ]}
          >
            {isPrivate ? (
              <Briefcase size={16} color={currentTheme.colors.text} />
            ) : (
              <Landmark size={16} color={currentTheme.colors.text} />
            )}
            <Text style={[styles.sectorChipLabel, { color: currentTheme.colors.text }]}>
              {isPrivate ? 'Private' : 'Govt'}
            </Text>
          </Pressable>
        </View>

        <SectorSheet ref={sectorSheetRef} />
      </View>
      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={0}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
        overdrag={true}
      >
        {visibleTabs.map((feed) => (
            <View key={`govt-page-${feed.id || 'all'}`} style={{ flex: 1 }}>
                <GovtFeedTabContent
                    tabId={feed.id}
                    navigation={navigation}
                    isSaved={isSaved}
                    toggleSave={handleToggleSave}
                    handleScroll={handleScroll}
                    searchQuery={searchQuery}
                />
            </View>
        ))}
      </PagerView>
    </Screen>
  );
});

export default GovtFeedScreen;

const styles = StyleSheet.create({
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md,
    width: SCREEN_WIDTH - 120,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 10,
    padding: 0,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionBtn: {
    width: mScale(44),
    height: mScale(44),
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: mScale(14),
    fontWeight: '800',
  },
  topBar: {
    borderBottomWidth: 0,
  },
  segmentedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    marginTop: 4,
    paddingBottom: 4,
  },
  segmentedFlex: {
    flex: 1,
    minWidth: 0,
  },
  sectorChip: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  sectorChipLabel: {
    fontSize: mScale(12),
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  pressed: {
    opacity: 0.7,
  },
  scrollContent: {
    paddingTop: SPACING.sm,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  statsLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statsText: {
    fontSize: mScale(11),
    fontWeight: '600',
  },
  skeletonCard: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  skeletonLogo: {
    width: mScale(40),
    height: mScale(40),
    borderRadius: 8,
  },
  skeletonCircleSmall: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  skeletonBadgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  skeletonMetaRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  skeletonFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  skeletonLine: {
    height: 16,
    borderRadius: 4,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
    paddingTop: 100,
    gap: SPACING.md,
  },
  emptyTitle: {
    fontSize: mScale(18),
    fontWeight: '900',
    marginTop: SPACING.sm,
  },
  emptySub: {
    fontSize: mScale(13),
    fontWeight: '600',
  },

});
