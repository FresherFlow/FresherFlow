import { useCallback, useRef } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import type { FlashListRef } from '@shopify/flash-list';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useScrollTracker } from '@/hooks/useScrollTracker';

/**
 * Scroll-to-top wiring shared verbatim by FeedTabContent (private feed)
 * and GovtFeedTabContent (government feed): identical tracker params,
 * identical >2000 instant-jump threshold, identical navigation
 * scroll-to-top registration.
 *
 * The two explore screens pass `{ hideShowTabBar: true }`, exactly as
 * their previous inline useScrollTracker calls did; feed screens omit
 * it and keep the default tab-bar behaviour.
 */
export function useFeedListScroll<T>(
  onScrollPropagation?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void,
  options?: { hideShowTabBar?: boolean }
) {
  const listRef = useRef<FlashListRef<T>>(null);

  const { showScrollTop, handleScroll: localHandleScroll, scrollOffset } = useScrollTracker({
    threshold: 1200,
    scrollUpRequired: 200,
    hideShowTabBar: options?.hideShowTabBar,
    onScrollPropagation
  });

  const smoothScrollToTop = useCallback(() => {
    if (!listRef.current) return;
    if (scrollOffset.current > 2000) {
      listRef.current.scrollToOffset({ offset: 0, animated: false });
    } else {
      listRef.current.scrollToOffset({ offset: 0, animated: true });
    }
  }, []);

  const scrollToTopRef = useRef({ scrollToTop: smoothScrollToTop });
  useScrollToTop(scrollToTopRef);

  return { listRef, showScrollTop, localHandleScroll, scrollOffset, smoothScrollToTop };
}
