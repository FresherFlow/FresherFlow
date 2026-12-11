// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdditionalDetails, InterviewFields, JobFields } from './ContributeSheetFields';

beforeAll(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
    cleanup();
});

const additionalProps = () => ({
    values: {},
    setValue: vi.fn(),
    fieldErrors: {},
    isInternship: false,
    setCsv: vi.fn(),
    addedNew: {},
});

describe('AdditionalDetails', () => {
    it('renders the grouped optional fields with their current values', () => {
        const props = additionalProps();
        render(
            <AdditionalDetails
                {...props}
                values={{
                    jobFunction: 'Engineering',
                    allowedPassoutYears: '2024, 2025',
                    selectionProcess: 'Aptitude > Technical > HR',
                    notesHighlights: 'Bond, training, shifts…',
                    salaryMin: '300000',
                    salaryMax: '800000',
                }}
            />,
        );

        expect(screen.getByText(/Additional details/)).toBeTruthy();
        expect(screen.getByLabelText('Locations')).toBeTruthy();
        expect(screen.getByRole('combobox', { name: 'Work mode' })).toBeTruthy();
        expect(screen.getByLabelText('Job function')).toHaveProperty('value', 'Engineering');
        expect(screen.getByLabelText('Skills')).toBeTruthy();
        expect(screen.getByLabelText('Tags')).toBeTruthy();
        expect(screen.getByLabelText('Eligible courses')).toBeTruthy();
        expect(screen.getByLabelText('Pass-out years (comma separated)')).toHaveProperty(
            'value',
            '2024, 2025',
        );
        expect(screen.getByLabelText('Selection process')).toHaveProperty(
            'value',
            'Aptitude > Technical > HR',
        );
        expect(screen.getByLabelText('Notes / highlights')).toHaveProperty(
            'value',
            'Bond, training, shifts…',
        );
        expect(screen.getByLabelText('Apply by (date)')).toBeTruthy();
        expect(screen.getByLabelText('Min salary (₹/year)')).toHaveProperty('value', '300000');
        expect(screen.getByLabelText('Max salary (₹/year)')).toHaveProperty('value', '800000');
        expect(screen.queryByLabelText('Stipend')).toBeNull();
    });

    it('shows the stipend field instead of salary range for internships', () => {
        const props = additionalProps();
        render(<AdditionalDetails {...props} isInternship values={{ stipend: '10k/month' }} />);

        expect(screen.getByLabelText('Stipend')).toHaveProperty('value', '10k/month');
        expect(screen.queryByLabelText('Min salary (₹/year)')).toBeNull();
        expect(screen.queryByLabelText('Max salary (₹/year)')).toBeNull();
    });

    it('shows the selected work mode on the trigger', () => {
        const props = additionalProps();
        render(<AdditionalDetails {...props} values={{ workMode: 'REMOTE' }} />);

        expect(screen.getByRole('combobox', { name: 'Work mode' }).textContent).toContain('Remote');
    });

    it('shows field errors and points the salary inputs at the error', () => {
        const props = additionalProps();
        render(
            <AdditionalDetails
                {...props}
                fieldErrors={{
                    salaryMax: 'Salary min cannot be greater than max.',
                    experienceMax: 'Experience min cannot be greater than max.',
                    expiresAt: 'Apply-by date cannot be in the past.',
                }}
            />,
        );

        expect(screen.getByText('Salary min cannot be greater than max.')).toBeTruthy();
        expect(screen.getByText('Experience min cannot be greater than max.')).toBeTruthy();
        expect(screen.getByText('Apply-by date cannot be in the past.')).toBeTruthy();
        expect(document.getElementById('cs-salaryMax-error')?.textContent).toBe(
            'Salary min cannot be greater than max.',
        );
        expect(screen.getByLabelText('Max salary (₹/year)').getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByLabelText('Max salary (₹/year)').getAttribute('aria-describedby')).toBe(
            'cs-salaryMax-error',
        );
    });

    it('calls setValue when a text field changes', () => {
        const props = additionalProps();
        render(<AdditionalDetails {...props} />);

        fireEvent.change(screen.getByLabelText('Job function'), { target: { value: 'Design' } });
        expect(props.setValue).toHaveBeenCalledWith('jobFunction', 'Design');

        fireEvent.change(screen.getByLabelText('Min salary (₹/year)'), { target: { value: '1' } });
        expect(props.setValue).toHaveBeenCalledWith('salaryMin', '1');
    });

    it('calls setValue for the stipend field when internship', () => {
        const props = additionalProps();
        render(<AdditionalDetails {...props} isInternship />);

        fireEvent.change(screen.getByLabelText('Stipend'), { target: { value: '15k/month' } });

        expect(props.setValue).toHaveBeenCalledWith('stipend', '15k/month');
    });

    it('calls setCsv when a picked location chip is removed', () => {
        const props = additionalProps();
        render(<AdditionalDetails {...props} values={{ locations: 'Bangalore' }} />);

        fireEvent.click(screen.getByRole('button', { name: 'Remove Bangalore' }));

        expect(props.setCsv).toHaveBeenCalledWith('locations', [], []);
    });
});

describe('InterviewFields', () => {
    const interviewProps = () => ({
        values: {},
        setValue: vi.fn(),
        rounds: [{ name: 'Online Assessment', questions: 'Two sum\nSQL joins' }],
        setRounds: vi.fn(),
        fieldErrors: {},
    });

    it('renders the job link, role, batch, difficulty, result and notes fields with values', () => {
        const props = interviewProps();
        render(
            <InterviewFields
                {...props}
                values={{
                    opportunitySlug: '/jobs/acme-swe-2026',
                    iexRole: 'Software Engineer',
                    iexBatch: '2026',
                    iexDifficulty: 'HARD',
                    iexResult: 'SELECTED',
                    iexNotes: 'Be ready to explain your projects.',
                }}
            />,
        );

        expect(screen.getByLabelText(/Job link on FresherFlow/)).toHaveProperty(
            'value',
            '/jobs/acme-swe-2026',
        );
        expect(screen.getByLabelText(/Role/)).toHaveProperty('value', 'Software Engineer');
        expect(screen.getByLabelText('Batch')).toHaveProperty('value', '2026');
        expect(screen.getByRole('combobox', { name: 'Difficulty' }).textContent).toContain('Hard');
        expect(screen.getByRole('combobox', { name: 'Result' }).textContent).toContain('Selected');
        expect(screen.getByLabelText('Overall notes')).toHaveProperty(
            'value',
            'Be ready to explain your projects.',
        );
        expect(screen.getByText(/Rounds/)).toBeTruthy();
        expect(screen.getByLabelText('Round 1')).toHaveProperty('value', 'Online Assessment');
        expect(screen.getByLabelText('Questions asked in round 1')).toHaveProperty(
            'value',
            'Two sum\nSQL joins',
        );
    });

    it('shows field errors for slug, role, batch and rounds', () => {
        const props = interviewProps();
        render(
            <InterviewFields
                {...props}
                fieldErrors={{
                    opportunitySlug: 'Paste the /jobs/ link this experience belongs to.',
                    iexRole: 'Add the role you interviewed for.',
                    iexBatch: 'Use a batch year like 2026 (1990–2100).',
                    rounds: 'Add at least one round with a name.',
                }}
            />,
        );

        expect(screen.getByText('Paste the /jobs/ link this experience belongs to.')).toBeTruthy();
        expect(screen.getByText('Add the role you interviewed for.')).toBeTruthy();
        expect(screen.getByText('Use a batch year like 2026 (1990–2100).')).toBeTruthy();
        expect(document.getElementById('cs-iex-rounds-error')?.textContent).toBe(
            'Add at least one round with a name.',
        );
    });

    it('calls setValue when the role and opportunity slug change', () => {
        const props = interviewProps();
        render(<InterviewFields {...props} />);

        fireEvent.change(screen.getByLabelText(/Job link on FresherFlow/), {
            target: { value: '/jobs/acme-swe' },
        });
        expect(props.setValue).toHaveBeenCalledWith('opportunitySlug', '/jobs/acme-swe');

        fireEvent.change(screen.getByLabelText(/Role/), { target: { value: 'SDE' } });
        expect(props.setValue).toHaveBeenCalledWith('iexRole', 'SDE');
    });

    it('adds a blank round and updates a round field through setRounds updaters', () => {
        const props = interviewProps();
        render(<InterviewFields {...props} />);

        fireEvent.click(screen.getByRole('button', { name: '+ Add round' }));
        expect(props.setRounds).toHaveBeenCalledTimes(1);
        const addUpdater = props.setRounds.mock.calls[0][0] as (
            prev: Array<{ name: string; questions: string }>,
        ) => Array<{ name: string; questions: string }>;
        expect(addUpdater([{ name: 'OA', questions: '' }])).toEqual([
            { name: 'OA', questions: '' },
            { name: '', questions: '' },
        ]);

        fireEvent.change(screen.getByLabelText('Round 1'), { target: { value: 'Technical' } });
        expect(props.setRounds).toHaveBeenCalledTimes(2);
        const updateUpdater = props.setRounds.mock.calls[1][0] as (
            prev: Array<{ name: string; questions: string }>,
        ) => Array<{ name: string; questions: string }>;
        expect(
            updateUpdater([
                { name: 'OA', questions: 'q1' },
                { name: 'HR', questions: '' },
            ]),
        ).toEqual([
            { name: 'Technical', questions: 'q1' },
            { name: 'HR', questions: '' },
        ]);
    });

    it('removes a round through setRounds when more than one round exists', () => {
        const props = interviewProps();
        render(
            <InterviewFields
                {...props}
                rounds={[
                    { name: 'OA', questions: '' },
                    { name: 'HR', questions: '' },
                ]}
            />,
        );

        expect(screen.getByLabelText('Round 2')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Remove round 1' }));

        expect(props.setRounds).toHaveBeenCalledTimes(1);
        const removeUpdater = props.setRounds.mock.calls[0][0] as (
            prev: Array<{ name: string; questions: string }>,
        ) => Array<{ name: string; questions: string }>;
        expect(
            removeUpdater([
                { name: 'OA', questions: '' },
                { name: 'HR', questions: '' },
            ]),
        ).toEqual([{ name: 'HR', questions: '' }]);
    });

    it('hides the remove button for a single round', () => {
        const props = interviewProps();
        render(<InterviewFields {...props} />);

        expect(screen.queryByRole('button', { name: 'Remove round 1' })).toBeNull();
    });
});

describe('JobFields', () => {
    const jobProps = () => ({
        type: 'JOB' as const,
        values: {},
        setValue: vi.fn(),
        fieldErrors: {},
        setCsv: vi.fn(),
        addedNew: {},
    });

    const validLink = 'https://careers.acme.com/jobs/software-development-engineer';

    it('renders link and title first and hides the rest until the link is valid', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: 'not-a-url', title: 'My Role' }} />);

        expect(screen.getByLabelText(/Official job link/)).toHaveProperty('value', 'not-a-url');
        expect(screen.getByLabelText(/Title/)).toHaveProperty('value', 'My Role');
        expect(
            screen.getByText('Paste a valid official link above and the remaining fields will appear here.'),
        ).toBeTruthy();
        expect(screen.queryByLabelText(/Company/)).toBeNull();
        expect(screen.queryByLabelText(/Description/)).toBeNull();
    });

    it('reveals company, type and description once the link is valid', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'Engineer', description: 'Build things' }} />);

        expect(screen.queryByText('Paste a valid official link above and the remaining fields will appear here.')).toBeNull();
        expect(screen.getByLabelText(/Company/)).toBeTruthy();
        expect(screen.getByRole('combobox', { name: /Type/ }).textContent).toContain('Job');
        expect(screen.getByLabelText(/Description/)).toHaveProperty('value', 'Build things');
        expect(screen.queryByText(/Drive details/)).toBeNull();
    });

    it('shows the guessed company in the company placeholder while company is empty', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'Engineer' }} />);

        expect(screen.getByLabelText(/Company/).getAttribute('placeholder')).toBe('e.g. Acme (from the link)');
    });

    it('uses the generic company placeholder once a company is present', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'Engineer', company: 'Globex' }} />);

        expect(screen.getByLabelText(/Company/).getAttribute('placeholder')).toBe('Start typing a company…');
    });

    it('derives the title from the link when the title is empty', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: '' }} />);

        expect(props.setValue).toHaveBeenCalledWith('title', 'Software Development Engineer');
    });

    it('does not overwrite a typed title from the link', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'My Role' }} />);

        expect(props.setValue).not.toHaveBeenCalledWith('title', expect.anything());
    });

    it('shows the drive section for walk-ins and hides the type selector', () => {
        const props = jobProps();
        render(
            <JobFields
                {...props}
                type="WALKIN"
                values={{
                    sourceUrl: validLink,
                    title: 'Drive',
                    driveStartDate: '2026-08-10',
                    driveEndDate: '2026-08-11',
                    driveStartTime: '09:00',
                    driveEndTime: '17:00',
                    venueAddress: 'Hall 1, Tech Park',
                }}
            />,
        );

        expect(screen.getByText('Drive details')).toBeTruthy();
        expect(screen.getByLabelText(/Start date/)).toHaveProperty('value', '2026-08-10');
        expect(screen.getByLabelText('End date')).toHaveProperty('value', '2026-08-11');
        expect(screen.getByLabelText('Start time')).toHaveProperty('value', '09:00');
        expect(screen.getByLabelText('End time')).toHaveProperty('value', '17:00');
        expect(screen.getByLabelText(/Venue address/)).toHaveProperty('value', 'Hall 1, Tech Park');
        expect(screen.queryByRole('combobox', { name: /Type/ })).toBeNull();
    });

    it('shows field errors for link and title', () => {
        const props = jobProps();
        render(
            <JobFields
                {...props}
                fieldErrors={{ sourceUrl: 'Enter a valid link starting with http(s)://.', title: 'Add a title for this opening.' }}
                values={{ sourceUrl: 'bad', title: '' }}
            />,
        );

        expect(screen.getByText('Enter a valid link starting with http(s)://.')).toBeTruthy();
        expect(screen.getByText('Add a title for this opening.')).toBeTruthy();
        expect(screen.getByLabelText(/Official job link/).getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByLabelText(/Official job link/).getAttribute('aria-describedby')).toBe('cs-sourceUrl-error');
    });

    it('calls setValue when link, title and description change', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'Engineer' }} />);

        fireEvent.change(screen.getByLabelText(/Official job link/), { target: { value: 'https://acme.com/jobs/2' } });
        expect(props.setValue).toHaveBeenCalledWith('sourceUrl', 'https://acme.com/jobs/2');

        fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Designer' } });
        expect(props.setValue).toHaveBeenCalledWith('title', 'Designer');

        fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'New desc' } });
        expect(props.setValue).toHaveBeenCalledWith('description', 'New desc');
    });

    it('calls setCsv when a picked company chip is removed', () => {
        const props = jobProps();
        render(<JobFields {...props} values={{ sourceUrl: validLink, title: 'Engineer', company: 'Globex' }} />);

        fireEvent.click(screen.getByRole('button', { name: 'Remove Globex' }));

        expect(props.setCsv).toHaveBeenCalledWith('company', [], []);
    });
});
