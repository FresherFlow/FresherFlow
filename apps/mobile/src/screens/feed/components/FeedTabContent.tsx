import React, { memo, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView, StyleSheet, InteractionManager, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, type NavigationProp } from '@react-navigation/native';
import { RootStackParamList } from '@/navigation/types';
import * as Haptics from 'expo-haptics';
import TrendingUp from 'lucide-react-native/dist/esm/icons/trending-up';
import Compass from 'lucide-react-native/dist/esm/icons/compass';
import { Opportunity } from '@fresherflow/types';

import { haptic } from '@/utils/haptics';
import { useFeed } from '@/hooks/useFeed';
import { useFeedStore } from '@/store/useFeedStore';
import { useFeedListScroll } from '../hooks/useFeedListScroll';
import { clearUnseenCount } from '@/utils/cache/localNotifications';
import { AppTheme } from '@/contexts/ThemeContext';

import { PremiumRefreshControl, ScrollToTopButton } from '@/system/components/PremiumPrimitives';
import { JobCard as RedesignedJobCard } from '@/system/components/JobCard';
import { UsernameNudgeCard } from '@/system/components/UsernameNudgeCard';
import { SkeletonRow } from '@/system/components/chrome/StateViews';
import { CompanyLogo } from '@fresherflow/ui/src/CompanyLogo';
import { useUI } from '@/contexts/UIContext';
import { mScale, SPACING, RADIUS, SCREEN_WIDTH } from '@/system/constants/dimensions';

type FeedItem =
  | { type: 'stats'; count: number; key: string }
  | { type: 'opportunity'; data: Opportunity; index: number; key: string }
  | { type: 'skeleton'; key: string }
  | { type: 'empty'; key: string };

// Share tab removed; ShareMain lives in the Profile stack under Main.
type MainProfileShareNavigate = (
    route: 'Main',
    params: { screen: 'Profile'; params: { screen: 'ShareMain' } },
) => void;

interface FeedTabContentProps {
    feedType: string | null;
    navigation: NavigationProp<RootStackParamList>;
    currentTheme: AppTheme;
    isSaved: (id: string) => boolean;
    toggleSave: (opportunity: Opportunity) => void;
    handleScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    searchQuery: string;
}

export const FeedTabContent = memo(({ 
    feedType: tabFeedType, navigation, currentTheme, isSaved, 
    toggleSave, handleScroll, searchQuery 
}: FeedTabContentProps) => {
  const insets = useSafeAreaInsets();
  const { updateNavLabelVisibilityForScroll } = useUI();
  const openedIds = useFeedStore(s => s.openedIds);

  const { listRef, showScrollTop, localHandleScroll, scrollOffset, smoothScrollToTop } =
    useFeedListScroll<FeedItem>(handleScroll);

  // The same scroll stream that propagates to useFeedScreenLogic.handleScroll
  // (tab-bar hide/show) also feeds the FloatingNav label-collapse fraction
  // in UIContext. This wraps the existing onScroll handler; no second
  // scroll listener is added.
  const handleListScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
      updateNavLabelVisibilityForScroll(event.nativeEvent.contentOffset.y);
      localHandleScroll(event);
  }, [localHandleScroll, updateNavLabelVisibilityForScroll]);

  const {
    loading,
    refreshing,
    onRefresh,
    filteredOpportunities,
    loadMore,
    loadingMore,
    setSearchQuery,
    isBootstrapping,
    hasProfileData,
    error,
    isSyncing,
    isCacheEmpty,
  } = useFeed(tabFeedType);

  const prevRefreshing = useRef(false);
  useEffect(() => {
    if (prevRefreshing.current && !refreshing) {
      haptic.light();
    }
    prevRefreshing.current = refreshing;
  }, [refreshing]);

  const handleRefresh = useCallback(() => {
      if (scrollOffset.current > 10) return;
      onRefresh();
  }, [onRefresh]);

  useEffect(() => {
    setSearchQuery(searchQuery);
  }, [searchQuery, setSearchQuery]);

  useFocusEffect(
    useCallback(() => {
      void clearUnseenCount();
      const task = InteractionManager.runAfterInteractions(() => {
        void useFeedStore.getState().refreshBehavioralData();
      });
      return () => task.cancel();
    }, [])
  );

  const listData = useMemo(() => {
    const data: FeedItem[] = [];
    
    if ((loading || (isCacheEmpty && isSyncing)) && !refreshing) {
      [1, 2, 3].forEach(i => data.push({ type: 'skeleton', key: `skeleton-${i}` }));
      return data;
    }

    if (filteredOpportunities.length > 0) {
      data.push({ type: 'stats', count: filteredOpportunities.length, key: 'stats' });
    }

    if (filteredOpportunities.length === 0) {
      data.push({ type: 'empty', key: 'empty' });
    } else {
      const seenIds = new Set<string>();
      filteredOpportunities.forEach((item, index) => {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          data.push({ type: 'opportunity', data: item, index, key: `job-${item.id}` });
        }
      });
    }

    return data;
  }, [loading, filteredOpportunities, refreshing, isSyncing, isCacheEmpty]);

  // Closing-Soon shelf: soonest expiries first, within the next 7 days,
  // derived from the opportunities already on screen (no extra fetch).
  const closingSoonOpportunities = useMemo(() => {
    // On the Closing Soon tab the list itself is already closing-soon
    // sorted; suppress the shelf there to avoid duplicating its top rows.
    if (tabFeedType === 'closing_soon') return [];
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const seenIds = new Set<string>();
    return filteredOpportunities
      .filter((item) => {
        if (!item.expiresAt || seenIds.has(item.id)) return false;
        const expiresAt = new Date(item.expiresAt).getTime();
        if (Number.isNaN(expiresAt) || expiresAt <= now || expiresAt > now + sevenDaysMs) return false;
        seenIds.add(item.id);
        return true;
      })
      .sort((a, b) => new Date(a.expiresAt as string).getTime() - new Date(b.expiresAt as string).getTime())
      .slice(0, 10);
  }, [filteredOpportunities, tabFeedType]);

  const handleJobPress = useCallback((opportunity: Opportunity) => {
      void useFeedStore.getState().markAsOpened(opportunity.id);
      navigation.navigate('JobDetail', { opportunity, opportunityId: opportunity.id });
  }, [navigation]);

  const handleJobSave = useCallback((opportunity: Opportunity) => {
      toggleSave(opportunity);
  }, [toggleSave]);


  // FlashList re-renders cells when this identity changes. Memoize it so an
  // unrelated parent render (scroll state, tab indicator) does not repaint
  // every visible card, while a save/open still updates the badges.
  const extraData = useMemo(
    () => ({ searchQuery, isSaved, openedIds }),
    [searchQuery, isSaved, openedIds]
  );

  const renderItem = useCallback(({ item }: { item: FeedItem }) => {
    switch (item.type) {
      case 'stats':
        if (item.count === 0) return null;
        return (
            <View style={styles.statsRow}>
                <View style={styles.statsLabel}>
                    <TrendingUp size={mScale(12)} color={currentTheme.colors.primary} />
                    <Text style={[styles.statsText, { color: currentTheme.colors.textMuted }]}>
                        <Text style={{ fontWeight: '800', color: currentTheme.colors.text }}>Showing</Text> {item.count} opportunities
                    </Text>
                </View>
                {isBootstrapping && (
                    <ActivityIndicator size="small" color={currentTheme.colors.primary} style={{ transform: [{ scale: 0.6 }] }} />
                )}
            </View>
        );
      case 'opportunity':
        // Keyed by opportunity id so FlashList cell recycling never carries
        // JobCard expanded ("read more") state across jobs. Both former
        // branches (classic + legacy alternate) now render the redesigned
        // card with the same handlers: press/apply open detail, save toggles.
        return (
            <RedesignedJobCard
                key={item.data.id}
                opportunity={item.data}
                onPress={handleJobPress}
                onSave={handleJobSave}
                onApply={handleJobPress}
                isSaved={isSaved(item.data.id)}
            />
        );
      case 'skeleton':
        return <SkeletonRow style={styles.skeletonRow} />;
      case 'empty': {
        const isForYouTab = tabFeedType === null;
        
        let title = searchQuery ? "No results found" : "Community is quiet right now";
        let sub = searchQuery ? `We couldn't find anything for "${searchQuery}".` : "No live opportunities have been shared today yet.";
        let showProfileCta = false;
        let ctaText = "";
        let onCtaPress = () => {};

        if (!searchQuery && isForYouTab) {
            if (!hasProfileData) {
                title = "Personalize Your Feed";
                sub = "Complete your Career Profile to unlock matches tailored specifically to your degree, skills, and passout year.";
                showProfileCta = true;
                ctaText = "Set Up Career Profile";
                onCtaPress = () => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    navigation.navigate('CareerProfile');
                };
            } else {
                title = "No Matches Found Yet";
                sub = "We couldn't find any jobs matching your profile details right now. Try adding more skills or adjusting your preferences.";
                showProfileCta = true;
                ctaText = "Manage Career Profile";
                onCtaPress = () => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    navigation.navigate('CareerProfile');
                };
            }
        }

        return (
            <View style={styles.emptyContainer}>
                <Compass size={mScale(48)} color={currentTheme.colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: currentTheme.colors.text, textAlign: 'center' }]}>
                    {title}
                </Text>
                <Text style={[styles.emptySub, { color: currentTheme.colors.textMuted }]}>
                    {sub}
                </Text>
                
                {searchQuery && (
                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[styles.ctaBtn, { backgroundColor: currentTheme.colors.primary, marginTop: 20 }]}
                        onPress={() => (navigation.navigate as unknown as MainProfileShareNavigate)('Main', { screen: 'Profile', params: { screen: 'ShareMain' } })}
                    >
                        <Text style={[styles.ctaText, { color: currentTheme.colors.background }]}>Share what you found</Text>
                    </TouchableOpacity>
                )}

                {!searchQuery && showProfileCta && (
                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[styles.ctaBtn, { backgroundColor: currentTheme.colors.primary, marginTop: 20 }]}
                        onPress={onCtaPress}
                    >
                        <Text style={[styles.ctaText, { color: currentTheme.colors.background }]}>{ctaText}</Text>
                    </TouchableOpacity>
                )}
            </View>
        );
      }
      default:
        return null;
    }
  }, [currentTheme, navigation, isSaved, toggleSave, isBootstrapping, searchQuery, tabFeedType, hasProfileData, openedIds, handleJobPress, handleJobSave]);

  return (
    <View style={{ width: SCREEN_WIDTH, flex: 1 }}>
        <FlashList<FeedItem>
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
            onEndReached={loadMore}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
                <PremiumRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
            }
            ListHeaderComponent={
                <View>
                    {closingSoonOpportunities.length > 0 ? (
                        <View style={styles.closingShelf}>
                            <Text style={[styles.closingShelfTitle, { color: currentTheme.colors.text }]}>
                                Closing soon
                            </Text>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                snapToInterval={228}
                                snapToAlignment="start"
                                decelerationRate="fast"
                                contentContainerStyle={styles.closingShelfContent}
                            >
                                {closingSoonOpportunities.map((item) => {
                                    const daysLeft = Math.max(
                                        0,
                                        Math.ceil(
                                            (new Date(item.expiresAt as string).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
                                        ),
                                    );
                                    return (
                                        <TouchableOpacity
                                            key={`closing-${item.id}`}
                                            activeOpacity={0.85}
                                            onPress={() => handleJobPress(item)}
                                            accessibilityRole="button"
                                            accessibilityLabel={`${item.title}, ${item.company}, closes in ${daysLeft} days`}
                                            style={[
                                                styles.closingCard,
                                                {
                                                    backgroundColor: currentTheme.colors.elevated,
                                                    borderColor: currentTheme.colors.borderHairline,
                                                },
                                            ]}
                                        >
                                            <CompanyLogo
                                                name={item.company}
                                                website={item.companyWebsite}
                                                applyLink={item.applyLink}
                                                logoUrl={item.companyLogoUrl}
                                                size={44}
                                            />
                                            <Text
                                                numberOfLines={2}
                                                style={[styles.closingCardTitle, { color: currentTheme.colors.text }]}
                                            >
                                                {item.title}
                                            </Text>
                                            <Text
                                                numberOfLines={1}
                                                style={[styles.closingCardCompany, { color: currentTheme.colors.textMuted }]}
                                            >
                                                {item.company}
                                            </Text>
                                            <Text style={[styles.closingCardDays, { color: currentTheme.colors.primary }]}>
                                                {daysLeft}d left
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>
                    ) : null}
                    <UsernameNudgeCard />
                </View>
            }
            ListFooterComponent={
                loadingMore ? <ActivityIndicator style={{ margin: SPACING.md }} color={currentTheme.colors.primary} /> : null
            }
        />
        <ScrollToTopButton visible={showScrollTop} onPress={smoothScrollToTop} />
    </View>
  );
});

const styles = StyleSheet.create({
    scrollContent: {
        paddingTop: SPACING.sm,
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: SPACING.lg,
        marginBottom: SPACING.md,
        marginTop: SPACING.md,
    },
    statsLabel: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.sm,
    },
    statsText: {
        fontSize: mScale(11),
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    skeletonRow: {
        marginHorizontal: SPACING.lg,
        marginBottom: SPACING.md,
    },
    closingShelf: {
        marginTop: SPACING.sm,
        marginBottom: SPACING.md,
    },
    closingShelfTitle: {
        fontSize: mScale(16),
        fontWeight: '700',
        letterSpacing: -0.3,
        paddingHorizontal: SPACING.lg,
        marginBottom: SPACING.sm,
    },
    closingShelfContent: {
        paddingHorizontal: SPACING.lg,
        gap: SPACING.sm,
    },
    closingCard: {
        width: 220,
        borderRadius: RADIUS.lg,
        borderWidth: StyleSheet.hairlineWidth,
        padding: SPACING.md,
        gap: 8,
    },
    closingCardTitle: {
        fontSize: mScale(14),
        fontWeight: '700',
        lineHeight: mScale(19),
        minHeight: mScale(38),
    },
    closingCardCompany: {
        fontSize: mScale(12),
        fontWeight: '600',
    },
    closingCardDays: {
        fontSize: mScale(12),
        fontWeight: '800',
    },
    emptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: SPACING.xxl,
        gap: SPACING.md,
    },
    emptyTitle: {
        fontSize: mScale(20),
        fontWeight: '900',
    },
    emptySub: {
        fontSize: mScale(14),
        textAlign: 'center',
        lineHeight: mScale(20),
    },
    ctaBtn: {
        paddingHorizontal: SPACING.xl,
        paddingVertical: 14,
        borderRadius: RADIUS.lg,
        marginTop: SPACING.md,
    },
    ctaText: {
        fontSize: mScale(14),
        fontWeight: '800',
        letterSpacing: 0.5,
    }
});
