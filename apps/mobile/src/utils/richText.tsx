import React from 'react';
import { Linking, StyleProp, Text, TextStyle } from 'react-native';

export interface RichTextSegment {
  type: 'text' | 'bold' | 'link';
  text: string;
  href?: string;
}

const RICH_TEXT_PATTERN = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^\s*][^*]*?)\*\*|(https?:\/\/[^\s]+)/g;

function trimBareUrl(url: string): string {
  let result = url;
  while (result.length > 0 && /[.,;:!?]$/.test(result)) {
    result = result.slice(0, -1);
  }
  while (result.endsWith(')')) {
    const opens = result.split('(').length - 1;
    const closes = result.split(')').length - 1;
    if (closes <= opens) break;
    result = result.slice(0, -1);
  }
  return result;
}

const HEADING_CAPS_PATTERN = /^[A-Z][A-Z0-9 /&-]{3,}$/;

/**
 * Single normalization point for rich text input, applied before segmenting:
 * literal backslash-n sequences become real newlines, block-level tags
 * (<br>, </p>, </div>, </li>, <li>) become newlines so words are never
 * concatenated across blocks, and any remaining HTML tags are stripped
 * (inline tags only at this point, so removing them cannot join separate
 * blocks). Stray "<" characters that do not start a tag are left alone.
 */
function normalizeRichTextInput(text: string): string {
  return text
    .replace(/\\n/g, '\n')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<li[^>]*>/gi, '\n')
    .replace(/<\/?[a-zA-Z][^>]*\/?>/g, '');
}

function isHeadingLine(trimmed: string): boolean {
  if (!trimmed) return false;
  if (trimmed.endsWith(':') && trimmed.length <= 80) return true;
  return HEADING_CAPS_PATTERN.test(trimmed);
}

function segmentLine(line: string): RichTextSegment[] {
  const segments: RichTextSegment[] = [];
  let cursor = 0;

  RICH_TEXT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RICH_TEXT_PATTERN.exec(line)) !== null) {
    const full = match[0];
    const linkLabel = match[1];
    const linkHref = match[2];
    const boldText = match[3];
    const bareUrl = match[4];
    const start = match.index;

    let segment: RichTextSegment;
    let end = start + full.length;

    if (linkHref) {
      segment = { type: 'link', text: linkLabel, href: linkHref };
    } else if (boldText) {
      segment = { type: 'bold', text: boldText };
    } else if (bareUrl) {
      const href = trimBareUrl(bareUrl);
      end = start + (full.length - (bareUrl.length - href.length));
      segment = { type: 'link', text: href, href };
    } else {
      continue;
    }

    if (start > cursor) {
      segments.push({ type: 'text', text: line.slice(cursor, start) });
    }
    segments.push(segment);
    cursor = end;
    RICH_TEXT_PATTERN.lastIndex = end;
  }

  if (cursor < line.length) {
    segments.push({ type: 'text', text: line.slice(cursor) });
  }
  return segments;
}

/**
 * Parses **bold**, [label](url) links, and bare http(s) URLs into segments.
 * Input is normalized first (see normalizeRichTextInput), then segmented per
 * line: heading lines (short line ending in ':', or ALL-CAPS title-like line)
 * render as a single bold segment, list lines are preserved as text lines,
 * and other lines use the **bold** and link rules. Unmatched markers stay as
 * literal text so no syntax is ever lost.
 */
export function parseRichTextSegments(text: string): RichTextSegment[] {
  if (!text) return [];

  const normalized = normalizeRichTextInput(text);
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const segments: RichTextSegment[] = [];
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (isHeadingLine(trimmed)) {
      const headingText = trimmed.replace(/\*\*/g, '').trim();
      if (headingText) {
        segments.push({ type: 'bold', text: headingText });
      } else {
        segments.push(...segmentLine(line));
      }
    } else {
      segments.push(...segmentLine(line));
    }
    if (index < lines.length - 1) {
      segments.push({ type: 'text', text: '\n' });
    }
  });
  return segments;
}

/** Plan-era alias for parseRichTextSegments. */
export const parseRichText = parseRichTextSegments;

export interface RichTextProps {
  text: string;
  /** Applied to the outer Text (color/fontSize etc. inherited by segments). */
  style?: StyleProp<TextStyle>;
  /** Applied as the base style of every segment, before bold/link overrides. */
  textStyle?: StyleProp<TextStyle>;
  /** Applied only to link segments, after textStyle (e.g. an accent colour). */
  linkStyle?: StyleProp<TextStyle>;
  numberOfLines?: number;
  onLinkPress?: (href: string) => void;
}

export const RichText: React.FC<RichTextProps> = ({
  text,
  style,
  textStyle,
  linkStyle,
  numberOfLines,
  onLinkPress,
}) => {
  const segments = parseRichTextSegments(text);
  if (segments.length === 0) return null;

  const openLink = (href: string) => {
    if (onLinkPress) {
      onLinkPress(href);
      return;
    }
    void Linking.openURL(href).catch(() => {});
  };

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {segments.map((segment, index) => {
        if (segment.type === 'bold') {
          return (
            <Text key={index} style={[textStyle, { fontWeight: '800' }]}>
              {segment.text}
            </Text>
          );
        }
        if (segment.type === 'link' && segment.href) {
          const href = segment.href;
          return (
            <Text
              key={index}
              accessibilityRole="link"
              onPress={() => openLink(href)}
              style={[textStyle, linkStyle, { textDecorationLine: 'underline' }]}
            >
              {segment.text}
            </Text>
          );
        }
        return (
          <Text key={index} style={textStyle}>
            {segment.text}
          </Text>
        );
      })}
    </Text>
  );
};
