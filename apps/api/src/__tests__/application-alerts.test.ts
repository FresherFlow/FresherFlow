import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Direct-service slice of applicationAlerts.service.ts
 * (notifyApplicationStageChange), previously at 0% lines (isolated probe
 * via userApplications.test.ts, which never loads this module: 0/18 lines,
 * 0/21 branches, 0/1 functions).
 *
 * Seam: the exported function observed at its module boundaries — Prisma
 * user/opportunity lookups, dispatchAlert, EmailService and sendNewJobPush
 * (all mocked). Best-effort semantics are pinned as implemented: email and
 * push failures are logged and swallowed inside the function, while the
 * APP dispatch runs first, so a throwing dispatch aborts the email/push
 * attempts into the outer catch (the function itself never throws).
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        user: { findUnique: vi.fn() },
        opportunity: { findUnique: vi.fn() },
    };
    const dispatchMock = {
        dispatchAlert: vi.fn(),
        getDispatchDateBucket: vi.fn(),
        newCorrelationId: vi.fn(),
    };
    const emailMock = { sendApplicationUpdate: vi.fn() };
    const pushMock = { sendNewJobPush: vi.fn() };
    const loggerMock = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    };
    return { prismaMock, dispatchMock, emailMock, pushMock, loggerMock };
});

vi.mock('../infrastructure/database/prisma', () => ({
    default: h.prismaMock,
    prisma: h.prismaMock,
}));

vi.mock('@fresherflow/database', async () => ({
    ...(await import('./helpers/dbEnums')),
    prisma: h.prismaMock,
    redis: {},
}));

vi.mock('@fresherflow/utils', () => ({
    logger: h.loggerMock,
}));

vi.mock('../infrastructure/services/alerts/alertDispatch.service', () => ({
    dispatchAlert: h.dispatchMock.dispatchAlert,
    getDispatchDateBucket: h.dispatchMock.getDispatchDateBucket,
    newCorrelationId: h.dispatchMock.newCorrelationId,
}));

vi.mock('../infrastructure/services/alerts/email.service', () => ({
    EmailService: { sendApplicationUpdate: h.emailMock.sendApplicationUpdate },
}));

vi.mock('../infrastructure/services/alerts/push.service', () => ({
    sendNewJobPush: h.pushMock.sendNewJobPush,
}));

import { notifyApplicationStageChange } from '../infrastructure/services/alerts/applicationAlerts.service';

const { prismaMock, dispatchMock, emailMock, pushMock, loggerMock } = h;

const CHANGE = {
    userId: 'user-1',
    opportunityId: 'opp-1',
    applicationId: 'app-1',
    fromStage: 'APPLIED' as string | null,
    toStage: 'INTERVIEW_SCHEDULED',
    outcome: 'Offer released' as string | null,
};

function appChange(overrides: Record<string, unknown> = {}) {
    return { ...CHANGE, ...overrides };
}

beforeEach(() => {
    vi.clearAllMocks();
    dispatchMock.newCorrelationId.mockReturnValue('corr-1');
    dispatchMock.getDispatchDateBucket.mockReturnValue('2026-04-10');
    dispatchMock.dispatchAlert.mockResolvedValue({
        correlationId: 'corr-1',
        delivered: ['APP'],
        skipped: [],
        failed: [],
    });
    prismaMock.user.findUnique.mockResolvedValue({
        email: 'u@example.test',
        fullName: 'Test User',
        alertPreference: { enabled: true, emailEnabled: true },
    });
    prismaMock.opportunity.findUnique.mockResolvedValue({
        title: 'Backend Intern',
        company: 'Acme',
        slug: 'backend-intern-at-acme',
        category: 'EMPLOYMENT',
    });
    emailMock.sendApplicationUpdate.mockResolvedValue(undefined);
    pushMock.sendNewJobPush.mockResolvedValue(true);
});

describe('notifyApplicationStageChange happy path', () => {
    it('dispatches APP, then emails and pushes with exact payloads', async () => {
        await notifyApplicationStageChange(appChange());

        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
            where: { id: 'user-1' },
            select: { email: true, fullName: true, alertPreference: { select: { enabled: true, emailEnabled: true } } },
        });
        expect(prismaMock.opportunity.findUnique).toHaveBeenCalledWith({
            where: { id: 'opp-1' },
            select: { title: true, company: true, slug: true, category: true },
        });
        expect(dispatchMock.dispatchAlert).toHaveBeenCalledWith({
            userId: 'user-1',
            opportunityId: 'opp-1',
            kind: 'APPLICATION_UPDATE',
            dedupeKeyBase: 'user-1:APPLICATION_UPDATE:app-1:INTERVIEW_SCHEDULED:2026-04-10',
            channels: ['APP'],
            metadata: {
                applicationId: 'app-1',
                fromStage: 'APPLIED',
                toStage: 'INTERVIEW_SCHEDULED',
                outcome: 'Offer released',
            },
            correlationId: 'corr-1',
        });
        expect(emailMock.sendApplicationUpdate).toHaveBeenCalledWith('u@example.test', 'Test User', {
            title: 'Backend Intern',
            company: 'Acme',
            stage: 'INTERVIEW_SCHEDULED',
            outcome: 'Offer released',
        });
        expect(pushMock.sendNewJobPush).toHaveBeenCalledWith('user-1', {
            title: 'Backend Intern — INTERVIEW_SCHEDULED',
            company: 'Acme',
            opportunityId: 'opp-1',
            opportunitySlug: 'backend-intern-at-acme',
            category: 'EMPLOYMENT',
        });
        expect(loggerMock.warn).not.toHaveBeenCalled();
    });

    it('stores a null outcome in metadata and email payload when none is recorded', async () => {
        await notifyApplicationStageChange(appChange({ outcome: undefined }));

        expect(dispatchMock.dispatchAlert.mock.calls[0][0].metadata.outcome).toBeNull();
        expect(emailMock.sendApplicationUpdate.mock.calls[0][2].outcome).toBeNull();
    });
});

describe('notifyApplicationStageChange gates', () => {
    it('returns without dispatching anything when the user disabled alerts', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            email: 'u@example.test',
            fullName: 'Test User',
            alertPreference: { enabled: false, emailEnabled: true },
        });

        await notifyApplicationStageChange(appChange());

        expect(prismaMock.opportunity.findUnique).not.toHaveBeenCalled();
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        expect(pushMock.sendNewJobPush).not.toHaveBeenCalled();
    });

    it('still dispatches APP for a missing user (no preference to disable), but skips email', async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);

        await notifyApplicationStageChange(appChange());

        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(1);
        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        // Opportunity exists, so the push attempt still happens.
        expect(pushMock.sendNewJobPush).toHaveBeenCalledTimes(1);
    });

    it('still dispatches APP when the opportunity is gone, but skips email and push', async () => {
        prismaMock.opportunity.findUnique.mockResolvedValue(null);

        await notifyApplicationStageChange(appChange());

        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(1);
        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        expect(pushMock.sendNewJobPush).not.toHaveBeenCalled();
    });

    it('skips email when the preference disables email, but still dispatches and pushes', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            email: 'u@example.test',
            fullName: 'Test User',
            alertPreference: { enabled: true, emailEnabled: false },
        });

        await notifyApplicationStageChange(appChange());

        expect(dispatchMock.dispatchAlert).toHaveBeenCalledTimes(1);
        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        expect(pushMock.sendNewJobPush).toHaveBeenCalledTimes(1);
    });

    it('skips email when the user has no email address', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            email: null,
            fullName: 'Test User',
            alertPreference: { enabled: true, emailEnabled: true },
        });

        await notifyApplicationStageChange(appChange());

        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        expect(pushMock.sendNewJobPush).toHaveBeenCalledTimes(1);
    });

    it('sends email when the preference row is absent entirely (defaults allow)', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            email: 'u@example.test',
            fullName: 'Test User',
            alertPreference: null,
        });

        await notifyApplicationStageChange(appChange());

        expect(emailMock.sendApplicationUpdate).toHaveBeenCalledTimes(1);
    });
});

describe('notifyApplicationStageChange failure isolation', () => {
    it('logs and swallows an email failure, still attempting push', async () => {
        emailMock.sendApplicationUpdate.mockRejectedValue(new Error('smtp down'));

        await expect(notifyApplicationStageChange(appChange())).resolves.toBeUndefined();

        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Update email failed', {
            userId: 'user-1',
            error: 'smtp down',
        });
        expect(pushMock.sendNewJobPush).toHaveBeenCalledTimes(1);
    });

    it('stringifies a non-Error email failure', async () => {
        emailMock.sendApplicationUpdate.mockRejectedValue('smtp-boom');

        await notifyApplicationStageChange(appChange());

        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Update email failed', {
            userId: 'user-1',
            error: 'smtp-boom',
        });
    });

    it('logs and swallows a push failure', async () => {
        pushMock.sendNewJobPush.mockRejectedValue(new Error('queue down'));

        await expect(notifyApplicationStageChange(appChange())).resolves.toBeUndefined();

        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Update push failed', {
            userId: 'user-1',
            error: 'queue down',
        });
    });

    it('stringifies a non-Error push failure', async () => {
        pushMock.sendNewJobPush.mockRejectedValue('queue-boom');

        await notifyApplicationStageChange(appChange());

        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Update push failed', {
            userId: 'user-1',
            error: 'queue-boom',
        });
    });

    it('aborts email/push into the outer catch when the APP dispatch itself throws', async () => {
        dispatchMock.dispatchAlert.mockRejectedValue(new Error('db down'));

        await expect(notifyApplicationStageChange(appChange())).resolves.toBeUndefined();

        expect(emailMock.sendApplicationUpdate).not.toHaveBeenCalled();
        expect(pushMock.sendNewJobPush).not.toHaveBeenCalled();
        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Stage-change notification failed', {
            applicationId: 'app-1',
            error: 'db down',
        });
    });

    it('logs a user-lookup failure in the outer catch and dispatches nothing', async () => {
        prismaMock.user.findUnique.mockRejectedValue(new Error('db down'));

        await expect(notifyApplicationStageChange(appChange())).resolves.toBeUndefined();

        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Stage-change notification failed', {
            applicationId: 'app-1',
            error: 'db down',
        });
    });

    it('stringifies a non-Error outer failure', async () => {
        prismaMock.opportunity.findUnique.mockRejectedValue('db-boom');

        await expect(notifyApplicationStageChange(appChange())).resolves.toBeUndefined();

        expect(loggerMock.warn).toHaveBeenCalledWith('[application-alerts] Stage-change notification failed', {
            applicationId: 'app-1',
            error: 'db-boom',
        });
        expect(dispatchMock.dispatchAlert).not.toHaveBeenCalled();
    });
});