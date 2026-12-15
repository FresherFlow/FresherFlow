import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of email.service.ts (EmailService), previously at
 * 0% lines (isolated probe via trending-alerts.test.ts, which mocks this
 * module: 0/37 lines, 0/28 branches, 0/9 functions).
 *
 * Seam: EmailService observed at the queue boundary
 * (enqueueEmail from @fresherflow/queue, mocked) and the @fresherflow/utils
 * env/logger boundary (mocked, mutable env). Expected subjects and HTML
 * fragments are independent literals.
 */

const h = vi.hoisted(() => {
    const queueMock = { enqueueEmail: vi.fn() };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    const envMock = {
        ENABLE_EMAIL_SENDING: true as boolean,
        NODE_ENV: 'test' as string,
    };
    return { queueMock, loggerMock, envMock };
});

vi.mock('@fresherflow/queue', () => ({
    enqueueEmail: h.queueMock.enqueueEmail,
}));

vi.mock('@fresherflow/utils', () => ({
    logger: h.loggerMock,
    env: h.envMock,
}));

import { EmailService } from '../infrastructure/services/alerts/email.service';

const { queueMock, loggerMock, envMock } = h;

function queuedCall() {
    return queueMock.enqueueEmail.mock.calls[0][0] as { to: string; subject: string; html: string };
}

beforeEach(() => {
    vi.clearAllMocks();
    envMock.ENABLE_EMAIL_SENDING = true;
    envMock.NODE_ENV = 'test';
    queueMock.enqueueEmail.mockResolvedValue(undefined);
});

describe('EmailService.pushToQueue gating (observed through sendOtp)', () => {
    it('enqueues {to, subject, html} and logs the DEV line outside production', async () => {
        await EmailService.sendOtp('u@example.test', '123456');

        expect(queueMock.enqueueEmail).toHaveBeenCalledWith({
            to: 'u@example.test',
            subject: '123456 is your FresherFlow verification code',
            html: expect.stringContaining('123456'),
        });
        expect(loggerMock.info).toHaveBeenCalledWith('[DEV] Email queued for u@example.test: 123456 is your FresherFlow verification code');
        expect(loggerMock.debug).toHaveBeenCalledWith('Email job added to queue for u@example.test');
    });

    it('suppresses enqueueing entirely when ENABLE_EMAIL_SENDING is off', async () => {
        envMock.ENABLE_EMAIL_SENDING = false;

        await EmailService.sendOtp('u@example.test', '123456');

        expect(queueMock.enqueueEmail).not.toHaveBeenCalled();
        expect(loggerMock.info).toHaveBeenCalledWith(
            '[SUPPRESSED] Email sending is disabled via ENABLE_EMAIL_SENDING. Skipping queue for u@example.test: 123456 is your FresherFlow verification code',
        );
    });

    it('logs the DEV OTP line only outside production', async () => {
        envMock.NODE_ENV = 'production';

        await EmailService.sendOtp('u@example.test', '123456');

        const infos = loggerMock.info.mock.calls.map((c: unknown[]) => String(c[0]));
        expect(infos.some((m: string) => m.includes('DEV OTP'))).toBe(false);
        // No [DEV] queued line in production either.
        expect(infos.some((m: string) => m.startsWith('[DEV] Email queued'))).toBe(false);
        expect(queueMock.enqueueEmail).toHaveBeenCalledTimes(1);
    });

    it('swallows queue failures outside production', async () => {
        queueMock.enqueueEmail.mockRejectedValue(new Error('redis down'));

        await expect(EmailService.sendOtp('u@example.test', '123456')).resolves.toBeUndefined();
        expect(loggerMock.error).toHaveBeenCalledWith(
            'Failed to add email job to queue for u@example.test:',
            expect.any(Error),
        );
    });

    it('throws a generic error when queueing fails in production', async () => {
        envMock.NODE_ENV = 'production';
        queueMock.enqueueEmail.mockRejectedValue(new Error('redis down'));

        await expect(EmailService.sendOtp('u@example.test', '123456')).rejects.toThrow(
            'Failed to queue email notification',
        );
    });
});

describe('EmailService templates', () => {
    it('sendMagicLink puts the link in the href and the body text with the exact subject', async () => {
        await EmailService.sendMagicLink('u@example.test', 'https://example.test/magic?token=abc');

        const { subject, html } = queuedCall();
        expect(subject).toBe('Login to FresherFlow');
        expect(html).toContain('href="https://example.test/magic?token=abc"');
        expect(html).toContain('>https://example.test/magic?token=abc</p>');
    });

    it('sendOpportunityDigest returns without enqueueing for an empty list', async () => {
        await EmailService.sendOpportunityDigest('u@example.test', 'Test User', []);

        expect(queueMock.enqueueEmail).not.toHaveBeenCalled();
    });

    it('sendOpportunityDigest lists at most 8 rows but subjects the full count, greeting falls back to bare Hi', async () => {
        const items = Array.from({ length: 10 }, (_, i) => ({
            title: `Title ${i}`,
            company: 'Acme',
            location: 'Hyderabad',
            applyUrl: `https://example.test/jobs/job-${i}`,
        }));

        await EmailService.sendOpportunityDigest('u@example.test', null, items);

        const { subject, html } = queuedCall();
        expect(subject).toBe('Your FresherFlow matches (10)');
        expect(html.match(/<li style=/g)).toHaveLength(8);
        expect(html).toContain('<p style="font-size: 15px; color: #333;">Hi,</p>');
        expect(html).not.toContain('Title 8');
    });

    it('sendOpportunityDigest greets by full name and shows location only when present', async () => {
        await EmailService.sendOpportunityDigest('u@example.test', 'Ada Lovelace', [
            { title: 'Backend Intern', company: 'Acme', location: 'Hyderabad', applyUrl: 'https://example.test/jobs/a' },
            { title: 'Data Intern', company: 'Globex', location: null, applyUrl: 'https://example.test/jobs/b' },
        ]);

        const { html } = queuedCall();
        expect(html).toContain('Hi Ada Lovelace,');
        expect(html).toContain('Backend Intern</strong></a> at Acme (Hyderabad)');
        expect(html).toContain('Data Intern</strong></a> at Globex</li>');
    });

    it('sendClosingSoonAlert greets, shows expiry text, and links the listing', async () => {
        await EmailService.sendClosingSoonAlert('u@example.test', undefined, {
            title: 'Backend Intern',
            company: 'Acme',
            expiresText: 'in 12 hours',
            applyUrl: 'https://example.test/jobs/a',
        });

        const { subject, html } = queuedCall();
        expect(subject).toBe('Closing soon: Backend Intern');
        expect(html).toContain('<p style="font-size: 15px; color: #333;">Hi,</p>');
        expect(html).toContain('in 12 hours');
        expect(html).toContain('href="https://example.test/jobs/a"');
    });

    it('sendNewJobAlert greets by first name and defaults the location line', async () => {
        await EmailService.sendNewJobAlert('u@example.test', 'Ada Lovelace', {
            title: 'Backend Intern',
            company: 'Acme',
            location: null,
            applyUrl: 'https://example.test/jobs/a',
        });

        const { subject, html } = queuedCall();
        expect(subject).toBe('🎯 New Job: Backend Intern at Acme');
        expect(html).toContain('Hello Ada,');
        expect(html).toContain('Multiple locations');
    });

    it('sendNewJobAlert greets plain Hello and shows the location when present', async () => {
        await EmailService.sendNewJobAlert('u@example.test', null, {
            title: 'Backend Intern',
            company: 'Acme',
            location: 'Hyderabad',
            applyUrl: 'https://example.test/jobs/a',
        });

        const { html } = queuedCall();
        expect(html).toContain('<p style="font-size: 16px; color: #666; text-align: center;">Hello,</p>');
        expect(html).toContain('Hyderabad');
    });

    it('sendApplicationUpdate includes the outcome line only when an outcome is set', async () => {
        await EmailService.sendApplicationUpdate('u@example.test', 'Ada Lovelace', {
            title: 'Backend Intern',
            company: 'Acme',
            stage: 'INTERVIEW_SCHEDULED',
            outcome: null,
        });
        let call = queuedCall();
        expect(call.subject).toBe('Application update: Backend Intern — INTERVIEW_SCHEDULED');
        expect(call.html).toContain('moved to <strong>INTERVIEW_SCHEDULED</strong>');
        expect(call.html).not.toContain('Outcome:');

        vi.clearAllMocks();
        queueMock.enqueueEmail.mockResolvedValue(undefined);

        await EmailService.sendApplicationUpdate('u@example.test', undefined, {
            title: 'Backend Intern',
            company: 'Acme',
            stage: 'SELECTED',
            outcome: 'Offer released',
        });
        call = queuedCall();
        expect(call.html).toContain('<p style="font-size: 15px; color: #333;">Hi,</p>');
        expect(call.html).toContain('Outcome: Offer released');
    });

    it('sendProfileBoostReminder phrases the window from daysLeft and subjects match', async () => {
        await EmailService.sendProfileBoostReminder('u@example.test', 'Ada Lovelace', {
            username: 'ada',
            pageUrl: 'https://example.test/u/ada',
            boostUrl: 'https://example.test/profile?tab=boost',
            daysLeft: 1,
        });
        let call = queuedCall();
        expect(call.subject).toBe('Your FresherFlow recruiter boost ends in less than a day');
        expect(call.html).toContain('Your recruiter boost ends in less than a day');

        vi.clearAllMocks();
        queueMock.enqueueEmail.mockResolvedValue(undefined);

        await EmailService.sendProfileBoostReminder('u@example.test', null, {
            username: 'ada',
            pageUrl: 'https://example.test/u/ada',
            boostUrl: 'https://example.test/profile?tab=boost',
            daysLeft: 5,
        });
        call = queuedCall();
        expect(call.subject).toBe('Your FresherFlow recruiter boost ends in 5 days');
        expect(call.html).toContain('<p style="font-size: 15px; color: #333;">Hi,</p>');
        expect(call.html).toContain('href="https://example.test/profile?tab=boost"');
    });
});

describe('EmailService HTML escaping (Fix)', () => {
    it('escapes markup in job titles, companies, locations, and names in the digest', async () => {
        await EmailService.sendOpportunityDigest('u@example.test', '<b>Ada</b> & Co', [
            {
                title: '<script>alert(1)</script>',
                company: 'A & B <img src=x onerror=alert(2)>',
                location: 'Hyd"erabad',
                applyUrl: 'https://example.test/jobs/a?x="quoted"',
            },
        ]);

        const { html } = queuedCall();
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(html).toContain('A &amp; B &lt;img src=x onerror=alert(2)&gt;');
        expect(html).not.toContain('<b>Ada</b>');
        expect(html).toContain('&lt;b&gt;Ada&lt;/b&gt; &amp; Co');
        expect(html).toContain('Hyd&quot;erabad');
        expect(html).toContain('href="https://example.test/jobs/a?x=&quot;quoted&quot;"');
    });

    it('escapes markup in closing-soon, new-job, application-update, and boost fields', async () => {
        await EmailService.sendClosingSoonAlert('u@example.test', '<i>Eve</i>', {
            title: '<b>Job</b>',
            company: 'A&B',
            expiresText: '<u>soon</u>',
            applyUrl: 'https://example.test/jobs/a',
        });
        let html = queuedCall().html;
        expect(html).not.toContain('<b>Job</b>');
        expect(html).toContain('&lt;b&gt;Job&lt;/b&gt;');
        expect(html).toContain('A&amp;B');
        expect(html).toContain('&lt;u&gt;soon&lt;/u&gt;');
        expect(html).toContain('&lt;i&gt;Eve&lt;/i&gt;');

        vi.clearAllMocks();
        queueMock.enqueueEmail.mockResolvedValue(undefined);
        await EmailService.sendNewJobAlert('u@example.test', '<b>Ada</b> Lovelace', {
            title: 'T<t',
            company: 'C&Co',
            location: '<loc>',
            applyUrl: 'https://example.test/jobs/a',
        });
        html = queuedCall().html;
        expect(html).toContain('Hello &lt;b&gt;Ada&lt;/b&gt;,');
        expect(html).toContain('<h3 style="margin-top: 0; color: #000;">T&lt;t</h3>');
        expect(html).toContain('C&amp;Co');
        expect(html).toContain('&lt;loc&gt;');

        vi.clearAllMocks();
        queueMock.enqueueEmail.mockResolvedValue(undefined);
        await EmailService.sendApplicationUpdate('u@example.test', null, {
            title: '<T>',
            company: 'A&B',
            stage: '<SELECTED>',
            outcome: 'Offer & <bonus>',
        });
        html = queuedCall().html;
        expect(html).toContain('&lt;T&gt;');
        expect(html).toContain('Offer &amp; &lt;bonus&gt;');

        vi.clearAllMocks();
        queueMock.enqueueEmail.mockResolvedValue(undefined);
        await EmailService.sendProfileBoostReminder('u@example.test', null, {
            username: 'ada',
            pageUrl: 'https://example.test/u/<ada>',
            boostUrl: 'https://example.test/boost?a="b"',
            daysLeft: 3,
        });
        html = queuedCall().html;
        expect(html).toContain('https://example.test/u/&lt;ada&gt;');
        expect(html).toContain('href="https://example.test/boost?a=&quot;b&quot;"');
    });

    it('escapes the magic link in href and body text', async () => {
        await EmailService.sendMagicLink('u@example.test', 'https://example.test/magic?token=a"b<c>');

        const { html } = queuedCall();
        expect(html).not.toContain('token=a"b<c>');
        expect(html).toContain('token=a&quot;b&lt;c&gt;');
    });
});