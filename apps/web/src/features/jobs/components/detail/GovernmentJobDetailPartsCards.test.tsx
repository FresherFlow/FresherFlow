// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GovernmentApplicationFee, GovernmentAgeCriteria, GovernmentSalaryBenefits, GovernmentPostWiseSalary } from './GovernmentJobDetailPartsCards';

afterEach(() => {
    cleanup();
});
describe('GovernmentApplicationFee', () => {
    it('renders structured fee rows with amounts passthrough/formatting and cleaned notes and payment modes', () => {
        render(
            <GovernmentApplicationFee
                details={{
                    feeBreakdown: {
                        rows: [
                            { category: 'General', amount: 500 },
                            { category: 'SC/ST', amount: '₹250' },
                            { category: 'Women', amount: 0 },
                            { category: 'PH', amount: 'nil' },
                        ],
                        notes: '* Pay online only',
                        paymentModes: ['UPI', 'Card'],
                    },
                }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Application Fee' })).toBeTruthy();
        expect(screen.getByText('General')).toBeTruthy();
        expect(screen.getByText('₹500')).toBeTruthy();
        expect(screen.getByText('SC/ST')).toBeTruthy();
        expect(screen.getByText('₹250')).toBeTruthy();
        expect(screen.getAllByText('Free')).toHaveLength(2);
        expect(screen.getByText('Notes')).toBeTruthy();
        expect(screen.getByText('Pay online only')).toBeTruthy();
        expect(screen.getByText('Payment Modes')).toBeTruthy();
        expect(screen.getByText('UPI, Card')).toBeTruthy();
        expect(screen.getByText('* Payment must be processed through official digital methods as specified in the recruitment announcement.')).toBeTruthy();
    });

    it('reads applicationFeeDetails when feeBreakdown is absent and omits notes/modes sections when not provided', () => {
        render(
            <GovernmentApplicationFee
                details={{ applicationFeeDetails: { rows: [{ category: 'EWS', amount: 100 }] } }}
            />,
        );

        expect(screen.getByText('EWS')).toBeTruthy();
        expect(screen.getByText('₹100')).toBeTruthy();
        expect(screen.queryByText('Notes')).toBeNull();
        expect(screen.queryByText('Payment Modes')).toBeNull();
    });

    it('groups category-map fees by formatted amount', () => {
        render(
            <GovernmentApplicationFee
                details={{ feeBreakdown: { General: 500, OBC: 500, SC: 100 } }}
            />,
        );

        expect(screen.getByText('General, OBC')).toBeTruthy();
        expect(screen.getByText('₹500')).toBeTruthy();
        expect(screen.getByText('SC')).toBeTruthy();
        expect(screen.getByText('₹100')).toBeTruthy();
    });

    it('falls back to the raw applicationFee string as the General Fee when no fee details exist', () => {
        render(<GovernmentApplicationFee details={{ applicationFee: '₹300' }} />);

        expect(screen.getByText('General Fee')).toBeTruthy();
        expect(screen.getByText('₹300')).toBeTruthy();
    });

    it('falls back to Refer to Circular when there are no fees and no applicationFee string', () => {
        render(<GovernmentApplicationFee details={{}} />);

        expect(screen.getByRole('heading', { name: 'Application Fee' })).toBeTruthy();
        expect(screen.getByText('General Fee')).toBeTruthy();
        expect(screen.getByText('Refer to Circular')).toBeTruthy();
    });

    it('treats structured fees with zero rows as no fees and falls back', () => {
        render(
            <GovernmentApplicationFee
                details={{ feeBreakdown: { rows: [] }, applicationFee: 'Pay at portal' }}
            />,
        );

        expect(screen.getByText('General Fee')).toBeTruthy();
        expect(screen.getByText('Pay at portal')).toBeTruthy();
    });
});

describe('GovernmentAgeCriteria', () => {
    it('renders the age limit, notes, relaxation badge, and category table with a Notes column when any rule has notes', () => {
        render(
            <GovernmentAgeCriteria
                details={{
                    eligibilityDetails: {
                        age: { min: 18, max: 27, notes: 'Age relaxation applicable as per government norms' },
                    },
                    ageRelaxation: '5 years for SC/ST',
                    ageRelaxationRules: [
                        { category: 'SC', relaxationYears: 5 },
                        { category: 'OBC', relaxation: '3 Years', notes: 'Non-creamy layer' },
                    ],
                }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Age Criteria' })).toBeTruthy();
        expect(screen.getByText('Age limit')).toBeTruthy();
        expect(screen.getByText('18 - 27 Years')).toBeTruthy();
        expect(screen.getByText('Age relaxation applicable as per government norms')).toBeTruthy();
        expect(screen.getByText(/Age Relaxation: 5 years for SC\/ST/)).toBeTruthy();

        expect(screen.getByText('Category Age Relaxations')).toBeTruthy();
        expect(screen.getByText('Category')).toBeTruthy();
        expect(screen.getByText('Age Relaxation')).toBeTruthy();
        expect(screen.getByText('Notes')).toBeTruthy();
        // Fix: relaxation columns now define cell renderers, so the
        // ReactNode row cells render their intended content (previously
        // the shared DataTable stringified them as [object Object]).
        expect(screen.getByText('SC')).toBeTruthy();
        expect(screen.getByText('+ 5 Years')).toBeTruthy();
        expect(screen.getByText('-')).toBeTruthy();
        expect(screen.getByText('OBC')).toBeTruthy();
        expect(screen.getByText('3 Years')).toBeTruthy();
        expect(screen.getByText('Non-creamy layer')).toBeTruthy();
    });

    it('renders As per notice with no notes, badge, or category table for empty details', () => {
        render(<GovernmentAgeCriteria details={{}} />);

        expect(screen.getByRole('heading', { name: 'Age Criteria' })).toBeTruthy();
        expect(screen.getByText('As per notice')).toBeTruthy();
        expect(screen.queryByText('Category Age Relaxations')).toBeNull();
        expect(screen.queryByText(/Age Relaxation: /)).toBeNull();
    });

    it('derives the age label from top-level ageMin/ageMax when eligibility age is absent', () => {
        render(<GovernmentAgeCriteria details={{ ageMin: 21, ageMax: 32 }} />);

        expect(screen.getByText('21 - 32 Years')).toBeTruthy();
        expect(screen.queryByText('Category Age Relaxations')).toBeNull();
    });

    it('omits the Notes column when no relaxation rule carries notes', () => {
        render(
            <GovernmentAgeCriteria
                details={{ ageRelaxationRules: [{ category: 'General', relaxationYears: 2 }] }}
            />,
        );

        expect(screen.getByText('Category Age Relaxations')).toBeTruthy();
        // Fix: cell renderers render the intended row content.
        expect(screen.getByText('General')).toBeTruthy();
        expect(screen.getByText('+ 2 Years')).toBeTruthy();
        expect(screen.queryByText('Notes')).toBeNull();
    });

    it('omits the category table when the relaxation rules list is empty', () => {
        render(<GovernmentAgeCriteria details={{ ageRelaxationRules: [] }} />);

        expect(screen.getByText('As per notice')).toBeTruthy();
        expect(screen.queryByText('Category Age Relaxations')).toBeNull();
    });
});

describe('GovernmentSalaryBenefits', () => {
    it('renders pay scale, allowances, and array career path with arrow separators', () => {
        render(
            <GovernmentSalaryBenefits
                details={{
                    basicPay: 36900,
                    payLevel: 'Level 6',
                    allowances: ['HRA', 'TA'],
                    extraMetadata: { promotionPath: ['SSO', 'AO'] },
                }}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Salary, Benefits & Career Path' })).toBeTruthy();
        expect(screen.getByText('Pay Scale & Structure')).toBeTruthy();
        expect(screen.getByText('₹36,900')).toBeTruthy();
        expect(screen.getByText('/ Month (Basic Pay)')).toBeTruthy();
        expect(screen.getByText('Level 6')).toBeTruthy();

        expect(screen.getByText('Allowances & Perks')).toBeTruthy();
        expect(screen.getByText('HRA')).toBeTruthy();
        expect(screen.getByText('TA')).toBeTruthy();

        expect(screen.getByText('Career Path & Promotion Opportunities')).toBeTruthy();
        expect(screen.getByText('SSO')).toBeTruthy();
        expect(screen.getByText('AO')).toBeTruthy();
        expect(screen.getAllByText('→')).toHaveLength(1);
    });

    it('renders nothing when there is no salary info', () => {
        const { container, rerender } = render(<GovernmentSalaryBenefits details={{}} />);
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentSalaryBenefits details={{ basicPay: 0, allowances: [] }} />);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByText('Salary, Benefits & Career Path')).toBeNull();
    });

    it('renders the pay card from payLevel alone without the basic pay amount or allowances', () => {
        render(<GovernmentSalaryBenefits details={{ payLevel: 'Level 3' }} />);

        expect(screen.getByText('Pay Scale & Structure')).toBeTruthy();
        expect(screen.getByText('Level 3')).toBeTruthy();
        expect(screen.queryByText('/ Month (Basic Pay)')).toBeNull();
        expect(screen.queryByText('Allowances & Perks')).toBeNull();
        expect(screen.queryByText('Career Path & Promotion Opportunities')).toBeNull();
    });

    it('renders a string career growth value as a paragraph without chips or arrows', () => {
        render(
            <GovernmentSalaryBenefits
                details={{ extraMetadata: { careerGrowth: 'Promoted to Group B within five years' } }}
            />,
        );

        expect(screen.getByText('Career Path & Promotion Opportunities')).toBeTruthy();
        expect(screen.getByText('Promoted to Group B within five years')).toBeTruthy();
        expect(screen.queryByText('→')).toBeNull();
    });

    it('falls back to promotionOpportunities for the career path when promotionPath is absent', () => {
        render(
            <GovernmentSalaryBenefits
                details={{ extraMetadata: { promotionOpportunities: ['Clerk', 'PO'] } }}
            />,
        );

        expect(screen.getByText('Clerk')).toBeTruthy();
        expect(screen.getByText('PO')).toBeTruthy();
        expect(screen.getAllByText('→')).toHaveLength(1);
    });
});

describe('GovernmentPostWiseSalary', () => {
    it('renders pay scale rows with gross-salary fallback dash and the helpline footer', () => {
        render(
            <GovernmentPostWiseSalary
                postWiseSalary={[
                    { post: 'Clerk', payLevel: 'Level 2', payScale: '19900-63200', grossSalary: '₹45,000' },
                    { post: 'PO', payLevel: 'Level 7', payScale: '44900-142400' },
                ]}
                helplineNumber="1800-123-456"
            />,
        );

        expect(screen.getByRole('heading', { name: 'Post-wise Pay Scale & Salary' })).toBeTruthy();
        for (const header of ['Post', 'Pay Level', 'Pay Scale', 'Gross Salary']) {
            expect(screen.getByText(header)).toBeTruthy();
        }
        expect(screen.getByText('Clerk')).toBeTruthy();
        expect(screen.getByText('Level 2')).toBeTruthy();
        expect(screen.getByText('19900-63200')).toBeTruthy();
        expect(screen.getByText('₹45,000')).toBeTruthy();
        expect(screen.getByText('PO')).toBeTruthy();
        expect(screen.getByText('—')).toBeTruthy();
        expect(screen.getByText(/Helpline \(Toll Free\):/)).toBeTruthy();
        expect(screen.getByText('1800-123-456')).toBeTruthy();
    });

    it('omits the helpline footer when no helpline number is passed', () => {
        render(
            <GovernmentPostWiseSalary
                postWiseSalary={[{ post: 'Clerk', payLevel: 'Level 2', payScale: '19900-63200', grossSalary: '₹45,000' }]}
                helplineNumber={null}
            />,
        );

        expect(screen.getByText('Clerk')).toBeTruthy();
        expect(screen.queryByText(/Helpline/)).toBeNull();
    });

    it('renders nothing for null postWiseSalary but renders the card heading for an empty array', () => {
        const { container, rerender } = render(
            <GovernmentPostWiseSalary postWiseSalary={null} helplineNumber={null} />,
        );
        expect(container.firstChild).toBeNull();

        rerender(<GovernmentPostWiseSalary postWiseSalary={[]} helplineNumber={null} />);
        expect(screen.getByRole('heading', { name: 'Post-wise Pay Scale & Salary' })).toBeTruthy();
    });
});
