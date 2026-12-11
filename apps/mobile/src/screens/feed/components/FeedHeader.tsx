import React, { memo, useRef } from 'react';
import { View, Text, Pressable, TextInput, StyleSheet } from 'react-native';
import type { NavigationProp } from '@react-navigation/native';
import { RootStackParamList } from '@/navigation/types';
import Search from 'lucide-react-native/dist/esm/icons/search';
import Bell from 'lucide-react-native/dist/esm/icons/bell';
import X from 'lucide-react-native/dist/esm/icons/x';
import Briefcase from 'lucide-react-native/dist/esm/icons/briefcase';
import Landmark from 'lucide-react-native/dist/esm/icons/landmark';
import { TopBar } from '@/system/components/chrome/TopBar';
import { PillSegmentedControl } from '@/system/components/PillSegmentedControl';
import { SectorSheet, SectorSheetRef } from '@/system/components/sheets/SectorSheet';
import { mScale, SPACING, SCREEN_WIDTH, RADIUS } from '@/system/constants/dimensions';
import { AppTheme } from '@/contexts/ThemeContext';
import { haptic } from '@/utils/haptics';
import { useFeedStore } from '@/store/useFeedStore';
import { useSectorStore } from '@/store/useSectorStore';
import { formatRelativeAge } from '@/utils/formatters';
import { FEED_CACHE_STALE_AFTER_MS } from '@/utils/cache/offlineCache';
import { alpha } from '../feedUtils';

interface FeedHeaderProps {
    currentTheme: AppTheme;
    isSearching: boolean;
    searchQuery: string;
    setSearchQuery: (query: string) => void;
    searchInputRef: React.RefObject<TextInput | null>;
    toggleSearch: () => void;
    unreadCount: number;
    unseenFeedCount: number;
    feeds: { id: string | null; label: string }[];
    activeTab: number;
    handleTabPress: (index: number) => void;
    insets: { top: number };
    navigation: NavigationProp<RootStackParamList>;
}

/**
 * Home chrome: TopBar (FresherFlow wordmark, search toggle, bell) over a
 * single segmented row (feed tabs + sector chip). Total content height is
 * the 48dp TopBar (freshness rides as its subtitle, no extra row/card)
 * plus the 40dp segmented track and 8dp of row padding (4dp top + 4dp
 * bottom), on top of the
 * safe-area inset applied here.
 *
 * The previous underline tab indicator (indicatorLeft/Width spring) is
 * faithfully replaced by PillSegmentedControl's selected-pill fill; the
 * unseen count on Latest rides in the control's per-option badge slot.
 * Search toggle/cancel, bell + unread
 * dot, tab press (pager + analytics in useFeedScreenLogic) and the sector
 * persistence semantics are unchanged.
 */
export const FeedHeader = memo(({
    currentTheme, isSearching, searchQuery, setSearchQuery, searchInputRef,
    toggleSearch, unreadCount, unseenFeedCount, feeds, activeTab,
    handleTabPress, insets, navigation
}: FeedHeaderProps) => {
    const feedBuiltAt = useFeedStore((s) => s.feedBuiltAt);
    const feedCachedAt = useFeedStore((s) => s.feedCachedAt);
    const sector = useSectorStore((s) => s.sector);
    const sectorSheetRef = useRef<SectorSheetRef>(null);

    // Age of the DATA, not of the sync. A snapshot built at 03:00 that the
    // device synced at 10:00 is still three hours old — showing "just now"
    // would tell the user a stale feed is fresh.
    const dataTimestamp = feedBuiltAt ?? feedCachedAt;
    const dataAge = formatRelativeAge(dataTimestamp);
    const isStale = dataTimestamp !== null && Date.now() - dataTimestamp > FEED_CACHE_STALE_AFTER_MS;
    const freshnessLabel = dataAge
        ? (isStale ? `Showing jobs updated ${dataAge}` : `Jobs updated ${dataAge}`)
        : null;

    const isPrivate = sector !== 'GOVERNMENT';

    const segmentedOptions = feeds.map((feed, index) => ({
        id: `${feed.id ?? 'for_you'}-${index}`,
        label: feed.label,
        badge: feed.id === 'latest' && unseenFeedCount > 0 ? unseenFeedCount : undefined,
    }));

    const handleSectorPress = () => {
        haptic.light();
        sectorSheetRef.current?.present();
    };

    return (
        <View style={{ backgroundColor: currentTheme.colors.background, paddingTop: insets.top }}>
            <TopBar
                title={isSearching ? undefined : 'FresherFlow'}
                subtitle={isSearching ? undefined : freshnessLabel ?? undefined}
                leftSlot={
                    isSearching ? (
                        <View style={[styles.searchContainer, { backgroundColor: alpha(currentTheme.colors.text, 0.05) }]}>
                            <Search size={18} color={currentTheme.colors.textMuted} />
                            <TextInput
                                ref={searchInputRef}
                                style={[styles.searchInput, { color: currentTheme.colors.text }]}
                                placeholder="Search roles, companies..."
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
                        {!isSearching && (
                            <Pressable
                                onPress={() => navigation.navigate('Notifications')}
                                accessibilityRole="button"
                                accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                                style={styles.notificationBtn}
                            >
                                <Bell size={24} color={currentTheme.colors.text} />
                                {unreadCount > 0 && (
                                    <View style={[styles.badge, { backgroundColor: currentTheme.colors.primary, borderColor: currentTheme.colors.background }]} />
                                )}
                            </Pressable>
                        )}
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
                    accessibilityLabel={`Sector: ${isPrivate ? 'Private jobs' : 'Government exams'}. Change sector`}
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
    );
});

const styles = StyleSheet.create({
    topBar: {
        borderBottomWidth: 0,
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
    notificationBtn: {
        width: mScale(44),
        height: mScale(44),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: -SPACING.sm,
        position: 'relative',
    },
    cancelText: {
        fontSize: mScale(14),
        fontWeight: '800',
    },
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
    badge: {
        position: 'absolute',
        top: 10,
        right: 10,
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
        borderColor: 'transparent',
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
});
