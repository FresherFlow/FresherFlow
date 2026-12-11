// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContributeSheetGuestDetails, ContributeSheetGuestNotice } from './ContributeSheetGuest';

afterEach(() => {
    cleanup();
});

describe('ContributeSheetGuestNotice', () => {
    it('shows the guest notice for a guest (signed-out user)', () => {
        render(<ContributeSheetGuestNotice isGuest />);

        expect(
            screen.getByText(/No account needed — guest posts are welcome\. Sign in to track your submissions in history\./),
        ).toBeTruthy();
    });

    it('renders nothing for a signed-in user', () => {
        render(<ContributeSheetGuestNotice isGuest={false} />);

        expect(screen.queryByText(/No account needed/)).toBeNull();
    });
});

describe('ContributeSheetGuestDetails', () => {
    const guestProps = () => ({
        isGuest: true,
        values: {},
        setValue: vi.fn(),
    });

    it('renders the optional-details section with current values for a guest', () => {
        const props = guestProps();
        render(
            <ContributeSheetGuestDetails
                {...props}
                values={{ submitterName: 'Jane Doe', contact: 'jane@example.com' }}
            />,
        );

        expect(screen.getByText('Your details (optional)')).toBeTruthy();
        expect(screen.getByLabelText('Your name')).toHaveProperty('value', 'Jane Doe');
        expect(screen.getByLabelText('Your name').getAttribute('placeholder')).toBe('Jane');
        expect(screen.getByLabelText('Contact')).toHaveProperty('value', 'jane@example.com');
        expect(screen.getByLabelText('Contact').getAttribute('placeholder')).toBe('email or handle');
    });

    it('renders empty inputs when the guest values are unset', () => {
        render(<ContributeSheetGuestDetails {...guestProps()} />);

        expect(screen.getByLabelText('Your name')).toHaveProperty('value', '');
        expect(screen.getByLabelText('Contact')).toHaveProperty('value', '');
    });

    it('calls setValue when the name or contact field changes', () => {
        const props = guestProps();
        render(<ContributeSheetGuestDetails {...props} />);

        fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Alex' } });
        expect(props.setValue).toHaveBeenCalledWith('submitterName', 'Alex');

        fireEvent.change(screen.getByLabelText('Contact'), { target: { value: 'alex@example.com' } });
        expect(props.setValue).toHaveBeenCalledWith('contact', 'alex@example.com');
    });

    it('renders nothing for a signed-in user, even when values are present', () => {
        render(
            <ContributeSheetGuestDetails
                {...guestProps()}
                isGuest={false}
                values={{ submitterName: 'Jane Doe', contact: 'jane@example.com' }}
            />,
        );

        expect(screen.queryByText('Your details (optional)')).toBeNull();
        expect(screen.queryByLabelText('Your name')).toBeNull();
        expect(screen.queryByLabelText('Contact')).toBeNull();
    });
});
