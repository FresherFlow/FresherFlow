import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { OgElement } from './element.js';
import { OG_CARD_SIZE } from './tokens.js';

export type OgBrandAssets = {
    /** The white runner mark on a navy tile, as a data URI. */
    logo: string;
    regularFont: Buffer;
    boldFont: Buffer;
};

let assetsPromise: Promise<OgBrandAssets> | null = null;
const ASSET_DIR = path.join(__dirname, '..', 'assets');

/**
 * Load the brand assets once per process. Callers that only need the logo
 * (the web preview uses its own `public/` copy) can use this too.
 */
export function getOgBrandAssets(): Promise<OgBrandAssets> {
    if (!assetsPromise) {
        assetsPromise = (async () => {
            const [logo, regularFont, boldFont] = await Promise.all([
                readFile(path.join(ASSET_DIR, 'logo-white.png')),
                readFile(path.join(ASSET_DIR, 'inter_regular.ttf')),
                readFile(path.join(ASSET_DIR, 'inter_bold.ttf')),
            ]);

            return {
                logo: `data:image/png;base64,${logo.toString('base64')}`,
                regularFont,
                boldFont,
            };
        })();

        // A failed read must not poison the cache for the rest of the process.
        assetsPromise.catch(() => {
            assetsPromise = null;
        });
    }

    return assetsPromise;
}

/**
 * Render a card to a 1200x630 PNG buffer.
 *
 * satori and resvg are loaded lazily: the API and worker import this module
 * without paying the native/WASM cost until the first image is produced.
 */
export async function renderOgPng(
    element: OgElement,
    options: { width?: number; height?: number } = {}
): Promise<Buffer> {
    const width = options.width ?? OG_CARD_SIZE.width;
    const height = options.height ?? OG_CARD_SIZE.height;

    const [{ default: satori }, { Resvg }, assets] = await Promise.all([
        import('satori'),
        import('@resvg/resvg-js'),
        getOgBrandAssets(),
    ]);

    const svg = await satori(element as never, {
        width,
        height,
        fonts: [
            { name: 'Inter', data: assets.regularFont, weight: 400, style: 'normal' },
            { name: 'Inter', data: assets.regularFont, weight: 600, style: 'normal' },
            { name: 'Inter', data: assets.boldFont, weight: 700, style: 'normal' },
            { name: 'Inter', data: assets.boldFont, weight: 800, style: 'normal' },
            { name: 'Inter', data: assets.boldFont, weight: 900, style: 'normal' },
        ],
    });

    const png = new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();
    return Buffer.from(png);
}