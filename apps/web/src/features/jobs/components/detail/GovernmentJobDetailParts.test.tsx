// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
    ExamCentersWidget,
    FaqAccordion,
    SyllabusCell,
    VacancyTable,
} from './GovernmentJobDetailParts';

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
