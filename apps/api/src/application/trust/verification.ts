/**
 * Phase 14 - trust verification pipeline.
 *
 * One entry point per signal, one audit trail per decision:
 *
 *   - verifyLink: HEAD/GET the listing URL with an SSRF guard (new URL +
 *     protocol/hostname checks, private-IP rejection, redirect re-validation,
 *     timeout, size cap). Records linkHealth + lastVerifiedAt timestamps.
 *   - verifyOfficialSource: ATS/official-domain check via domainReputation.
 *     Records officialSourceVerified + sourceLastCheckedAt on
 *     GovernmentJobDetails or the opportunity trust fields for other kinds.
 *   - applyCommunityReport: duplicate/broken-link/suspicious submissions move
 *     the listing to COMMUNITY_REPORTED (never directly to REJECTED — a
 *     report is a claim, and claims need moderator review).
 *   - moderatorReview: the only path to VERIFIED / FLAGGED / REJECTED on a
 *     listing. Writes reviewedByUserId + reviewedAt timestamps and clamps the
 *     trust score.
 *
 * Every mutation writes reviewedAt/lastVerifiedAt (or the event verification
 * timestamps) so "when was this decided" is always answerable. Detailed
 * errors are logged server-side with the hostname only; callers get a generic
 * verdict so upstream URL shapes never leak into admin UI strings.
 */

import { lookup } from 'node:dns/promises';
import prisma from '../../infrastructure/database/prisma';
import { logger } from '@fresherflow/utils';
import { domainTierForLink, hostnameForLog } from './domainReputation';
import {
    assertListingTrust,
    canTransitionTrust,
    clampTrustScore,
    trustScoreDelta,
    type ListingTrust,
} from './trustState';

const VERIFY_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

function isPrivateIpv4(hostname: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
    if (!match) return false;
    const [a, b] = [Number(match[1]), Number(match[2])];
    if (a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true;
    if (a === 169 && b === 254) return true;
    if (a === 0 || a >= 224) return true;
    return false;
}

// Fix: Bug 1 — shared-validator check. The shared ingestion guard is
// assertSafeEndpoint in application/ingestion/safeFetch.ts (used by
// ingestion/sources.ts; it is not in @fresherflow/utils). Its coverage differs
// from what verification needs, so it is not imported here:
//   - it requires https (http only for loopback outside production), while
//     link verification has always allowed http and https — importing it would
//     change outcomes for currently-allowed http targets;
//   - its isPrivateIpv6 is prefix-based: fe80* only (misses fe80::/10 edges
//     such as febf::), /^f[cd]/ for unique-local, no ff00::/8 multicast, and
//     IPv4-mapped only in dotted form /^::ffff:a.b.c.d$/ (misses the hex form
//     ::ffff:7f00:1 that Node URL normalisation produces, and expanded forms);
//   - it performs no DNS resolution, so a public name resolving to a private
//     address passes.
// The missing parts are implemented below in this guard: proper IPv6 group
// expansion, the full listed ranges, and DNS-resolution validation.

// Fix: Bug 2 — empty/whitespace-only strings count as absent when selecting a
// link. Null/undefined keep the old fallback behaviour; a non-string,
// non-nullish value is returned as-is exactly as the old ?? selection did.
function firstNonBlankLink(...values: unknown[]): string | null {
    for (const value of values) {
        if (typeof value === 'string') {
            if (value.trim()) return value;
            continue;
        }
        if (value === null || value === undefined) continue;
        return value as string;
    }
    return null;
}

export type ResolveAddresses = (hostname: string) => Promise<string[]>;

async function defaultResolveAddresses(hostname: string): Promise<string[]> {
    const records = await lookup(hostname, { all: true });
    return records.map((record) => record.address);
}

function parseIpv6Groups(rawHost: string): number[] | null {
    let host = rawHost.trim().toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    const zoneIndex = host.indexOf('%');
    if (zoneIndex !== -1) host = host.slice(0, zoneIndex);
    if (!host.includes(':') || host.length > 64) return null;
    if (host.includes('.')) {
        const lastColon = host.lastIndexOf(':');
        const ipv4Part = host.slice(lastColon + 1);
        const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipv4Part);
        if (!octets) return null;
        const [w, x, y, z] = [Number(octets[1]), Number(octets[2]), Number(octets[3]), Number(octets[4])];
        if (w > 255 || x > 255 || y > 255 || z > 255) return null;
        host = `${host.slice(0, lastColon + 1)}${((w << 8) | x).toString(16)}:${((y << 8) | z).toString(16)}`;
    }
    const parseSide = (side: string): number[] | null => {
        if (!side) return [];
        const groups: number[] = [];
        for (const part of side.split(':')) {
            if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
            groups.push(Number.parseInt(part, 16));
        }
        return groups;
    };
    const halves = host.split('::');
    if (halves.length === 1) {
        const groups = parseSide(halves[0]);
        return groups && groups.length === 8 ? groups : null;
    }
    if (halves.length !== 2) return null;
    const left = parseSide(halves[0]);
    const right = parseSide(halves[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isPrivateIpv6(hostname: string): boolean {
    const groups = parseIpv6Groups(hostname);
    // Fail closed on an unparseable colon-bearing literal from a resolver/URL.
    if (!groups) return hostname.includes(':');
    if (groups.every((group) => group === 0)) return true; // :: unspecified
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true; // ::1
    if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((groups[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
    if ((groups[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    // IPv4-mapped ::ffff:a.b.c.d (and hex/expanded equivalents): delegate to IPv4 ranges.
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
        const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
        return isPrivateIpv4(ipv4);
    }
    return false;
}

function isIpLiteral(hostname: string): boolean {
    const host = hostname.trim().toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) return true;
    if (host.includes(':')) return true;
    return /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host);
}

function isValidIpAddress(address: string): boolean {
    const trimmed = address.trim();
    if (trimmed.includes(':')) return parseIpv6Groups(trimmed) !== null;
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(trimmed);
    if (!match) return false;
    return match.slice(1).every((octet) => Number(octet) <= 255);
}

function isPrivateAddress(address: string): boolean {
    const trimmed = address.trim().toLowerCase();
    if (trimmed.includes(':')) return isPrivateIpv6(trimmed);
    return isPrivateIpv4(trimmed);
}

async function assertSafeVerifyTarget(rawUrl: string, resolveAddresses: ResolveAddresses): Promise<URL> {
    let url: URL;
    try {
        url = new URL(rawUrl.trim());
    } catch {
        throw new Error('Listing link is not a valid absolute URL');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('Listing link must use http or https');
    }
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
        throw new Error('Listing link resolves to a blocked host');
    }
    if (isPrivateIpv4(hostname) || isPrivateIpv6(hostname)) {
        throw new Error('Listing link resolves to a private address');
    }
    if (url.username || url.password) throw new Error('Listing link must not contain credentials');
    // Fix: Bug 1 — DNS names are resolved and EVERY address must be public.
    // IP literals skip DNS (already checked above). Resolution failure / an
    // empty or invalid result throws like any other blocked target, so
    // verifyLink keeps its existing RETRYING-with-failures-unchanged outcome.
    if (!isIpLiteral(hostname)) {
        let addresses: string[];
        try {
            addresses = await resolveAddresses(hostname);
        } catch {
            throw new Error('Listing link resolves to a blocked host');
        }
        if (!addresses || addresses.length === 0) {
            throw new Error('Listing link resolves to a blocked host');
        }
        for (const address of addresses) {
            if (typeof address !== 'string' || !isValidIpAddress(address) || isPrivateAddress(address)) {
                throw new Error('Listing link resolves to a private address');
            }
        }
    }
    return url;
}

export type LinkVerdict = 'HEALTHY' | 'BROKEN' | 'RETRYING' | 'SKIPPED';

async function pingTarget(
    rawUrl: string,
    fetchImpl: typeof fetch = fetch,
    resolveAddresses: ResolveAddresses = defaultResolveAddresses
): Promise<'HEALTHY' | 'SOFT_FAIL' | 'HARD_FAIL'> {
    let current = rawUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        // Fix: Bug 1 — re-validates every hop (incl. redirect targets) with the async DNS-aware guard.
        const url = await assertSafeVerifyTarget(current, resolveAddresses);
        const timeout = AbortSignal.timeout(VERIFY_TIMEOUT_MS);
        let response: Response;
        try {
            response = await fetchImpl(url.toString(), {
                method: 'HEAD',
                signal: timeout,
                redirect: 'manual',
                headers: { 'user-agent': 'FresherFlow-VerificationBot/1.0' },
            });
        } catch {
            return 'SOFT_FAIL';
        }
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            if (!location) return 'SOFT_FAIL';
            current = new URL(location, url).toString();
            continue;
        }
        if (response.ok) return 'HEALTHY';
        if (response.status === 404 || response.status === 410) return 'HARD_FAIL';
        if (response.status === 401 || response.status === 429 || response.status >= 500) return 'SOFT_FAIL';
        return 'HARD_FAIL';
    }
    return 'SOFT_FAIL';
}

export async function verifyLink(
    opportunityId: string,
    options: { fetchImpl?: typeof fetch; resolveAddresses?: ResolveAddresses } = {}
): Promise<{ verdict: LinkVerdict; failures: number }> {
    const opportunity = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true, applyLink: true, sourceLink: true, verificationFailures: true, trustScore: true, trustLevel: true },
    });
    if (!opportunity) throw new Error('Opportunity not found');

    // Fix: Bug 2 — empty/whitespace applyLink no longer shadows a valid sourceLink.
    const target = firstNonBlankLink(opportunity.applyLink, opportunity.sourceLink);
    if (!target) {
        await prisma.opportunity.update({
            where: { id: opportunityId },
            data: { linkHealth: 'RETRYING', lastVerifiedAt: new Date(), lastVerified: new Date() },
        });
        return { verdict: 'SKIPPED', failures: opportunity.verificationFailures ?? 0 };
    }

    let result: 'HEALTHY' | 'SOFT_FAIL' | 'HARD_FAIL';
    try {
        result = await pingTarget(target, options.fetchImpl ?? fetch, options.resolveAddresses ?? defaultResolveAddresses);
    } catch (error) {
        logger.error('Trust link verification blocked', { host: hostnameForLog(target) });
        void error;
        await prisma.opportunity.update({
            where: { id: opportunityId },
            data: { linkHealth: 'RETRYING', lastVerifiedAt: new Date(), lastVerified: new Date() },
        });
        return { verdict: 'RETRYING', failures: opportunity.verificationFailures ?? 0 };
    }

    if (result === 'HEALTHY') {
        await prisma.opportunity.update({
            where: { id: opportunityId },
            data: { linkHealth: 'HEALTHY', verificationFailures: 0, lastVerifiedAt: new Date(), lastVerified: new Date() },
        });
        return { verdict: 'HEALTHY', failures: 0 };
    }

    const failures = (opportunity.verificationFailures ?? 0) + 1;
    const broken = failures >= 5;
    const nextScore = clampTrustScore((opportunity.trustScore ?? 50) + trustScoreDelta('broken_link'));
    await prisma.opportunity.update({
        where: { id: opportunityId },
        data: {
            linkHealth: broken ? 'BROKEN' : 'RETRYING',
            verificationFailures: failures,
            lastVerifiedAt: new Date(),
            lastVerified: new Date(),
            trustScore: nextScore,
            ...(broken ? { trustLevel: 'FLAGGED' as ListingTrust } : {}),
        },
    });
    logger.error('Trust link check failed', { host: hostnameForLog(target), failures });
    return { verdict: broken ? 'BROKEN' : 'RETRYING', failures };
}

export async function verifyOfficialSource(opportunityId: string): Promise<{ official: boolean; tier: string }> {
    const opportunity = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true, applyLink: true, sourceLink: true, trustScore: true, trustLevel: true, governmentJobDetails: { select: { opportunityId: true } } },
    });
    if (!opportunity) throw new Error('Opportunity not found');

    // Fix: Bug 2 — empty/whitespace applyLink no longer shadows a valid sourceLink.
    const tier = domainTierForLink(firstNonBlankLink(opportunity.applyLink, opportunity.sourceLink));
    const official = tier === 'official_ats';

    if (official) {
        // Fix: Bug 3a — do not re-apply +25 when the listing is already VERIFIED.
        // Guard choice: trustLevel === 'VERIFIED' is the only existing state that
        // signals "official delta already applied / verified". This path never
        // writes trustLevel (moderatorReview is the only path to VERIFIED per
        // routes/admin/trust.ts), so no new column/flag is invented here.
        // Timestamps and the govt stamp below still update exactly as today.
        const alreadyVerified = opportunity.trustLevel === 'VERIFIED';
        const nextScore = alreadyVerified
            ? clampTrustScore(opportunity.trustScore ?? 50)
            : clampTrustScore((opportunity.trustScore ?? 50) + trustScoreDelta('official_verified'));
        if (opportunity.governmentJobDetails) {
            // Fix: Bug 3c — the two govt-path writes run in one transaction so a
            // failure of the second cannot leave the +25 persisted; a retry after
            // rollback then cannot double-count. Error propagates as today.
            await prisma.$transaction(async (tx) => {
                await tx.opportunity.update({
                    where: { id: opportunityId },
                    data: { trustScore: nextScore, lastVerifiedAt: new Date(), lastVerified: new Date() },
                });
                await tx.governmentJobDetails.update({
                    where: { opportunityId },
                    data: { officialSourceVerified: true, sourceLastCheckedAt: new Date() },
                });
            });
        } else {
            await prisma.opportunity.update({
                where: { id: opportunityId },
                data: { trustScore: nextScore, lastVerifiedAt: new Date(), lastVerified: new Date() },
            });
        }
    } else if (opportunity.governmentJobDetails) {
        await prisma.governmentJobDetails.update({
            where: { opportunityId },
            data: { sourceLastCheckedAt: new Date() },
        });
    }
    return { official, tier };
}

export type CommunitySignal = 'broken_link' | 'duplicate' | 'suspicious' | 'incorrect' | 'closed';

export async function applyCommunityReport(
    opportunityId: string,
    signal: CommunitySignal
): Promise<{ trustLevel: ListingTrust; trustScore: number }> {
    const opportunity = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true, trustLevel: true, trustScore: true },
    });
    if (!opportunity) throw new Error('Opportunity not found');

    const delta =
        signal === 'broken_link'
            ? trustScoreDelta('broken_link')
            : signal === 'duplicate'
              ? trustScoreDelta('duplicate')
              : signal === 'suspicious'
                ? trustScoreDelta('suspicious')
                : trustScoreDelta('community_report');
    const nextScore = clampTrustScore((opportunity.trustScore ?? 50) + delta);
    // A report is a claim, not a verdict: move to COMMUNITY_REPORTED for the
    // moderator queue, never straight to REJECTED.
    const nextLevel: ListingTrust =
        opportunity.trustLevel === 'VERIFIED' || opportunity.trustLevel === 'UNVERIFIED'
            ? 'COMMUNITY_REPORTED'
            : (opportunity.trustLevel as ListingTrust);

    const updated = await prisma.opportunity.update({
        where: { id: opportunityId },
        data: { trustLevel: nextLevel, trustScore: nextScore },
        select: { trustLevel: true, trustScore: true },
    });
    return { trustLevel: updated.trustLevel as ListingTrust, trustScore: updated.trustScore };
}

export async function moderatorReview(
    opportunityId: string,
    verdict: string,
    reviewerUserId: string
): Promise<{ trustLevel: ListingTrust; trustScore: number }> {
    const level = assertListingTrust(verdict);
    const opportunity = await prisma.opportunity.findUnique({
        where: { id: opportunityId },
        select: { id: true, trustLevel: true, trustScore: true },
    });
    if (!opportunity) throw new Error('Opportunity not found');
    if (!canTransitionTrust(opportunity.trustLevel as ListingTrust, level)) {
        throw new Error(`Cannot transition listing trust from ${opportunity.trustLevel} to ${level}`);
    }

    // Fix: Bug 3b — same-level review is a score no-op (delta 0); canTransitionTrust
    // still allows from===to, and reviewer/timestamp writes below are preserved as today.
    const delta =
        level === (opportunity.trustLevel as ListingTrust)
            ? 0
            : level === 'VERIFIED'
              ? trustScoreDelta('moderator_verified')
              : level === 'REJECTED'
                ? trustScoreDelta('rejected')
                : level === 'FLAGGED'
                  ? trustScoreDelta('suspicious')
                  : 0;
    const updated = await prisma.opportunity.update({
        where: { id: opportunityId },
        data: {
            trustLevel: level,
            trustScore: clampTrustScore((opportunity.trustScore ?? 50) + delta),
            reviewedByUserId: reviewerUserId,
            reviewedAt: new Date(),
        },
        select: { trustLevel: true, trustScore: true },
    });
    return { trustLevel: updated.trustLevel as ListingTrust, trustScore: updated.trustScore };
}
