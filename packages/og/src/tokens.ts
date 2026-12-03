/**
 * Values for the shared OG card template.
 *
 * satori cannot read CSS variables or Tailwind classes, so the brand values
 * from `apps/web/DESIGN_SYSTEM.md` live here, once. The web app's
 * `apps/web/src/lib/og/tokens.ts` re-exports this object.
 */
export const OG_TONES = {
    /** Warm off-white paper — deliberately not the light-blue SaaS wash. */
    paper: '#F7F7F5',
    ink: '#151B2B',
    muted: '#5B6270',
    hairline: 'rgba(17,24,39,0.16)',
    /** The one brand accent, used as a thin rule only — never a CTA. */
    orange: '#ff571a',
    white: '#FFFFFF',
    font: 'Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial',
} as const;

export const OG_CARD_SIZE = {
    width: 1200,
    height: 630,
} as const;