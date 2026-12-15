/**
 * Public catalog transport — CDN only.
 *
 * Every read here is anonymous and free: public files on the CDN edge. There is
 * no token, no signing, no version query. Account data never comes from this
 * module; it comes from `src/api/`, which costs an API call and is authoritative.
 */

import { validatePlainOrigin } from '../http/origin.js';
import { createTimeoutSignal } from '../http/timeoutSignal.js';
import { readBoundedText } from '../http/readBoundedText.js';
import {
    assertCatalogBodyPresent,
    assertCatalogContentLength,
    assertCatalogContentType,
    createCatalogTooLargeError,
    parseCatalogJsonBody,
} from './catalogResponse.js';

export {
    assertCatalogBodyPresent,
    assertCatalogContentLength,
    assertCatalogContentType,
    createCatalogTooLargeError,
    parseCatalogJsonBody,
};

const DEFAULT_MAX_BYTES = 12 * 1024 * 1024;

/** Resolve the catalog origin from configuration; there is no code default. */
export function resolveCatalogBase(baseUrl: string | undefined): URL {
    const result = validatePlainOrigin((baseUrl ?? '').trim());
    if (!result.ok) {
        throw new Error(
            result.reason === 'malformed'
                ? 'Public catalog is not configured.'
                : 'Public catalog configuration is invalid.',
        );
    }
    return result.url;
}

export async function readCatalogJson(response: Response, maxBytes = DEFAULT_MAX_BYTES): Promise<unknown> {
    try {
        assertCatalogContentType(response.headers.get('content-type'));
        assertCatalogContentLength(response.headers.get('content-length'), maxBytes);
    } catch (error) {
        await response.body?.cancel();
        throw error;
    }
    assertCatalogBodyPresent(response.body);
    const text = await readBoundedText(
        response,
        maxBytes,
        createCatalogTooLargeError,
    );
    return parseCatalogJsonBody(response.headers.get('content-type'), text);
}

export type CatalogFetchOptions = {
    maxBytes?: number;
    timeoutMs?: number;
    /** Return null on 404 instead of throwing, for a per-entity file. */
    optional?: boolean;
};

export async function fetchCatalogJson(
    path: string,
    base: URL,
    { maxBytes = DEFAULT_MAX_BYTES, timeoutMs = 10_000, optional = false }: CatalogFetchOptions = {},
): Promise<unknown | null> {
    const { signal, clear } = createTimeoutSignal(timeoutMs);
    try {
        const response = await fetch(new URL(path, base), {
            signal,
            redirect: 'manual',
            headers: { Accept: 'application/json' },
        });
        if (response.status === 404 && optional) {
            await response.body?.cancel();
            return null;
        }
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`Public catalog request failed (${response.status}).`);
        }
        return await readCatalogJson(response, maxBytes);
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw new Error('Public catalog request timed out.');
        throw error;
    } finally {
        clear();
    }
}
