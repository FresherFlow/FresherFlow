import { companyKeyFor } from './companyKey';

describe('companyKeyFor', () => {
  it('groups URLs on the same root domain together', () => {
    const fromCareersPath = companyKeyFor('https://www.amazon.com/en/careers', 'Amazon');
    const fromSubdomain = companyKeyFor('https://jobs.amazon.com/jobs', 'Amazon.com, Inc.');
    const fromBareHost = companyKeyFor('https://amazon.com', 'AMAZON');

    expect(fromCareersPath).toBe('amazon.com');
    expect(fromSubdomain).toBe(fromCareersPath);
    expect(fromBareHost).toBe(fromCareersPath);
  });

  it('accepts scheme-less websites', () => {
    expect(companyKeyFor('amazon.com/careers', 'Amazon')).toBe('amazon.com');
    expect(companyKeyFor('www.google.com', 'Google')).toBe('google.com');
  });

  it('keeps a distinct registrable domain distinct (amazon.jobs is not amazon.com)', () => {
    expect(companyKeyFor('https://amazon.jobs', 'Amazon.jobs')).toBe('amazon.jobs');
    expect(companyKeyFor('https://www.amazon.jobs/en', 'Amazon')).toBe('amazon.jobs');
    expect(companyKeyFor('https://amazon.jobs', 'Amazon')).not.toBe(
      companyKeyFor('https://amazon.com', 'Amazon'),
    );
  });

  it.each([
    ['https://www.example.co.uk/careers', 'https://sub.example.co.uk/jobs', 'example.co.uk'],
    ['https://shop.example.com.au', 'https://example.com.au/careers', 'example.com.au'],
    ['https://careers.example.co.in', 'https://example.co.in', 'example.co.in'],
    ['https://www.example.org.uk', 'https://jobs.example.org.uk', 'example.org.uk'],
    ['https://www.example.ac.uk', 'https://dept.example.ac.uk', 'example.ac.uk'],
  ])('handles second-level suffix in %s', (a, b, expected) => {
    expect(companyKeyFor(a, 'Example')).toBe(expected);
    expect(companyKeyFor(b, 'Example')).toBe(expected);
  });

  it('returns a single-label host as-is', () => {
    expect(companyKeyFor('https://intranet/careers', 'Intranet')).toBe('intranet');
  });

  it('falls back to the normalized company name when the website is missing', () => {
    expect(companyKeyFor(null, 'Amazon.com, Inc.')).toBe('amazon');
    expect(companyKeyFor(undefined, 'Zeta Pvt. Ltd.')).toBe('zeta');
    expect(companyKeyFor('', 'Acme Limited Company')).toBe('acme');
    expect(companyKeyFor('   ', 'Example Corp.')).toBe('example');
  });

  it('falls back to the normalized company name when the website is invalid', () => {
    expect(companyKeyFor('::not a url::', 'Foo Bar Technologies')).toBe('foo bar technologies');
    expect(companyKeyFor('http://', 'Bar LLC')).toBe('bar');
  });

  it('normalizes case, punctuation, and corporate suffix tokens in the fallback', () => {
    expect(companyKeyFor(null, '  Foo-Bar   Technologies!! ')).toBe('foo bar technologies');
    expect(companyKeyFor(null, 'Widgets Private Limited')).toBe('widgets');
    expect(companyKeyFor(null, 'Gadgets LLP')).toBe('gadgets');
    expect(companyKeyFor(null, 'Things Corporation')).toBe('things');
  });

  it('never throws, even with an unusable website and name', () => {
    expect(() => companyKeyFor('::', '')).not.toThrow();
    expect(companyKeyFor('::', '')).toBe('');
    expect(companyKeyFor(null, '')).toBe('');
  });
});
