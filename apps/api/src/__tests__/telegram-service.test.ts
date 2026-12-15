import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of telegram.service.ts, previously at 6.06% lines
 * (8/132, isolated probe via admin-moderation.test.ts).
 *
 * Live surface covered here (caller-audited): sendMessage (internal
 * transport for every notify*), notifyError (errorHandler), notifyNewJob +
 * broadcastNewOpportunity (publish.service), notifyLinkArchived
 * (verificationBot), notifyListingFeedback (feedback route),
 * notifyJobSubmission (profileShares + joblinks), notifyAppFeedback
 * (appFeedback route).
 *
 * Dead surface removed in this same run (zero callers repo-wide):
 * notifyNewUser, notifyExpirySummary, broadcastToChannel.
 *
 * Seam: the singleton service observed at its module boundaries — axios
 * (ALL transport mocked; no real send is possible in this suite),
 * enqueueTelegramBroadcast, Prisma, env/logger, and the runtimeConfig URL
 * resolvers. The singleton captures env at import time, so each scenario
 * loads a fresh module instance via vi.resetModules.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        telegramBroadcast: {
            upsert: vi.fn(),
            findUnique: vi.fn(),
        },
        opportunity: { findFirst: vi.fn() },
    };
    const axiosMock = { post: vi.fn() };
    const queueMock = { enqueueTelegramBroadcast: vi.fn() };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    const envMock: Record<string, unknown> = {};
    const runtimeMock = {
        getCanonicalShareOrigin: vi.fn(),
        getPublicSiteUrl: vi.fn(),
        getAppSiteUrl: vi.fn(),
        getRootDomainHost: vi.fn(),
    };
    return { prismaMock, axiosMock, queueMock, loggerMock, envMock, runtimeMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('axios', () => ({
    default: { post: h.axiosMock.post },
}));

vi.mock('@fresherflow/queue', () => ({
    enqueueTelegramBroadcast: h.queueMock.enqueueTelegramBroadcast,
}));

vi.mock('@fresherflow/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@fresherflow/utils')>();
    return { ...actual, env: h.envMock, logger: h.loggerMock };
});

vi.mock('../utils/runtimeConfig', () => h.runtimeMock);

const { prismaMock, axiosMock, queueMock, loggerMock, envMock, runtimeMock } = h;

const NOW = new Date('2026-04-10T02:30:00.000Z');

const BASE_ENV: Record<string, unknown> = {
    NODE_ENV: 'production',
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_ADMIN_CHAT_ID: '-100123',
    TELEGRAM_ALLOW_DEV: 'false',
    TELEGRAM_ERROR_COOLDOWN_MINUTES: '5',
    TELEGRAM_PUBLIC_CHANNEL: '@fresherflowjobs',
};

async function loadService(overrides: Record<string, unknown> = {}) {
    vi.resetModules();
    Object.assign(envMock, BASE_ENV, overrides);
    const mod = await import('../infrastructure/services/alerts/telegram.service');
    return mod.default;
}

function sentText() {
    return axiosMock.post.mock.calls[0][1].text as string;
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    Object.assign(envMock, BASE_ENV);
    axiosMock.post.mockResolvedValue({ data: { ok: true, result: { message_id: 42 } } });
    queueMock.enqueueTelegramBroadcast.mockResolvedValue(undefined);
    prismaMock.telegramBroadcast.upsert.mockResolvedValue({ id: 'tb-1' });
    prismaMock.telegramBroadcast.findUnique.mockResolvedValue(null);
    prismaMock.opportunity.findFirst.mockResolvedValue(null);
    runtimeMock.getCanonicalShareOrigin.mockReturnValue('https://fresherflow.example.test');
    runtimeMock.getPublicSiteUrl.mockReturnValue('https://public.example.test');
    runtimeMock.getAppSiteUrl.mockReturnValue('https://app.example.test');
    runtimeMock.getRootDomainHost.mockReturnValue('fresherflow.example.test');
});

afterEach(() => {
    vi.useRealTimers();
});

describe('TelegramService.sendMessage gating', () => {
    it('posts {chat_id, text, parse_mode:HTML} to the bot sendMessage URL when configured', async () => {
        const svc = await loadService();

        await svc.sendMessage('hello <b>world</b>');

        expect(axiosMock.post).toHaveBeenCalledWith('https://api.telegram.org/bottest-token/sendMessage', {
            chat_id: '-100123',
            text: 'hello <b>world</b>',
            parse_mode: 'HTML',
        });
        expect(loggerMock.warn).not.toHaveBeenCalled();
        expect(loggerMock.error).not.toHaveBeenCalled();
    });

    it('warns once about missing credentials and never calls the API', async () => {
        const svc = await loadService({ TELEGRAM_BOT_TOKEN: '' });

        await svc.sendMessage('one');
        await svc.sendMessage('two');

        expect(axiosMock.post).not.toHaveBeenCalled();
        expect(loggerMock.warn).toHaveBeenCalledTimes(1);
        expect(loggerMock.warn).toHaveBeenCalledWith('TelegramService: credentials missing, skipping message.');
    });

    it('warns once about the non-production gate and never calls the API', async () => {
        const svc = await loadService({ NODE_ENV: 'development' });

        await svc.sendMessage('one');
        await svc.sendMessage('two');

        expect(axiosMock.post).not.toHaveBeenCalled();
        expect(loggerMock.warn).toHaveBeenCalledTimes(1);
        expect(loggerMock.warn).toHaveBeenCalledWith('TelegramService: disabled in non-production, skipping message.');
    });

    it('sends outside production when TELEGRAM_ALLOW_DEV is true', async () => {
        const svc = await loadService({ NODE_ENV: 'development', TELEGRAM_ALLOW_DEV: 'true' });

        await svc.sendMessage('dev hello');

        expect(axiosMock.post).toHaveBeenCalledTimes(1);
    });

    it('logs the (status) description once across repeated API failures (failure latch)', async () => {
        const svc = await loadService();
        axiosMock.post.mockRejectedValue({ response: { status: 400, data: { description: 'chat not found' } } });

        await svc.sendMessage('one');
        await svc.sendMessage('two');

        expect(axiosMock.post).toHaveBeenCalledTimes(2);
        expect(loggerMock.error).toHaveBeenCalledTimes(1);
        expect(loggerMock.error).toHaveBeenCalledWith('TelegramService Error: (400) chat not found');
    });

    it('formats status-only, Error, and non-Error API failures', async () => {
        let svc = await loadService();
        axiosMock.post.mockRejectedValueOnce({ response: { status: 403 } });
        await svc.sendMessage('x');
        expect(loggerMock.error).toHaveBeenCalledWith('TelegramService Error: (403)');

        vi.clearAllMocks();
        axiosMock.post.mockResolvedValue({ data: {} });
        svc = await loadService();
        axiosMock.post.mockRejectedValueOnce(new Error('socket hangup'));
        await svc.sendMessage('x');
        expect(loggerMock.error).toHaveBeenCalledWith('TelegramService Error: socket hangup');

        vi.clearAllMocks();
        axiosMock.post.mockResolvedValue({ data: {} });
        svc = await loadService();
        axiosMock.post.mockRejectedValueOnce('boom-string');
        await svc.sendMessage('x');
        expect(loggerMock.error).toHaveBeenCalledWith('TelegramService Error: unknown error');
    });
});

describe('TelegramService notify* formatting', () => {
    it('notifyNewJob escapes company/title and marks LIVE vs DRAFT', async () => {
        const svc = await loadService();

        await svc.notifyNewJob('Dev <script>', 'A & B "Co"', 'opp-1', true);
        expect(sentText()).toContain('<b>Company:</b> A &amp; B &quot;Co&quot;');
        expect(sentText()).toContain('<b>Role:</b> Dev &lt;script&gt;');
        expect(sentText()).toContain('<b>Status:</b> LIVE');

        vi.clearAllMocks();
        axiosMock.post.mockResolvedValue({ data: { ok: true } });
        await svc.notifyNewJob('Dev', 'Acme', 'opp-2', false);
        expect(sentText()).toContain('<b>Status:</b> DRAFT');
    });

    it('notifyLinkArchived includes failures count and escaped fields', async () => {
        const svc = await loadService();

        await svc.notifyLinkArchived('Old <Job>', 'Acme & Sons', 'opp-9', 5);

        expect(sentText()).toContain('<b>Company:</b> Acme &amp; Sons');
        expect(sentText()).toContain('<b>Role:</b> Old &lt;Job&gt;');
        expect(sentText()).toContain('<b>Failures:</b> 5');
        expect(sentText()).toContain('<i>FresherFlow Verification Bot</i>');
    });

    it('notifyListingFeedback falls back to Unknown email and escapes reason', async () => {
        const svc = await loadService();

        await svc.notifyListingFeedback({
            opportunityId: 'opp-1',
            title: 'Backend <Intern>',
            company: 'Acme',
            reason: 'Fake & misleading',
            userEmail: null,
        });

        expect(sentText()).toContain('<b>User:</b> Unknown');
        expect(sentText()).toContain('<b>Reason:</b> Fake &amp; misleading');
        expect(sentText()).toContain('<b>Role:</b> Backend &lt;Intern&gt;');
    });

    it('notifyJobSubmission escapes URL and source', async () => {
        const svc = await loadService();

        await svc.notifyJobSubmission('https://example.test/a?x=1&y=<2>', 'user:u<1>');

        expect(sentText()).toContain('<b>URL:</b> https://example.test/a?x=1&amp;y=&lt;2&gt;');
        expect(sentText()).toContain('<b>Source:</b> user:u&lt;1&gt;');
    });

    it('notifyAppFeedback defaults rating/page and escapes message', async () => {
        const svc = await loadService();

        await svc.notifyAppFeedback({ type: 'bug', message: 'It < broke > & stuff', rating: null, pageUrl: null });

        expect(sentText()).toContain('<b>Rating:</b> N/A');
        expect(sentText()).toContain('<b>Page:</b> N/A');
        expect(sentText()).toContain('<b>Message:</b> It &lt; broke &gt; &amp; stuff');

        vi.clearAllMocks();
        axiosMock.post.mockResolvedValue({ data: { ok: true } });
        const svc2 = await loadService();
        await svc2.notifyAppFeedback({ type: 'praise', message: 'Great', rating: 0, pageUrl: 'https://example.test/x' });
        expect(sentText()).toContain('<b>Rating:</b> 0');
    });
});

describe('TelegramService.notifyError cooldown + escaping', () => {
    it('suppresses repeats of the same context+error inside the cooldown window', async () => {
        const svc = await loadService();
        const err = new Error('boom');

        await svc.notifyError('ctx', err);
        await svc.notifyError('ctx', err);
        expect(axiosMock.post).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(5 * 60 * 1000 + 1);
        await svc.notifyError('ctx', err);
        expect(axiosMock.post).toHaveBeenCalledTimes(2);

        // A different context is not suppressed.
        await svc.notifyError('other-ctx', err);
        expect(axiosMock.post).toHaveBeenCalledTimes(3);
    });

    it('stringifies non-Error values into the message and dedupe key', async () => {
        const svc = await loadService();

        await svc.notifyError('ctx', { code: 'E_X' });

        expect(sentText()).toContain('<b>Error:</b> {&quot;code&quot;:&quot;E_X&quot;}');
    });

    it('Fix: escapes context and error message (sibling notify* methods already escape)', async () => {
        const svc = await loadService();

        await svc.notifyError('GET /x <b>injected</b>', new Error('a & b <c>'));

        const text = sentText();
        expect(text).not.toContain('<b>injected</b>');
        expect(text).toContain('GET /x &lt;b&gt;injected&lt;/b&gt;');
        expect(text).toContain('a &amp; b &lt;c&gt;');
    });

    it('clamps a zero cooldown env to one minute', async () => {
        const svc = await loadService({ TELEGRAM_ERROR_COOLDOWN_MINUTES: '0' });
        const err = new Error('boom');

        await svc.notifyError('ctx', err);
        vi.advanceTimersByTime(30 * 1000);
        await svc.notifyError('ctx', err);
        expect(axiosMock.post).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(31 * 1000);
        await svc.notifyError('ctx', err);
        expect(axiosMock.post).toHaveBeenCalledTimes(2);
    });
});

describe('TelegramService.broadcastNewOpportunity', () => {
    const baseArgs = ['opp-1', 'Backend Intern', 'Acme', 'EMPLOYMENT', ['Hyderabad'], 'backend-intern-at-acme'] as const;

    function oppDetail(overrides: Record<string, unknown> = {}) {
        return {
            allowedPassoutYears: [2026],
            allowedDegrees: ['DEGREE'],
            allowedCourses: [],
            experienceMin: 0,
            experienceMax: 2,
            requiredSkills: ['Node', 'SQL'],
            salaryRange: 'INR 6-8 LPA',
            salaryMin: null,
            salaryMax: null,
            sector: 'PRIVATE',
            ...overrides,
        };
    }

    it('enqueues the composed broadcast with canonical jobs URL, skills, salary, batch, and degrees', async () => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail());

        await svc.broadcastNewOpportunity(...baseArgs);

        expect(queueMock.enqueueTelegramBroadcast).toHaveBeenCalledTimes(1);
        const [payload, delay] = queueMock.enqueueTelegramBroadcast.mock.calls[0];
        expect(payload).toMatchObject({
            botToken: 'test-token',
            channelId: '@fresherflowjobs',
            opportunityId: 'opp-1',
            dedupeKey: 'opp-1:@fresherflowjobs',
            publicChannel: '@fresherflowjobs',
        });
        expect(delay).toBe(0);
        const expectedUrl =
            'https://fresherflow.example.test/jobs/backend-intern-at-acme';
        expect(payload.message).toContain(`<a href="${expectedUrl}">${expectedUrl}</a>`);
        expect(payload.message).toContain('🚀 <b>Acme Hiring Backend Intern</b>');
        expect(payload.message).toContain('🎓 Eligibility: DEGREE');
        expect(payload.message).toContain('🎯 Batch: 2026 Batch');
        expect(payload.message).toContain('💼 Experience: Fresher–2 years');
        expect(payload.message).toContain('📍 Location: Hyderabad\n⚡ Skills: Node, SQL\n💰 Salary: INR 6-8 LPA');
        expect(payload.message).toContain('📱 More jobs: app.example.test');
    });

    it('skips enqueue and records SKIPPED when the public channel is not configured', async () => {
        const svc = await loadService({ TELEGRAM_PUBLIC_CHANNEL: undefined });

        await svc.broadcastNewOpportunity(...baseArgs);

        expect(queueMock.enqueueTelegramBroadcast).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith(
            'TelegramService: Public channel not configured, skipping broadcast.',
        );
        expect(prismaMock.telegramBroadcast.upsert).toHaveBeenCalledWith({
            where: { dedupeKey: 'opp-1:unknown' },
            create: {
                opportunityId: 'opp-1',
                channel: 'unknown',
                dedupeKey: 'opp-1:unknown',
                status: 'SKIPPED',
                errorMessage: 'Public channel or bot token not configured',
            },
            update: {
                status: 'SKIPPED',
                errorMessage: 'Public channel or bot token not configured',
            },
        });
    });

    it('swallows the SKIPPED upsert failure and still returns', async () => {
        const svc = await loadService({ TELEGRAM_PUBLIC_CHANNEL: undefined });
        prismaMock.telegramBroadcast.upsert.mockRejectedValue(new Error('db down'));

        await expect(svc.broadcastNewOpportunity(...baseArgs)).resolves.toBeUndefined();
        expect(queueMock.enqueueTelegramBroadcast).not.toHaveBeenCalled();
    });

    it('does not re-enqueue an already-SENT broadcast unless forced', async () => {
        const svc = await loadService();
        prismaMock.telegramBroadcast.findUnique.mockResolvedValue({ id: 'tb-1', status: 'SENT' });

        await svc.broadcastNewOpportunity(...baseArgs);
        expect(queueMock.enqueueTelegramBroadcast).not.toHaveBeenCalled();
        expect(prismaMock.opportunity.findFirst).not.toHaveBeenCalled();

        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail());
        await svc.broadcastNewOpportunity(...baseArgs, { force: true });
        expect(queueMock.enqueueTelegramBroadcast).toHaveBeenCalledTimes(1);
    });

    it('re-enqueues after a non-SENT prior broadcast (FAILED)', async () => {
        const svc = await loadService();
        prismaMock.telegramBroadcast.findUnique.mockResolvedValue({ id: 'tb-1', status: 'FAILED' });
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail());

        await svc.broadcastNewOpportunity(...baseArgs, undefined, 2500);

        // delayMs is the 8th positional arg per the signature (after options).
        expect(queueMock.enqueueTelegramBroadcast.mock.calls[0][1]).toBe(2500);
    });

    it.each([
        [{ experienceMin: null, experienceMax: 3 }, 'Fresher/0–2 years'],
        [{ experienceMin: 0, experienceMax: 0 }, 'Fresher'],
        [{ experienceMin: 0, experienceMax: null }, 'Fresher'],
        [{ experienceMin: 2, experienceMax: 5 }, '2–5 years'],
        [{ experienceMin: 2, experienceMax: null }, '2+ years'],
        [{ experienceMin: undefined, experienceMax: undefined }, 'Fresher/0–2 years'],
    ])('experience text for %o is %s', async (exp, expected) => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail(exp));

        await svc.broadcastNewOpportunity(...baseArgs);

        expect(queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message).toContain(`💼 Experience: ${expected}`);
    });

    it.each([
        [{ salaryRange: 'INR 9 LPA', salaryMin: 6, salaryMax: 8 }, '💰 Salary: INR 9 LPA'],
        [{ salaryRange: null, salaryMin: 6, salaryMax: 8 }, '💰 Salary: ₹6L – ₹8L'],
        [{ salaryRange: null, salaryMin: 6, salaryMax: null }, '💰 Salary: ₹6L+'],
        [{ salaryRange: null, salaryMin: null, salaryMax: 8 }, null],
        [{ salaryRange: null, salaryMin: null, salaryMax: null }, null],
    ])('salary text for %o', async (salary, expectedLine) => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail(salary));

        await svc.broadcastNewOpportunity(...baseArgs);

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        if (expectedLine) expect(message).toContain(expectedLine);
        else expect(message).not.toContain('💰 Salary:');
    });

    it('prefers courses over degrees, sorts batch years, slices skills to 4, and defaults location', async () => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(
            oppDetail({
                allowedCourses: ['B.Tech CSE', 'MCA'],
                allowedDegrees: ['DEGREE'],
                allowedPassoutYears: [2027, 2026],
                requiredSkills: ['a', 'b', 'c', 'd', 'e', 'f'],
            }),
        );

        await svc.broadcastNewOpportunity('opp-1', 'Backend Intern', 'Acme', 'EMPLOYMENT', [], 'backend-intern-at-acme');

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain('🎓 Eligibility: B.Tech CSE / MCA');
        expect(message).toContain('🎯 Batch: 2026 / 2027 Batch');
        expect(message).toContain('⚡ Skills: a, b, c, d');
        expect(message).not.toContain('⚡ Skills: a, b, c, d, e');
        expect(message).toContain('📍 Location: Location not specified');
    });

    it('omits batch/skills/salary segments when the detail row is missing entirely', async () => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await svc.broadcastNewOpportunity(...baseArgs);

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain('🎓 Eligibility: B.E / B.Tech / MCA / Any Graduate');
        expect(message).not.toContain('🎯 Batch:');
        expect(message).not.toContain('⚡ Skills:');
        expect(message).not.toContain('💰 Salary:');
    });

    it('Fix: uses the /govt/ prefix for GOVERNMENT-sector listings even when type is the category', async () => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail({ sector: 'GOVERNMENT' }));

        await svc.broadcastNewOpportunity(...baseArgs);

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain('https://fresherflow.example.test/govt/backend-intern-at-acme');
        expect(message).not.toContain('/jobs/backend-intern-at-acme');
    });

    it('still honours an explicit GOVERNMENT type argument for the /govt/ prefix', async () => {
        const svc = await loadService();
        prismaMock.opportunity.findFirst.mockResolvedValue(oppDetail());

        await svc.broadcastNewOpportunity('opp-1', 'SSC CGL', 'SSC', 'GOVERNMENT', ['Delhi'], 'ssc-cgl-2026');

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain('https://fresherflow.example.test/govt/ssc-cgl-2026');
    });
});

describe('TelegramService.resolveCanonicalShareOrigin (via broadcast URL)', () => {
    it.each([
        ['https://fresherflow.example.test', 'fresherflow.example.test', 'https://fresherflow.example.test'],
        ['https://www.fresherflow.example.test', 'fresherflow.example.test', 'https://fresherflow.example.test'],
        ['https://admin.fresherflow.example.test', 'fresherflow.example.test', 'https://fresherflow.example.test'],
        ['https://admin.other.example.org', 'fresherflow.example.test', 'https://other.example.org'],
        ['https://staging.example.org:8443/some/path?x=1', 'fresherflow.example.test', 'https://staging.example.org'],
    ])('origin %s with root %s resolves to %s', async (origin, rootHost, expected) => {
        const svc = await loadService();
        runtimeMock.getCanonicalShareOrigin.mockReturnValue(origin);
        runtimeMock.getRootDomainHost.mockReturnValue(rootHost);
        prismaMock.opportunity.findFirst.mockResolvedValue({
            allowedPassoutYears: [],
            allowedDegrees: [],
            allowedCourses: [],
            experienceMin: null,
            experienceMax: null,
            requiredSkills: [],
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            sector: 'PRIVATE',
        });

        await svc.broadcastNewOpportunity('opp-1', 'Backend Intern', 'Acme', 'EMPLOYMENT', ['Hyderabad'], 'backend-intern-at-acme');

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain(`${expected}/jobs/backend-intern-at-acme`);
    });

    it('falls back to getPublicSiteUrl when the configured origin is unparseable', async () => {
        const svc = await loadService();
        runtimeMock.getCanonicalShareOrigin.mockReturnValue('not-a-url');
        prismaMock.opportunity.findFirst.mockResolvedValue(null);

        await svc.broadcastNewOpportunity('opp-1', 'Backend Intern', 'Acme', 'EMPLOYMENT', ['Hyderabad'], 'backend-intern-at-acme');

        const message = queueMock.enqueueTelegramBroadcast.mock.calls[0][0].message as string;
        expect(message).toContain('https://public.example.test/jobs/backend-intern-at-acme');
    });
});