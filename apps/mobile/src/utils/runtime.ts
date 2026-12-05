function normalizeUrl(value: string | undefined, fallback: string): string {
    const raw = (value || '').trim();
    if (!raw) return fallback;
    try {
        return new URL(raw).origin.replace(/\/+$/, '');
    } catch {
        try {
            return new URL(`https://${raw}`).origin.replace(/\/+$/, '');
        } catch {
            return fallback;
        }
    }
}

function normalizePrefixList(value: string | undefined, fallback: string[]): string[] {
    const raw = (value || '').trim();
    if (!raw) return fallback;
    return raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => normalizeUrl(item, item));
}

import Constants from 'expo-constants';
import { EXPO_LINKING_PREFIXES, EXPO_SITE_URL, IS_STAGING } from '@/config/publicEnv';

export const MOBILE_SITE_URL = normalizeUrl(
    EXPO_SITE_URL,
    (IS_STAGING || Constants.expoConfig?.extra?.appEnv === 'staging')
      ? 'https://staging.fresherflow.in'
      : 'https://fresherflow.in'
);

export const MOBILE_LINKING_PREFIXES = normalizePrefixList(
    EXPO_LINKING_PREFIXES,
    [MOBILE_SITE_URL]
);
