import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '@/contexts/ThemeContext';
import { haptic } from '@/utils/haptics';

export interface PillSegmentedOption {
  id: string;
  label: string;
  /** Optional unseen-count badge rendered as a small pill after the label (capped at "99+"). */
  badge?: number;
}

export interface PillSegmentedControlProps {
  options: PillSegmentedOption[];
  /** Preferred selection source; falls back to selectedIndex when absent. */
  selectedId?: string;
  selectedIndex?: number;
  /** Called with the pressed option id and its index. */
  onPress: (id: string, index: number) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Pill segmented control (40dp track, 34dp pills). Selected pill uses the
 * primary/background contrast pair, matching the FeedHeader tab indicator
 * and badge pattern (no accent fill). Scrolls horizontally when the options
 * overflow their container; callers needing a fixed track can ignore that.
 *
 * Auto-centre: scrolls only when the selection changes — once per distinct
 * selection (retrying on geometry ticks only until that selection has been
 * centred successfully) — animating the selected pill to the centre of the
 * visible track, clamped to the scrollable range (so the last pill
 * effectively scrolls to the end). When everything fits, the offset is 0.
 * Per-option `badge` counts render as a small contrasting pill (99+ cap);
 * existing callers that pass no badge are unaffected.
 */
export const PillSegmentedControl: React.FC<PillSegmentedControlProps> = ({
  options,
  selectedId,
  selectedIndex,
  onPress,
  style,
}) => {
  const { currentTheme } = useTheme();
  const scrollViewRef = useRef<ScrollView>(null);
  const pillLayoutsRef = useRef(new Map<string, { x: number; width: number }>());
  const viewportWidthRef = useRef(0);
  const contentWidthRef = useRef(0);
  const [layoutTick, setLayoutTick] = useState(0);

  const resolvedIndex =
    selectedId !== undefined
      ? options.findIndex((option) => option.id === selectedId)
      : (selectedIndex ?? 0);
  const selectedOptionId = options[resolvedIndex]?.id;

  // Returns true only when a scroll was actually issued (layout known).
  const centerSelectedRef = useRef<() => boolean>(() => false);
  centerSelectedRef.current = () => {
    const scrollView = scrollViewRef.current;
    if (!scrollView) return false;
    const option = options.find((o) => o.id === selectedOptionId);
    if (!option) return false;
    const layout = pillLayoutsRef.current.get(option.id);
    const viewportWidth = viewportWidthRef.current;
    if (!layout || viewportWidth <= 0) return false;
    const contentWidth = contentWidthRef.current;
    if (contentWidth > 0 && contentWidth <= viewportWidth) {
      scrollView.scrollTo({ x: 0, animated: true });
      return true;
    }
    const maxOffset =
      contentWidth > 0 ? Math.max(0, contentWidth - viewportWidth) : Number.POSITIVE_INFINITY;
    const target = Math.min(
      maxOffset,
      Math.max(0, layout.x - (viewportWidth - layout.width) / 2),
    );
    scrollView.scrollTo({ x: target, animated: true });
    return true;
  };

  // Auto-centre guard: scroll on selection change only. Geometry ticks
  // (layoutTick) merely retry until the current selection has centred once;
  // after that they never re-scroll.
  const lastCenteredIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedOptionId) return;
    if (lastCenteredIdRef.current === selectedOptionId) return;
    if (centerSelectedRef.current()) {
      lastCenteredIdRef.current = selectedOptionId;
    }
  }, [selectedOptionId, layoutTick]);

  const handlePillLayout = useCallback((id: string, x: number, width: number) => {
    const prev = pillLayoutsRef.current.get(id);
    if (prev && prev.x === x && prev.width === width) return;
    pillLayoutsRef.current.set(id, { x, width });
    setLayoutTick((tick) => tick + 1);
  }, []);

  const handleViewportLayout = useCallback((width: number) => {
    if (viewportWidthRef.current === width) return;
    viewportWidthRef.current = width;
    setLayoutTick((tick) => tick + 1);
  }, []);

  const handleContentSizeChange = useCallback((width: number) => {
    if (contentWidthRef.current === width) return;
    contentWidthRef.current = width;
    setLayoutTick((tick) => tick + 1);
  }, []);

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: currentTheme.colors.surface,
          borderColor: currentTheme.colors.borderHairline,
        },
        style,
      ]}
    >
      <ScrollView
        ref={scrollViewRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onLayout={(event) => handleViewportLayout(event.nativeEvent.layout.width)}
        onContentSizeChange={handleContentSizeChange}
      >
        {options.map((option, index) => {
          const isSelected = index === resolvedIndex;
          const badgeCount = option.badge;
          const hasBadge = typeof badgeCount === 'number' && badgeCount > 0;
          const badgeLabel = hasBadge ? (badgeCount > 99 ? '99+' : String(badgeCount)) : null;
          return (
            <Pressable
              key={option.id}
              onPress={() => {
                haptic.light();
                onPress(option.id, index);
              }}
              onLayout={(event) =>
                handlePillLayout(
                  option.id,
                  event.nativeEvent.layout.x,
                  event.nativeEvent.layout.width,
                )
              }
              accessibilityRole="button"
              accessibilityLabel={hasBadge ? option.label + ', ' + String(badgeCount) + ' new' : option.label}
              accessibilityState={{ selected: isSelected }}
              hitSlop={8}
              style={[
                styles.pill,
                isSelected
                  ? { backgroundColor: currentTheme.colors.primary }
                  : null,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.pillLabel,
                  {
                    color: isSelected
                      ? currentTheme.colors.background
                      : currentTheme.colors.textMuted,
                  },
                ]}
              >
                {option.label}
              </Text>
              {hasBadge ? (
                <View
                  style={[
                    styles.badge,
                    {
                      backgroundColor: isSelected
                        ? currentTheme.colors.background
                        : currentTheme.colors.primary,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      {
                        color: isSelected
                          ? currentTheme.colors.primary
                          : currentTheme.colors.background,
                      },
                    ]}
                  >
                    {badgeLabel}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    height: 40,
    borderRadius: 9999,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    overflow: 'hidden',
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  pill: {
    height: 34,
    borderRadius: 9999,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pillLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    lineHeight: 12,
  },
});