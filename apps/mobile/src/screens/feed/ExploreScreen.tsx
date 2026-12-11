import React, { memo, useCallback, useMemo } from 'react';
import { FlashList } from '@shopify/flash-list';

import {
    StyleSheet,
    Text,
    View,
    TouchableOpacity,
    ActivityIndicator,
    StatusBar,
    Animated,
    ScrollView,
    Platform,
    InteractionManager,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Compass from 'lucide-react-native/dist/esm/icons/compass';
import Building2 from 'lucide-react-native/dist/esm/icons/building-2';
import ChevronRight from 'lucide-react-native/dist/esm/icons/chevron-right';
import X from 'lucide-react-native/dist/esm/icons/x';
import Filter from 'lucide-react-native/dist/esm/icons/funnel';
import * as Haptics from 'expo-haptics';
import { useTheme, AppTheme } from '@/contexts/ThemeContext';
import { JobCard } from '@/system/components/OpportunityCard';
import { saveDetailCache } from '@/utils/cache/offlineCache';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@/navigation/types';
import { useSaved } from '@fresherflow/frontend-core';
import { CompanyLogo } from '@fresherflow/ui/src/CompanyLogo';
import { SurfaceCard, PremiumHeader, PremiumRefreshControl, ScrollToTopButton } from '@/system/components/PremiumPrimitives';

// Premium System
import { Screen } from '@/system/layout/Layout';
import { FilterSheet, FilterSheetRef } from '@/system/components/sheets/FilterSheet';
import { SearchPill } from '@/system/components/chrome/SearchPill';
import { companyKeyFor } from '@/utils/companyKey';
import { FilterChip } from '@/system/components/FilterChip';
import { UsernameNudgeCard } from '@/system/components/UsernameNudgeCard';
import { SPACING } from '@/system/constants/dimensions';
import { useExplore } from '@/hooks/useExplore';
import { useFeedListScroll } from './hooks/useFeedListScroll';
import { useToggleSaveFeedback } from './hooks/useToggleSaveFeedback';
import { getResultsText } from './exploreScreenUtils';
import {
    buildOpportunityExploreItems,
    ExploreActiveFilterChips,
    ExploreEmptyState,
    ExploreLoadingIndicator,
    ExploreOpportunityItem,
    ExploreStatsHeader,
} from './components/ExploreScreenParts';
import { useProfile } from '@/hooks/useProfile';
import { useFeedStore } from '@/store/useFeedStore';
import { saveRecentSearchKeyword } from '@/utils/userBehavior';
import { Opportunity } from '@fresherflow/types';
import { CONTROLLED_TAGS } from '@fresherflow/constants';
import { EXPLORE_FEED_TABS, FEED_TAB_LABELS, getFeedBadgeLabel } from '@/utils/taxonomy';
import { alpha } from '@/theme';
import { toTitleCase } from '@/utils/text';
import { TYPOGRAPHY } from '@/system/constants/typography';

type Props = NativeStackScreenProps<RootStackParamList, 'ExploreMain'>;

interface CompanySummary {
    name: string;
    logoUrl?: string;
    website?: string;
    opportunityCount?: number;
    industry?: string;
    firstOpp?: Opportunity;
}

type ExploreItem =
  | ExploreOpportunityItem
  | { type: 'company'; data: CompanySummary; key: string };



import { useUI } from '@/contexts/UIContext';

const CompanyCard = memo(({ company, onPress, theme }: { company: CompanySummary; onPress: () => void; theme: AppTheme }) => (
    <View style={{ paddingHorizontal: SPACING.lg, marginBottom: SPACING.md }}>
        <SurfaceCard onPress={onPress} style={{ padding: SPACING.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
                <CompanyLogo
                    name={company.name}
                    logoUrl={company.logoUrl}
                    website={company.website}
                    size={56}
                />
                <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ fontSize: 18, fontWeight: '900', color: theme.colors.text, letterSpacing: -0.5 }}>{company.name}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <View style={{ backgroundColor: alpha(theme.colors.primary, 0.1), paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '900', color: theme.colors.primary, letterSpacing: 0.5 }}>
                                {company.opportunityCount} {company.opportunityCount === 1 ? 'Job' : 'Jobs'}
                            </Text>
                        </View>
                        {company.industry && !['JOB', 'INTERNSHIP', 'WALKIN', 'WALK-IN'].includes(company.industry.toUpperCase()) && (
                            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textMuted }} numberOfLines={1}>
                                {company.industry}
                            </Text>
                        )}
                    </View>
                </View>
                <ChevronRight size={18} color={theme.colors.textMuted} opacity={0.3} />
            </View>
        </SurfaceCard>
    </View>
));

const ExploreScreen: React.FC<Props> = memo(({ navigation }: Props) => {
    const insets = useSafeAreaInsets();
    const { currentTheme } = useTheme();
    const { isSaved, toggleSave } = useSaved();
    const { hideTabBar, showTabBar } = useUI();
    const {
        results,
        loading,
        refreshing,
        onRefresh,
        filters,
        setFilters,
        searchQuery,
        setSearchQuery,
        suggestions,
        openedIds
    } = useExplore();

    const { profile } = useProfile();
    const filterSheetRef = React.useRef<FilterSheetRef>(null);
    // Shared scroll wiring (tracker, >2000 instant jump, navigation scroll-to-top)
    const {
        listRef: flashListRef,
        showScrollTop,
        localHandleScroll: handleScroll,
        smoothScrollToTop,
    } = useFeedListScroll<ExploreItem>(undefined, { hideShowTabBar: true });
    const [viewMode, setViewMode] = React.useState<'opportunities' | 'companies'>('opportunities');

    // Scroll back to top on search query, filter change, or view mode toggle
    React.useEffect(() => {
        try {
            smoothScrollToTop();
        } catch {
            // Guard against unmounted/loading state
        }
    }, [filters, viewMode, searchQuery, smoothScrollToTop]);




    const derivedCompanies = React.useMemo(() => {
        // Group variants of the same employer into one company via the
        // shared companyKeyFor (root domain, else normalized name).
        // Cross-domain same-employer sites (amazon.com vs amazon.jobs)
        // stay distinct by design — no alias map.
        const unique = new Map<string, CompanySummary>();

        results.forEach(opp => {
            const key = companyKeyFor(opp.companyWebsite, opp.company);
            const existing = unique.get(key);
            if (existing) {
                existing.opportunityCount = (existing.opportunityCount || 0) + 1;
                if (!existing.logoUrl && opp.companyLogoUrl) existing.logoUrl = opp.companyLogoUrl;
                if (!existing.website && opp.companyWebsite) existing.website = opp.companyWebsite;
            } else {
                unique.set(key, {
                    name: opp.company,
                    logoUrl: opp.companyLogoUrl ?? undefined,
                    website: opp.companyWebsite ?? undefined,
                    opportunityCount: 1,
                    industry: opp.jobFunction || getFeedBadgeLabel(opp),
                    firstOpp: opp
                });
            }
        });

        return Array.from(unique.values());
    }, [results]);

    const handleToggleSave = useToggleSaveFeedback(isSaved, toggleSave);

    const resultsCount = results.length;
    const activeFilterCount = (filters.types?.length || 0) + (filters.workModes?.length || 0) + (filters.batchYears?.length || 0) + (filters.tag ? 1 : 0);

    const handleJobPress = useCallback((opportunity: Opportunity) => {
        void useFeedStore.getState().markAsOpened(opportunity.id);
        navigation.navigate('JobDetail', { opportunity, opportunityId: opportunity.id });
    }, [navigation]);

    // Memoized list data so FlashList receives a stable array reference between renders.
    // Previously this was an inline IIFE which created a new array on every render.
    const listData = useMemo((): ExploreItem[] => {
        const items: ExploreItem[] = [];

        if (viewMode === 'companies') {
            items.push({ type: 'discovery', key: 'discovery' });
            if (derivedCompanies.length > 0) {
                items.push({ type: 'stats', key: 'company_stats', count: derivedCompanies.length });
                derivedCompanies.forEach((c, idx) => {
                    items.push({ type: 'company', data: c, key: `company_${c.name}_${idx}` });
                });
            } else if (!loading) {
                items.push({ type: 'empty', key: 'empty_state' });
            } else if (loading) {
                items.push({ type: 'loading', key: 'loading_state' });
            }
            return items;
        }

        const showDiscovery = !searchQuery && !filters.tag && activeFilterCount === 0;

        items.push(...buildOpportunityExploreItems({ results, loading, showDiscovery }));

        return items;
    }, [viewMode, derivedCompanies, results, loading, searchQuery, activeFilterCount, filters.tag, resultsCount]);

    const renderEmpty = useCallback(() => (
        loading ? (
            <View style={styles.emptyContainer}>
                <ActivityIndicator size="large" color={currentTheme.colors.primary} />
            </View>
        ) : (
            <ExploreEmptyState
                currentTheme={currentTheme}
                icon={<Compass size={48} color={currentTheme.colors.primary} />}
                showClear={activeFilterCount > 0 || searchQuery.trim() !== ''}
                onClear={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    setFilters({ types: [], tag: null, workModes: [], batchYears: [] });
                    setSearchQuery('');
                }}
            >

                    {suggestions.length > 0 && (
                        <View style={{ marginTop: 40, width: '100%' }}>
                            <Text style={{ fontSize: 11, fontWeight: '900', color: currentTheme.colors.textMuted, marginBottom: 16, letterSpacing: 1.5, textAlign: 'center', opacity: 0.6 }}>
                                DID YOU MEAN?
                            </Text>
                            {suggestions.map((s, idx) => (
                                <JobCard
                                    key={`suggestion-${s.id}`}
                                    opportunity={s}
                                    index={idx}
                                    onPress={() => {
                                        void useFeedStore.getState().markAsOpened(s.id);
                                        navigation.navigate('JobDetail', { opportunity: s, opportunityId: s.id });
                                    }}
                                    onSave={() => handleToggleSave(s)}
                                    isSaved={isSaved(s.id)}
                                    isViewed={openedIds.has(s.id)}
                                />
                            ))}
                        </View>
                    )}
            </ExploreEmptyState>
        )), [loading, currentTheme, suggestions, isSaved, handleToggleSave, navigation, setFilters, setSearchQuery, activeFilterCount, searchQuery]);

    // Memoized so unrelated renders do not repaint every visible cell.
    const extraData = useMemo(() => ({ isSaved, openedIds }), [isSaved, openedIds]);

    return (
        <Screen safe={false}>
            <StatusBar barStyle={currentTheme.mode === 'dark' ? 'light-content' : 'dark-content'} />

            

            <FlashList<ExploreItem>
                ref={flashListRef}
                extraData={extraData}
                data={listData}
                // @ts-expect-error - FlashList typing bug with estimatedItemSize
                estimatedItemSize={180}
                drawDistance={500}
                getItemType={(item) => item.type}
                keyExtractor={(item) => item.key}
                onScroll={handleScroll}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                renderItem={({ item, index }) => {

                    if (item.type === 'discovery') {
                        return (
                            <>
                                <View style={[styles.discoverySection, { marginTop: 0 }]}>
                                    <View style={styles.sectionHeader}>
                                        <Text style={[styles.sectionTitle, { color: currentTheme.colors.text }]}>Browse Categories</Text>
                                    </View>
                                    <ScrollView
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.categoryScroll}
                                    >
                                        <TouchableOpacity
                                            onPress={() => {
                                                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                                setViewMode(viewMode === 'companies' ? 'opportunities' : 'companies');
                                            }}
                                            style={[styles.categoryCard, {
                                                backgroundColor: viewMode === 'companies' ? currentTheme.colors.success : alpha(currentTheme.colors.success, 0.05),
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 8,
                                                borderWidth: 1,
                                                borderColor: viewMode === 'companies' ? currentTheme.colors.success : 'transparent'
                                            }]}
                                        >
                                            <Building2 size={16} color={viewMode === 'companies' ? currentTheme.colors.background : currentTheme.colors.success} />
                                            <Text style={[styles.categoryLabel, { color: viewMode === 'companies' ? currentTheme.colors.background : currentTheme.colors.success }]}>
                                                Companies
                                            </Text>
                                            {viewMode === 'companies' && (
                                                <X size={14} color={currentTheme.colors.background} />
                                            )}
                                        </TouchableOpacity>

                                        {EXPLORE_FEED_TABS.map((cat) => (
                                            <TouchableOpacity
                                                key={cat}
                                                onPress={() => {
                                                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                                    if (filters.types?.includes(cat) && viewMode === 'opportunities') {
                                                        setFilters({ types: filters.types.filter(x => x !== cat) });
                                                    } else {
                                                        setViewMode('opportunities');
                                                        setFilters({ types: [...(filters.types || []), cat] });
                                                        // Intercept and store high-intent category selection interest
                                                        const label = FEED_TAB_LABELS[cat] || cat;
                                                        if (label.length >= 3) {
                                                            saveRecentSearchKeyword(label.toLowerCase());
                                                        }
                                                    }
                                                }}
                                                style={[styles.categoryCard, {
                                                    backgroundColor: (viewMode === 'opportunities' && filters.types?.includes(cat)) ? currentTheme.colors.primary : alpha(currentTheme.colors.primary, 0.05),
                                                    borderWidth: 1,
                                                    borderColor: (viewMode === 'opportunities' && filters.types?.includes(cat)) ? currentTheme.colors.primary : 'transparent',
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: 6
                                                }]}
                                            >
                                                <Text style={[styles.categoryLabel, { color: (viewMode === 'opportunities' && filters.types?.includes(cat)) ? currentTheme.colors.background : currentTheme.colors.primary }]}>
                                                    {FEED_TAB_LABELS[cat] || cat}
                                                </Text>
                                                {(viewMode === 'opportunities' && filters.types?.includes(cat)) && (
                                                    <X size={14} color={currentTheme.colors.background} />
                                                )}
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>

                                 <View style={styles.discoverySection}>
                                     <View style={styles.sectionHeader}>
                                         <Text style={[styles.sectionTitle, { color: currentTheme.colors.text }]}>Trending Tags</Text>
                                     </View>
                                     <ScrollView
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.categoryScroll}
                                    >
                                        {CONTROLLED_TAGS.BATCHES.map(tag => (
                                            <TouchableOpacity
                                                key={tag}
                                                onPress={() => {
                                                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                                    if (filters.tag === tag && viewMode === 'opportunities') {
                                                        setFilters({ tag: null });
                                                    } else {
                                                        setViewMode('opportunities');
                                                        setFilters({ tag });
                                                        // Intercept and store high-intent tag click behavior
                                                        if (tag.length >= 3) {
                                                            saveRecentSearchKeyword(tag.toLowerCase());
                                                        }
                                                    }
                                                }}
                                                style={[styles.tagChip, {
                                                    backgroundColor: (viewMode === 'opportunities' && filters.tag === tag) ? currentTheme.colors.primary : alpha(currentTheme.colors.text, 0.05),
                                                    borderWidth: 1,
                                                    borderColor: (viewMode === 'opportunities' && filters.tag === tag) ? currentTheme.colors.primary : 'transparent',
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: 6
                                                }]}
                                            >
                                                <Text style={[styles.tagText, { 
                                                    color: (viewMode === 'opportunities' && filters.tag === tag) ? currentTheme.colors.background : currentTheme.colors.text 
                                                }]}>
                                                    {toTitleCase(tag)}
                                                </Text>
                                                {(viewMode === 'opportunities' && filters.tag === tag) && (
                                                    <X size={14} color={currentTheme.colors.background} />
                                                )}
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>
                            </>
                        );
                    }

                    if (item.type === 'stats') {
                        return (
                            <ExploreStatsHeader
                                currentTheme={currentTheme}
                                text={getResultsText({
                                    derivedCompanies,
                                    filters,
                                    activeFilterCount,
                                    resultsCount,
                                    searchQuery,
                                    viewMode,
                                })}
                            />
                        );
                    }

                    if (item.type === 'empty') {
                        return renderEmpty();
                    }

                    if (item.type === 'loading') {
                        return <ExploreLoadingIndicator currentTheme={currentTheme} />;
                    }

                    if (item.type === 'company') {
                        return (
                            <CompanyCard
                                company={item.data}
                                theme={currentTheme}
                                onPress={() => {
                                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                    navigation.navigate('CompanyDetail', {
                                        companyName: item.data.name,
                                        companyLogoUrl: item.data.logoUrl,
                                        website: item.data.website,
                                        currentJob: item.data.firstOpp
                                    });
                                }}
                            />
                        );
                    }

                    if (item.type === 'opportunity') {
                        return (
                            <JobCard
                                opportunity={item.data}
                                index={index}
                                onPress={handleJobPress}
                                onSave={handleToggleSave}
                                isSaved={isSaved(item.data.id)}
                                isViewed={openedIds.has(item.data.id)}
                            />
                        );
                    }

                    return null;
                }}
                ListHeaderComponent={<>
            <View style={{ backgroundColor: currentTheme.colors.background }}>
                <View style={{ paddingTop: insets.top + 30 }}>
                    <PremiumHeader title="Discover" />
                    <View style={styles.searchRow}>
                        <SearchPill
                            style={styles.searchPill}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            placeholder="Search roles or companies..."
                            onSubmit={() => {
                                const q = searchQuery.trim().toLowerCase();
                                if (q.length >= 3) {
                                    saveRecentSearchKeyword(q);
                                }
                            }}
                        />
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={activeFilterCount > 0 ? `Filters, ${activeFilterCount} active` : 'Filters'}
                            onPress={() => {
                                if (__DEV__) { console.log('[ExploreScreen] Opening FilterSheet via Ref') }
                                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                filterSheetRef.current?.present();
                            }}
                            style={[styles.filterBtn, { backgroundColor: alpha(currentTheme.colors.primary, 0.1) }]}
                        >
                            <View>
                                <Filter size={20} color={currentTheme.colors.primary} />
                                {activeFilterCount > 0 && (
                                    <View style={[styles.filterBadge, { backgroundColor: currentTheme.colors.error, borderColor: currentTheme.colors.background }]} />
                                )}
                            </View>
                        </TouchableOpacity>
                    </View>

                    {/* Batch-Year Smart Filter Row */}
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.chipScroll}
                        contentContainerStyle={[styles.chipContent, { paddingVertical: 4 }]}
                    >
                        {[2026, 2025, 2024, 2023].map((year) => {
                            const isSelected = filters.batchYears?.includes(year);
                            const isUserBatch = (profile?.gradYear === year) || (profile?.pgYear === year);
                            return (
                                <TouchableOpacity
                                    key={year}
                                    onPress={() => {
                                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                        const current = filters.batchYears || [];
                                        const next = isSelected ? current.filter(y => y !== year) : [...current, year];
                                        setFilters({ batchYears: next });
                                    }}
                                    style={[
                                        styles.batchChip,
                                        {
                                            backgroundColor: isSelected 
                                                ? currentTheme.colors.primary 
                                                : alpha(currentTheme.colors.text, 0.05),
                                            borderColor: isUserBatch 
                                                ? currentTheme.colors.primary 
                                                : 'transparent',
                                            borderWidth: isUserBatch ? 1.5 : 0,
                                        }
                                    ]}
                                >
                                    <Text style={[
                                        styles.batchChipText,
                                        { 
                                            color: isSelected ? currentTheme.colors.inverseText : currentTheme.colors.text,
                                            fontWeight: isUserBatch || isSelected ? '900' : '700',
                                        }
                                    ]}>
                                        {isUserBatch ? ` ${year} Batch` : `${year} Batch`}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>

                    <ExploreActiveFilterChips visible={activeFilterCount > 0 || searchQuery !== ''}>
                        {filters.types && filters.types.map(t => (
                            <FilterChip key={t} label={FEED_TAB_LABELS[t] || t} onRemove={() => setFilters({ types: filters.types.filter(x => x !== t) })} />
                        ))}
                        {filters.tag && (
                            <FilterChip label={filters.tag} onRemove={() => setFilters({ tag: null })} />
                        )}
                        {filters.workModes && filters.workModes.map(w => (
                            <FilterChip key={w} label={w} onRemove={() => setFilters({ workModes: filters.workModes.filter(x => x !== w) })} />
                        ))}
                        {filters.batchYears && filters.batchYears.map(y => (
                            <FilterChip key={y} label={`${y} Batch`} onRemove={() => setFilters({ batchYears: filters.batchYears.filter(x => x !== y) })} />
                        ))}
                    </ExploreActiveFilterChips>
                </View>
            </View>
            <UsernameNudgeCard /></>}
                ListEmptyComponent={null}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 72 }]}
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <PremiumRefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                    />
                }
            />

            <FilterSheet
                ref={filterSheetRef}
                variant="private"
                filters={filters}
                onApply={setFilters}
            />

            <ScrollToTopButton 
                visible={showScrollTop} 
                onPress={() => flashListRef.current?.scrollToOffset({ offset: 0, animated: true })} 
                bottomOffset={insets.bottom + 110}
            />
        </Screen>
    );
});

const styles = StyleSheet.create({
    // stickyHeader removed as it is unused
    scrollContent: {
        // paddingBottom removed - now dynamic
    },

    discoverySection: {
        marginTop: 24,
    },
    sectionHeader: {
        paddingHorizontal: SPACING.lg,
        marginBottom: 12,
    },
    sectionTitle: {
        ...TYPOGRAPHY.sectionTitle,
    },
    categoryScroll: {
        paddingHorizontal: SPACING.lg,
        gap: 12,
    },
    categoryCard: {
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 16,
        marginRight: 4,
    },
    categoryLabel: {
        fontSize: 14,
        fontWeight: '800',
    },
    tagGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: SPACING.lg,
        gap: 8,
    },
    tagChip: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 12,
    },
    tagText: {
        fontSize: 13,
        fontWeight: '700',
    },

    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: SPACING.lg,
        marginTop: SPACING.sm,
        marginBottom: SPACING.md,
        gap: SPACING.sm,
    },
    searchPill: {
        flex: 1,
    },
    filterBtn: {
        width: 46,
        height: 46,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    filterBadge: {
        position: 'absolute',
        top: -2,
        right: -2,
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
    },
    chipScroll: {
        marginTop: 12,
        marginBottom: 4,
    },
    chipContent: {
        paddingHorizontal: SPACING.lg,
    },
    batchChip: {
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 20,
        marginRight: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    batchChipText: {
        fontSize: 12,
        letterSpacing: 0.2,
    },

    cardWrapper: {
        paddingHorizontal: SPACING.lg,
        marginBottom: SPACING.md,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 60,
        // paddingHorizontal removed so suggested JobCards can stretch to full width
    },

});

export default memo(ExploreScreen);
