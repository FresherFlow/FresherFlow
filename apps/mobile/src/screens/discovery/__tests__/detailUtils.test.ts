import type { AppTheme } from '@/contexts/ThemeContext';
import { getExpiryInfo } from '../detailUtils';

// Minimal fake theme: only the colour tokens getExpiryInfo actually reads,
// given distinctive sentinel values so a wrong token cannot pass by accident.
const makeTheme = (): AppTheme =>
  ({
    colors: {
      error: 'error-sentinel',
      warning: 'warning-sentinel',
      textMuted: 'muted-sentinel',
      primary: '#112233',
      success: 'success-sentinel',
    },
  }) as unknown as AppTheme;

const theme = makeTheme();

// Midday avoids a calendar-day flip if the test straddles midnight / DST.
const daysFromNow = (days: number): Date => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(12, 0, 0, 0);
  return date;
};

describe('getExpiryInfo', () => {
  it('returns null when opportunity is null', () => {
    expect(getExpiryInfo(null, theme)).toBeNull();
  });

  it('returns null when opportunity is undefined', () => {
    expect(getExpiryInfo(undefined, theme)).toBeNull();
  });

  it('returns null when expiresAt is missing', () => {
    expect(getExpiryInfo({}, theme)).toBeNull();
  });

  it('returns null when expiresAt is null', () => {
    expect(getExpiryInfo({ expiresAt: null }, theme)).toBeNull();
  });

  it('returns null when expiresAt is an empty string', () => {
    expect(getExpiryInfo({ expiresAt: '' }, theme)).toBeNull();
  });

  it('returns null for an invalid date string', () => {
    expect(getExpiryInfo({ expiresAt: 'not-a-date' }, theme)).toBeNull();
  });

  it('returns null for an invalid Date object', () => {
    expect(getExpiryInfo({ expiresAt: new Date('invalid') }, theme)).toBeNull();
  });

  it('marks a past expiry as expired with the error colour', () => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(-1) }, theme)).toEqual({
      label: 'expired',
      color: 'error-sentinel',
      type: 'EXPIRED',
    });
  });

  it('marks an expiry long in the past as expired', () => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(-90) }, theme)).toEqual({
      label: 'expired',
      color: 'error-sentinel',
      type: 'EXPIRED',
    });
  });

  it('marks expiry today as urgent with the warning colour', () => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(0) }, theme)).toEqual({
      label: 'expires today',
      color: 'warning-sentinel',
      type: 'URGENT',
    });
  });

  it('marks expiry tomorrow as urgent with the warning colour', () => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(1) }, theme)).toEqual({
      label: 'expires tomorrow',
      color: 'warning-sentinel',
      type: 'URGENT',
    });
  });

  it('accepts an ISO string expiry, not only Date objects', () => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(1).toISOString() }, theme)).toEqual({
      label: 'expires tomorrow',
      color: 'warning-sentinel',
      type: 'URGENT',
    });
  });

  it.each([2, 3])('marks expiry in %i days as urgent/warning', (days) => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(days) }, theme)).toEqual({
      label: `expires in ${days} days`,
      color: 'warning-sentinel',
      type: 'URGENT',
    });
  });

  it.each([4, 14, 30])('marks expiry in %i days as normal/muted', (days) => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(days) }, theme)).toEqual({
      label: `expires in ${days} days`,
      color: 'muted-sentinel',
      type: 'NORMAL',
    });
  });

  it.each([31, 350])('returns null for expiry more than 30 days out (%i days)', (days) => {
    expect(getExpiryInfo({ expiresAt: daysFromNow(days) }, theme)).toBeNull();
  });

  it('uses whatever colours the passed theme carries, not fixed ones', () => {
    const other = {
      colors: { error: 'E', warning: 'W', textMuted: 'M', primary: '#000000', success: 'S' },
    } as unknown as AppTheme;
    expect(getExpiryInfo({ expiresAt: daysFromNow(-1) }, other)?.color).toBe('E');
    expect(getExpiryInfo({ expiresAt: daysFromNow(0) }, other)?.color).toBe('W');
    expect(getExpiryInfo({ expiresAt: daysFromNow(10) }, other)?.color).toBe('M');
  });

  it('compares calendar days, so a later time today is still "today"', () => {
    const laterToday = new Date();
    laterToday.setHours(23, 59, 0, 0);
    expect(getExpiryInfo({ expiresAt: laterToday }, theme)?.type).toBe('URGENT');
    expect(getExpiryInfo({ expiresAt: laterToday }, theme)?.label).toBe('expires today');
  });

  it('compares calendar days, so an earlier time tomorrow is still "tomorrow"', () => {
    const earlyTomorrow = daysFromNow(1);
    earlyTomorrow.setHours(0, 1, 0, 0);
    expect(getExpiryInfo({ expiresAt: earlyTomorrow }, theme)?.label).toBe('expires tomorrow');
  });
});
