import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { Image } from 'expo-image';
import { useUITheme } from './theme';
import { BRAND_DOMAINS, getRootDomain } from '@fresherflow/utils';

interface Props {
    /** Company website URL, e.g. "https://google.com" */
    website?: string | null;
    /** Direct URL to the company logo image */
    logoUrl?: string | null;
    /** Application link to extract domain from */
    applyLink?: string | null;
    /** Company name — used to generate initials fallback */
    name: string;
    size?: number;
    isGovernment?: boolean;
}

const FALLBACK_INITIAL = 'C';

/**
 * Single-candidate logo (audit suspect 6 / Wave 2 Task C):
 * resolution picks exactly ONE url — explicit logoUrl, else the
 * government CDN acronym logo, else ONE favicon for the best domain —
 * and expo-image (memory-disk cache) is the only fetcher. There is no
 * candidate waterfall, no per-mount AsyncStorage lookup of a joined
 * candidate key, and no second manual file download after expo-image
 * fetched the bytes. On error (or the Google-globe sentinel) the
 * initial/TCS tile renders; nothing else is probed.
 */
export const CompanyLogo = React.memo(function CompanyLogo({ website, name, logoUrl: explicitLogoUrl, applyLink, size = 40, isGovernment }: Props) {
    const { colors } = useUITheme();
    const [imgError, setImgError] = useState(false);

    const normalizedName = (name || '').toLowerCase().trim();
    const isTcsBrand = normalizedName.includes('tata consultancy services') || normalizedName.includes(' tcs') || normalizedName === 'tcs';

    const isGovDetected = useMemo(() => {
        if (isGovernment) return true;
        const nameClean = normalizedName;
        const hasGovKeyword = nameClean.includes('commission') || nameClean.includes('board') || nameClean.includes('police') || nameClean.includes('railway') || nameClean.includes('air force') || nameClean.includes('navy') || nameClean.includes('army') || nameClean.includes('ministry');
        const hasGovDomain = (website && (website.includes('.gov.in') || website.includes('.nic.in') || website.includes('tgprb.in') || website.includes('cdac.in'))) ||
                             (applyLink && (applyLink.includes('.gov.in') || applyLink.includes('.nic.in') || applyLink.includes('tgprb.in') || applyLink.includes('cdac.in')));
        return !!(hasGovKeyword || hasGovDomain);
    }, [isGovernment, normalizedName, website, applyLink]);

    const primaryUrl = useMemo<string | null>(() => {
        if (explicitLogoUrl) {
            return `${explicitLogoUrl}${explicitLogoUrl.includes('?') ? '&' : '?'}size=80`;
        }

        if (isGovDetected) {
            // Check for acronym in parentheses: e.g. "Railway Recruitment Board (RRB)" -> "rrb"
            const match = name.match(/\(([a-zA-Z\s]+)\)/);
            const acronym = match && match[1] ? match[1].toLowerCase().trim() : null;
            if (acronym && /^[a-z]+$/.test(acronym)) {
                const cdnBase = process.env.NEXT_PUBLIC_CDN_URL || process.env.EXPO_PUBLIC_CDN_URL || 'https://cdn.fresherflow.in';
                return `${cdnBase}/logos/${acronym}.png`;
            }
            // Check if name itself is a short acronym
            const cleanName = name.toLowerCase().trim();
            if (/^[a-z]+$/.test(cleanName) && cleanName.length <= 6) {
                const cdnBase = process.env.NEXT_PUBLIC_CDN_URL || process.env.EXPO_PUBLIC_CDN_URL || 'https://cdn.fresherflow.in';
                return `${cdnBase}/logos/${cleanName}.png`;
            }
            return null;
        }

        const cleanName = normalizedName.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
        const knownDomain = BRAND_DOMAINS[cleanName] ||
            Object.entries(BRAND_DOMAINS).find(([key]) => cleanName.includes(key))?.[1];

        // Single best domain, in priority order: curated BRAND_DOMAINS,
        // then the company website, then the apply link, then the
        // existing single-word name.com heuristic. Only this one domain
        // is ever fetched (Google favicon sz=128: the previous primary
        // candidate; the other favicon services are no longer probed).
        const domain =
            knownDomain ||
            (website ? getRootDomain(website) : null) ||
            (applyLink ? getRootDomain(applyLink) : null) ||
            (!knownDomain && cleanName.length > 2 && cleanName.length < 15 && !cleanName.includes(' ') ? `${cleanName}.com` : null);

        if (!domain) return null;
        return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
    }, [explicitLogoUrl, website, applyLink, name, normalizedName, isGovDetected]);

    // Recycled rows render a different company into the same component:
    // reset the error flag synchronously when the resolved url changes
    // so the previous company's initial-tile cannot bleed through.
    const [prevPrimaryUrl, setPrevPrimaryUrl] = useState<string | null>(primaryUrl);
    if (primaryUrl !== prevPrimaryUrl) {
        setPrevPrimaryUrl(primaryUrl);
        setImgError(false);
    }

    const radius = Math.round(size * 0.25);

    const containerStyle = {
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: '#FFFFFF', // Force white background so transparent logos don't disappear in dark mode
        overflow: 'hidden' as const,
        alignItems: 'center' as const,
        justifyContent: 'center' as const,
        borderWidth: 1,
        borderColor: 'rgba(0, 0, 0, 0.08)',
    };

    const handleLoadError = () => setImgError(true);

    const handleLoad = (e: { source: { width: number; height: number } }) => {
        if (!primaryUrl) return;
        // Google 16px globe sentinel: a miss, not a logo — fall back to
        // the initial tile instead of showing the globe.
        let isGoogle = false;
        try {
            const host = new URL(primaryUrl).hostname.toLowerCase();
            isGoogle = host === 'google.com' || host.endsWith('.google.com');
        } catch { /* URL parse failed — treat as non-Google host */ }
        if (e.source.width <= 16 && isGoogle) {
            setImgError(true);
        }
    };

    if (primaryUrl && !imgError) {
        return (
            <View style={containerStyle}>
                <Image
                    source={{ uri: primaryUrl }}
                    style={{ width: size, height: size }}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    recyclingKey={primaryUrl}
                    onError={handleLoadError}
                    onLoad={handleLoad}
                />
            </View>
        );
    }

    if (isTcsBrand) {
        return (
            <View style={[containerStyle, { backgroundColor: '#005a9c', borderColor: '#005a9c' }]}>
                <Text style={{ color: '#fff', fontSize: Math.round(size * 0.3), fontWeight: '900' }}>TCS</Text>
            </View>
        );
    }

    return (
        <View style={[containerStyle, { backgroundColor: colors.surfaceMuted || colors.surface }]}>
            <Text style={{
                color: colors.primary,
                fontSize: Math.round(size * 0.4),
                fontWeight: '900'
            }}>
                {name ? name.charAt(0).toUpperCase() : FALLBACK_INITIAL}
            </Text>
        </View>
    );
});
