import { useState, useRef, useCallback } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useUI } from '@/contexts/UIContext';

interface ScrollTrackerOptions {
  threshold?: number;
  scrollUpRequired?: number;
  hideShowTabBar?: boolean;
  onScrollPropagation?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

export function useScrollTracker(options: ScrollTrackerOptions = {}) {
  const {
    threshold = 1200,
    scrollUpRequired = 200,
    hideShowTabBar = false,
    onScrollPropagation
  } = options;

  const [showScrollTop, setShowScrollTop] = useState(false);
  // Mirrors showScrollTop so the scroll handler can decide whether a state
  // write is needed without depending on the render closure.
  const showScrollTopRef = useRef(false);
  const scrollOffset = useRef(0);
  const maxScrollY = useRef(0);
  const isTabBarVisible = useRef(true);
  const { hideTabBar, showTabBar } = useUI();

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const setShowScrollTopIfChanged = (next: boolean) => {
      if (showScrollTopRef.current === next) return;
      showScrollTopRef.current = next;
      setShowScrollTop(next);
    };

    const currentOffset = event.nativeEvent.contentOffset.y;

    // Bail out before doing any work: this handler runs on every scroll frame,
    // and a state write here re-renders the whole FlashList while it scrolls.
    const delta = currentOffset - scrollOffset.current;
    if (Math.abs(delta) < 8) return;

    const direction = delta > 0 ? 'down' : 'up';

    // 1. Scroll-to-top button visibility calculation (using peak tracking)
    if (currentOffset <= 0) {
      maxScrollY.current = 0;
      setShowScrollTopIfChanged(false);
    } else if (direction === 'down') {
      maxScrollY.current = Math.max(maxScrollY.current, currentOffset);
      setShowScrollTopIfChanged(false);
    } else {
      const scrolledUpDistance = maxScrollY.current - currentOffset;
      const shouldShow = currentOffset > threshold && scrolledUpDistance > scrollUpRequired;
      setShowScrollTopIfChanged(shouldShow);
    }

    // 2. Tab bar visibility calculation
    if (hideShowTabBar) {
      if (Math.abs(currentOffset - scrollOffset.current) > 20) {
        if (direction === 'down' && currentOffset > 100 && isTabBarVisible.current) {
          isTabBarVisible.current = false;
          hideTabBar();
        } else if ((direction === 'up' || currentOffset < 50) && !isTabBarVisible.current) {
          isTabBarVisible.current = true;
          showTabBar();
        }
      }
    }

    scrollOffset.current = currentOffset;

    if (onScrollPropagation) {
      onScrollPropagation(event);
    }
  }, [threshold, scrollUpRequired, hideShowTabBar, onScrollPropagation, hideTabBar, showTabBar]);

  return {
    showScrollTop,
    handleScroll,
    scrollOffset,
    maxScrollY,
  };
}
