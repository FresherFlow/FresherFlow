import type { GovernmentJobDetails } from '@fresherflow/types';
import type { AppTheme } from '@/contexts/ThemeContext';
import { buildVacancyTableData, getPhaseAction } from '../govtJobDetailUtils';

// Minimal fake theme: only tokens these helpers read, with sentinel values
// (primary is a real hex so the alpha() conversion in UPCOMING is observable).
const makeTheme = (primary = '#112233'): AppTheme =>
  ({
    colors: {
      primary,
      warning: 'warning-sentinel',
      success: 'success-sentinel',
      textMuted: 'muted-sentinel',
      error: 'error-sentinel',
    },
  }) as unknown as AppTheme;

const theme = makeTheme();

type GovtStatus = GovernmentJobDetails['applicationStatus'];
const govt = (
  over: Omit<Partial<GovernmentJobDetails>, 'applicationStatus'> & {
    applicationStatus?: GovtStatus | string;
  } = {},
): GovernmentJobDetails => ({
  ...over,
  applicationStatus: (over.applicationStatus ?? 'OPEN') as GovtStatus,
});
const opportunity = { applyLink: 'https://apply.example.com/form' };

describe('buildVacancyTableData', () => {
  it('returns null for null / undefined govt', () => {
    expect(buildVacancyTableData(null)).toBeNull();
    expect(buildVacancyTableData(undefined)).toBeNull();
  });

  it.each([
    ['missing', {}],
    ['null', { vacancyBreakdown: null }],
    ['undefined', { vacancyBreakdown: undefined }],
    ['empty string', { vacancyBreakdown: '' }],
    ['zero', { vacancyBreakdown: 0 }],
    ['false', { vacancyBreakdown: false }],
  ])('returns null when vacancyBreakdown is %s', (_label, input) => {
    expect(buildVacancyTableData(input)).toBeNull();
  });

  it('returns a columns/rows object unchanged, including notes', () => {
    const data = { columns: ['Post', 'Vacancies'], rows: [['Clerk', 10], ['PO', 3]], notes: 'As on 1 Jan' };
    expect(buildVacancyTableData({ vacancyBreakdown: data })).toEqual(data);
  });

  it('returns a columns/rows object without notes as-is', () => {
    const data = { columns: ['Post'], rows: [['Clerk']] };
    expect(buildVacancyTableData({ vacancyBreakdown: data })).toEqual(data);
  });

  it('preserves the notes string exactly (no trimming)', () => {
    const data = { columns: [], rows: [], notes: '  keep  spacing  ' };
    expect(buildVacancyTableData({ vacancyBreakdown: data })).toEqual(data);
  });

  it('accepts empty columns/rows arrays in the object shape', () => {
    expect(buildVacancyTableData({ vacancyBreakdown: { columns: [], rows: [] } })).toEqual({
      columns: [],
      rows: [],
    });
  });

  it.each([
    ['columns only', { columns: ['Post'] }],
    ['rows only', { rows: [['Clerk']] }],
    ['empty object', {}],
    ['columns not an array', { columns: 'Post', rows: [] }],
    ['rows not an array', { columns: [], rows: 'Clerk' }],
    ['a plain number', 42],
    ['a boolean', true],
  ])('returns null for unsupported object shape: %s', (_label, vacancyBreakdown) => {
    expect(buildVacancyTableData({ vacancyBreakdown })).toBeNull();
  });

  it('parses a JSON string carrying the object shape', () => {
    const raw = JSON.stringify({ columns: ['Post'], rows: [['Clerk']], notes: 'from json' });
    expect(buildVacancyTableData({ vacancyBreakdown: raw })).toEqual({
      columns: ['Post'],
      rows: [['Clerk']],
      notes: 'from json',
    });
  });

  it.each([
    ['broken json', 'not json {'],
    ['json string scalar', '"just a string"'],
    ['json number', '42'],
    ['json null', 'null'],
    ['json object missing rows', '{"columns":["Post"]}'],
  ])('returns null for unusable JSON string: %s', (_label, raw) => {
    expect(buildVacancyTableData({ vacancyBreakdown: raw })).toBeNull();
  });

  it('converts a legacy array of row objects to columns/rows', () => {
    const result = buildVacancyTableData({
      vacancyBreakdown: [
        { postName: 'Clerk', vacancyCount: 10 },
        { postName: 'PO', vacancyCount: 3 },
      ],
    });
    expect(result).toEqual({
      columns: ['Post Name', 'Vacancy Count'],
      rows: [
        ['Clerk', 10],
        ['PO', 3],
      ],
      notes: undefined,
    });
  });

  it('parses a JSON string carrying the legacy array shape', () => {
    const raw = JSON.stringify([{ postName: 'Clerk', vacancyCount: 5 }]);
    expect(buildVacancyTableData({ vacancyBreakdown: raw })).toEqual({
      columns: ['Post Name', 'Vacancy Count'],
      rows: [['Clerk', 5]],
      notes: undefined,
    });
  });

  it('fills missing and null legacy cells with "-", but keeps 0, "" and false', () => {
    const result = buildVacancyTableData({
      vacancyBreakdown: [
        { postName: 'Clerk', vacancyCount: 0, note: '', active: false, extra: null },
        { postName: 'PO' },
      ],
    });
    expect(result?.columns).toEqual(['Post Name', 'Vacancy Count', 'Note', 'Active', 'Extra']);
    expect(result?.rows).toEqual([
      ['Clerk', 0, '', false, '-'],
      ['PO', '-', '-', '-', '-'],
    ]);
  });

  it('derives legacy columns only from the first row keys', () => {
    const result = buildVacancyTableData({
      vacancyBreakdown: [
        { postName: 'Clerk' },
        { postName: 'PO', vacancyCount: 9 },
      ],
    });
    expect(result?.columns).toEqual(['Post Name']);
    expect(result?.rows).toEqual([['Clerk'], ['PO']]);
  });

  it('humanises capitalised legacy keys the way the regex chain does', () => {
    const result = buildVacancyTableData({
      vacancyBreakdown: [{ id: '1', PostName: 'Clerk', URLValue: 'x' }],
    });
    // 'URLValue' gets a space before every capital, then only trims the ends.
    expect(result?.columns).toEqual(['Id', 'Post Name', 'U R L Value']);
  });

  it('returns null for an empty legacy array', () => {
    expect(buildVacancyTableData({ vacancyBreakdown: [] })).toBeNull();
  });

  it('returns empty columns/rows (not null) for a legacy array of one empty object', () => {
    expect(buildVacancyTableData({ vacancyBreakdown: [{}] })).toEqual({
      columns: [],
      rows: [[]],
      notes: undefined,
    });
  });

  it('returns empty columns/rows (not null) for a legacy array of one null row', () => {
    // Fix: Object.keys(null) threw TypeError; a null legacy row behaves like [{}].
    expect(buildVacancyTableData({ vacancyBreakdown: [null] })).toEqual({
      columns: [],
      rows: [[]],
      notes: undefined,
    });
  });
});

describe('getPhaseAction', () => {
  it('falls back to Apply Now with the apply link when govt is null/undefined', () => {
    const expected = {
      label: 'Apply Now',
      url: 'https://apply.example.com/form',
      enabled: true,
      color: '#112233',
    };
    expect(getPhaseAction(null, opportunity, null, theme)).toEqual(expected);
    expect(getPhaseAction(undefined, opportunity, null, theme)).toEqual(expected);
  });

  it('uses a null url on the !govt fallback when there is no apply link', () => {
    expect(getPhaseAction(null, null, null, theme)).toEqual({
      label: 'Apply Now',
      url: null,
      enabled: true,
      color: '#112233',
    });
    expect(getPhaseAction(null, { applyLink: '' }, null, theme).url).toBeNull();
  });

  it('closes the !govt fallback when expiryInfo is EXPIRED', () => {
    // Fix: expiry is checked before the !govt Apply Now return, so an
    // expired govt-less posting is Closed instead of enabled Apply Now.
    const expected = { label: 'Closed', url: null, enabled: false, color: 'muted-sentinel' };
    expect(getPhaseAction(null, opportunity, { type: 'EXPIRED' }, theme)).toEqual(expected);
    expect(getPhaseAction(undefined, opportunity, { type: 'EXPIRED' }, theme)).toEqual(expected);
  });

  it('returns Admit Card Out when admit card is released with a url', () => {
    expect(
      getPhaseAction(
        govt({ applicationStatus: 'ADMIT_CARD_RELEASED', admitCardUrl: 'https://x/admit' }),
        opportunity,
        null,
        theme,
      ),
    ).toEqual({ label: 'Admit Card Out', url: 'https://x/admit', enabled: true, color: '#112233' });
  });

  it('returns Answer Key Out when answer key is released with a url', () => {
    expect(
      getPhaseAction(
        govt({ applicationStatus: 'ANSWER_KEY_RELEASED', answerKeyUrl: 'https://x/key' }),
        opportunity,
        null,
        theme,
      ),
    ).toEqual({ label: 'Answer Key Out', url: 'https://x/key', enabled: true, color: '#112233' });
  });

  it('returns Result Declared (warning) when result is declared with a url', () => {
    expect(
      getPhaseAction(
        govt({ applicationStatus: 'RESULT_DECLARED', resultUrl: 'https://x/result' }),
        opportunity,
        null,
        theme,
      ),
    ).toEqual({
      label: 'Result Declared',
      url: 'https://x/result',
      enabled: true,
      color: 'warning-sentinel',
    });
  });

  it.each(['COUNSELLING', 'DOCUMENT_VERIFICATION'] as const)('returns Visit Portal for %s', (status) => {
    expect(
      getPhaseAction(
        govt({ applicationStatus: status, officialWebsiteUrl: 'https://official.example.com' }),
        opportunity,
        null,
        theme,
      ),
    ).toEqual({
      label: 'Visit Portal',
      url: 'https://official.example.com',
      enabled: true,
      color: 'success-sentinel',
    });
  });

  it('falls back to the apply link for Visit Portal without an official website', () => {
    expect(getPhaseAction(govt({ applicationStatus: 'COUNSELLING' }), opportunity, null, theme)).toEqual({
      label: 'Visit Portal',
      url: 'https://apply.example.com/form',
      enabled: true,
      color: 'success-sentinel',
    });
    expect(getPhaseAction(govt({ applicationStatus: 'COUNSELLING' }), null, null, theme).url).toBeNull();
  });

  it('returns disabled Not Started for UPCOMING, colouring primary at 10% alpha', () => {
    expect(getPhaseAction(govt({ applicationStatus: 'UPCOMING' }), opportunity, null, theme)).toEqual({
      label: 'Not Started',
      url: null,
      enabled: false,
      color: 'rgba(17, 34, 51, 0.1)',
    });
  });

  it('passes a non-hex primary through alpha unchanged for UPCOMING (named / rgba stays as-is)', () => {
    const named = makeTheme('red');
    expect(getPhaseAction(govt({ applicationStatus: 'UPCOMING' }), opportunity, null, named).color).toBe('red');
    const rgba = makeTheme('rgba(17, 34, 51, 0.9)');
    expect(getPhaseAction(govt({ applicationStatus: 'UPCOMING' }), opportunity, null, rgba).color).toBe(
      'rgba(17, 34, 51, 0.9)',
    );
  });

  it.each(['CLOSED', 'CANCELLED', 'COMPLETED'] as const)('returns disabled Closed for %s', (status) => {
    expect(getPhaseAction(govt({ applicationStatus: status }), opportunity, null, theme)).toEqual({
      label: 'Closed',
      url: null,
      enabled: false,
      color: 'muted-sentinel',
    });
  });

  it('returns Closed when expiryInfo is EXPIRED even for an OPEN posting', () => {
    expect(
      getPhaseAction(govt({ applicationStatus: 'OPEN' }), opportunity, { type: 'EXPIRED' }, theme),
    ).toEqual({ label: 'Closed', url: null, enabled: false, color: 'muted-sentinel' });
  });

  it('does not close on a non-expired expiryInfo', () => {
    expect(getPhaseAction(govt({ applicationStatus: 'OPEN' }), opportunity, { type: 'URGENT' }, theme)).toEqual({
      label: 'Apply Now',
      url: 'https://apply.example.com/form',
      enabled: true,
      color: '#112233',
    });
  });

  it.each([
    ['OPEN', govt({ applicationStatus: 'OPEN' })],
    ['EXAM_SCHEDULED', govt({ applicationStatus: 'EXAM_SCHEDULED' })],
    ['status missing', govt({ applicationStatus: undefined })],
    ['ADMIT_CARD_RELEASED without url', govt({ applicationStatus: 'ADMIT_CARD_RELEASED' })],
    ['ANSWER_KEY_RELEASED without url', govt({ applicationStatus: 'ANSWER_KEY_RELEASED' })],
    ['RESULT_DECLARED without url', govt({ applicationStatus: 'RESULT_DECLARED' })],
    [
      'unknown status',
      govt({ applicationStatus: 'SOME_FUTURE_STATUS' }),
    ],
  ])('falls back to Apply Now for %s', (_label, input) => {
    // Pinned as implemented: a phase status whose url is missing falls
    // through every branch to the generic Apply Now, not to Closed.
    expect(getPhaseAction(input, opportunity, null, theme)).toEqual({
      label: 'Apply Now',
      url: 'https://apply.example.com/form',
      enabled: true,
      color: '#112233',
    });
  });

  it('gives a null url on the generic Apply Now fallback without an apply link', () => {
    expect(getPhaseAction(govt({ applicationStatus: 'OPEN' }), undefined, null, theme).url).toBeNull();
    expect(getPhaseAction(govt({ applicationStatus: 'OPEN' }), { applyLink: null }, null, theme).url).toBeNull();
  });

  it('keeps phase branches ahead of the expiry close: expired + admit card still serves the card', () => {
    expect(
      getPhaseAction(
        govt({ applicationStatus: 'ADMIT_CARD_RELEASED', admitCardUrl: 'https://x/admit' }),
        opportunity,
        { type: 'EXPIRED' },
        theme,
      ).label,
    ).toBe('Admit Card Out');
  });

  it('keeps COUNSELLING/UPCOMING ahead of the expiry close (pinned precedence)', () => {
    expect(
      getPhaseAction(govt({ applicationStatus: 'COUNSELLING' }), opportunity, { type: 'EXPIRED' }, theme).label,
    ).toBe('Visit Portal');
    expect(
      getPhaseAction(govt({ applicationStatus: 'UPCOMING' }), opportunity, { type: 'EXPIRED' }, theme).label,
    ).toBe('Not Started');
  });

  it('closes an admit-card posting with no url when expired (falls through to Closed)', () => {
    expect(
      getPhaseAction(govt({ applicationStatus: 'ADMIT_CARD_RELEASED' }), opportunity, { type: 'EXPIRED' }, theme),
    ).toEqual({ label: 'Closed', url: null, enabled: false, color: 'muted-sentinel' });
  });
});
