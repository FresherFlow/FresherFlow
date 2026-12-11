import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarButtonProps, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Home from 'lucide-react-native/dist/esm/icons/house';
import Compass from 'lucide-react-native/dist/esm/icons/compass';
import Bookmark from 'lucide-react-native/dist/esm/icons/bookmark';
import User from 'lucide-react-native/dist/esm/icons/user';
import { useTheme } from '@/contexts/ThemeContext';
import { useUI } from '@/contexts/UIContext';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useAppPreferencesStore } from '@/store/useAppPreferencesStore';
import { haptic } from '@/utils/haptics';
import { alpha } from '@/theme';

/** The only tabs FloatingNav renders. Share is intentionally absent. */
export const FLOATING_NAV_TABS = ['Feed', 'Explore', 'Saved', 'Profile'] as const;
export type FloatingNavTabId = (typeof FLOATING_NAV_TABS)[number];

export const FLOATING_NAV_LABELS: Record<FloatingNavTabId, string> = {
  Feed: 'Feed',
  Explore: 'Explore',
  Saved: 'Saved',
  Profile: 'Profile',
};

const TAB_ICONS: Record<FloatingNavTabId, React.ElementType> = {
  Feed: Home,
  Explore: Compass,
  Saved: Bookmark,
  Profile: User,
};

const TabIcon = React.memo(
  ({ focused, color, IconComponent }: { focused: boolean; color: string; IconComponent: React.ElementType }) => {
    const scaleAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
      Animated.spring(scaleAnim, {
        toValue: focused ? 1.12 : 1,
        useNativeDriver: true,
        bounciness: 0,
        speed: 40,
      }).start();
    }, [focused, scaleAnim]);

    return (
      <Animated.View
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: scaleAnim }],
        }}
      >
        <IconComponent color={color} size={24} />
      </Animated.View>
    );
  },
);

function formatBadge(badge: string | number | undefined): string | null {
  if (badge === undefined || badge === null || badge === '' || badge === 0) return null;
  if (typeof badge === 'number') return badge > 99 ? '99+' : String(badge);
  return badge;
}

/**
 * Tab bar for MainTabNavigator's renderTabBar. Appearance rows choose the
 * shape via `bottomNavStyle`: 'floating' is the glass pill inset from the
 * screen edges (the pre-existing look); 'classic' is a docked full-width
 * bar flush with left/right/bottom, flat top corners and a hairline top
 * border. Label collapse, safe-area lift and keyboard hiding are shared.
 *
 * Scroll behavior reuses the existing UIContext infra: screens already drive
 * tabBarTranslateY (hide on scroll-down / show on scroll-up, plus keyboard
 * hiding) via useScrollTracker / hideTabBar / showTabBar, and this bar applies
 * that translate unchanged. Label collapse is the UIContext
 * navLabelVisibility fraction (1 visible, 0 collapsed), accumulated from the
 * same feed scroll stream (~60dp one-direction travel, see UIContext);
 * labels fade/scale/height-collapse and inner pill padding shrinks with it,
 * while the whole-bar slide is untouched. Every tab always carries an
 * accessibilityLabel regardless of label visibility.
 */
export const FloatingNav = React.memo(({ state, descriptors, navigation, insets }: BottomTabBarProps) => {
  const { currentTheme } = useTheme();
  const { tabBarTranslateY, navLabelVisibility, isKeyboardVisible } = useUI();
  const unseenFeedCount = useNotificationStore(s => s.unseenFeedCount);
  const bottomNavStyle = useAppPreferencesStore(s => s.bottomNavStyle);
  const isClassic = bottomNavStyle === 'classic';
  const focusedRouteKey = state.routes[state.index]?.key;

  const visibleRoutes = state.routes.filter(route =>
    (FLOATING_NAV_TABS as readonly string[]).includes(route.name),
  );

  // Track only the collapsed/expanded boolean (fraction < 0.05) so the
  // label Text can be hidden from accessibility when fully collapsed;
  // the tab Pressable's own accessibilityLabel always carries the name.
  const [labelsCollapsed, setLabelsCollapsed] = useState(false);
  useEffect(() => {
    const listenerId = navLabelVisibility.addListener(({ value }) => {
      const next = value < 0.05;
      setLabelsCollapsed((prev) => (prev === next ? prev : next));
    });
    return () => navLabelVisibility.removeListener(listenerId);
  }, [navLabelVisibility]);

  const labelHeight = navLabelVisibility.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 15],
  });
  const labelScale = navLabelVisibility.interpolate({
    inputRange: [0, 1],
    outputRange: [0.5, 1],
  });
  const innerPaddingHorizontal = navLabelVisibility.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 8],
  });

  return (
    <Animated.View
      style={[
        styles.container,
        isClassic
          ? styles.containerClassic
          : styles.containerFloating,
        {
          // Safe-area: floating keeps its lift above the inset; classic is
          // docked flush to the bottom edge and pads its content by the inset.
          bottom: isClassic ? 0 : insets.bottom + 12,
          height: isClassic ? 60 + insets.bottom : 60,
          paddingBottom: isClassic ? insets.bottom : 0,
          backgroundColor: isClassic
            ? currentTheme.colors.elevated
            : alpha(currentTheme.colors.elevated, 0.85),
          borderColor: currentTheme.colors.borderHairline,
          shadowColor: currentTheme.colors.text,
          transform: [{ translateY: tabBarTranslateY }],
          opacity: isKeyboardVisible ? 0 : 1,
          display: isKeyboardVisible ? 'none' : 'flex',
        },
      ]}
    >
      <Animated.View style={[styles.inner, { paddingHorizontal: innerPaddingHorizontal }]}>
        {visibleRoutes.map(route => {
          const { options } = descriptors[route.key];
          const tabId = route.name as FloatingNavTabId;

          // Same hidden-tab contract as the previous custom tab bar:
          // MainTabNavigator sets tabBarButton to () => null for hiddenTabs.
          if (options.tabBarButton) {
            const renderBtn = options.tabBarButton;
            if (typeof renderBtn === 'function' && renderBtn({} as BottomTabBarButtonProps) === null) {
              return null;
            }
          }

          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : typeof options.title === 'string'
                ? options.title
                : FLOATING_NAV_LABELS[tabId];
          const isFocused = focusedRouteKey === route.key;
          const activeColor = isFocused ? currentTheme.colors.ffAccent : currentTheme.colors.textMuted;

          // Feed falls back to the existing unseen-feed count when a screen
          // has not set an explicit tabBarBadge.
          const badge =
            route.name === 'Feed' && options.tabBarBadge === undefined
              ? unseenFeedCount
              : options.tabBarBadge;
          const badgeText = formatBadge(badge);

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!isFocused && !event.defaultPrevented) {
              haptic.light();
              navigation.navigate(route.name);
            }
          };

          const IconComponent = TAB_ICONS[tabId];

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityLabel={badgeText ? label + ', ' + badgeText + ' unread' : label}
              accessibilityState={{ selected: isFocused }}
              hitSlop={8}
              style={styles.tabItem}
              android_ripple={{ color: alpha(currentTheme.colors.text, 0.08), borderless: false, radius: 24 }}
            >
              <View style={styles.iconWrap}>
                <TabIcon focused={isFocused} color={activeColor} IconComponent={IconComponent} />
                {badgeText ? (
                  <View style={[styles.badge, { backgroundColor: currentTheme.colors.primary }]}>
                    <Text style={[styles.badgeText, { color: currentTheme.colors.background }]}>
                      {badgeText}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Animated.View
                style={[
                  styles.labelWrap,
                  {
                    height: labelHeight,
                    opacity: navLabelVisibility,
                    transform: [{ scale: labelScale }],
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  accessibilityElementsHidden={labelsCollapsed}
                  importantForAccessibility={labelsCollapsed ? 'no-hide-descendants' : 'auto'}
                  style={[styles.tabLabel, { color: activeColor }]}
                >
                  {label}
                </Text>
              </Animated.View>
            </Pressable>
          );
        })}
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    overflow: 'visible',
    shadowOffset: { width: 0, height: 4 },
  },
  containerFloating: {
    left: 16,
    right: 16,
    borderRadius: 30,
    borderWidth: 1,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
  },
  containerClassic: {
    left: 0,
    right: 0,
    borderRadius: 0,
    borderTopWidth: 1,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  inner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelWrap: {
    overflow: 'hidden',
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 24,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '900',
  },
});
