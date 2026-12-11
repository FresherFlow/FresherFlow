import type { Opportunity, SharedResource } from '@fresherflow/types';
import type { AppTheme } from '@/contexts/ThemeContext';
import { getColorByUrl, getDomainInfo, getMatchedResources } from '../jobDetailUtils';

type Opp = Pick<Opportunity, 'company' | 'requiredSkills'>;

// Minimal fake theme: getColorByUrl only reads colors.primary; distinct value
// so tests can prove the hard-coded palette wins over it (as implemented).
const theme = {
  colors: { primary: '#112233', error: 'error-sentinel', warning: 'warning-sentinel', textMuted: 'muted-sentinel', success: 'success-sentinel' },
} as unknown as AppTheme;

const res = (over: Partial<SharedResource> & { id: string }): SharedResource => ({
  title: over.id,
  skills: [],
  tags: [],
  status: 'APPROVED' as SharedResource['status'],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  items: [],
  sector: 'PRIVATE' as SharedResource['sector'],
  ...over,
});

describe('getMatchedResources', () => {
  it('returns [] for null / undefined opportunity', () => {
    const resources = [res({ id: 'r1', company: 'Acme', skills: ['react'] })];
    expect(getMatchedResources(null, resources)).toEqual([]);
    expect(getMatchedResources(undefined, resources)).toEqual([]);
  });

  it('returns [] when there are no resources', () => {
    expect(getMatchedResources({ company: 'Acme', requiredSkills: ['react'] }, [])).toEqual([]);
  });

  it('returns [] when nothing matches company or skills', () => {
    const resources = [res({ id: 'r1', company: 'OtherCo', skills: ['python'] })];
    expect(getMatchedResources({ company: 'Acme', requiredSkills: ['react'] }, resources)).toEqual([]);
  });

  it('returns [] for an opportunity with no company and no skills', () => {
    const resources = [res({ id: 'r1', company: 'Acme', skills: ['react'] })];
    expect(getMatchedResources({ company: '', requiredSkills: [] }, resources)).toEqual([]);
  });

  it('matches a company collection case- and whitespace-insensitively', () => {
    const companyRes = res({ id: 'c1', company: '  ACME Corp ' });
    expect(getMatchedResources({ company: 'acme corp', requiredSkills: [] }, [companyRes])).toEqual([companyRes]);
  });

  it('prioritises the company collection first, regardless of list order', () => {
    const skillRes = res({ id: 's1', company: 'OtherCo', skills: ['react'] });
    const companyRes = res({ id: 'c1', company: 'Acme' });
    const matched = getMatchedResources({ company: 'Acme', requiredSkills: ['react'] }, [skillRes, companyRes]);
    expect(matched.map((r) => r.id)).toEqual(['c1', 's1']);
    expect(matched[0]).toBe(companyRes);
  });

  it('takes only the first company-matching collection as the company pick', () => {
    const first = res({ id: 'c1', company: 'Acme' });
    const second = res({ id: 'c2', company: 'Acme', skills: ['react'] });
    const matched = getMatchedResources({ company: 'Acme', requiredSkills: ['react'] }, [first, second]);
    // second is still reachable through the skill loop, not as a 2nd company pick.
    expect(matched.map((r) => r.id)).toEqual(['c1', 'c2']);
  });

  it('does not match a company when the opportunity company is blank', () => {
    const resources = [res({ id: 'c1', company: '' }), res({ id: 'c2', company: '   ' })];
    expect(getMatchedResources({ company: '  ', requiredSkills: [] }, resources)).toEqual([]);
  });

  it('ignores resources with a null company for the company pick (no crash)', () => {
    const resources = [res({ id: 'c1', company: null })];
    expect(getMatchedResources({ company: 'Acme', requiredSkills: [] }, resources)).toEqual([]);
  });

  it('matches skills case- and whitespace-insensitively on both sides', () => {
    const skillRes = res({ id: 's1', skills: ['  REACT '] });
    expect(getMatchedResources({ company: '', requiredSkills: [' React'] }, [skillRes])).toEqual([skillRes]);
  });

  it('takes only the first resource per skill', () => {
    const first = res({ id: 's1', skills: ['react'] });
    const second = res({ id: 's2', skills: ['react'] });
    expect(getMatchedResources({ company: '', requiredSkills: ['react'] }, [first, second])).toEqual([first]);
  });

  it('adds a collection once even when two skills match it', () => {
    const both = res({ id: 's1', skills: ['react', 'node'] });
    expect(getMatchedResources({ company: '', requiredSkills: ['react', 'node'] }, [both])).toEqual([both]);
  });

  it('moves on to the next unadded resource for the second skill', () => {
    const both = res({ id: 's1', skills: ['react', 'node'] });
    const nodeOnly = res({ id: 's2', skills: ['node'] });
    const matched = getMatchedResources({ company: '', requiredSkills: ['react', 'node'] }, [both, nodeOnly]);
    expect(matched.map((r) => r.id)).toEqual(['s1', 's2']);
  });

  it('treats a duplicated required skill as a second pick (pinned as implemented)', () => {
    const first = res({ id: 's1', skills: ['react'] });
    const second = res({ id: 's2', skills: ['react'] });
    const matched = getMatchedResources({ company: '', requiredSkills: ['react', 'React'] }, [first, second]);
    expect(matched.map((r) => r.id)).toEqual(['s1', 's2']);
  });

  it('orders skill picks by the opportunity skill order, not resource order', () => {
    const reactRes = res({ id: 'r1', skills: ['react'] });
    const nodeRes = res({ id: 'r2', skills: ['node'] });
    const matched = getMatchedResources({ company: '', requiredSkills: ['node', 'react'] }, [reactRes, nodeRes]);
    expect(matched.map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  it('skips a skill with no match and still matches later skills', () => {
    const reactRes = res({ id: 'r1', skills: ['react'] });
    const matched = getMatchedResources({ company: '', requiredSkills: ['python', 'react'] }, [reactRes]);
    expect(matched).toEqual([reactRes]);
  });

  it('caps skill-only matches at 3 collections', () => {
    const resources = ['a', 'b', 'c', 'd'].map((skill) => res({ id: `r-${skill}`, skills: [skill] }));
    const matched = getMatchedResources({ company: '', requiredSkills: ['a', 'b', 'c', 'd'] }, resources);
    expect(matched.map((r) => r.id)).toEqual(['r-a', 'r-b', 'r-c']);
  });

  it('caps total matches at 3 including the company pick', () => {
    const companyRes = res({ id: 'c1', company: 'Acme' });
    const skillRes = ['a', 'b', 'c'].map((skill) => res({ id: `r-${skill}`, skills: [skill] }));
    const matched = getMatchedResources(
      { company: 'Acme', requiredSkills: ['a', 'b', 'c'] },
      [...skillRes, companyRes],
    );
    expect(matched.map((r) => r.id)).toEqual(['c1', 'r-a', 'r-b']);
  });

  it('tolerates a missing requiredSkills at runtime (company pick still works)', () => {
    const companyRes = res({ id: 'c1', company: 'Acme', skills: ['react'] });
    const opp = { company: 'Acme', requiredSkills: undefined } as unknown as Opp;
    expect(getMatchedResources(opp, [companyRes])).toEqual([companyRes]);
  });

  it('tolerates a missing company at runtime (skill picks still work)', () => {
    const skillRes = res({ id: 's1', company: 'Acme', skills: ['react'] });
    const opp = { company: undefined, requiredSkills: ['react'] } as unknown as Opp;
    expect(getMatchedResources(opp, [skillRes])).toEqual([skillRes]);
  });
});

describe('getDomainInfo', () => {
  it('lowercases host, pathname and search of a full URL', () => {
    expect(getDomainInfo('HTTPS://WWW.YouTube.COM/Watch?V=AbC123')).toEqual({
      host: 'www.youtube.com',
      pathname: '/watch',
      search: '?v=abc123',
    });
  });

  it('prepends https:// when the URL has no scheme', () => {
    expect(getDomainInfo('youtube.com/Watch?V=ABC')).toEqual({
      host: 'youtube.com',
      pathname: '/watch',
      search: '?v=abc',
    });
  });

  it('preserves subdomains', () => {
    expect(getDomainInfo('https://sub.deep.example.co.uk/A/B?X=1')).toEqual({
      host: 'sub.deep.example.co.uk',
      pathname: '/a/b',
      search: '?x=1',
    });
  });

  it('parses a bare short host with a path', () => {
    expect(getDomainInfo('youtu.be/AbC123')).toEqual({ host: 'youtu.be', pathname: '/abc123', search: '' });
  });

  it('gives pathname "/" and empty search for a bare domain', () => {
    expect(getDomainInfo('example.com')).toEqual({ host: 'example.com', pathname: '/', search: '' });
  });

  it('drops the port (hostname, not host)', () => {
    expect(getDomainInfo('https://example.com:8443/A?B=1')).toEqual({
      host: 'example.com',
      pathname: '/a',
      search: '?b=1',
    });
  });

  it('keeps a non-http scheme that contains "://"', () => {
    expect(getDomainInfo('ftp://Example.COM/File.TXT')).toEqual({
      host: 'example.com',
      pathname: '/file.txt',
      search: '',
    });
  });

  it('parses a protocol-relative URL after prepending https://', () => {
    expect(getDomainInfo('//example.com/Path?A=1')).toEqual({
      host: 'example.com',
      pathname: '/path',
      search: '?a=1',
    });
  });

  it.each([
    ['empty string', ''],
    ['scheme only', 'https://'],
    ['missing scheme name', '://example.com/path'],
    ['spaces', 'not a url'],
  ])('returns empty fields for %s', (_label, url) => {
    expect(getDomainInfo(url)).toEqual({ host: '', pathname: '', search: '' });
  });

  it('returns empty fields for null / undefined at runtime', () => {
    expect(getDomainInfo(null as unknown as string)).toEqual({ host: '', pathname: '', search: '' });
    expect(getDomainInfo(undefined as unknown as string)).toEqual({ host: '', pathname: '', search: '' });
  });
});

describe('getColorByUrl', () => {
  const YOUTUBE = 'rgba(239, 68, 68, 1)';
  const PDF = 'rgba(234, 88, 12, 1)';
  const ROADMAP = 'rgba(59, 130, 246, 1)';
  const DRIVE = 'rgba(16, 185, 129, 1)';
  const DEFAULT = 'rgba(139, 92, 246, 1)';

  it.each([
    ['youtube.com', 'https://www.youtube.com/watch?v=1'],
    ['www.youtube.com', 'https://youtube.com/watch?v=1'],
    ['youtu.be', 'https://youtu.be/abc'],
    ['scheme-less youtube', 'youtube.com/watch'],
    ['uppercase host', 'https://WWW.YOUTUBE.COM/watch'],
  ])('returns the youtube red for %s', (_label, url) => {
    expect(getColorByUrl(url, 1, theme)).toBe(YOUTUBE);
  });

  it('does not treat other youtube subdomains / short hosts as youtube (pinned)', () => {
    expect(getColorByUrl('https://m.youtube.com/watch', 1, theme)).toBe(DEFAULT);
    expect(getColorByUrl('https://www.youtu.be/abc', 1, theme)).toBe(DEFAULT);
  });

  it.each([
    ['a pdf path', 'https://example.com/files/report.pdf'],
    ['uppercase .PDF extension', 'https://example.com/files/REPORT.PDF'],
    ['pdf with a query string', 'https://example.com/files/report.pdf?dl=1'],
    ['scheme-less pdf', 'example.com/report.pdf'],
  ])('returns the pdf orange for %s', (_label, url) => {
    expect(getColorByUrl(url, 1, theme)).toBe(PDF);
  });

  it('does not treat .pdfx, a bare pdf segment, or pdf mid-path as pdf', () => {
    expect(getColorByUrl('https://example.com/report.pdfx', 1, theme)).toBe(DEFAULT);
    expect(getColorByUrl('https://example.com/pdf', 1, theme)).toBe(DEFAULT);
    expect(getColorByUrl('https://example.com/a.pdf/b', 1, theme)).toBe(DEFAULT);
  });

  it('checks youtube before pdf', () => {
    expect(getColorByUrl('https://www.youtube.com/clip.pdf', 1, theme)).toBe(YOUTUBE);
  });

  it('checks pdf before roadmap and drive hosts', () => {
    expect(getColorByUrl('https://roadmap.sh/devops.pdf', 1, theme)).toBe(PDF);
    expect(getColorByUrl('https://drive.google.com/file.pdf', 1, theme)).toBe(PDF);
  });

  it.each([
    ['roadmap.sh', 'https://roadmap.sh/frontend'],
    ['a roadmap.sh subdomain', 'https://docs.roadmap.sh/frontend'],
  ])('returns the roadmap blue for %s', (_label, url) => {
    expect(getColorByUrl(url, 1, theme)).toBe(ROADMAP);
  });

  it('does not treat look-alike roadmap hosts as roadmap', () => {
    expect(getColorByUrl('https://notroadmap.sh/x', 1, theme)).toBe(DEFAULT);
    expect(getColorByUrl('https://roadmap.sh.evil.com/x', 1, theme)).toBe(DEFAULT);
  });

  it.each([
    ['drive.google.com', 'https://drive.google.com/file/d/1'],
    ['a drive.google.com subdomain', 'https://sub.drive.google.com/file'],
    ['dropbox.com', 'https://www.dropbox.com/s/1'],
    ['onedrive host part', 'https://onedrive.live.com/?id=1'],
    ['sharepoint host part', 'https://contoso.sharepoint.com/:x:/1'],
    ['box.com', 'https://sub.box.com/s/1'],
  ])('returns the drive green for %s', (_label, url) => {
    expect(getColorByUrl(url, 1, theme)).toBe(DRIVE);
  });

  it('does not treat drive.google.com.evil.com as drive', () => {
    expect(getColorByUrl('https://drive.google.com.evil.com/file', 1, theme)).toBe(DEFAULT);
  });

  it('matches onedrive/sharepoint as any host part, even on foreign domains (pinned)', () => {
    expect(getColorByUrl('https://onedrive.evil.com/file', 1, theme)).toBe(DRIVE);
    expect(getColorByUrl('https://sharepoint.evil.com/file', 1, theme)).toBe(DRIVE);
    expect(getColorByUrl('https://foo-onedrive.com/file', 1, theme)).toBe(DEFAULT);
  });

  it('returns the default purple for unknown hosts', () => {
    expect(getColorByUrl('https://example.com/lessons', 1, theme)).toBe(DEFAULT);
  });

  it('returns the default purple for empty / invalid URLs', () => {
    expect(getColorByUrl('', 1, theme)).toBe(DEFAULT);
    expect(getColorByUrl('not a url', 1, theme)).toBe(DEFAULT);
  });

  it('never uses theme primary: the fallback is the hard-coded purple (pinned)', () => {
    const otherTheme = {
      colors: { primary: '#FF0000', error: 'e', warning: 'w', textMuted: 'm', success: 's' },
    } as unknown as AppTheme;
    expect(getColorByUrl('https://example.com/x', 1, otherTheme)).toBe(DEFAULT);
    expect(getColorByUrl('https://example.com/x', 1, theme)).toBe(
      getColorByUrl('https://example.com/x', 1, otherTheme),
    );
  });

  it.each([
    [0.5, 'rgba(239, 68, 68, 0.5)'],
    [0, 'rgba(239, 68, 68, 0)'],
    [0.1, 'rgba(16, 185, 129, 0.1)'],
  ])('applies opacity %s through alpha()', (opacity, expected) => {
    const url = opacity === 0.1 ? 'https://drive.google.com/f' : 'https://youtube.com/watch';
    expect(getColorByUrl(url, opacity, theme)).toBe(expected);
  });

  it('defaults opacity to 1 when omitted', () => {
    expect(getColorByUrl('https://youtube.com/watch', undefined, theme)).toBe(YOUTUBE);
  });
});
