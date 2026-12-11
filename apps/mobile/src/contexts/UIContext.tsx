import React, { createContext, useContext, useRef, ReactNode } from 'react';
import { Animated, Platform, Keyboard, AccessibilityInfo } from 'react-native';

interface UIContextProps {
  tabBarTranslateY: Animated.Value;
  /**
   * FloatingNav label-collapse fraction: 1 = labels fully visible,
   * 0 = labels collapsed (icon-only pill). Driven by
   * updateNavLabelVisibilityForScroll from the existing feed scroll stream
   * (see FeedTabContent, which forwards the same events that drive
   * tabBarTranslateY via useFeedScreenLogic.handleScroll).
   */
  navLabelVisibility: Animated.Value;
  updateNavLabelVisibilityForScroll: (contentOffsetY: number) => void;
  isKeyboardVisible: boolean;
  hideTabBar: () => void;
  showTabBar: () => void;
}

const UIContext = createContext<UIContextProps | undefined>(undefined);

/** Accumulated one-direction scroll travel (dp) needed to collapse/expand nav labels. */
const NAV_LABEL_COLLAPSE_THRESHOLD = 60;
/** At/above the top of a list the labels are always restored. */
const NAV_LABEL_TOP_OFFSET = 60;

export function UIProvider({ children }: { children: ReactNode }) {
  const tabBarTranslateY = useRef(new Animated.Value(0)).current;
  const navLabelVisibility = useRef(new Animated.Value(1)).current;

  const [isKeyboardVisible, setIsKeyboardVisible] = React.useState(false);

  // Label-collapse bookkeeping. The updater is called with the raw content
  // offset on every feed scroll event; accumulation lives here so callers
  // (private feed today, any list later) only forward the offset they
  // already pass to the tab-bar hide/show handler.
  const lastLabelScrollOffset = useRef<number | null>(null);
  const accumulatedLabelScroll = useRef(0);
  const navLabelsCollapsed = useRef(false);
  const reduceMotionEnabled = useRef(false);

  React.useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) reduceMotionEnabled.current = enabled;
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        reduceMotionEnabled.current = enabled;
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const animateNavLabels = React.useCallback(
    (toValue: number) => {
      // No existing reduced-motion infra in the app; honour the platform
      // setting by snapping instead of animating when it is on. The value
      // is driven on the JS driver because FloatingNav also interpolates
      // layout (label height, pill padding) from it.
      Animated.timing(navLabelVisibility, {
        toValue,
        duration: reduceMotionEnabled.current ? 0 : 180,
        useNativeDriver: false,
      }).start();
    },
    [navLabelVisibility],
  );

  const setNavLabelsCollapsed = React.useCallback(
    (collapsed: boolean) => {
      if (navLabelsCollapsed.current === collapsed) return;
      navLabelsCollapsed.current = collapsed;
      animateNavLabels(collapsed ? 0 : 1);
    },
    [animateNavLabels],
  );

  const updateNavLabelVisibilityForScroll = React.useCallback(
    (contentOffsetY: number) => {
      const last = lastLabelScrollOffset.current;
      lastLabelScrollOffset.current = contentOffsetY;
      if (last === null) return;

      if (contentOffsetY <= NAV_LABEL_TOP_OFFSET) {
        accumulatedLabelScroll.current = 0;
        setNavLabelsCollapsed(false);
        return;
      }

      const delta = contentOffsetY - last;
      if (delta === 0) return;

      // Accumulate only same-direction travel; a direction change restarts
      // the counter so a jittery reversal cannot collapse/expand early.
      const accumulated = accumulatedLabelScroll.current;
      accumulatedLabelScroll.current =
        Math.sign(delta) === Math.sign(accumulated) ? accumulated + delta : delta;

      if (accumulatedLabelScroll.current >= NAV_LABEL_COLLAPSE_THRESHOLD) {
        setNavLabelsCollapsed(true);
      } else if (accumulatedLabelScroll.current <= -NAV_LABEL_COLLAPSE_THRESHOLD) {
        accumulatedLabelScroll.current = 0;
        setNavLabelsCollapsed(false);
      }
    },
    [setNavLabelsCollapsed],
  );

  React.useEffect(() => {
    const handleShow = () => {
      setIsKeyboardVisible(true);
      tabBarTranslateY.setValue(100);
    };
    const handleHide = () => {
      setIsKeyboardVisible(false);
      tabBarTranslateY.setValue(0);
      // Leaving the keyboard restores the labels too, matching the
      // scroll-up / focus paths in showTabBar.
      setNavLabelsCollapsed(false);
    };

    const subs = [
      Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', handleShow),
      Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', handleHide),
      // Also add willShow for Android if supported to prevent jumps
      ...(Platform.OS === 'android' ? [
        Keyboard.addListener('keyboardWillShow', handleShow),
        Keyboard.addListener('keyboardWillHide', handleHide)
      ] : [])
    ];

    return () => {
      subs.forEach(sub => sub.remove());
    };
  }, [tabBarTranslateY, setNavLabelsCollapsed]);

  const hideTabBar = React.useCallback(() => {
    // Whole-bar slide behaviour is unchanged; labels also collapse so the
    // bar is already icon-only for any caller that hides it without going
    // through updateNavLabelVisibilityForScroll (e.g. govt feed scrolls,
    // which share hideTabBar/showTabBar via useFeedScreenLogic).
    setNavLabelsCollapsed(true);
    Animated.spring(tabBarTranslateY, {
      toValue: 100,
      useNativeDriver: true,
      bounciness: 0,
      speed: 20,
    }).start();
  }, [tabBarTranslateY, setNavLabelsCollapsed]);

  const showTabBar = React.useCallback(() => {
    // Labels return whenever the bar is (re)shown: focus, tab switch, or
    // the scroll-up path in useFeedScreenLogic. Resetting the baseline
    // keeps the next scroll delta measured from the current position.
    lastLabelScrollOffset.current = null;
    accumulatedLabelScroll.current = 0;
    setNavLabelsCollapsed(false);
    Animated.spring(tabBarTranslateY, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 0,
      speed: 20,
    }).start();
  }, [tabBarTranslateY, setNavLabelsCollapsed]);

  return (
    <UIContext.Provider value={{ tabBarTranslateY, navLabelVisibility, updateNavLabelVisibilityForScroll, isKeyboardVisible, hideTabBar, showTabBar }}>
      {children}
    </UIContext.Provider>
  );
}

export function useUI() {
  const context = useContext(UIContext);
  if (context === undefined) {
    throw new Error('useUI must be used within a UIProvider');
  }
  return context;
}
