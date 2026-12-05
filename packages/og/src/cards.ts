import { h, type OgChild, type OgElement } from './element.js';
import { OG_TONES } from './tokens.js';
import { truncate, wrapTwoLines } from './text.js';

export type SiteCardProps = {
    /** Data URI for the white runner mark on a navy tile. */
    logo: string | null;
    host: string;
    kicker: string;
    headline: readonly [string, string];
    subline: string;
    footerTag: string;
};

export type JobCardType = 'JOB' | 'INTERNSHIP' | 'WALKIN' | 'CAMPUS' | 'GOVT' | string;

export type JobCardProps = {
    /** FresherFlow mark, as a data URI. */
    logo: string | null;
    host: string;
    company: string;
    title: string;
    type?: JobCardType;
    location?: string | null;
    batch?: string | null;
    /** Employer mark, as a data URI. Falls back to the company initial. */
    companyLogo?: string | null;
};

export type CompanyCardProps = {
    logo: string | null;
    host: string;
    company: string;
    /** Canonical company slug, appended to the footer URL. */
    slug?: string;
    locations?: string[];
    companyLogo?: string | null;
};

const ROOT_STYLE = {
    width: '100%',
    height: '100%',
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    padding: '56px 96px 52px',
    boxSizing: 'border-box',
    backgroundColor: OG_TONES.paper,
    color: OG_TONES.ink,
    fontFamily: OG_TONES.font,
} as const;

function root(children: OgChild[]): OgElement {
    return h('div', { style: ROOT_STYLE }, ...children);
}

function brandLockup(logo: string | null): OgElement {
    return h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 14 } },
        h(
            'div',
            {
                style: {
                    display: 'flex',
                    width: 52,
                    height: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 10,
                    backgroundColor: OG_TONES.ink,
                },
            },
            logo
                ? h('img', {
                    src: logo,
                    alt: '',
                    width: 42,
                    height: 42,
                    style: { display: 'flex', objectFit: 'contain' },
                })
                : h(
                    'div',
                    { style: { display: 'flex', fontSize: 22, fontWeight: 900, color: OG_TONES.white } },
                    'F'
                )
        ),
        h(
            'div',
            {
                style: {
                    display: 'flex',
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: 3.4,
                    color: OG_TONES.ink,
                },
            },
            'FRESHERFLOW'
        )
    );
}

function topBar(logo: string | null, rightLabel: string): OgElement {
    return h(
        'div',
        {
            style: {
                display: 'flex',
                width: '100%',
                alignItems: 'center',
                justifyContent: 'space-between',
            },
        },
        brandLockup(logo),
        h(
            'div',
            {
                style: {
                    display: 'flex',
                    fontSize: 18,
                    fontWeight: 700,
                    letterSpacing: 2.6,
                    color: OG_TONES.muted,
                },
            },
            rightLabel
        )
    );
}

function footer(left: OgChild, right: OgChild): OgElement {
    return h(
        'div',
        {
            style: {
                position: 'absolute',
                left: 96,
                right: 96,
                bottom: 52,
                display: 'flex',
                flexDirection: 'column',
            },
        },
        h('div', { style: { display: 'flex', width: '100%', height: 1, backgroundColor: OG_TONES.hairline } }),
        h(
            'div',
            {
                style: {
                    display: 'flex',
                    width: '100%',
                    marginTop: 22,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                },
            },
            left,
            right
        )
    );
}

function badge(label: string, tone: 'ink' | 'orange' = 'ink'): OgElement {
    const ink = tone === 'ink';
    return h(
        'div',
        {
            style: {
                display: 'flex',
                alignItems: 'center',
                borderRadius: 6,
                padding: '10px 16px',
                border: ink
                    ? `1px solid ${OG_TONES.ink}`
                    : '1px solid rgba(255,87,26,0.35)',
                backgroundColor: ink ? OG_TONES.ink : 'rgba(255,87,26,0.10)',
                color: ink ? OG_TONES.white : OG_TONES.orange,
                fontSize: 17,
                fontWeight: 700,
                letterSpacing: 2.2,
                textTransform: 'uppercase',
            },
        },
        label
    );
}

function companyMark(src: string | null | undefined, company: string): OgElement {
    if (src) {
        return h('img', {
            src,
            alt: company,
            width: 76,
            height: 76,
            style: {
                display: 'flex',
                width: 76,
                height: 76,
                borderRadius: 14,
                objectFit: 'contain',
                backgroundColor: OG_TONES.white,
                border: `1px solid ${OG_TONES.hairline}`,
                padding: 8,
                boxSizing: 'border-box',
            },
        });
    }

    return h(
        'div',
        {
            style: {
                display: 'flex',
                width: 76,
                height: 76,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(21,27,43,0.06)',
                border: `1px solid ${OG_TONES.hairline}`,
                fontSize: 34,
                fontWeight: 800,
                color: OG_TONES.ink,
            },
        },
        (company || 'F').trim().charAt(0).toUpperCase() || 'F'
    );
}

function labelForType(type: string): string {
    switch (type.toUpperCase()) {
        case 'INTERNSHIP':
            return 'INTERNSHIP';
        case 'WALKIN':
        case 'WALK-IN':
            return 'WALK-IN';
        case 'CAMPUS':
        case 'CAMPUS DRIVE':
            return 'CAMPUS DRIVE';
        case 'GOVT':
        case 'GOVERNMENT':
            return 'GOVERNMENT';
        default:
            return 'JOB';
    }
}

/**
 * The main site card. Mirrors `apps/web/src/lib/og/LedgerCard.tsx` exactly so
 * every surface keeps one visual language.
 */
export function siteCard({ logo, host, kicker, headline, subline, footerTag }: SiteCardProps): OgElement {
    return root([
        topBar(logo, 'INDIA + REMOTE'),
        h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', marginTop: 84 } },
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        fontSize: 20,
                        fontWeight: 700,
                        letterSpacing: 3,
                        color: OG_TONES.muted,
                    },
                },
                kicker
            ),
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        flexDirection: 'column',
                        marginTop: 22,
                        fontSize: 88,
                        fontWeight: 800,
                        lineHeight: 1.04,
                        letterSpacing: -3,
                        color: OG_TONES.ink,
                    },
                },
                h('span', { style: { display: 'flex' } }, headline[0]),
                h('span', { style: { display: 'flex' } }, headline[1])
            ),
            h('div', {
                style: { display: 'flex', width: 64, height: 4, marginTop: 30, backgroundColor: OG_TONES.orange },
            }),
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        width: 860,
                        marginTop: 22,
                        fontSize: 27,
                        lineHeight: 1.35,
                        color: OG_TONES.muted,
                    },
                },
                subline
            )
        ),
        footer(
            h('div', { style: { display: 'flex', fontSize: 22, fontWeight: 700, color: OG_TONES.ink } }, host),
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        fontSize: 17,
                        fontWeight: 700,
                        letterSpacing: 2.2,
                        color: OG_TONES.muted,
                    },
                },
                footerTag
            )
        ),
    ]);
}

/**
 * A job, internship, walk-in, campus drive or government vacancy.
 *
 * Deliberately no countdown ("Closing in 2d"). The image is rendered once and
 * cached for a year, so a day count would be frozen at its publish-day value
 * forever. Type, location and batch are copied from the record, so a listing
 * edit regenerates them; a clock never does.
 */
export function jobCard(props: JobCardProps): OgElement {
    const company = truncate(props.company || 'Company', 34);
    const title = props.title || 'Open role';
    const location = truncate(props.location || '', 30);
    const batch = truncate(props.batch || '', 22);
    const meta = [location, batch].filter(Boolean).join('  \u00b7  ');
    const titleSize = title.length > 50 ? 54 : title.length > 34 ? 62 : 70;
    const lines = wrapTwoLines(title, titleSize === 54 ? 40 : titleSize === 62 ? 35 : 31);

    return root([
        topBar(props.logo, 'JOBS & INTERNSHIPS'),
        h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 22, marginTop: 58 } },
            companyMark(props.companyLogo, props.company),
            h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 820 } },
                h(
                    'div',
                    {
                        style: {
                            display: 'flex',
                            fontSize: 18,
                            fontWeight: 700,
                            letterSpacing: 2.8,
                            color: OG_TONES.muted,
                        },
                    },
                    'HIRING AT'
                ),
                h(
                    'div',
                    { style: { display: 'flex', fontSize: 42, fontWeight: 800, letterSpacing: -0.5, color: OG_TONES.ink } },
                    company
                )
            )
        ),
        h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', marginTop: 24 } },
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        fontSize: titleSize,
                        fontWeight: 800,
                        lineHeight: 1.06,
                        letterSpacing: -2.2,
                        color: OG_TONES.ink,
                        maxWidth: 1008,
                    },
                },
                lines[0]
            ),
            lines[1]
                ? h(
                    'div',
                    {
                        style: {
                            display: 'flex',
                            fontSize: titleSize,
                            fontWeight: 800,
                            lineHeight: 1.06,
                            letterSpacing: -2.2,
                            color: OG_TONES.ink,
                            maxWidth: 1008,
                        },
                    },
                    lines[1]
                )
                : null,
            h('div', {
                style: { display: 'flex', width: 64, height: 4, marginTop: 24, backgroundColor: OG_TONES.orange },
            }),
            meta
                ? h(
                    'div',
                    {
                        style: {
                            display: 'flex',
                            marginTop: 18,
                            fontSize: 25,
                            fontWeight: 600,
                            color: OG_TONES.muted,
                        },
                    },
                    meta
                )
                : null
        ),
        footer(
            h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 12 } },
                badge(labelForType(props.type || 'JOB'))
            ),
            h('div', { style: { display: 'flex', fontSize: 22, fontWeight: 700, color: OG_TONES.ink } }, props.host)
        ),
    ]);
}

/**
 * A company careers page: the employer, its mark and where it hires.
 *
 * No live numbers. An earlier draft showed "14 open roles", but the image is
 * rendered on a schedule, not on every page view, and social platforms keep
 * their own copy for days — no rebuild can reach the copy a crawler already
 * took. A count is therefore wrong the moment the next job is published. The
 * count lives on the company page, which re-renders per request and is
 * tag-busted on publish. Locations stay: a stale city list never reads as a
 * false countdown.
 */
export function companyCard(props: CompanyCardProps): OgElement {
    const company = props.company || 'Company';
    const locations = (props.locations ?? []).filter(Boolean).slice(0, 3).join(', ');
    const nameSize = company.length <= 12 ? 96 : company.length <= 22 ? 80 : 64;
    const nameCharsPerLine = nameSize === 96 ? 14 : nameSize === 80 ? 18 : 23;
    const lines = wrapTwoLines(company, nameCharsPerLine);
    const subline = locations
        ? `Fresher jobs, internships and walk-ins  \u00b7  ${truncate(locations, 44)}`
        : 'Fresher jobs, internships and walk-ins';
    // No leading slash when the origin is unset: the footer is a path, not a URL.
    const footerPath = props.slug
        ? [props.host, `companies/${props.slug}`].filter(Boolean).join('/')
        : props.host;

    return root([
        topBar(props.logo, 'INDIA + REMOTE'),
        h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', marginTop: 56 } },
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        fontSize: 20,
                        fontWeight: 700,
                        letterSpacing: 3,
                        color: OG_TONES.muted,
                    },
                },
                'CAREERS AT'
            ),
            h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 24, marginTop: 18 } },
                companyMark(props.companyLogo, company),
                h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column' } },
                    h(
                        'div',
                        {
                            style: {
                                display: 'flex',
                                fontSize: nameSize,
                                fontWeight: 800,
                                lineHeight: 1.04,
                                letterSpacing: -2.4,
                                color: OG_TONES.ink,
                                maxWidth: 860,
                            },
                        },
                        lines[0]
                    ),
                    lines[1]
                        ? h(
                            'div',
                            {
                                style: {
                                    display: 'flex',
                                    fontSize: nameSize,
                                    fontWeight: 800,
                                    lineHeight: 1.04,
                                    letterSpacing: -2.4,
                                    color: OG_TONES.ink,
                                    maxWidth: 860,
                                },
                            },
                            lines[1]
                        )
                        : null
                )
            ),
            h('div', {
                style: { display: 'flex', width: 64, height: 4, marginTop: 24, backgroundColor: OG_TONES.orange },
            }),
            h(
                'div',
                {
                    style: {
                        display: 'flex',
                        marginTop: 18,
                        fontSize: 26,
                        lineHeight: 1.35,
                        color: OG_TONES.muted,
                        maxWidth: 900,
                    },
                },
                subline
            )
        ),
        footer(
            h('div', { style: { display: 'flex', fontSize: 21, fontWeight: 700, color: OG_TONES.ink } }, footerPath),
            badge('HIRING FRESHERS')
        ),
    ]);
}