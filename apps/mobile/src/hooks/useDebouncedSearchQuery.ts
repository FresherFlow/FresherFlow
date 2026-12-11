import { useEffect, useState } from 'react';

/**
 * Trailing debounce for a search string, shared by useExplore and
 * useGovtExplore. Both previously debounced 300ms after the last
 * keystroke — useExplore via lodash.debounce, useGovtExplore via
 * setTimeout — with identical observable behaviour: the returned
 * value updates `delay` ms after the last change and any pending
 * update is dropped on change or unmount.
 */
export function useDebouncedSearchQuery(searchQuery: string, delay = 300): string {
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), delay);
    return () => clearTimeout(t);
  }, [searchQuery, delay]);

  return debouncedSearchQuery;
}