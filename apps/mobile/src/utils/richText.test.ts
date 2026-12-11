import { parseRichTextSegments } from './richText';

describe('parseRichTextSegments', () => {
  it('returns a single text segment for plain text', () => {
    expect(parseRichTextSegments('Hello world')).toEqual([
      { type: 'text', text: 'Hello world' },
    ]);
  });

  it('returns no segments for empty text', () => {
    expect(parseRichTextSegments('')).toEqual([]);
  });

  it('parses **bold** into a bold segment', () => {
    const segments = parseRichTextSegments('Apply **now** today');

    expect(segments).toContainEqual({ type: 'bold', text: 'now' });
    expect(segments.map((s) => s.text).join('')).toBe('Apply now today');
  });

  it('parses multiple bold spans', () => {
    const segments = parseRichTextSegments('**One** and **two**');

    expect(segments.filter((s) => s.type === 'bold')).toEqual([
      { type: 'bold', text: 'One' },
      { type: 'bold', text: 'two' },
    ]);
  });

  it('parses a markdown link into a link segment with href', () => {
    const segments = parseRichTextSegments('[Apply](https://example.com/jobs)');

    expect(segments).toEqual([
      { type: 'link', text: 'Apply', href: 'https://example.com/jobs' },
    ]);
  });

  it('parses a markdown link inside surrounding text', () => {
    const segments = parseRichTextSegments('Hit [Apply](https://example.com/jobs) today');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'Apply',
      href: 'https://example.com/jobs',
    });
    expect(segments.map((s) => s.text).join('')).toBe('Hit Apply today');
  });

  it('parses a bare URL into a link segment', () => {
    const segments = parseRichTextSegments('See https://example.com/a now');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'https://example.com/a',
      href: 'https://example.com/a',
    });
  });

  it('trims trailing punctuation from a bare URL', () => {
    const segments = parseRichTextSegments('See https://example.com/a.');

    expect(segments).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
      { type: 'text', text: '.' },
    ]);
  });

  it('trims multiple trailing punctuation characters from a bare URL', () => {
    const segments = parseRichTextSegments('Really? See https://example.com/a?! now');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'https://example.com/a',
      href: 'https://example.com/a',
    });
    expect(segments.map((s) => s.text).join('')).toBe('Really? See https://example.com/a?! now');
  });

  it('trims an unbalanced closing paren from a bare URL', () => {
    const segments = parseRichTextSegments('(See https://example.com/a)');

    expect(segments).toEqual([
      { type: 'text', text: '(See ' },
      { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
      { type: 'text', text: ')' },
    ]);
  });

  it('keeps balanced parens in a bare URL', () => {
    const segments = parseRichTextSegments('See https://en.wikipedia.org/wiki/Foo_(bar) now');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      href: 'https://en.wikipedia.org/wiki/Foo_(bar)',
    });
    expect(segments.map((s) => s.text).join('')).toBe('See https://en.wikipedia.org/wiki/Foo_(bar) now');
  });

  it('trims trailing punctuation after balanced parens', () => {
    const segments = parseRichTextSegments('See https://en.wikipedia.org/wiki/Foo_(bar).');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      href: 'https://en.wikipedia.org/wiki/Foo_(bar)',
    });
    expect(segments[segments.length - 1]).toEqual({ type: 'text', text: '.' });
  });

  it('trims an unbalanced closing paren followed by punctuation', () => {
    const segments = parseRichTextSegments('(See https://example.com/a).');

    expect(segments).toContainEqual({
      type: 'link',
      text: 'https://example.com/a',
      href: 'https://example.com/a',
    });
    expect(segments[segments.length - 1]).toEqual({ type: 'text', text: ').' });
  });

  it('keeps an unmatched ** as literal text', () => {
    const segments = parseRichTextSegments('Apply **now today');

    expect(segments.some((s) => s.type === 'bold')).toBe(false);
    expect(segments.map((s) => s.text).join('')).toBe('Apply **now today');
  });

  it('keeps a trailing unmatched ** as literal text', () => {
    const segments = parseRichTextSegments('Almost done**');

    expect(segments.some((s) => s.type === 'bold')).toBe(false);
    expect(segments.map((s) => s.text).join('')).toBe('Almost done**');
  });

  it('normalizes literal backslash-n sequences into newlines', () => {
    const segments = parseRichTextSegments('Line one\\nLine two');

    expect(segments.map((s) => s.text).join('')).toBe('Line one\nLine two');
    expect(segments).toContainEqual({ type: 'text', text: 'Line one' });
    expect(segments).toContainEqual({ type: 'text', text: 'Line two' });
  });

  it('converts <br> and block tags to newlines and strips inline tags', () => {
    const segments = parseRichTextSegments('<p>Hello <b>world</b></p>Next<br>Line');

    expect(segments.map((s) => s.text).join('')).toBe('Hello world\nNext\nLine');
  });

  it('renders colon heading lines as bold segments', () => {
    const segments = parseRichTextSegments('Job Description:\nWe are hiring.');

    expect(segments).toContainEqual({ type: 'bold', text: 'Job Description:' });
    expect(segments.map((s) => s.text).join('')).toBe('Job Description:\nWe are hiring.');
  });

  it('renders ALL-CAPS title lines as bold segments', () => {
    const segments = parseRichTextSegments('QUALIFICATIONS\nDegree required');

    expect(segments).toContainEqual({ type: 'bold', text: 'QUALIFICATIONS' });
  });

  it('preserves list lines as text lines', () => {
    const segments = parseRichTextSegments('- Build things\n- Ship them');

    expect(segments.map((s) => s.text).join('')).toBe('- Build things\n- Ship them');
    expect(segments.some((s) => s.type === 'bold')).toBe(false);
  });
});
