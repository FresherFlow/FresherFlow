// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VacancyTable, SyllabusCell, GovernmentSelectionProcess, GovernmentPhysicalStandards, GovernmentSyllabusTierContent, GovernmentCutOffMarks, GovernmentExamStagesDetails, GovernmentPostWiseQualification } from './GovernmentJobDetailPartsTables';

afterEach(() => {
    cleanup();
});
describe('SyllabusCell', () => {
    it('renders a dash for empty topics', () => {
        render(<SyllabusCell topics={[]} />);

        expect(screen.getByText('-')).toBeTruthy();
    });

    it('joins topics without colons into one comma-separated line', () => {
        render(<SyllabusCell topics={['Algebra', 'Geometry', 'Trigonometry']} />);

        expect(screen.getByText('Algebra, Geometry, Trigonometry')).toBeTruthy();
    });

    it('renders colon topics as paragraph blocks with a bold prefix', () => {
        const { container } = render(
            <SyllabusCell
                topics={['Arithmetic: Percentages and ratios', 'Reasoning: Puzzles']}
            />,
        );

        expect(screen.getByText('Arithmetic:')).toBeTruthy();
        expect(screen.getByText('Reasoning:')).toBeTruthy();
        expect(container.textContent).toContain('Percentages and ratios');
        expect(container.textContent).toContain('Puzzles');
        // Colon mode renders one paragraph per topic, not one joined line.
        expect(screen.queryByText(/Arithmetic: Percentages and ratios, Reasoning:/)).toBeNull();
    });

    it('renders a plain topic without a colon in colon mode as its own paragraph', () => {
        const { container } = render(
            <SyllabusCell topics={['Arithmetic: Percentages', 'General awareness']} />,
        );

        expect(container.textContent).toContain('General awareness');
        expect(screen.getByText('General awareness')).toBeTruthy();
    });
});

describe('VacancyTable', () => {
    it('renders column headers and every row cell, plus the notes line', () => {
        render(
            <VacancyTable
                data={{
                    columns: ['Post', 'Vacancies', 'City'],
                    rows: [
                        ['Clerk', 120, 'Delhi'],
                        ['Probationary Officer', 45, 'Mumbai'],
                    ],
                    notes: 'Reservation as per government norms.',
                }}
            />,
        );

        expect(screen.getByRole('columnheader', { name: /Post/ })).toBeTruthy();
        expect(screen.getByRole('columnheader', { name: /Vacancies/ })).toBeTruthy();
        expect(screen.getByRole('columnheader', { name: /City/ })).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'Clerk' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: '120' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'Delhi' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'Probationary Officer' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: '45' })).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'Mumbai' })).toBeTruthy();
        expect(screen.getByText('Reservation as per government norms.')).toBeTruthy();
    });

    it('renders the empty state instead of a table when there are no rows', () => {
        render(<VacancyTable data={{ columns: ['Post', 'Vacancies'], rows: [] }} />);

        expect(screen.getByText('No results found.')).toBeTruthy();
        expect(screen.queryByRole('columnheader')).toBeNull();
    });

    it('shows a dash for an empty-string cell value', () => {
        render(
            <VacancyTable
                data={{ columns: ['Post', 'City'], rows: [['Clerk', '']] }}
            />,
        );

        expect(screen.getByRole('cell', { name: 'Clerk' })).toBeTruthy();
        expect(screen.getAllByRole('cell').length).toBe(2);
        expect(screen.getAllByRole('cell')[1].textContent).toBe('-');
    });

    it('shows the search box only when there are more than eight rows', () => {
        const rows = Array.from({ length: 9 }, (_, i) => [`Post ${i + 1}`, i + 1]);
        const { rerender } = render(
            <VacancyTable data={{ columns: ['Post', 'Vacancies'], rows }} />,
        );

        expect(screen.getByPlaceholderText('Search vacancies...')).toBeTruthy();
        expect(screen.getByRole('cell', { name: 'Post 9' })).toBeTruthy();

        rerender(
            <VacancyTable data={{ columns: ['Post', 'Vacancies'], rows: rows.slice(0, 8) }} />,
        );
        expect(screen.queryByPlaceholderText('Search vacancies...')).toBeNull();
    });
});

describe('GovernmentSelectionProcess', () => {
    const stages = [
        'Tier 1 CBT',
        { name: 'Interview', qualifying: true, description: 'Panel discussion' },
        { name: 'Medical', notes: 'Fit certificate' },
    ];
    const skillTests = [
        { name: 'Typing Test', mandatory: true, qualifying: true, durationMinutes: 10 },
        { name: 'Driving Test', durationMinutes: 15 },
    ];

    it('renders numbered stage cards with sub-label titles and descriptions, plus skill test cards, in the left layout', () => {
        const { container } = render(
            <GovernmentSelectionProcess selectionStages={stages} skillTests={skillTests} isLeft={true} />,
        );

        const heading = screen.getByRole('heading', { name: 'Selection Process' });
        expect(heading.className).toContain('text-base');
        expect((container.firstChild as HTMLElement).className).not.toContain('hidden');

        expect(screen.getByText('Tier 1 CBT')).toBeTruthy();
        expect(screen.getByText('Interview')).toBeTruthy();
        expect(screen.getByText('Medical')).toBeTruthy();
        expect(screen.getByText('1')).toBeTruthy();
        expect(screen.getByText('3')).toBeTruthy();
        expect(screen.getByTitle('Objective CBT')).toBeTruthy();
        expect(screen.getByTitle('Qualifying Stage')).toBeTruthy();
        expect(screen.getByText('Panel discussion')).toBeTruthy();
        expect(screen.getByText('Fit certificate')).toBeTruthy();

        expect(screen.getByText('Required Skill / Typing Tests')).toBeTruthy();
        expect(screen.getByText('Typing Test')).toBeTruthy();
        expect(screen.getByText('Driving Test')).toBeTruthy();
        expect(screen.getByText('Mandatory')).toBeTruthy();
        expect(screen.getByText('Optional')).toBeTruthy();
        expect(screen.getByText('Qualifying only')).toBeTruthy();
        expect(screen.getByText('Duration: 10 Mins')).toBeTruthy();
        expect(screen.getByText('Duration: 15 Mins')).toBeTruthy();
    });

    it('uses the right-column layout classes when isLeft is false', () => {
        const { container } = render(
            <GovernmentSelectionProcess selectionStages={stages} skillTests={skillTests} isLeft={false} />,
        );

        expect(screen.getByRole('heading', { name: 'Selection Process' }).className).toContain('text-sm');
        expect((container.firstChild as HTMLElement).className).toContain('hidden lg:block');
    });

    it('renders nothing when there are no stages and no skill tests', () => {
        const { container, rerender } = render(
            <GovernmentSelectionProcess selectionStages={[]} skillTests={[]} isLeft={true} />,
        );
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentSelectionProcess selectionStages={undefined} skillTests={undefined} isLeft={true} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Selection Process')).toBeNull();
    });

    it('renders stages alone without the skill tests section', () => {
        render(<GovernmentSelectionProcess selectionStages={stages} skillTests={undefined} isLeft={true} />);

        expect(screen.getByText('Interview')).toBeTruthy();
        expect(screen.queryByText('Required Skill / Typing Tests')).toBeNull();
    });

    it('renders skill tests alone without stage cards', () => {
        render(<GovernmentSelectionProcess selectionStages={undefined} skillTests={skillTests} isLeft={true} />);

        expect(screen.getByText('Typing Test')).toBeTruthy();
        expect(screen.queryByText('Interview')).toBeNull();
    });
});

describe('GovernmentPhysicalStandards', () => {
    it('renders applicable post chips and notes in the left layout', () => {
        const { container } = render(
            <GovernmentPhysicalStandards
                physicalStandards={{ applicablePosts: ['Constable', 'SI'], notes: 'Eyesight 6/6 required' }}
                isLeft={true}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Physical & Medical Standards' }).className).toContain('text-base');
        expect((container.firstChild as HTMLElement).className).not.toContain('hidden');
        expect(screen.getByText('Applicable Posts')).toBeTruthy();
        expect(screen.getByText('Constable')).toBeTruthy();
        expect(screen.getByText('SI')).toBeTruthy();
        expect(screen.getByText('Physical / Medical Notes')).toBeTruthy();
        expect(screen.getByText('Eyesight 6/6 required')).toBeTruthy();
    });

    it('renders notes alone without the applicable posts section', () => {
        render(
            <GovernmentPhysicalStandards physicalStandards={{ notes: 'Height 170 cm minimum' }} isLeft={true} />,
        );

        expect(screen.getByText('Height 170 cm minimum')).toBeTruthy();
        expect(screen.queryByText('Applicable Posts')).toBeNull();
    });

    it('renders posts alone without the notes section', () => {
        render(
            <GovernmentPhysicalStandards physicalStandards={{ applicablePosts: ['Driver'] }} isLeft={true} />,
        );

        expect(screen.getByText('Driver')).toBeTruthy();
        expect(screen.queryByText('Physical / Medical Notes')).toBeNull();
    });

    it('uses the right-column layout classes when isLeft is false', () => {
        const { container } = render(
            <GovernmentPhysicalStandards physicalStandards={{ notes: 'No knock knees' }} isLeft={false} />,
        );

        expect(screen.getByRole('heading', { name: 'Physical & Medical Standards' }).className).toContain('text-sm');
        expect((container.firstChild as HTMLElement).className).toContain('hidden lg:block');
    });

    it('renders nothing when physical standards are missing, empty, or posts-only-empty', () => {
        const { container, rerender } = render(
            <GovernmentPhysicalStandards physicalStandards={undefined} isLeft={true} />,
        );
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentPhysicalStandards physicalStandards={{}} isLeft={true} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentPhysicalStandards physicalStandards={{ applicablePosts: [] }} isLeft={true} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Physical & Medical Standards')).toBeNull();
    });
});

describe('GovernmentPostWiseQualification', () => {
    it('renders post and requirement cards using post/postName and requirement/qualification fallbacks in a two-column grid', () => {
        render(
            <GovernmentPostWiseQualification
                details={{
                    qualificationDetails: [
                        { post: 'Clerk', requirement: 'Any Graduate' },
                        { postName: 'PO', qualification: 'B.Tech' },
                    ],
                }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Post-wise Qualification Requirements' })).toBeTruthy();
        expect(screen.getByText('Clerk')).toBeTruthy();
        expect(screen.getByText('Any Graduate')).toBeTruthy();
        expect(screen.getByText('PO')).toBeTruthy();
        expect(screen.getByText('B.Tech')).toBeTruthy();
        expect(screen.getByText('Clerk').closest('.grid')?.className).toContain('md:grid-cols-2');
    });

    it('uses the single-column grid for exactly one qualification', () => {
        render(
            <GovernmentPostWiseQualification
                details={{ qualificationDetails: [{ post: 'Driver', requirement: 'Class 10' }] }}
            />,
        );

        const gridClass = screen.getByText('Driver').closest('.grid')?.className ?? '';
        expect(gridClass).toContain('grid-cols-1');
        expect(gridClass).not.toContain('md:grid-cols-2');
    });

    it('renders nothing when qualification details are absent or empty', () => {
        const { container, rerender } = render(<GovernmentPostWiseQualification details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentPostWiseQualification details={{ qualificationDetails: [] }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Post-wise Qualification Requirements')).toBeNull();
    });
});

describe('GovernmentExamStagesDetails', () => {
    it('renders stage name, notes, and date badge rows in order', () => {
        const { container } = render(
            <GovernmentExamStagesDetails
                examStagesList={[
                    { name: 'Written Exam', date: '15 Feb 2026', notes: 'CBT mode' },
                    { name: 'Interview', date: '01 Mar 2026' },
                ]}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Exam Stages Details' })).toBeTruthy();
        expect(screen.getByText('Written Exam')).toBeTruthy();
        expect(screen.getByText('CBT mode')).toBeTruthy();
        expect(screen.getByText('15 Feb 2026')).toBeTruthy();
        expect(screen.getByText('Interview')).toBeTruthy();
        expect(screen.getByText('01 Mar 2026')).toBeTruthy();
        expect((container.textContent ?? '').indexOf('Written Exam')).toBeLessThan(
            (container.textContent ?? '').indexOf('Interview'),
        );
    });

    it('falls back to TBA when a stage has no date', () => {
        render(<GovernmentExamStagesDetails examStagesList={[{ name: 'Medical', notes: 'Fit test' }]} />);

        expect(screen.getByText('Medical')).toBeTruthy();
        expect(screen.getByText('Fit test')).toBeTruthy();
        expect(screen.getByText('TBA')).toBeTruthy();
    });

    it('renders nothing for an empty stage list', () => {
        const { container } = render(<GovernmentExamStagesDetails examStagesList={[]} />);

        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Exam Stages Details')).toBeNull();
    });
});

describe('GovernmentCutOffMarks', () => {
    it('renders pivoted cut-off tables per tier with two-decimal marks and em-dash for missing combinations', () => {
        render(
            <GovernmentCutOffMarks
                cutOffData={[
                    {
                        year: '2025',
                        tier: 'Tier 1',
                        data: [
                            { post: 'Clerk', category: 'General', marks: 85.5 },
                            { post: 'PO', category: 'General', marks: '92' },
                            { post: 'Clerk', category: 'OBC', marks: 78 },
                        ],
                    },
                    {
                        year: '2024',
                        data: [{ post: 'Clerk', category: 'General', marks: 80 }],
                    },
                ]}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Previous Year Cut-off Marks' })).toBeTruthy();
        expect(screen.getByText('2025 — Tier 1')).toBeTruthy();
        expect(screen.getByText('2024 — Tier 1')).toBeTruthy();
        expect(screen.getAllByText('Category')).toHaveLength(2);
        expect(screen.getAllByText('Clerk')).toHaveLength(2);
        expect(screen.getAllByText('PO')).toHaveLength(1);
        expect(screen.getByText('85.50')).toBeTruthy();
        expect(screen.getByText('92.00')).toBeTruthy();
        expect(screen.getByText('78.00')).toBeTruthy();
        expect(screen.getByText('80.00')).toBeTruthy();
        expect(screen.getAllByText('—')).toHaveLength(1);
    });

    it('renders the tier heading without a table when the tier has no data rows', () => {
        render(<GovernmentCutOffMarks cutOffData={[{ year: '2023', tier: 'Tier 2', data: [] }]} />);

        expect(screen.getByText('2023 — Tier 2')).toBeTruthy();
        expect(screen.queryByText('Category')).toBeNull();
    });

    it('renders nothing for null cutOffData but renders the card heading for an empty array', () => {
        const { container, rerender } = render(<GovernmentCutOffMarks cutOffData={null} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentCutOffMarks cutOffData={[]} />);
        expect(screen.getByRole('heading', { name: 'Previous Year Cut-off Marks' })).toBeTruthy();
    });
});

describe('GovernmentSyllabusTierContent', () => {
    it('renders tier meta, notes, and the subjects table with intended cell content', () => {
        const { container } = render(
            <GovernmentSyllabusTierContent
                tier={{
                    name: 'Tier 1',
                    mode: 'CBT',
                    durationMinutes: 60,
                    totalQuestions: 100,
                    totalMarks: 200,
                    notes: 'Negative marking applies',
                    subjects: [
                        { name: 'Reasoning', questions: 25, marks: 25, sectionTimeMinutes: 30, syllabus: ['Puzzles', 'Series'] },
                        { name: 'Quant', questions: 20, marks: 20 },
                    ],
                }}
            />,
        );

        expect(screen.getByText('Mode of Exam')).toBeTruthy();
        expect(screen.getByText('CBT')).toBeTruthy();
        expect(screen.getAllByText('Duration')).toHaveLength(2);
        expect(screen.getByText('60 Minutes')).toBeTruthy();
        expect(screen.getByText('Total Questions')).toBeTruthy();
        expect(screen.getByText('100')).toBeTruthy();
        expect(screen.getByText('Total Marks')).toBeTruthy();
        expect(screen.getByText('200 Marks')).toBeTruthy();
        expect(screen.getByText('Negative marking applies')).toBeTruthy();

        expect(screen.getByText('Subjects & Topics Syllabus')).toBeTruthy();
        for (const header of ['Subject', 'Questions', 'Marks', 'Syllabus']) {
            expect(screen.getByText(header)).toBeTruthy();
        }
        expect(screen.getByText('Reasoning')).toBeTruthy();
        expect(screen.getAllByText('25')).toHaveLength(2);
        expect(screen.getByText('30 Mins')).toBeTruthy();
        expect(screen.getByText('Puzzles, Series')).toBeTruthy();
        expect(screen.getByText('Quant')).toBeTruthy();
        expect(screen.getAllByText('-')).toHaveLength(2);
        expect(container.querySelectorAll('td')).toHaveLength(10);
        expect(screen.queryByText('[object Object]')).toBeNull();
    });

    it('falls back to the default CBT mode label and omits optional meta blocks for a minimal tier', () => {
        render(<GovernmentSyllabusTierContent tier={{}} />);

        expect(screen.getByText('Computer Based Test (CBT)')).toBeTruthy();
        expect(screen.queryByText('Duration')).toBeNull();
        expect(screen.queryByText('Total Questions')).toBeNull();
        expect(screen.queryByText('Total Marks')).toBeNull();
        expect(screen.queryByText('Subjects & Topics Syllabus')).toBeNull();
    });

    it('omits the subjects section when the subjects list is empty', () => {
        render(<GovernmentSyllabusTierContent tier={{ subjects: [] }} />);

        expect(screen.getByText('Computer Based Test (CBT)')).toBeTruthy();
        expect(screen.queryByText('Subjects & Topics Syllabus')).toBeNull();
    });
});
