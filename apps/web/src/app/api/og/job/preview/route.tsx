import { createElement, type ReactElement, type ReactNode } from 'react';
import { ImageResponse } from 'next/og';
import { companyCard, jobCard, siteCard, type OgElement } from '@fresherflow/og';
import { getOgAssetSrc } from '@/lib/utils/ogAssets';
import { SITE_URL } from '@/lib/utils/runtimeConfig';

export const runtime = 'nodejs';

const size = { width: 1200, height: 630 };

/**
 * The cards are plain satori elements, not React elements, because the same
 * builders run in the API/worker without a JSX transform. Convert at the Next
 * boundary so `ImageResponse` receives a normal React tree.
 */
function toReact(node: OgElement | string | number): ReactNode {
    if (typeof node !== 'object' || node === null) return node;

    const { children, ...props } = node.props;
    const kids = children == null
        ? undefined
        : Array.isArray(children)
            ? children.map((child) => toReact(child as OgElement | string | number))
            : toReact(children as OgElement | string | number);

    return createElement(node.type, props as never, kids);
}

function siteHost(): string {
    try {
        const host = SITE_URL ? new URL(SITE_URL).hostname : '';
        return !host || host === 'localhost' ? 'fresherflow.in' : host;
    } catch {
        return 'fresherflow.in';
    }
}

function jobSample(mode: string) {
    switch (mode) {
        case 'internship':
            return {
                company: 'Zomato',
                title: 'Marketing Intern',
                type: 'INTERNSHIP',
                location: 'Remote',
                batch: '2027 Batch',
            };
        case 'walkin':
            return {
                company: 'Teleperformance',
                title: 'Customer Support Executive',
                type: 'WALKIN',
                location: 'Chennai',
            };
        case 'drive':
            return {
                company: 'Tata Consultancy Services',
                title: 'TCS NQT Hiring 2026 (Prime + Digital)',
                type: 'CAMPUS',
                location: 'PAN India',
                batch: '2026 Batch',
            };
        default:
            return {
                company: 'Sprinklr',
                title: 'Associate Software Engineer',
                type: 'JOB',
                location: 'Gurugram',
                batch: '2026 Batch',
            };
    }
}

export async function GET(request: Request) {
    const mode = new URL(request.url).searchParams.get('mode') ?? 'job';
    const host = siteHost();
    const logo = getOgAssetSrc('logo-white-optimized.png');

    const card = mode === 'site'
        ? siteCard({
            logo,
            host,
            kicker: 'FRESHER JOBS · INTERNSHIPS · WALK-IN DRIVES',
            headline: ['Your career,', 'One flow.'],
            subline: 'Find opportunities. Apply directly. Move forward.',
            footerTag: 'NO FRESHER APPLIES BLIND',
        })
        : mode === 'company'
            ? companyCard({
                logo,
                host,
                company: 'Zoho',
                slug: 'zoho',
                locations: ['Chennai', 'Coimbatore'],
            })
            : jobCard({
                logo,
                host,
                ...jobSample(mode),
            });

    return new ImageResponse(toReact(card) as ReactElement, {
        ...size,
        headers: {
            // Local design preview only; never cached by a crawler.
            'Cache-Control': 'no-store',
        },
    });
}