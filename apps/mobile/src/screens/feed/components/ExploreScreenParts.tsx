import React, { memo, ReactNode } from 'react';
import {
    ActivityIndicator,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { Opportunity } from '@fresherflow/types';
import { AppTheme } from '@/contexts/ThemeContext';
import { SPACING } from '@/system/constants/dimensions';
import { alpha } from '@/theme';

/**
 * List-item shape shared by ExploreScreen and GovtExploreScreen.
 * ExploreScreen extends it with its `company` variant; the discovery
 * row, opportunity card and company card rendering stay in each screen
 * because their press handling genuinely differs.
 */
export type ExploreOpportunityItem =
    | { type: 'stats'; key: string; count: number }
    | { type: 'opportunity'; data: Opportunity; key: string }
    | { type: 'discovery'; key: string }
    | { type: 'empty'; key: string }
    | { type: 'loading'; key: string };

/**
 * Opportunity-branch list construction shared by both explore screens.
 * Both built: [discovery?] + [stats + opportunities | loading | empty?]
 * where empty appears only when not loading and discovery is hidden.
 * ExploreScreen's companies branch is separate and stays local.
 */
export function buildOpportunityExploreItems({
    results,
    loading,
    showDiscovery,
}: {
    results: Opportunity[];
    loading: boolean;
    showDiscovery: boolean;
}): ExploreOpportunityItem[] {
    const items: ExploreOpportunityItem[] = [];

    if (showDiscovery) {
        items.push({ type: 'discovery', key: 'discovery' });
    }

    if (results.length > 0) {
        items.push({ type: 'stats', key: 'results_stats', count: results.length });
        results.forEach((r, idx) => {
            items.push({ type: 'opportunity', data: r, key: `${r.id}_${idx}` });
        });
    } else if (loading) {
        items.push({ type: 'loading', key: 'loading_state' });
    } else if (!showDiscovery) {
        items.push({ type: 'empty', key: 'empty_state' });
    }

    return items;
}

/**
 * Horizontal active-filter chip row shown by both explore screens when
 * `visible` (active filters or a search query). Which chips render and
 * how removal updates filters stays in each screen.
 */
export const ExploreActiveFilterChips = memo(({
    visible,
    children,
}: {
    visible: boolean;
    children?: ReactNode;
}) => (
    <>
        {visible && (
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
                contentContainerStyle={styles.chipContent}
            >
                {children}
            </ScrollView>
        )}
    </>
));

interface ExploreEmptyStateProps {
    currentTheme: AppTheme;
    icon: ReactNode;
    showClear: boolean;
    onClear: () => void;
    children?: ReactNode;
}

/**
 * Empty-state block shared verbatim by both explore screens: icon,
 * "No Results Found" copy and the conditional clear-filters button.
 * The icon (Compass vs Shield) and the clear action (each screen's own
 * filter reset) are supplied by the caller; ExploreScreen also passes
 * its suggestions list as children.
 */
export const ExploreEmptyState = memo(({
    currentTheme,
    icon,
    showClear,
    onClear,
    children,
}: ExploreEmptyStateProps) => (
    <View style={styles.emptyContainer}>
        <View style={{ paddingHorizontal: 40, alignItems: 'center', width: '100%' }}>
            <View style={[styles.emptyIcon, { backgroundColor: alpha(currentTheme.colors.primary, 0.05) }]}>
                {icon}
            </View>
            <Text style={[styles.emptyTitle, { color: currentTheme.colors.text }]}>No Results Found</Text>
            <Text style={[styles.emptySub, { color: currentTheme.colors.textMuted }]}>
                Try adjusting your search or filters to find what you're looking for.
            </Text>
            {showClear && (
                <TouchableOpacity
                    style={[styles.clearEmptyBtn, { borderColor: currentTheme.colors.primary }]}
                    onPress={onClear}
                >
                    <Text style={{ color: currentTheme.colors.primary, fontWeight: '700' }}>Clear search & filters</Text>
                </TouchableOpacity>
            )}
        </View>
        {children}
    </View>
));

export const ExploreStatsHeader = memo(({
    currentTheme,
    text,
}: {
    currentTheme: AppTheme;
    text: string;
}) => (
    <View style={styles.resultsHeader}>
        <Text style={[styles.resultsText, { color: currentTheme.colors.textMuted }]}>
            {text}
        </Text>
    </View>
));

export const ExploreLoadingIndicator = memo(({
    currentTheme,
}: {
    currentTheme: AppTheme;
}) => (
    <View style={{ paddingTop: 60, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={currentTheme.colors.primary} />
    </View>
));

const styles = StyleSheet.create({
    chipScroll: {
        marginTop: 12,
        marginBottom: 4,
    },
    chipContent: {
        paddingHorizontal: SPACING.lg,
    },
    resultsHeader: {
        paddingHorizontal: SPACING.lg,
        marginTop: SPACING.md,
        marginBottom: SPACING.sm,
    },
    resultsText: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 60,
    },
    clearEmptyBtn: {
        marginTop: 20,
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    emptyIcon: {
        width: 100,
        height: 100,
        borderRadius: 40,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 24,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: '900',
        letterSpacing: -0.5,
        marginBottom: 8,
    },
    emptySub: {
        fontSize: 14,
        textAlign: 'center',
        lineHeight: 22,
    }
});