// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Opportunity } from '@fresherflow/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SubmissionPreviewModal } from './SubmissionPreviewModal';
import type { CommunitySubmission } from './SubmissionRow';

/**
 * Characterization tests for the submission preview modal extracted from
 * CommunitySubmissionsQueue. Seam is the props interface: the previewed
 * submission (or null) and onClose in; Dialog JSX out. The modal owns its
 * opportunity fetch (opp/isLoading/fetchError + effect) end-to-end, keyed
 * on submission.opportunityId via adminApi.getOpportunity.
 */

const getOpportunityMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/admin', () => ({ adminApi: { getOpportunity: getOpportunityMock } }));

function makeSubmission(overrides: Partial<CommunitySubmission> = {}): CommunitySubmission {
    return {
        id: 'sub-1',
        sourceUrl: 'https://example.com/job-posting',
        applyUrl: null,
        title: 'Backend Intern',
        company: 'Acme Corp',
        description: 'Submitted description',
        status: 'PENDING_REVIEW',
        createdAt: '2026-01-15T10:30:00.000Z',
        extractedData: { guestName: 'Jane Guest', guestContact: 'jane@example.com' },
        opportunityId: null,
        submittedBy: null,
        opportunity: null,
        ...overrides,
    };
}

function makeOpp(overrides: Record<string, unknown> = {}): Opportunity {
    return {
        description: 'Official description',
        locations: ['Bengaluru', 'Remote'],
        salaryRange: '₹6-8 LPA',
        employmentTypes: ['Full-time'],
        workMode: 'Hybrid',
        allowedDegrees: ['B.Tech'],
        allowedPassoutYears: ['2026', '2025'],
        requiredSkills: ['React', 'Node'],
        sourceLink: 'https://source.example.com/job',
        walkInDetails: { dates: ['01 Mar 2026'], timeRange: '10 AM', venueAddress: 'Acme HQ' },
        ...overrides,
    } as unknown as Opportunity;
}

beforeEach(() => {
    getOpportunityMock.mockReset();
});

afterEach(() => { cleanup(); });

describe('SubmissionPreviewModal', () => {
    it('renders nothing and never fetches when submission is null', () => {
        render(<SubmissionPreviewModal submission={null} onClose={vi.fn()} />);

        expect(screen.queryByText('Backend Intern')).toBeNull();
        expect(getOpportunityMock).not.toHaveBeenCalled();
    });

    it('shows submitted fields with the unavailable fallback copy when there is no opportunityId', async () => {
        render(<SubmissionPreviewModal submission={makeSubmission()} onClose={vi.fn()} />);

        expect(await screen.findByText('Full draft unavailable for this submission; showing submitted fields.')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Backend Intern' })).toBeTruthy();
        expect(screen.getByText(/Jane Guest \(guest · jane@example\.com\)/)).toBeTruthy();
        expect(screen.getByText('Submitted description')).toBeTruthy();
        const link = screen.getByRole('link', { name: /example\.com\/job-posting/ });
        expect(link.getAttribute('href')).toBe('https://example.com/job-posting');
        expect(getOpportunityMock).not.toHaveBeenCalled();
    });

    it('fetches the linked opportunity and renders its description, meta grid, walk-in block, and source link', async () => {
        getOpportunityMock.mockResolvedValue({ opportunity: makeOpp() });
        render(
            <SubmissionPreviewModal
                submission={makeSubmission({ opportunityId: 'opp-1' })}
                onClose={vi.fn()}
            />,
        );

        expect(await screen.findByText('Official description')).toBeTruthy();
        expect(getOpportunityMock).toHaveBeenCalledWith('opp-1');
        expect(screen.queryByText('Submitted description')).toBeNull();

        expect(screen.getByText('Locations')).toBeTruthy();
        expect(screen.getByText('Bengaluru, Remote')).toBeTruthy();
        expect(screen.getByText('Salary')).toBeTruthy();
        expect(screen.getByText('₹6-8 LPA')).toBeTruthy();
        expect(screen.getByText('Employment')).toBeTruthy();
        expect(screen.getByText('Full-time, Hybrid')).toBeTruthy();
        expect(screen.getByText('Eligibility')).toBeTruthy();
        expect(screen.getByText('Degrees: B.Tech · Batch: 2025, 2026 · Skills: React, Node')).toBeTruthy();

        expect(screen.getByText('Walk-in')).toBeTruthy();
        expect(screen.getByText('01 Mar 2026 · 10 AM')).toBeTruthy();
        expect(screen.getByText('Acme HQ')).toBeTruthy();

        const link = screen.getByRole('link', { name: /source\.example\.com/ });
        expect(link.getAttribute('href')).toBe('https://source.example.com/job');
    });

    it('derives salary text by stipend, then salaryRange, then min–max, else Not specified', async () => {
        const opps: Record<string, Opportunity> = {
            'opp-stipend': makeOpp({ stipend: '₹5,000/month', salaryRange: '₹6-8 LPA' }),
            'opp-range': makeOpp({ stipend: null, salaryRange: null, salaryMin: 10000, salaryMax: 20000 }),
            'opp-none': makeOpp({ stipend: null, salaryRange: null, salaryMin: null, salaryMax: null, locations: [], employmentTypes: [], workMode: null, allowedDegrees: [], allowedPassoutYears: [], requiredSkills: [], walkInDetails: null }),
        };
        getOpportunityMock.mockImplementation((id: string) => Promise.resolve({ opportunity: opps[id] }));

        const { rerender } = render(
            <SubmissionPreviewModal submission={makeSubmission({ opportunityId: 'opp-stipend' })} onClose={vi.fn()} />,
        );
        expect(await screen.findByText('₹5,000/month')).toBeTruthy();

        rerender(
            <SubmissionPreviewModal submission={makeSubmission({ id: 'sub-2', opportunityId: 'opp-range' })} onClose={vi.fn()} />,
        );
        expect(await screen.findByText('10000 – 20000')).toBeTruthy();

        rerender(
            <SubmissionPreviewModal submission={makeSubmission({ id: 'sub-3', opportunityId: 'opp-none' })} onClose={vi.fn()} />,
        );
        expect(await screen.findAllByText('Not specified')).toHaveLength(4);
        expect(screen.queryByText('Walk-in')).toBeNull();
    });

    it('shows the fetch error with submitted fields when loading the opportunity fails', async () => {
        getOpportunityMock.mockRejectedValue(new Error('boom'));
        render(
            <SubmissionPreviewModal submission={makeSubmission({ opportunityId: 'opp-1' })} onClose={vi.fn()} />,
        );

        expect(await screen.findByText('Full draft unavailable (boom); showing submitted fields.')).toBeTruthy();
        expect(screen.getByText('Submitted description')).toBeTruthy();
    });

    it('reports Opportunity data not found when the response carries no opportunity', async () => {
        getOpportunityMock.mockResolvedValue({});
        render(
            <SubmissionPreviewModal submission={makeSubmission({ opportunityId: 'opp-1' })} onClose={vi.fn()} />,
        );

        expect(await screen.findByText(/Full draft unavailable \(Opportunity data not found\); showing submitted fields\./)).toBeTruthy();
    });

    it('shows the header with loading skeletons while the fetch is pending, then the loaded content', async () => {
        let resolveFetch!: (value: { opportunity: Opportunity }) => void;
        getOpportunityMock.mockImplementation(
            () => new Promise<{ opportunity: Opportunity }>((resolve) => { resolveFetch = resolve; }),
        );
        render(
            <SubmissionPreviewModal submission={makeSubmission({ opportunityId: 'opp-1' })} onClose={vi.fn()} />,
        );

        expect(screen.getByRole('heading', { name: 'Backend Intern' })).toBeTruthy();
        expect(screen.queryByText(/Full draft unavailable/)).toBeNull();
        expect(screen.queryByText('Official description')).toBeNull();

        resolveFetch({ opportunity: makeOpp() });
        expect(await screen.findByText('Official description')).toBeTruthy();
    });

    it('fires onClose from the Dialog close button and on Escape', async () => {
        const onClose = vi.fn();
        render(<SubmissionPreviewModal submission={makeSubmission()} onClose={onClose} />);
        expect(await screen.findByText('Full draft unavailable for this submission; showing submitted fields.')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onClose).toHaveBeenCalledTimes(1);

        onClose.mockClear();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
