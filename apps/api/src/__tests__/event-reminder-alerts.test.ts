import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opportunity, Profile } from '@fresherflow/types';

/**
 * Direct-service slice of eventReminderAlerts.service.ts
 * (sendEventRemindersForUser), previously at 0% lines (isolated probe via
 * alerts-cycle.test.ts, which mocks this sender: 0/17 lines, 0/18 branches).
 *
 * Seam: the public export observed at the mocked Prisma boundary and the
 * @fresherflow/utils ranker/URL helpers. Failure propagation is pinned as
 * implemented: this module has no internal catch — the alerts cycle
 * isolates sender failures via attemptSend (alertsCycle.service.ts).
 * Expected values are independent literals.
 */

const h = vi.hoisted(() => {
    const prismaMock = {
        alertDelivery: {
            findUnique: vi.fn(),
            create: vi.fn(),
        },
    };
    const utilsMock = {
        filterAndRankOpportunitiesForUser: vi.fn(),
        buildOpportunityUrl: vi.fn(),
    };
    return { prismaMock, utilsMock };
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

vi.mock('@fresherflow/utils', () => h.utilsMock);

import { sendEventRemindersForUser } from '../infrastructure/services/alerts/eventReminderAlerts.service';
import type { OpportunityEvent } from '../infrastructure/services/alerts/alertsShared';

const { prismaMock, utilsMock } = h;

const NOW = new Date('2026-04-10T12:00:00.000Z');
const FRONTEND_URL = 'https://example.test';

function eventRow(hoursFromNow: number, overrides: Record<string, unknown> = {}): OpportunityEvent {
    return {
        id: 'event-1',
        opportunityId: 'opp-1',
        eventType: 'REG_START',
        title: 'Acme drive',
        eventDate: new Date(NOW.getTime() + hoursFromNow * 3600_000),
        sourceLink: 'https://acme.example/drive',
        opportunity: {
            id: 'opp-1',
            slug: 'acme-drive',
            category: 'EMPLOYMENT',
        } as unknown as Opportunity,
        ...overrides,
    } as OpportunityEvent;
}

function makeUser(overrides: Record<string, unknown> = {}) {
    return {
        id: 'user-1',
        profile: { id: 'profile-1' } as unknown as Profile,
        ...overrides,
    };
}

const ENABLED = { enabled: true };
const CONTROLS_ON = { userAlertsEnabled: true };

beforeEach(() => {
    vi.clearAllMocks();
    utilsMock.buildOpportunityUrl.mockImplementation(
        (frontendUrl: string, slug: string, category?: string) =>
            `${frontendUrl}/${category === 'GOVERNMENT' ? 'govt' : 'jobs'}/${slug}`,
    );
    utilsMock.filterAndRankOpportunitiesForUser.mockImplementation(
        (opps: Opportunity[]) => opps.map((opportunity) => ({ opportunity, score: 80 })),
    );
    prismaMock.alertDelivery.findUnique.mockResolvedValue(null);
    prismaMock.alertDelivery.create.mockResolvedValue({ id: 'ad-1' });
});

describe('sendEventRemindersForUser gates', () => {
    it('returns false without ranking when admin controls disable user alerts', async () => {
        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(60)],
            { userAlertsEnabled: false },
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });

    it('returns false when the preference is disabled', async () => {
        const result = await sendEventRemindersForUser(FRONTEND_URL, makeUser(), { enabled: false }, NOW, [eventRow(60)], CONTROLS_ON);

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false when the user has no profile', async () => {
        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser({ profile: null }),
            ENABLED,
            NOW,
            [eventRow(60)],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });

    it('returns false without ranking when there are no active events', async () => {
        const result = await sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [], CONTROLS_ON);

        expect(result).toBe(false);
        expect(utilsMock.filterAndRankOpportunitiesForUser).not.toHaveBeenCalled();
    });
});

describe('sendEventRemindersForUser reminder windows (inclusive bounds)', () => {
    it.each([
        [72, 'T3D'],
        [60, 'T3D'],
        [48, 'T3D'],
        [24, 'T1D'],
        [18, 'T1D'],
        [12, 'T1D'],
        [6, 'T0D'],
        [0, 'T0D'],
        [-0.5, 'T0D'],
    ])('event %+lh from now reminds in window %s', async (hours, windowKey) => {
        const result = await sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [eventRow(hours)], CONTROLS_ON);

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.dedupeKey).toBe(
            `user-1:EVENT_REMINDER:event-1:${windowKey}`,
        );
    });

    it.each([
        [96, 'beyond the 4d fetch horizon window cap (72h)'],
        [73, 'just past T3D upper bound'],
        [36, 'in the 24h-48h gap between T1D and T3D'],
        [9, 'in the 6h-12h gap between T0D and T1D'],
        [-0.6, 'just past the T0D -0.5h lower bound (already started)'],
        [-2, 'started long ago'],
    ])('event %+lh from now is out of window (%s) and sends nothing', async (hours) => {
        const result = await sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [eventRow(hours)], CONTROLS_ON);

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });

    it('treats an unparseable eventDate as out of window (NaN diff)', async () => {
        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(60, { eventDate: 'not-a-date' })],
            CONTROLS_ON,
        );

        expect(result).toBe(false);
        expect(prismaMock.alertDelivery.create).not.toHaveBeenCalled();
    });
});

describe('sendEventRemindersForUser per-event evaluation', () => {
    it('ranks the single event opportunity with the user profile and id', async () => {
        const event = eventRow(60);

        await sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [event], CONTROLS_ON);

        expect(utilsMock.filterAndRankOpportunitiesForUser).toHaveBeenCalledWith(
            [event.opportunity],
            expect.objectContaining({ id: 'profile-1' }),
            'user-1',
        );
    });

    it('skips an event the ranker excludes and reminds for the next in-window event', async () => {
        utilsMock.filterAndRankOpportunitiesForUser
            .mockReturnValueOnce([])
            .mockImplementation((opps: Opportunity[]) => opps.map((opportunity) => ({ opportunity, score: 80 })));

        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(60, { id: 'event-1' }), eventRow(60, { id: 'event-2' })],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.dedupeKey).toBe(
            'user-1:EVENT_REMINDER:event-2:T3D',
        );
    });

    it('skips a deduped event and continues to the next in-window event', async () => {
        prismaMock.alertDelivery.findUnique.mockImplementation(async (arg: { where: { dedupeKey: string } }) =>
            arg.where.dedupeKey.includes('event-1') ? { id: 'ad-existing' } : null,
        );

        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(60, { id: 'event-1' }), eventRow(20, { id: 'event-2' })],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create.mock.calls[0][0].data.dedupeKey).toBe(
            'user-1:EVENT_REMINDER:event-2:T1D',
        );
    });

    it('returns true after the first reminder and does not evaluate later events', async () => {
        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(60, { id: 'event-1' }), eventRow(60, { id: 'event-2' })],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        expect(utilsMock.filterAndRankOpportunitiesForUser).toHaveBeenCalledTimes(1);
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledTimes(1);
    });
});

describe('sendEventRemindersForUser delivery row', () => {
    it('writes the exact APP delivery row and reminder-window metadata', async () => {
        const result = await sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [eventRow(72)], CONTROLS_ON);

        expect(result).toBe(true);
        expect(prismaMock.alertDelivery.create).toHaveBeenCalledWith({
            data: {
                userId: 'user-1',
                opportunityId: 'opp-1',
                kind: 'EVENT_REMINDER',
                channel: 'APP',
                dedupeKey: 'user-1:EVENT_REMINDER:event-1:T3D',
                metadata: JSON.stringify({
                    eventId: 'event-1',
                    eventType: 'REG_START',
                    eventTitle: 'Acme drive',
                    eventDate: '2026-04-13T12:00:00.000Z',
                    reminderWindow: 'T3D',
                    sourceLink: 'https://acme.example/drive',
                    applyUrl: 'https://example.test/jobs/acme-drive',
                }),
            },
        });
    });

    it('stores null sourceLink and passes a string eventDate through metadata', async () => {
        const result = await sendEventRemindersForUser(
            FRONTEND_URL,
            makeUser(),
            ENABLED,
            NOW,
            [eventRow(20, { sourceLink: null, eventDate: '2026-04-11T08:00:00.000Z' })],
            CONTROLS_ON,
        );

        expect(result).toBe(true);
        const metadata = JSON.parse(prismaMock.alertDelivery.create.mock.calls[0][0].data.metadata as string);
        expect(metadata).toMatchObject({
            eventDate: '2026-04-11T08:00:00.000Z',
            reminderWindow: 'T1D',
            sourceLink: null,
        });
    });
});

describe('sendEventRemindersForUser failure propagation (cycle isolates via attemptSend)', () => {
    it('propagates a dedupe lookup failure', async () => {
        prismaMock.alertDelivery.findUnique.mockRejectedValue(new Error('db down'));

        await expect(
            sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [eventRow(60)], CONTROLS_ON),
        ).rejects.toThrow('db down');
    });

    it('propagates a delivery create failure', async () => {
        prismaMock.alertDelivery.create.mockRejectedValue(new Error('db down'));

        await expect(
            sendEventRemindersForUser(FRONTEND_URL, makeUser(), ENABLED, NOW, [eventRow(60)], CONTROLS_ON),
        ).rejects.toThrow('db down');
    });
});