// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetTypePicker } from './ContributeSheetTypePicker';

afterEach(() => {
    cleanup();
});

const pickerProps = () => ({
    onTypeChange: vi.fn(),
});

describe('ContributeSheetTypePicker', () => {
    it('renders one option per contribution type with its current title and description, in order', () => {
        render(<ContributeSheetTypePicker {...pickerProps()} />);

        expect(screen.getByText('Share a job or internship')).toBeTruthy();
        expect(
            screen.getByText('Paste the official link. A moderator reviews it before it goes live.'),
        ).toBeTruthy();
        expect(screen.getByText('Share a walk-in drive')).toBeTruthy();
        expect(
            screen.getByText('Direct hiring drive with a date and venue. Reviewed before it goes live.'),
        ).toBeTruthy();
        expect(screen.getByText('Share an interview experience')).toBeTruthy();
        expect(
            screen.getByText('Help your batch know what to expect: rounds, questions, result.'),
        ).toBeTruthy();

        const buttons = screen.getAllByRole('button');
        expect(buttons).toHaveLength(3);
        expect(buttons[0].textContent).toContain('Share a job or internship');
        expect(buttons[1].textContent).toContain('Share a walk-in drive');
        expect(buttons[2].textContent).toContain('Share an interview experience');
    });

    it('renders every option as a type="button" button', () => {
        render(<ContributeSheetTypePicker {...pickerProps()} />);

        for (const button of screen.getAllByRole('button')) {
            expect(button.getAttribute('type')).toBe('button');
        }
    });

    it('calls onTypeChange with JOB when the job option is clicked', () => {
        const props = pickerProps();
        render(<ContributeSheetTypePicker {...props} />);

        fireEvent.click(screen.getAllByRole('button')[0]);

        expect(props.onTypeChange).toHaveBeenCalledTimes(1);
        expect(props.onTypeChange).toHaveBeenCalledWith('JOB');
    });

    it('calls onTypeChange with WALKIN when the walk-in option is clicked', () => {
        const props = pickerProps();
        render(<ContributeSheetTypePicker {...props} />);

        fireEvent.click(screen.getAllByRole('button')[1]);

        expect(props.onTypeChange).toHaveBeenCalledTimes(1);
        expect(props.onTypeChange).toHaveBeenCalledWith('WALKIN');
    });

    it('calls onTypeChange with INTERVIEW_EXPERIENCE when the interview option is clicked', () => {
        const props = pickerProps();
        render(<ContributeSheetTypePicker {...props} />);

        fireEvent.click(screen.getAllByRole('button')[2]);

        expect(props.onTypeChange).toHaveBeenCalledTimes(1);
        expect(props.onTypeChange).toHaveBeenCalledWith('INTERVIEW_EXPERIENCE');
    });
});
