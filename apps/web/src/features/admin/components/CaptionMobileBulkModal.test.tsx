// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import { CaptionMobileBulkModal } from './CaptionMobileBulkModal';

/**
 * Characterization tests for the mobile bulk modal extracted from CaptionsTool.
 * Seam is the props interface: data and callbacks in, JSX out. The parent
 * keeps the open flag and passes onClose; rendered content is the modal
 * itself (backdrop included) as implemented today.
 */

function makeOpp(overrides: Partial<Opportunity> = {}): Opportunity {
    return {
        id: 'opp-1',
        slug: 'acme-sde',
        category: OpportunityCategory.EMPLOYMENT,
        employmentTypes: [EmploymentType.FULL_TIME],
        sector: Sector.PRIVATE,
        sourceKind: OpportunitySourceKind.SCRAPED,
        status: OpportunityStatus.PUBLISHED,
        title: 'Software Engineer',
        company: 'Acme',
        description: '',
        allowedDegrees: [EducationLevel.DEGREE],
        allowedCourses: [],
        allowedPassoutYears: [2025, 2026],
        requiredSkills: [],
        locations: ['Bengaluru'],
        linkHealth: LinkHealth.HEALTHY,
        verificationFailures: 0,
        lastVerifiedAt: '2026-01-01T00:00:00.000Z',
        postedAt: new Date().toISOString(),
        sharesCount: 0,
        savesCount: 0,
        clicksCount: 0,
        commentsCount: 0,
        trendingScore: 0,
        postedByUserId: 'user-1',
        adminId: 'admin-1',
        ...overrides,
    };
}

const baseProps = () => ({
    opportunities: [makeOpp(), makeOpp({ id: 'opp-2', slug: 'globex-da', company: 'Globex', title: 'Data Analyst', locations: ['Hyderabad'] })],
    selectedOppIds: ['opp-1', 'opp-2'] as string[],
    bulkPreviewPlatform: 'whatsapp' as const,
    copiedStates: {} as Record<string, boolean>,
    workerOnline: true,
    platforms: { telegram: true, x: true, linkedin: true },
    sendStatuses: {} as Record<string, 'idle' | 'sending' | 'sent' | 'error'>,
    onCopy: vi.fn(async () => {}),
    onSendCaption: vi.fn(async () => {}),
    onClose: vi.fn(),
});

afterEach(() => { cleanup(); });

function buttonByText(container: HTMLElement, needle: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find((b) => (b.textContent || '').includes(needle));
    expect(btn, 'button with text ' + needle).toBeTruthy();
    return btn!;
}

describe('CaptionMobileBulkModal', () => {
    it('renders heading and selected count', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} />);
        expect(screen.getByText('Bulk Job Updates')).toBeTruthy();
        expect(container.textContent).toContain('2 job(s)');
    });

    it('renders zero count when nothing selected (copy stays enabled as implemented)', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} selectedOppIds={[]} />);
        expect(container.textContent).toContain('0 job(s)');
        expect(buttonByText(container, 'Copy').disabled).toBe(false);
    });

    it('calls onCopy with whatsapp bulk caption and bulk_m key on Copy click', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} />);
        fireEvent.click(buttonByText(container, 'Copy'));
        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const call = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(call[1]).toBe('bulk_m');
        expect(call[0]).toContain("Today's Verified Fresher Job Updates");
        expect(call[0]).toContain('1. *Acme — Software Engineer*');
        expect(call[0]).toContain('2. *Globex — Data Analyst*');
        expect(props.onClose).not.toHaveBeenCalled();
    });

    it('calls onCopy with telegram bulk caption when telegram preview is active', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} bulkPreviewPlatform="telegram" />);
        fireEvent.click(buttonByText(container, 'Copy'));
        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const call = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(call[1]).toBe('bulk_m');
        expect(call[0]).toContain("Today's Fresher Job Updates");
        expect(call[0]).not.toContain('Verified');
    });

    it('shows Copied instead of Copy when bulk_m copied state set', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} copiedStates={{ bulk_m: true }} />);
        expect(buttonByText(container, 'Copied').textContent).toContain('Copied');
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').trim() === 'Copy')).toBe(false);
    });

    it('calls onClose when Close button is clicked', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} />);
        fireEvent.click(buttonByText(container, 'Close'));
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when backdrop is clicked', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} />);
        fireEvent.click(container.firstChild as Element);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('does not call onClose when inner panel content is clicked (stopPropagation)', () => {
        const props = baseProps();
        render(<CaptionMobileBulkModal {...props} />);
        fireEvent.click(screen.getByText('Bulk Job Updates'));
        expect(props.onClose).not.toHaveBeenCalled();
    });

    it('does not render Publish Bulk to TG when worker offline', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} workerOnline={false} />);
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').includes('Publish Bulk to TG'))).toBe(false);
        expect(buttonByText(container, 'Close')).toBeTruthy();
    });

    it('disables Publish Bulk to TG when telegram not configured or nothing selected', () => {
        const props = baseProps();
        const { container, rerender } = render(<CaptionMobileBulkModal {...props} platforms={{ telegram: false, x: true, linkedin: true }} />);
        expect(buttonByText(container, 'Publish Bulk to TG').disabled).toBe(true);
        rerender(<CaptionMobileBulkModal {...props} selectedOppIds={[]} />);
        expect(buttonByText(container, 'Publish Bulk to TG').disabled).toBe(true);
    });

    it('calls onSendCaption with telegram bulk caption and bulk_send_telegram key regardless of preview platform', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} />);
        fireEvent.click(buttonByText(container, 'Publish Bulk to TG'));
        expect(props.onSendCaption).toHaveBeenCalledTimes(1);
        const call = props.onSendCaption.mock.calls[0] as unknown as [string, string, string];
        expect(call[0]).toBe('telegram');
        expect(call[2]).toBe('bulk_send_telegram');
        expect(call[1]).toContain("Today's Fresher Job Updates");
        expect(call[1]).not.toContain('Verified');
        expect(call[1]).toContain('1. Acme — Software Engineer');
        expect(call[1]).toContain('2. Globex — Data Analyst');
    });

    it('shows Publishing to TG and disables button while bulk send is sending', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} sendStatuses={{ bulk_send_telegram: 'sending' }} />);
        expect(buttonByText(container, 'Publishing to TG').disabled).toBe(true);
    });

    it('shows Published to TG when bulk send status is sent', () => {
        const props = baseProps();
        const { container } = render(<CaptionMobileBulkModal {...props} sendStatuses={{ bulk_send_telegram: 'sent' }} />);
        expect(buttonByText(container, 'Published to TG')).toBeTruthy();
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').includes('Publish Bulk to TG'))).toBe(false);
    });
});
