import { beforeEach, describe, expect, it, vi } from 'vitest';

// Suite for application/trust/verification.ts (Phase 14).
// Seams under test (public exports only):
//   verifyLink(id, { fetchImpl, resolveAddresses })  - SSRF guard + HEAD ping + failure accounting
//   verifyOfficialSource(id)       - ATS tier -> trust bump / govt timestamps
//   applyCommunityReport(id, sig)  - report -> COMMUNITY_REPORTED, never REJECTED
//   moderatorReview(id, verdict)   - only path to VERIFIED / FLAGGED / REJECTED
// Prisma is mocked at the infrastructure/database/prisma boundary (same seam
// as ingestion-run-pipeline.test.ts). Expected scores are literals derived
// from the documented trustState deltas, not recomputed via the code under test:
//   official_verified +25, moderator_verified +15, broken_link -15,
//   duplicate -5, suspicious -20, rejected -30, community_report -10, clamp 0..100.

const prismaMock = vi.hoisted(() => ({
    opportunity: {
        findUnique: vi.fn(),
        update: vi.fn(),
    },
    governmentJobDetails: {
        update: vi.fn(),
    },
    // Fix: Bug 3c — govt official path must run inside $transaction.
    $transaction: vi.fn(),
}));

vi.mock('../infrastructure/database/prisma', () => ({
    default: prismaMock,
    prisma: prismaMock,
}));

const loggerMock = vi.hoisted(() => ({
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
}));

vi.mock('@fresherflow/utils', () => ({
    logger: loggerMock,
}));

import {
    applyCommunityReport,
    moderatorReview,
    verifyLink,
    verifyOfficialSource,
} from '../application/trust/verification';

// Fix: Bug 1 — DNS seam. Existing fixtures inject a public resolver so no test does real DNS/network.
const publicResolveAddresses = vi.fn(async (_hostname: string) => ['93.184.216.34']);

function oppRow(overrides: Record<string, unknown> = {}) {
    return {
        id: 'opp-1',
        applyLink: 'https://acme.com/jobs/backend-engineer',
        sourceLink: 'https://acme.com/careers/backend-engineer',
        verificationFailures: 0,
        trustScore: 50,
        trustLevel: 'UNVERIFIED',
        governmentJobDetails: null,
        ...overrides,
    };
}

function stubPrisma() {
    prismaMock.opportunity.update.mockImplementation(
        async (args: { data: Record<string, unknown> }) => ({
            trustLevel: args.data.trustLevel,
            trustScore: args.data.trustScore,
        }),
    );
    prismaMock.governmentJobDetails.update.mockResolvedValue({});
    // Fix: Bug 3c — $transaction hands the callback the same mock as tx (same pattern as community/ingestion-retry suites).
    prismaMock.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(prismaMock));
    publicResolveAddresses.mockImplementation(async (_hostname: string) => ['93.184.216.34']);
}

function updateData() {
    expect(prismaMock.opportunity.update).toHaveBeenCalledTimes(1);
    return prismaMock.opportunity.update.mock.calls[0][0].data as Record<string, unknown>;
}

function fetchReturning(response: Response) {
    return vi.fn(async () => response) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

function fetchRejecting() {
    return vi.fn(async () => {
        throw new Error('socket hang up');
    }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

beforeEach(() => {
    vi.clearAllMocks();
    stubPrisma();
});

describe('verifyLink', () => {
    it('throws when the opportunity does not exist', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(null);
        await expect(verifyLink('missing', { fetchImpl: fetchReturning(new Response(null, { status: 200 })), resolveAddresses: publicResolveAddresses }))
            .rejects.toThrow('Opportunity not found');
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('skips without fetching when neither link is set, preserving the failure count', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: null, sourceLink: null, verificationFailures: 3 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'SKIPPED', failures: 3 });
        expect(fetchImpl).not.toHaveBeenCalled();
        const data = updateData();
        expect(data).toMatchObject({ linkHealth: 'RETRYING' });
        expect(data.lastVerifiedAt).toBeInstanceOf(Date);
        expect(data.lastVerified).toBeInstanceOf(Date);
        expect('verificationFailures' in data).toBe(false);
        expect('trustScore' in data).toBe(false);
    });

    it('reports zero failures on skip when verificationFailures is null', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: null, sourceLink: null, verificationFailures: null }),
        );
        const result = await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 200 })), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'SKIPPED', failures: 0 });
    });

    it('marks HEALTHY on a 200 HEAD and resets the failure counter without touching trustScore', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 4, trustScore: 20 }));
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://acme.com/jobs/backend-engineer',
            expect.objectContaining({
                method: 'HEAD',
                redirect: 'manual',
                headers: { 'user-agent': 'FresherFlow-VerificationBot/1.0' },
            }),
        );
        const data = updateData();
        expect(data).toMatchObject({ linkHealth: 'HEALTHY', verificationFailures: 0 });
        expect(data.lastVerifiedAt).toBeInstanceOf(Date);
        expect('trustScore' in data).toBe(false);
        expect('trustLevel' in data).toBe(false);
    });

    it('falls back to sourceLink when applyLink is null', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: null, sourceLink: 'https://acme.com/careers/from-source' }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://acme.com/careers/from-source',
            expect.objectContaining({ method: 'HEAD' }),
        );
    });

    // Fix: Bug 2 — empty-string applyLink must not block sourceLink fallback (was SKIPPED via ??).
    it('falls back to sourceLink when applyLink is an empty string', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: '', sourceLink: 'https://acme.com/careers/from-source' }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://acme.com/careers/from-source',
            expect.objectContaining({ method: 'HEAD' }),
        );
    });

    it('falls back to sourceLink when applyLink is whitespace-only', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: '   ', sourceLink: 'https://acme.com/careers/from-source' }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledWith(
            'https://acme.com/careers/from-source',
            expect.objectContaining({ method: 'HEAD' }),
        );
    });

    it('skips without fetching when both links are blank strings', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: '', sourceLink: '  ', verificationFailures: 3 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'SKIPPED', failures: 3 });
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('follows a redirect to a healthy final URL, resolving a relative Location', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow());
        const fetchImpl = vi
            .fn()
            .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/final' } }))
            .mockResolvedValueOnce(new Response(null, { status: 200 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(fetchImpl.mock.calls[1][0]).toBe('https://acme.com/final');
    });

    it('treats a redirect loop past the hop cap as a soft failure (one increment, score -15)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 1, trustScore: 60 }));
        const fetchImpl = vi.fn(async () =>
            new Response(null, { status: 302, headers: { location: 'https://acme.com/loop' } }),
        ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        // hop 0..3 inclusive: 3 redirects allowed, the 4th request exhausts the budget.
        expect(fetchImpl).toHaveBeenCalledTimes(4);
        expect(updateData()).toMatchObject({ linkHealth: 'RETRYING', verificationFailures: 2, trustScore: 45 });
    });

    it('treats a redirect without a Location header as a soft failure', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 0, trustScore: 50 }));
        const result = await verifyLink('opp-1', {
            fetchImpl: fetchReturning(new Response(null, { status: 302 })),
            resolveAddresses: publicResolveAddresses,
        });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 1 });
        expect(updateData()).toMatchObject({ verificationFailures: 1, trustScore: 35 });
    });

    it('counts a 503 as a soft failure: failures +1, score -15, still RETRYING below the threshold', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 2, trustScore: 60 }));
        const result = await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 503 })), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 3 });
        const data = updateData();
        expect(data).toMatchObject({ linkHealth: 'RETRYING', verificationFailures: 3, trustScore: 45 });
        expect('trustLevel' in data).toBe(false);
    });

    it('counts a network rejection from fetch as a soft failure', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 0, trustScore: 50 }));
        const result = await verifyLink('opp-1', { fetchImpl: fetchRejecting(), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 1 });
        expect(updateData()).toMatchObject({ verificationFailures: 1, trustScore: 35 });
    });

    it('uses null-safe defaults for the failure increment (null failures -> 1, null score -> 50-15=35)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ verificationFailures: null, trustScore: null }),
        );
        const result = await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 500 })), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 1 });
        expect(updateData()).toMatchObject({ verificationFailures: 1, trustScore: 35 });
    });

    it('clamps the deducted score at 0', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 0, trustScore: 10 }));
        await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 500 })), resolveAddresses: publicResolveAddresses });
        expect(updateData()).toMatchObject({ trustScore: 0 });
    });

    it('marks BROKEN and FLAGGED exactly at the 5th failure (404 hard fail)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 4, trustScore: 50 }));
        const result = await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 404 })), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'BROKEN', failures: 5 });
        expect(updateData()).toMatchObject({
            linkHealth: 'BROKEN',
            verificationFailures: 5,
            trustLevel: 'FLAGGED',
            trustScore: 35,
        });
    });

    it('does not flag before the 5th failure when the 4th failure lands', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 3, trustScore: 50 }));
        const result = await verifyLink('opp-1', { fetchImpl: fetchReturning(new Response(null, { status: 410 })), resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 4 });
        const data = updateData();
        expect(data).toMatchObject({ linkHealth: 'RETRYING', verificationFailures: 4 });
        expect('trustLevel' in data).toBe(false);
    });
});

describe('verifyLink SSRF guard (blocked targets never reach fetch)', () => {
    const blockedTargets: Array<[string, string]> = [
        ['private 192.168.x.x', 'http://192.168.1.10/jobs'],
        ['private 10.x.x.x', 'http://10.0.0.5/jobs'],
        ['private 172.16-31.x.x', 'http://172.31.255.1/jobs'],
        ['loopback 127.x.x.x', 'http://127.0.0.1/admin'],
        ['link-local cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
        ['0.x.x.x', 'http://0.0.0.0/jobs'],
        ['multicast 224+', 'http://224.0.0.1/jobs'],
        ['ipv6 loopback', 'http://[::1]/jobs'],
        // Fix: Bug 1 — IPv6 literals beyond ::1 previously passed the guard.
        ['ipv6 unspecified', 'http://[::]/jobs'],
        ['ipv6 link-local fe80::/10', 'http://[fe80::1]/jobs'],
        ['ipv6 link-local febf::/10 edge', 'http://[febf::1]/jobs'],
        ['ipv6 unique-local fd00::/7', 'http://[fd00::1]/jobs'],
        ['ipv6 unique-local fc00::/7', 'http://[fc00::1]/jobs'],
        ['ipv6 multicast ff00::/8', 'http://[ff02::1]/jobs'],
        ['ipv4-mapped dotted loopback', 'http://[::ffff:127.0.0.1]/jobs'],
        ['ipv4-mapped hex loopback', 'http://[::ffff:7f00:1]/jobs'],
        ['ipv4-mapped expanded loopback', 'http://[0:0:0:0:0:ffff:7f00:1]/jobs'],
        ['localhost', 'http://localhost:3000/jobs'],
        ['.local host', 'http://printer.local/jobs'],
        ['.internal host', 'http://service.internal/jobs'],
        ['credentials in URL', 'https://user:secret@acme.com/jobs'],
        ['non-http scheme', 'ftp://acme.com/jobs'],
        ['not a url', 'not-a-url'],
    ];

    it.each(blockedTargets)('blocks %s: RETRYING, failures unchanged, fetch never called', async (_label, url) => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: url, verificationFailures: 2, trustScore: 50 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).not.toHaveBeenCalled();
        const data = updateData();
        expect(data).toMatchObject({ linkHealth: 'RETRYING' });
        expect('verificationFailures' in data).toBe(false);
        expect('trustScore' in data).toBe(false);
    });

    it('allows the public address just outside the 172.16/12 private range', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ applyLink: 'http://172.32.0.1/jobs' }));
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('re-validates redirect targets: a redirect into a private address is blocked before the second fetch', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 2, trustScore: 50 }));
        const fetchImpl = vi.fn(async () =>
            new Response(null, { status: 302, headers: { location: 'http://192.168.1.10/internal' } }),
        ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect('verificationFailures' in updateData()).toBe(false);
    });

    // Fix: Bug 1 — public literals must not be over-blocked, and IP literals skip DNS entirely.
    it('allows a public IPv6 literal and does not consult the resolver', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ applyLink: 'http://[2606:4700:4700::1111]/jobs' }));
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string) => ['10.0.0.1']);
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(resolveAddresses).not.toHaveBeenCalled();
    });

    it('allows an IPv4-mapped public address (mapped check delegates to the IPv4 ranges)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ applyLink: 'http://[::ffff:8.8.8.8]/jobs' }));
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'HEALTHY', failures: 0 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    // Fix: Bug 1 — DNS names resolving to private/reserved addresses are blocked before fetch.
    it('blocks a DNS name resolving to a private IPv4 address: RETRYING, failures unchanged, fetch never called', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://acme.com/jobs/backend-engineer', verificationFailures: 2, trustScore: 50 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string) => ['10.0.0.5']);
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(resolveAddresses).toHaveBeenCalledWith('acme.com');
        expect(fetchImpl).not.toHaveBeenCalled();
        expect('verificationFailures' in updateData()).toBe(false);
        expect('trustScore' in updateData()).toBe(false);
    });

    it('blocks a DNS name when ANY resolved address is private, even alongside a public one', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://acme.com/jobs/backend-engineer', verificationFailures: 2 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string) => ['93.184.216.34', '192.168.1.10']);
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it.each([
        ['link-local IPv6', 'fe80::1'],
        ['unique-local IPv6', 'fd00::1'],
        ['multicast IPv6', 'ff02::1'],
        ['loopback IPv6', '::1'],
        ['ipv4-mapped hex loopback', '::ffff:7f00:1'],
    ])('blocks a DNS name resolving to %s', async (_label, address) => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://acme.com/jobs/backend-engineer', verificationFailures: 1 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string) => [address]);
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 1 });
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('treats a resolver rejection like other blocked targets: RETRYING, failures unchanged, fetch never called', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://acme.com/jobs/backend-engineer', verificationFailures: 2 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string): Promise<string[]> => {
            throw new Error('ENOTFOUND acme.com');
        });
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).not.toHaveBeenCalled();
        expect('verificationFailures' in updateData()).toBe(false);
    });

    it('blocks when the resolver returns no addresses', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://acme.com/jobs/backend-engineer', verificationFailures: 2 }),
        );
        const fetchImpl = fetchReturning(new Response(null, { status: 200 }));
        const resolveAddresses = vi.fn(async (_hostname: string) => [] as string[]);
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('re-validates redirect targets resolving to a private address before the second fetch', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 2, trustScore: 50 }));
        const fetchImpl = vi.fn(async () =>
            new Response(null, { status: 302, headers: { location: 'https://internal.example.com/jobs' } }),
        ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
        const resolveAddresses = vi.fn(async (hostname: string) =>
            hostname === 'internal.example.com' ? ['127.0.0.1'] : ['93.184.216.34'],
        );
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(resolveAddresses).toHaveBeenCalledWith('internal.example.com');
        expect('verificationFailures' in updateData()).toBe(false);
    });

    it('re-validates a redirect into an IPv6 link-local literal before the second fetch', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ verificationFailures: 2, trustScore: 50 }));
        const fetchImpl = vi.fn(async () =>
            new Response(null, { status: 302, headers: { location: 'http://[fe80::1]/internal' } }),
        ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
        const result = await verifyLink('opp-1', { fetchImpl, resolveAddresses: publicResolveAddresses });
        expect(result).toEqual({ verdict: 'RETRYING', failures: 2 });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect('verificationFailures' in updateData()).toBe(false);
    });
});

describe('verifyOfficialSource', () => {
    it('throws when the opportunity does not exist', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(null);
        await expect(verifyOfficialSource('missing')).rejects.toThrow('Opportunity not found');
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('raises the score by 25 for an official ATS link (null score defaults to 50 -> 75)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', trustScore: null }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        const data = updateData();
        expect(data).toMatchObject({ trustScore: 75 });
        expect(data.lastVerifiedAt).toBeInstanceOf(Date);
        expect(data.lastVerified).toBeInstanceOf(Date);
        expect(prismaMock.governmentJobDetails.update).not.toHaveBeenCalled();
    });

    it('clamps the official bump at 100', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://api.lever.co/v0/postings/acme', trustScore: 90 }),
        );
        await verifyOfficialSource('opp-1');
        expect(updateData()).toMatchObject({ trustScore: 100 });
    });

    it('marks the government details row verified as well as bumping the score for an official govt listing', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({
                applyLink: 'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/jobs',
                governmentJobDetails: { opportunityId: 'opp-1' },
            }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        expect(updateData()).toMatchObject({ trustScore: 75 });
        expect(prismaMock.governmentJobDetails.update).toHaveBeenCalledTimes(1);
        const govData = prismaMock.governmentJobDetails.update.mock.calls[0][0].data as Record<string, unknown>;
        expect(govData).toMatchObject({ officialSourceVerified: true });
        expect(govData.sourceLastCheckedAt).toBeInstanceOf(Date);
        // Fix: Bug 3c — both govt-path writes run inside one $transaction.
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    });

    it('does nothing for a known-board (non-official) non-government listing', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ applyLink: 'https://www.naukri.com/job/123' }));
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: false, tier: 'known_board' });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
        expect(prismaMock.governmentJobDetails.update).not.toHaveBeenCalled();
    });

    it('only stamps sourceLastCheckedAt for a non-official government listing (no score bump, no verified flag)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({
                applyLink: 'https://unknown-board.example.com/jobs/1',
                governmentJobDetails: { opportunityId: 'opp-1' },
            }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: false, tier: 'unknown' });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
        expect(prismaMock.governmentJobDetails.update).toHaveBeenCalledTimes(1);
        const govData = prismaMock.governmentJobDetails.update.mock.calls[0][0].data as Record<string, unknown>;
        expect(govData.sourceLastCheckedAt).toBeInstanceOf(Date);
        expect('officialSourceVerified' in govData).toBe(false);
        expect('trustScore' in govData).toBe(false);
    });

    it('falls back to sourceLink for the tier when applyLink is null', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: null, sourceLink: 'https://api.lever.co/v0/postings/acme' }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
    });

    it('reports suspicious / not official when there is no link at all', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ applyLink: null, sourceLink: null }));
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: false, tier: 'suspicious' });
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    // Fix: Bug 2 — empty-string applyLink must not block sourceLink tier lookup.
    it('falls back to sourceLink for the tier when applyLink is an empty string', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: '', sourceLink: 'https://api.lever.co/v0/postings/acme', trustLevel: 'UNVERIFIED', trustScore: 50 }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        expect(updateData()).toMatchObject({ trustScore: 75 });
    });

    it('falls back to sourceLink for the tier when applyLink is whitespace-only', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: '   ', sourceLink: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', trustLevel: 'UNVERIFIED', trustScore: 50 }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        expect(updateData()).toMatchObject({ trustScore: 75 });
    });

    // Fix: Bug 3a — re-verifying an already VERIFIED listing must not re-apply +25.
    it('does not re-apply the +25 official bump when the listing is already VERIFIED (timestamps still stamped)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({ applyLink: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', trustLevel: 'VERIFIED', trustScore: 80 }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        const data = updateData();
        // Fix: Bug 3a — score unchanged (80, not 80+25 clamped to 100).
        expect(data).toMatchObject({ trustScore: 80 });
        expect(data.lastVerifiedAt).toBeInstanceOf(Date);
        expect(data.lastVerified).toBeInstanceOf(Date);
        expect(prismaMock.governmentJobDetails.update).not.toHaveBeenCalled();
    });

    it('does not re-apply +25 for an already VERIFIED govt listing but still stamps sourceLastCheckedAt', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({
                applyLink: 'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/jobs',
                trustLevel: 'VERIFIED',
                trustScore: 80,
                governmentJobDetails: { opportunityId: 'opp-1' },
            }),
        );
        const result = await verifyOfficialSource('opp-1');
        expect(result).toEqual({ official: true, tier: 'official_ats' });
        expect(updateData()).toMatchObject({ trustScore: 80 });
        expect(prismaMock.governmentJobDetails.update).toHaveBeenCalledTimes(1);
        const govData = prismaMock.governmentJobDetails.update.mock.calls[0][0].data as Record<string, unknown>;
        expect(govData).toMatchObject({ officialSourceVerified: true });
        expect(govData.sourceLastCheckedAt).toBeInstanceOf(Date);
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    });

    // Fix: Bug 3c — if the second (govt) write rejects inside the transaction, the error propagates
    // and (with real Prisma) the first write rolls back; the mock proves both writes went through tx.
    it('propagates a govt-write failure from inside the transaction (both updates via tx, $transaction used once)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(
            oppRow({
                applyLink: 'https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/jobs',
                trustLevel: 'UNVERIFIED',
                trustScore: 50,
                governmentJobDetails: { opportunityId: 'opp-1' },
            }),
        );
        prismaMock.governmentJobDetails.update.mockRejectedValueOnce(new Error('govt write failed'));
        await expect(verifyOfficialSource('opp-1')).rejects.toThrow('govt write failed');
        expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        expect(prismaMock.opportunity.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.governmentJobDetails.update).toHaveBeenCalledTimes(1);
    });
});

describe('applyCommunityReport', () => {
    it('throws when the opportunity does not exist', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(null);
        await expect(applyCommunityReport('missing', 'broken_link')).rejects.toThrow('Opportunity not found');
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('moves UNVERIFIED to COMMUNITY_REPORTED on a broken-link report (50-15=35), never REJECTED', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'UNVERIFIED', trustScore: 50 }));
        const result = await applyCommunityReport('opp-1', 'broken_link');
        expect(result).toEqual({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 35 });
        expect(updateData()).toMatchObject({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 35 });
    });

    it('moves VERIFIED to COMMUNITY_REPORTED on a duplicate report (80-5=75)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'VERIFIED', trustScore: 80 }));
        const result = await applyCommunityReport('opp-1', 'duplicate');
        expect(result).toEqual({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 75 });
    });

    it('keeps FLAGGED level on a suspicious report but applies the -20 delta (80->60)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'FLAGGED', trustScore: 80 }));
        const result = await applyCommunityReport('opp-1', 'suspicious');
        expect(result).toEqual({ trustLevel: 'FLAGGED', trustScore: 60 });
    });

    it('keeps COMMUNITY_REPORTED level and applies the generic -10 for an incorrect report (50->40)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 50 }));
        const result = await applyCommunityReport('opp-1', 'incorrect');
        expect(result).toEqual({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 40 });
    });

    it('keeps REJECTED level on a closed report with the generic -10 (30->20)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'REJECTED', trustScore: 30 }));
        const result = await applyCommunityReport('opp-1', 'closed');
        expect(result).toEqual({ trustLevel: 'REJECTED', trustScore: 20 });
    });

    it('defaults a null trustScore to 50 before deducting', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'UNVERIFIED', trustScore: null }));
        const result = await applyCommunityReport('opp-1', 'broken_link');
        expect(result).toEqual({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 35 });
    });

    it('clamps the deducted score at 0 (5-20 -> 0)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'FLAGGED', trustScore: 5 }));
        const result = await applyCommunityReport('opp-1', 'suspicious');
        expect(result).toEqual({ trustLevel: 'FLAGGED', trustScore: 0 });
    });
});

describe('moderatorReview', () => {
    it('refuses a user trust level before any database read', async () => {
        await expect(moderatorReview('opp-1', 'BANNED', 'mod-1')).rejects.toThrow(
            'Refusing to write user trust level BANNED onto a listing',
        );
        expect(prismaMock.opportunity.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('refuses an unknown verdict before any database read', async () => {
        await expect(moderatorReview('opp-1', 'WHATEVER', 'mod-1')).rejects.toThrow(
            'Unknown listing trust level: WHATEVER',
        );
        expect(prismaMock.opportunity.findUnique).not.toHaveBeenCalled();
    });

    it('throws when the opportunity does not exist', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(null);
        await expect(moderatorReview('missing', 'VERIFIED', 'mod-1')).rejects.toThrow('Opportunity not found');
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('rejects the illegal REJECTED -> VERIFIED transition without writing', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'REJECTED', trustScore: 10 }));
        await expect(moderatorReview('opp-1', 'VERIFIED', 'mod-1')).rejects.toThrow(
            'Cannot transition listing trust from REJECTED to VERIFIED',
        );
        expect(prismaMock.opportunity.update).not.toHaveBeenCalled();
    });

    it('verifies an UNVERIFIED listing: +15, reviewer and timestamp recorded', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'UNVERIFIED', trustScore: 50 }));
        const result = await moderatorReview('opp-1', 'VERIFIED', 'mod-42');
        expect(result).toEqual({ trustLevel: 'VERIFIED', trustScore: 65 });
        const data = updateData();
        expect(data).toMatchObject({ trustLevel: 'VERIFIED', trustScore: 65, reviewedByUserId: 'mod-42' });
        expect(data.reviewedAt).toBeInstanceOf(Date);
    });

    it('defaults a null trustScore to 50 before the moderator bump (50+15=65)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'COMMUNITY_REPORTED', trustScore: null }));
        const result = await moderatorReview('opp-1', 'VERIFIED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'VERIFIED', trustScore: 65 });
    });

    it('rejects a reported listing: -30 delta', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 50 }));
        const result = await moderatorReview('opp-1', 'REJECTED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'REJECTED', trustScore: 20 });
    });

    it('flags a verified listing: -20 delta', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'VERIFIED', trustScore: 70 }));
        const result = await moderatorReview('opp-1', 'FLAGGED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'FLAGGED', trustScore: 50 });
    });

    it('returns a listing to UNVERIFIED with no score delta', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'COMMUNITY_REPORTED', trustScore: 44 }));
        const result = await moderatorReview('opp-1', 'UNVERIFIED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'UNVERIFIED', trustScore: 44 });
        const data = updateData();
        expect(data).toMatchObject({ reviewedByUserId: 'mod-1' });
        expect(data.reviewedAt).toBeInstanceOf(Date);
    });

    it('clamps the moderator bump at 100 (95+15 -> 100)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'UNVERIFIED', trustScore: 95 }));
        const result = await moderatorReview('opp-1', 'VERIFIED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'VERIFIED', trustScore: 100 });
    });

    it('clamps the rejection delta at 0 (10-30 -> 0)', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'UNVERIFIED', trustScore: 10 }));
        const result = await moderatorReview('opp-1', 'REJECTED', 'mod-1');
        expect(result).toEqual({ trustLevel: 'REJECTED', trustScore: 0 });
    });

    // Fix: Bug 3b — same-level review is a score no-op (VERIFIED->VERIFIED must not re-apply +15),
    // while reviewer/timestamp writes are preserved as today.
    it('same-level VERIFIED -> VERIFIED does not re-apply +15 but records reviewer and timestamp', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'VERIFIED', trustScore: 80 }));
        const result = await moderatorReview('opp-1', 'VERIFIED', 'mod-9');
        expect(result).toEqual({ trustLevel: 'VERIFIED', trustScore: 80 });
        const data = updateData();
        expect(data).toMatchObject({ trustLevel: 'VERIFIED', trustScore: 80, reviewedByUserId: 'mod-9' });
        expect(data.reviewedAt).toBeInstanceOf(Date);
    });

    it('same-level FLAGGED -> FLAGGED does not re-apply -20 but records reviewer and timestamp', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(oppRow({ trustLevel: 'FLAGGED', trustScore: 60 }));
        const result = await moderatorReview('opp-1', 'FLAGGED', 'mod-9');
        expect(result).toEqual({ trustLevel: 'FLAGGED', trustScore: 60 });
        const data = updateData();
        expect(data).toMatchObject({ trustLevel: 'FLAGGED', trustScore: 60, reviewedByUserId: 'mod-9' });
        expect(data.reviewedAt).toBeInstanceOf(Date);
    });
});
