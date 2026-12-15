// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type Opportunity } from '@fresherflow/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GovernmentHeaderSummary, GovernmentQuickOverview, GovernmentKeyDates } from './GovernmentJobDetailPartsHeader';

afterEach(() => {
    cleanup();
});
describe('GovernmentKeyDates', () => {
    function baseDates() {
        return {
            parsedNotificationIssuedDate: '10 Jan 2026',
            parsedStartDate: '12 Jan 2026',
            parsedEndDate: '25 Jan 2026',
            parsedAdmitCardDate: '01 Feb 2026',
            parsedExamDate: '15 Feb 2026',
            parsedResultDate: '02 Mar 2026',
        };
    }

    function baseProps() {
        return {
            dates: baseDates(),
            listingState: 'ACTIVE',
            onScrollToResources: vi.fn(),
        };
    }

    it('renders all six date rows with labels and values, highlighting Ends in destructive when announced and not expired', () => {
        render(<GovernmentKeyDates {...baseProps()} />);

        expect(screen.getByRole('heading', { name: 'Key Dates' })).toBeTruthy();
        for (const label of ['Notification Issued', 'Starts', 'Ends', 'Admit Card', 'Exam Date', 'Result Date']) {
            expect(screen.getByText(label)).toBeTruthy();
        }
        expect(screen.getByText('10 Jan 2026')).toBeTruthy();
        expect(screen.getByText('12 Jan 2026')).toBeTruthy();
        expect(screen.getByText('25 Jan 2026').className).toContain('text-destructive');
        expect(screen.getByText('15 Feb 2026').className).not.toContain('text-destructive');
        expect(screen.getByText('02 Mar 2026')).toBeTruthy();
    });

    it('does not highlight Ends when the listing is EXPIRED', () => {
        render(<GovernmentKeyDates {...baseProps()} listingState="EXPIRED" />);

        expect(screen.getByText('25 Jan 2026').className).not.toContain('text-destructive');
    });

    it('does not highlight Ends when the end date is To Be Announced', () => {
        const props = baseProps();
        render(<GovernmentKeyDates {...props} dates={{ ...props.dates, parsedEndDate: 'To Be Announced' }} />);

        expect(screen.getByText('To Be Announced').className).not.toContain('text-destructive');
    });

    it('renders sentinel Refer to Notice / Check circular values as buttons that fire the scroll callback', () => {
        const props = baseProps();
        render(
            <GovernmentKeyDates
                {...props}
                dates={{
                    ...props.dates,
                    parsedNotificationIssuedDate: 'Refer to Notice',
                    parsedExamDate: 'Check circular',
                }}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Refer to Notice' }));
        expect(props.onScrollToResources).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Check circular' }));
        expect(props.onScrollToResources).toHaveBeenCalledTimes(2);

        expect(screen.queryByRole('button', { name: '12 Jan 2026' })).toBeNull();
    });

    it('renders TBA defaults as plain text rows with no buttons and no highlight', () => {
        const props = baseProps();
        render(
            <GovernmentKeyDates
                {...props}
                dates={{
                    parsedNotificationIssuedDate: 'To Be Announced',
                    parsedStartDate: 'To Be Announced',
                    parsedEndDate: 'To Be Announced',
                    parsedAdmitCardDate: 'Available Soon',
                    parsedExamDate: 'To Be Announced',
                    parsedResultDate: 'To Be Announced',
                }}
            />,
        );

        expect(screen.getAllByText('To Be Announced')).toHaveLength(5);
        expect(screen.getByText('Available Soon')).toBeTruthy();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        for (const el of screen.getAllByText('To Be Announced')) {
            expect(el.className).not.toContain('text-destructive');
        }
    });
});

describe('GovernmentQuickOverview', () => {
    function baseDates() {
        return {
            parsedNotificationIssuedDate: '10 Jan 2026',
            parsedStartDate: '12 Jan 2026',
            parsedEndDate: '25 Jan 2026',
            parsedAdmitCardDate: '01 Feb 2026',
            parsedExamDate: '15 Feb 2026',
            parsedResultDate: '02 Mar 2026',
        };
    }

    function baseProps() {
        return {
            details: {
                recruitingBody: 'SSC',
                totalVacancies: 1500,
                minimumQualification: '',
                applicationMode: 'Online',
                officialWebsiteUrl: 'https://www.ssc.gov.in',
                selectionStages: ['Written', 'Interview'],
                eligibilityDetails: {
                    education: [{ requirement: 'Any Graduate' }],
                    age: { min: 18, max: 27 },
                },
                extraMetadata: { languages: ['English', 'Hindi'] },
            },
            company: 'Acme Corp',
            companyWebsite: 'https://www.acme.com',
            dates: baseDates(),
        };
    }

    it('renders all overview rows with formatted values and the official website as a hostname link', () => {
        render(<GovernmentQuickOverview {...baseProps()} />);

        expect(screen.getByRole('heading', { name: 'Quick Overview' })).toBeTruthy();
        expect(screen.getByText('Conducting Body')).toBeTruthy();
        expect(screen.getByText('SSC')).toBeTruthy();
        expect(screen.getByText('Total Vacancies')).toBeTruthy();
        expect(screen.getByText('1,500')).toBeTruthy();
        expect(screen.getByText('12 Jan 2026 — 25 Jan 2026')).toBeTruthy();
        expect(screen.getByText('15 Feb 2026')).toBeTruthy();
        expect(screen.getByText('Any Graduate')).toBeTruthy();
        expect(screen.getByText('18 - 27 Years')).toBeTruthy();
        expect(screen.getByText('English, Hindi')).toBeTruthy();
        expect(screen.getByText('Written · Interview')).toBeTruthy();

        const link = screen.getByRole('link', { name: 'ssc.gov.in' });
        expect(link.getAttribute('href')).toBe('https://www.ssc.gov.in');
        expect(link.getAttribute('target')).toBe('_blank');
    });

    it('falls back to company, defaults Apply Mode, and omits rows with no value', () => {
        const props = baseProps();
        render(
            <GovernmentQuickOverview
                {...props}
                details={{}}
                dates={{ ...props.dates, parsedStartDate: 'To Be Announced', parsedEndDate: 'To Be Announced', parsedExamDate: 'To Be Announced' }}
            />,
        );

        expect(screen.getByText('Conducting Body')).toBeTruthy();
        expect(screen.getByText('Acme Corp')).toBeTruthy();
        expect(screen.getByText('Apply Mode')).toBeTruthy();
        expect(screen.getByText('Online')).toBeTruthy();
        expect(screen.queryByText('Total Vacancies')).toBeNull();
        expect(screen.queryByText('Apply Online')).toBeNull();
        expect(screen.queryByText('Exam Date')).toBeNull();
        expect(screen.queryByText('Eligibility')).toBeNull();
        expect(screen.queryByText('Age Limit')).toBeNull();
        expect(screen.queryByText('Exam Languages')).toBeNull();
        expect(screen.queryByText('Selection Process')).toBeNull();
        expect(screen.getByRole('link', { name: 'acme.com' }).getAttribute('href')).toBe('https://www.acme.com');
        expect(screen.getAllByRole('row')).toHaveLength(3);
    });

    it('prefers minimumQualification over education, and ignores string education items', () => {
        const props = baseProps();
        const { rerender } = render(
            <GovernmentQuickOverview
                {...props}
                details={{
                    minimumQualification: 'B.Tech',
                    eligibilityDetails: { education: [{ degree: 'B.E' }] },
                }}
            />,
        );
        expect(screen.getByText('B.Tech')).toBeTruthy();
        expect(screen.queryByText('B.E')).toBeNull();

        rerender(
            <GovernmentQuickOverview
                {...props}
                details={{ eligibilityDetails: { education: ['Any Graduate'] } }}
            />,
        );
        expect(screen.queryByText('Eligibility')).toBeNull();
    });

    it('renders a non-http official website value as plain text, and falls back to raw text when URL parsing throws', () => {
        const props = baseProps();
        const { rerender } = render(
            <GovernmentQuickOverview {...props} details={{ officialWebsiteUrl: 'www.ssc.gov.in' }} />,
        );
        expect(screen.getByText('www.ssc.gov.in')).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();

        rerender(
            <GovernmentQuickOverview {...props} details={{ officialWebsiteUrl: 'http://[invalid' }} />,
        );
        const link = screen.getByRole('link', { name: 'http://[invalid' });
        expect(link.getAttribute('href')).toBe('http://[invalid');
    });
});

describe('GovernmentHeaderSummary', () => {
    function makeOpp(overrides: Record<string, unknown> = {}) {
        return {
            company: 'Acme Corp',
            title: 'SSC CGL Notification 2026',
            description: 'First sentence here. Second sentence is dropped.',
            companyWebsite: 'https://www.acme.com',
            companyLogoUrl: 'https://cdn.example.com/acme-logo.png',
            applyLink: 'https://apply.acme.com',
            ...overrides,
        } as unknown as Opportunity;
    }

    it('renders badges, verified stamp with formatted date, title block, tight description, meta defaults, and the company logo', () => {
        render(
            <GovernmentHeaderSummary
                opp={makeOpp()}
                details={{
                    recruitingBody: 'Staff Selection Commission',
                    jobCategory: ['Graduate', 'All India'],
                    governmentLevel: 'Group B',
                    vacancyNature: 'Permanent',
                    applicationMode: 'Online',
                    officialSourceVerified: true,
                    sourceLastCheckedAt: '2026-01-10T00:00:00.000Z',
                }}
                listingState="ACTIVE"
            />,
        );

        expect(screen.getByText('Govt Job')).toBeTruthy();
        expect(screen.getByText('OPEN')).toBeTruthy();
        expect(screen.queryByText('CLOSED')).toBeNull();
        expect(screen.getByText('Official Verified')).toBeTruthy();
        expect(screen.getByText('(10 Jan 2026)')).toBeTruthy();

        expect(screen.getByText('Staff Selection Commission')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'SSC CGL Notification 2026' })).toBeTruthy();
        expect(screen.getByText('Graduate')).toBeTruthy();
        expect(screen.getByText('All India')).toBeTruthy();
        // getTightDescription appends '.' unconditionally, so the already-terminated first sentence renders with a double period.
        expect(screen.getByText('First sentence here..')).toBeTruthy();
        expect(screen.queryByText(/Second sentence is dropped/)).toBeNull();

        expect(screen.getByText('Level')).toBeTruthy();
        expect(screen.getByText('Group B')).toBeTruthy();
        expect(screen.getByText('Permanent')).toBeTruthy();
        expect(screen.getByText('Online')).toBeTruthy();
        expect(screen.getByAltText('Acme Corp logo')).toBeTruthy();
    });

    it('renders CLOSED instead of OPEN when the listing is EXPIRED', () => {
        render(<GovernmentHeaderSummary opp={makeOpp()} details={{}} listingState="EXPIRED" />);

        expect(screen.getByText('CLOSED')).toBeTruthy();
        expect(screen.queryByText('OPEN')).toBeNull();
    });

    it('falls back to the company name, defaults vacancy nature and apply mode, and shows the gov shield logo fallback without a logo URL', () => {
        const { container } = render(
            <GovernmentHeaderSummary
                opp={makeOpp({ companyLogoUrl: undefined, companyWebsite: undefined, applyLink: undefined, title: 'Clerk Post', description: 'Only description' })}
                details={{}}
                listingState="ACTIVE"
            />,
        );

        expect(screen.getByText('Acme Corp')).toBeTruthy();
        expect(screen.getByText('PERMANENT')).toBeTruthy();
        expect(screen.getByText('Online')).toBeTruthy();
        expect(screen.getByText('Only description.')).toBeTruthy();
        expect(screen.queryByText('Official Verified')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
    });

    it('falls back to organization when recruitingBody is absent', () => {
        render(
            <GovernmentHeaderSummary
                opp={makeOpp()}
                details={{ organization: 'Railway Board', jobCategory: ['Tech'] }}
                listingState="ACTIVE"
            />,
        );

        expect(screen.getByText('Railway Board')).toBeTruthy();
        expect(screen.getByText('Tech')).toBeTruthy();
    });
});
