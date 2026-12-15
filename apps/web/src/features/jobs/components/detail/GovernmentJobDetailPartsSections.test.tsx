// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FaqAccordion, ExamCentersWidget, GovernmentApplicationProcess, GovernmentExamRules, GovernmentRegionalOffices, GovernmentExamSchedule, GovernmentVacancyTrends, GovernmentKeyChanges, GovernmentRecruitmentHighlights, GovernmentPreparationTips, GovernmentGuidelinesDocuments } from './GovernmentJobDetailPartsSections';

afterEach(() => {
    cleanup();
});
describe('FaqAccordion', () => {
    const faqs = [
        { question: 'What is the age limit?', answer: '18 to 27 years.' },
        { q: 'How do I apply?', a: 'Apply online on the official portal.' },
    ];

    it('renders the heading and questions with answers closed initially', () => {
        render(<FaqAccordion faqs={faqs} />);

        expect(screen.getByRole('heading', { name: 'Frequently Asked Questions' })).toBeTruthy();
        expect(screen.getByRole('button', { name: /What is the age limit\?/ })).toBeTruthy();
        expect(screen.getByRole('button', { name: /How do I apply\?/ })).toBeTruthy();
        expect(screen.queryByText('18 to 27 years.')).toBeNull();
        expect(screen.queryByText('Apply online on the official portal.')).toBeNull();
    });

    it('opens an answer on click and supports the q/a shorthand fields', () => {
        render(<FaqAccordion faqs={faqs} />);

        fireEvent.click(screen.getByRole('button', { name: /How do I apply\?/ }));

        expect(screen.getByText('Apply online on the official portal.')).toBeTruthy();
        expect(screen.queryByText('18 to 27 years.')).toBeNull();
    });

    it('closes the open answer when its question is clicked again', () => {
        render(<FaqAccordion faqs={faqs} />);

        const question = screen.getByRole('button', { name: /What is the age limit\?/ });
        fireEvent.click(question);
        expect(screen.getByText('18 to 27 years.')).toBeTruthy();

        fireEvent.click(question);
        expect(screen.queryByText('18 to 27 years.')).toBeNull();
    });

    it('opening a second question closes the first one', () => {
        render(<FaqAccordion faqs={faqs} />);

        fireEvent.click(screen.getByRole('button', { name: /What is the age limit\?/ }));
        fireEvent.click(screen.getByRole('button', { name: /How do I apply\?/ }));

        expect(screen.queryByText('18 to 27 years.')).toBeNull();
        expect(screen.getByText('Apply online on the official portal.')).toBeTruthy();
    });

    it('renders only the heading when there are no faqs', () => {
        render(<FaqAccordion faqs={[]} />);

        expect(screen.getByRole('heading', { name: 'Frequently Asked Questions' })).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('ExamCentersWidget', () => {
    const centers = ['Delhi', 'Mumbai', 'Bengaluru'];

    it('renders the heading and city count with the list closed initially', () => {
        render(<ExamCentersWidget centers={centers} />);

        expect(screen.getByRole('heading', { name: 'Exam Centers' })).toBeTruthy();
        expect(screen.getByText('3 Cities')).toBeTruthy();
        expect(screen.queryByText('Delhi')).toBeNull();
        expect(screen.queryByPlaceholderText('Search city...')).toBeNull();
    });

    it('opens to list every center after clicking the header', () => {
        render(<ExamCentersWidget centers={centers} />);

        fireEvent.click(screen.getByRole('button', { name: /Exam Centers/ }));

        expect(screen.getByPlaceholderText('Search city...')).toBeTruthy();
        expect(screen.getByText('Delhi')).toBeTruthy();
        expect(screen.getByText('Mumbai')).toBeTruthy();
        expect(screen.getByText('Bengaluru')).toBeTruthy();
    });

    it('filters centers by the search input', () => {
        render(<ExamCentersWidget centers={centers} />);

        fireEvent.click(screen.getByRole('button', { name: /Exam Centers/ }));
        fireEvent.change(screen.getByPlaceholderText('Search city...'), {
            target: { value: 'del' },
        });

        expect(screen.getByText('Delhi')).toBeTruthy();
        expect(screen.queryByText('Mumbai')).toBeNull();
        expect(screen.queryByText('Bengaluru')).toBeNull();
    });

    it('shows a no-match message quoting the search text', () => {
        render(<ExamCentersWidget centers={centers} />);

        fireEvent.click(screen.getByRole('button', { name: /Exam Centers/ }));
        fireEvent.change(screen.getByPlaceholderText('Search city...'), {
            target: { value: 'Zzz' },
        });

        expect(screen.getByText('No centers found matching "Zzz"')).toBeTruthy();
        expect(screen.queryByText('Delhi')).toBeNull();
    });

    it('clears the search with the clear button, restoring every center', () => {
        render(<ExamCentersWidget centers={centers} />);

        fireEvent.click(screen.getByRole('button', { name: /Exam Centers/ }));
        const input = screen.getByPlaceholderText('Search city...');
        fireEvent.change(input, { target: { value: 'mum' } });
        expect(screen.queryByText('Delhi')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Clear Search' }));

        expect(screen.getByText('Delhi')).toBeTruthy();
        expect(screen.getByText('Mumbai')).toBeTruthy();
        expect(screen.getByText('Bengaluru')).toBeTruthy();
        expect(screen.getByPlaceholderText('Search city...')).toHaveProperty('value', '');
    });

    it('closes again when the header is clicked a second time', () => {
        render(<ExamCentersWidget centers={centers} />);

        const header = screen.getByRole('button', { name: /Exam Centers/ });
        fireEvent.click(header);
        expect(screen.getByText('Delhi')).toBeTruthy();

        fireEvent.click(header);
        expect(screen.queryByText('Delhi')).toBeNull();
    });
});

describe('GovernmentRecruitmentHighlights', () => {
    it('renders array highlights from importance as an ordered list under the heading', () => {
        const { container } = render(
            <GovernmentRecruitmentHighlights
                details={{ extraMetadata: { importance: ['Point one', 'Point two'] } }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Recruitment Highlights & Importance' })).toBeTruthy();
        expect(screen.getByText('Point one')).toBeTruthy();
        expect(screen.getByText('Point two')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('Point one')).toBeLessThan((container.textContent ?? '').indexOf('Point two'));
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('renders a string whyApply value as a paragraph with no list items', () => {
        render(
            <GovernmentRecruitmentHighlights
                details={{ extraMetadata: { whyApply: 'Great opportunity for freshers' } }}
            />,
        );

        expect(screen.getByText('Great opportunity for freshers')).toBeTruthy();
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('falls back to the highlights field when importance and whyApply are absent', () => {
        render(
            <GovernmentRecruitmentHighlights
                details={{ extraMetadata: { highlights: ['Only field item'] } }}
            />,
        );

        expect(screen.getByText('Only field item')).toBeTruthy();
    });

    it('prefers importance over whyApply and highlights when several are present', () => {
        render(
            <GovernmentRecruitmentHighlights
                details={{
                    extraMetadata: {
                        importance: 'Importance wins',
                        whyApply: 'Why loses',
                        highlights: ['Highlights loses'],
                    },
                }}
            />,
        );

        expect(screen.getByText('Importance wins')).toBeTruthy();
        expect(screen.queryByText('Why loses')).toBeNull();
        expect(screen.queryByText('Highlights loses')).toBeNull();
    });

    it('renders nothing when no highlights fields are present', () => {
        const { container, rerender } = render(<GovernmentRecruitmentHighlights details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentRecruitmentHighlights details={{ extraMetadata: {} }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Recruitment Highlights & Importance')).toBeNull();
    });
});

describe('GovernmentPreparationTips', () => {
    it('renders array tips from preparationTips as an ordered list under the heading', () => {
        const { container } = render(
            <GovernmentPreparationTips
                details={{ extraMetadata: { preparationTips: ['Plan weekly', 'Revise notes'] } }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'How to Prepare & Study Strategy' })).toBeTruthy();
        expect(screen.getByText('Plan weekly')).toBeTruthy();
        expect(screen.getByText('Revise notes')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('Plan weekly')).toBeLessThan((container.textContent ?? '').indexOf('Revise notes'));
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('renders a string prepTips value as a paragraph with no list items', () => {
        render(
            <GovernmentPreparationTips
                details={{ extraMetadata: { prepTips: 'Practice mock tests daily' } }}
            />,
        );

        expect(screen.getByText('Practice mock tests daily')).toBeTruthy();
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('falls back to studyStrategy when preparationTips and prepTips are absent', () => {
        render(
            <GovernmentPreparationTips
                details={{ extraMetadata: { studyStrategy: ['Strategy item'] } }}
            />,
        );

        expect(screen.getByText('Strategy item')).toBeTruthy();
    });

    it('prefers preparationTips over prepTips and studyStrategy when several are present', () => {
        render(
            <GovernmentPreparationTips
                details={{
                    extraMetadata: {
                        preparationTips: 'Preparation wins',
                        prepTips: 'Prep loses',
                        studyStrategy: ['Strategy loses'],
                    },
                }}
            />,
        );

        expect(screen.getByText('Preparation wins')).toBeTruthy();
        expect(screen.queryByText('Prep loses')).toBeNull();
        expect(screen.queryByText('Strategy loses')).toBeNull();
    });

    it('renders nothing when no tips fields are present', () => {
        const { container, rerender } = render(<GovernmentPreparationTips details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentPreparationTips details={{ extraMetadata: {} }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('How to Prepare & Study Strategy')).toBeNull();
    });
});

describe('GovernmentApplicationProcess', () => {
    it('renders numbered steps from applicationProcess in order', () => {
        const { container } = render(
            <GovernmentApplicationProcess details={{ applicationProcess: ['Fill the form', 'Pay the fee'] }} />,
        );

        expect(screen.getByRole('heading', { name: 'Step-by-Step Application Process' }).className).toContain('text-sm');
        expect(screen.getByText('Fill the form')).toBeTruthy();
        expect(screen.getByText('Pay the fee')).toBeTruthy();
        expect(screen.getByText('1')).toBeTruthy();
        expect(screen.getByText('2')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('Fill the form')).toBeLessThan((container.textContent ?? '').indexOf('Pay the fee'));
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('falls back to extraMetadata.applicationProcess when details.applicationProcess is absent', () => {
        render(
            <GovernmentApplicationProcess
                details={{ extraMetadata: { applicationProcess: ['Apply online'] } }}
            />,
        );

        expect(screen.getByText('Apply online')).toBeTruthy();
    });

    it('prefers details.applicationProcess over the extraMetadata fallback', () => {
        render(
            <GovernmentApplicationProcess
                details={{
                    applicationProcess: ['Own step'],
                    extraMetadata: { applicationProcess: ['Other step'] },
                }}
            />,
        );

        expect(screen.getByText('Own step')).toBeTruthy();
        expect(screen.queryByText('Other step')).toBeNull();
    });

    it('renders nothing when steps are absent or empty', () => {
        const { container, rerender } = render(<GovernmentApplicationProcess details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentApplicationProcess details={{ applicationProcess: [] }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Step-by-Step Application Process')).toBeNull();
    });
});

describe('GovernmentExamRules', () => {
    it('renders each rule with its camelCase-spaced, capitalized title in entry order', () => {
        const { container } = render(
            <GovernmentExamRules
                examRules={{ step1: 'Fill the form carefully', generalRules: 'Carry original documents' }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Important Rules & Policies' })).toBeTruthy();
        expect(screen.getByText('Step1')).toBeTruthy();
        expect(screen.getByText('Fill the form carefully')).toBeTruthy();
        expect(screen.getByText('General Rules')).toBeTruthy();
        expect(screen.getByText('Carry original documents')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('Fill the form carefully')).toBeLessThan(
            (container.textContent ?? '').indexOf('Carry original documents'),
        );
    });

    it('renders nothing for null or empty rules', () => {
        const { container, rerender } = render(<GovernmentExamRules examRules={null} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentExamRules examRules={{}} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Important Rules & Policies')).toBeNull();
    });
});

describe('GovernmentRegionalOffices', () => {
    it('renders region cards with joined states and the website link as-is when it already has a protocol', () => {
        render(
            <GovernmentRegionalOffices
                examRegions={[{ region: 'North Zone', states: ['Delhi', 'UP'], website: 'https://north.example.com' }]}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Exam Centers by Region' })).toBeTruthy();
        expect(screen.getByText('North Zone')).toBeTruthy();
        expect(screen.getByText(/Delhi, UP/)).toBeTruthy();

        const link = screen.getByRole('link', { name: /north\.example\.com/ });
        expect(link.getAttribute('href')).toBe('https://north.example.com');
        expect(link.getAttribute('target')).toBe('_blank');
    });

    it('renders string states as-is and omits the website link when absent', () => {
        render(
            <GovernmentRegionalOffices examRegions={[{ region: 'Pan India', states: 'All India' }]} />,
        );

        expect(screen.getByText('Pan India')).toBeTruthy();
        expect(screen.getByText(/All India/)).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('prefixes https:// to a website that has no protocol', () => {
        render(
            <GovernmentRegionalOffices
                examRegions={[{ region: 'West Zone', states: ['Goa'], website: 'www.west.example.com' }]}
            />,
        );

        const link = screen.getByRole('link', { name: /www\.west\.example\.com/ });
        expect(link.getAttribute('href')).toBe('https://www.west.example.com');
    });

    it('renders a dash for missing states and no link for a missing website', () => {
        render(<GovernmentRegionalOffices examRegions={[{ region: 'South Zone' }]} />);

        expect(screen.getByText('South Zone')).toBeTruthy();
        expect(screen.getByText('States:')).toBeTruthy();
        expect(screen.getByText('-')).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('renders nothing for null or empty regions', () => {
        const { container, rerender } = render(<GovernmentRegionalOffices examRegions={null} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentRegionalOffices examRegions={[]} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Exam Centers by Region')).toBeNull();
    });
});

describe('GovernmentKeyChanges', () => {
    it('renders the year-suffixed heading and update items from the changesIn<year> metadata key', () => {
        render(
            <GovernmentKeyChanges
                details={{ extraMetadata: { changesIn2026: ['Rule changed', 'Date revised'] } }}
            />,
        );

        expect(screen.getByText('Key Updates in 2026')).toBeTruthy();
        expect(screen.getByText('Rule changed')).toBeTruthy();
        expect(screen.getByText('Date revised')).toBeTruthy();
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('renders the plain Key Updates heading when the changes key has no year suffix', () => {
        render(
            <GovernmentKeyChanges details={{ extraMetadata: { changesIn: ['Only update'] } }} />,
        );

        expect(screen.getByText('Key Updates')).toBeTruthy();
        expect(screen.getByText('Only update')).toBeTruthy();
    });

    it('renders nothing when there are no changes or the changes list is empty', () => {
        const { container, rerender } = render(<GovernmentKeyChanges details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentKeyChanges details={{ extraMetadata: { changesIn2026: [] } }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText(/Key Updates/)).toBeNull();
    });
});

describe('GovernmentGuidelinesDocuments', () => {
    it('renders the default document and instruction lists when no documents or instructions are provided', () => {
        render(<GovernmentGuidelinesDocuments details={{}} title="Clerk Recruitment" />);

        expect(screen.getByRole('heading', { name: 'Guidelines & Required Documents' })).toBeTruthy();
        expect(screen.getByText('Required Documents')).toBeTruthy();
        expect(screen.getByText('Graduation Marksheet')).toBeTruthy();
        expect(screen.getByText('Valid ID Proof')).toBeTruthy();
        expect(screen.getByText('Important Instructions')).toBeTruthy();
        expect(screen.getByText('OTR (One-Time Registration) mandatory')).toBeTruthy();
    });

    it('cleans parenthesized required-document names into the shortened bullet forms', () => {
        render(
            <GovernmentGuidelinesDocuments
                details={{
                    requiredDocuments: [
                        'Signature (black ink)',
                        'Photograph (studio)',
                        'ID Proof (Aadhaar)',
                        'Marksheet',
                    ],
                }}
                title="Clerk Recruitment"
            />,
        );

        expect(screen.getByText('Scanned Signature')).toBeTruthy();
        expect(screen.getByText('Scanned Photograph')).toBeTruthy();
        expect(screen.getByText('Valid ID Proof')).toBeTruthy();
        expect(screen.getByText('Marksheet')).toBeTruthy();
        expect(screen.queryByText('Signature (black ink)')).toBeNull();
    });

    it('renders document-detail cards with mandatory/optional badges and notes, filtering nameless entries', () => {
        render(
            <GovernmentGuidelinesDocuments
                details={{
                    requiredDocumentDetails: [
                        { name: 'Aadhaar Card', mandatory: true, notes: 'Original required' },
                        { name: '  ', mandatory: true },
                        { name: 'Photo', mandatory: false },
                    ],
                }}
                title="Clerk Recruitment"
            />,
        );

        expect(screen.getByText('Aadhaar Card')).toBeTruthy();
        expect(screen.getByText('Mandatory')).toBeTruthy();
        expect(screen.getByText('Original required')).toBeTruthy();
        expect(screen.getByText('Photo')).toBeTruthy();
        expect(screen.getByText('Optional')).toBeTruthy();
        expect(screen.queryByText('Graduation Marksheet')).toBeNull();
    });

    it('parses importantInstructions into bullets and renders the reservation policy block', () => {
        render(
            <GovernmentGuidelinesDocuments
                details={{
                    importantInstructions: 'Instruction one. Instruction two.',
                    reservationNotes: 'Reservation as per norms',
                }}
                title="Bank PO Recruitment"
            />,
        );

        expect(screen.getByText('Instruction one.')).toBeTruthy();
        expect(screen.getByText('Instruction two.')).toBeTruthy();
        expect(screen.getByText('Reservation Policy')).toBeTruthy();
        expect(screen.getByText('Reservation as per norms')).toBeTruthy();
    });

    it('uses the SSC CGL document and instruction overrides when the title matches', () => {
        render(<GovernmentGuidelinesDocuments details={{}} title="SSC CGL 2026 Notification" />);

        expect(screen.getByText('Graduation Marksheet (or equivalent degree certificate)')).toBeTruthy();
        expect(screen.getByText('One-Time Registration (OTR) is mandatory on the new SSC website.')).toBeTruthy();
        expect(screen.queryByText('Valid ID Proof')).toBeNull();
    });
});

describe('GovernmentVacancyTrends', () => {
    it('renders years sorted ascending with proportional bar widths and counts', () => {
        const { container } = render(
            <GovernmentVacancyTrends vacancyTrends={{ '2024': 100, '2022': 50, '2023': 75 }} />,
        );

        expect(screen.getByRole('heading', { name: 'Vacancy Trends' })).toBeTruthy();
        expect(screen.getByText('Year')).toBeTruthy();
        expect(screen.getByText('Posts')).toBeTruthy();
        expect(screen.getByText('2022')).toBeTruthy();
        expect(screen.getByText('2023')).toBeTruthy();
        expect(screen.getByText('2024')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('2022')).toBeLessThan((container.textContent ?? '').indexOf('2023'));
        expect((container.textContent ?? '').indexOf('2023')).toBeLessThan((container.textContent ?? '').indexOf('2024'));
        expect(screen.getByText('50')).toBeTruthy();
        expect(screen.getByText('75')).toBeTruthy();
        expect(screen.getByText('100')).toBeTruthy();

        const widths = Array.from(container.querySelectorAll('div')).map((d) => (d as HTMLElement).style.width);
        expect(widths).toContain('50%');
        expect(widths).toContain('75%');
        expect(widths).toContain('100%');
    });

    it('clamps a zero-count bar to the 2% minimum width', () => {
        const { container } = render(
            <GovernmentVacancyTrends vacancyTrends={{ '2026': 0, '2025': 10 }} />,
        );

        const widths = Array.from(container.querySelectorAll('div')).map((d) => (d as HTMLElement).style.width);
        expect(widths).toContain('2%');
        expect(widths).toContain('100%');
    });

    it('renders nothing for null or empty trends', () => {
        const { container, rerender } = render(<GovernmentVacancyTrends vacancyTrends={null} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentVacancyTrends vacancyTrends={{}} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Vacancy Trends')).toBeNull();
    });
});

describe('GovernmentExamSchedule', () => {
    it('renders the heading and timeline events with labels, dates, and descriptions', () => {
        render(
            <GovernmentExamSchedule
                timelineEvents={[
                    { label: 'Application Begin', date: '01 Jan 2026', description: 'Registrations open' },
                    { label: 'Exam Date', date: '15 Feb 2026' },
                ]}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Exam Schedule & Important Dates' })).toBeTruthy();
        expect(screen.getByText('Application Begin')).toBeTruthy();
        expect(screen.getByText('Registrations open')).toBeTruthy();
        expect(screen.getByText('01 Jan 2026')).toBeTruthy();
        expect(screen.getByText('Exam Date')).toBeTruthy();
        expect(screen.getByText('15 Feb 2026')).toBeTruthy();
    });

    it('renders a single event without a description', () => {
        render(<GovernmentExamSchedule timelineEvents={[{ label: 'Result', date: 'TBA' }]} />);

        expect(screen.getByText('Result')).toBeTruthy();
        expect(screen.getByText('TBA')).toBeTruthy();
    });

    it('renders nothing for an empty event list (wrapper guard, not the Timeline empty state)', () => {
        const { container } = render(<GovernmentExamSchedule timelineEvents={[]} />);

        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Exam Schedule & Important Dates')).toBeNull();
        expect(screen.queryByText('No dates listed.')).toBeNull();
    });
});
