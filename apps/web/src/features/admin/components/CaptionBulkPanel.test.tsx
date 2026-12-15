// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EducationLevel, EmploymentType, LinkHealth, Opportunity, OpportunityCategory, OpportunitySourceKind, OpportunityStatus, Sector } from '@fresherflow/types';

import { CaptionBulkPanel } from './CaptionBulkPanel';

/**
 * Characterization tests for the desktop bulk panel extracted from CaptionsTool.
 * Seam is the props interface: data and callbacks in, JSX out.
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
    onBulkPreviewPlatformChange: vi.fn(),
    onCopy: vi.fn(async () => {}),
    onSendCaption: vi.fn(async () => {}),
});

afterEach(() => { cleanup(); });

function buttonByText(container: HTMLElement, needle: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find((b) => (b.textContent || '').includes(needle));
    expect(btn, 'button with text ' + needle).toBeTruthy();
    return btn!;
}

function buttonByTitle(container: HTMLElement, title: string): HTMLButtonElement {
    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.getAttribute('title') === title);
    expect(btn, 'button with title ' + title).toBeTruthy();
    return btn!;
}

describe('CaptionBulkPanel', () => {
    it('renders heading and selected count', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
        expect(screen.getByText("Today's Bulk Job Updates")).toBeTruthy();
        expect(container.textContent).toContain('2 job(s)');
    });

    it('shows empty placeholder and disables Copy Bulk when nothing selected', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} selectedOppIds={[]} />);
        expect(container.textContent).toContain('0 job(s)');
        expect(container.textContent).toContain('Check boxes next to jobs on the left to generate bulk captions.');
        expect(buttonByText(container, 'Copy Bulk').disabled).toBe(true);
    });

    it('previews whatsapp bulk caption for selected opportunities', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
        expect(container.textContent).toContain("Today's Verified Fresher Job Updates");
        expect(container.textContent).toContain('1. *Acme — Software Engineer*');
        expect(container.textContent).toContain('2. *Globex — Data Analyst*');
        expect(container.textContent).toContain('2025 / 2026 Batch');
        expect(container.textContent).toContain('Bengaluru');
        expect(container.textContent).toContain('Hyderabad');
    });

    it('previews telegram bulk caption when telegram preview platform is active', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} bulkPreviewPlatform="telegram" />);
        expect(container.textContent).toContain("Today's Fresher Job Updates");
        expect(container.textContent).not.toContain('Verified Fresher');
        expect(container.textContent).toContain('1. Acme — Software Engineer');
    });

    it('calls onCopy with whatsapp bulk caption and bulk key on Copy Bulk click', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
        fireEvent.click(buttonByText(container, 'Copy Bulk'));
        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const call = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(call[1]).toBe('bulk');
        expect(call[0]).toContain("Today's Verified Fresher Job Updates");
        expect(call[0]).toContain('1. *Acme — Software Engineer*');
    });

    it('calls onCopy with telegram bulk caption when telegram preview', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} bulkPreviewPlatform="telegram" />);
        fireEvent.click(buttonByText(container, 'Copy Bulk'));
        expect(props.onCopy).toHaveBeenCalledTimes(1);
        const call = props.onCopy.mock.calls[0] as unknown as [string, string];
        expect(call[1]).toBe('bulk');
        expect(call[0]).toContain("Today's Fresher Job Updates");
        expect(call[0]).not.toContain('Verified');
    });

    it('shows Copied instead of Copy Bulk when bulk copied state set', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} copiedStates={{ bulk: true }} />);
        expect(buttonByText(container, 'Copied').textContent).toContain('Copied');
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').includes('Copy Bulk'))).toBe(false);
    });

    it('renders four preview platform buttons and calls change handler on click', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
        const ps = ['whatsapp', 'telegram', 'twitter', 'linkedin'];
        for (const p of ps) { expect(buttonByTitle(container, 'Preview for ' + p)).toBeTruthy(); }
        fireEvent.click(buttonByTitle(container, 'Preview for telegram'));
        expect(props.onBulkPreviewPlatformChange).toHaveBeenCalledTimes(1);
        expect(props.onBulkPreviewPlatformChange).toHaveBeenCalledWith('telegram');
        fireEvent.click(buttonByTitle(container, 'Preview for linkedin'));
        expect(props.onBulkPreviewPlatformChange).toHaveBeenCalledTimes(2);
        expect(props.onBulkPreviewPlatformChange).toHaveBeenLastCalledWith('linkedin');
    });

    it('styles only active preview platform button as active', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
        expect(buttonByTitle(container, 'Preview for whatsapp').className).toContain('bg-surface-warm');
        expect(buttonByTitle(container, 'Preview for whatsapp').className).toContain('border-border');
        expect(buttonByTitle(container, 'Preview for telegram').className).toContain('border-transparent');
        expect(buttonByTitle(container, 'Preview for telegram').className).not.toContain('bg-surface-warm');
    });

    it('does not render Publish Bulk to TG when worker offline', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} workerOnline={false} />);
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').includes('Publish Bulk to TG'))).toBe(false);
    });

    it('disables Publish Bulk to TG when telegram not configured or nothing selected', () => {
        const props = baseProps();
        const { container, rerender } = render(<CaptionBulkPanel {...props} platforms={{ telegram: false, x: true, linkedin: true }} />);
        expect(buttonByText(container, 'Publish Bulk to TG').disabled).toBe(true);
        rerender(<CaptionBulkPanel {...props} selectedOppIds={[]} />);
        expect(buttonByText(container, 'Publish Bulk to TG').disabled).toBe(true);
    });

    it('calls onSendCaption with telegram bulk caption and bulk_send_telegram key regardless of preview platform', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} />);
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
        const { container } = render(<CaptionBulkPanel {...props} sendStatuses={{ bulk_send_telegram: 'sending' }} />);
        expect(buttonByText(container, 'Publishing to TG').disabled).toBe(true);
    });

    it('shows Published to TG when bulk send status is sent', () => {
        const props = baseProps();
        const { container } = render(<CaptionBulkPanel {...props} sendStatuses={{ bulk_send_telegram: 'sent' }} />);
        expect(buttonByText(container, 'Published to TG')).toBeTruthy();
        expect(Array.from(container.querySelectorAll('button')).some((b) => (b.textContent || '').includes('Publish Bulk to TG'))).toBe(false);
    });
});
