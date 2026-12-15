import { getApiBaseUrl, apiFetch, ApiHttpError, ApiUnavailableError, toSafeApiError } from '../http/client.js';
import { readBoundedText } from '../http/readBoundedText.js';
import { buildQueryString } from '../http/queryString.js';
import { buildApiUrl, defaultApiHeaders } from '../http/request.js';
import { createTimeoutSignal } from '../http/timeoutSignal.js';
import { logger } from '../logger.js';
import type { ConnectionIdentity } from '../identity.js';

export interface FindWalkinsInput {
  city?: string;
  area?: string;
  pincode?: string;
  q?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  withinDays?: number;
  skills?: string;
  page?: number;
  limit?: number;
}

export interface FindWalkinsResult {
  walkins: Array<Record<string, unknown>>;
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// Local demo only. Set through the server factory when FF_DEMO_WALKINS=true.
// Never wired from production env; the default is null and the normal HTTP
// path is used.
let demoWalkins: readonly unknown[] | null = null;

export function setDemoWalkins(rows: readonly unknown[] | null): void {
  demoWalkins = rows;
}

/**
 * Pure pagination of the loaded demo rows, lifted verbatim from the demo
 * branch of findWalkins: ?? defaults (1/20), slice arithmetic and the
 * strict hasMore comparison exactly as inline, quirks included. The
 * caller keeps the demoWalkins state check and passes its rows in.
 */
export function paginateDemoWalkins(
  rows: readonly unknown[],
  page?: number,
  limit?: number,
): FindWalkinsResult {
  const all = rows as Array<Record<string, unknown>>;
  const resolvedPage = page ?? 1;
  const resolvedLimit = limit ?? 20;
  return {
    walkins: all.slice((resolvedPage - 1) * resolvedLimit, resolvedPage * resolvedLimit),
    total: all.length,
    page: resolvedPage,
    limit: resolvedLimit,
    hasMore: resolvedPage * resolvedLimit < all.length,
  };
}

function toQueryString(input: FindWalkinsInput): string {
  return buildQueryString([
    ['city', input.city],
    ['area', input.area],
    ['pincode', input.pincode],
    ['q', input.q],
    ['latitude', input.latitude],
    ['longitude', input.longitude],
    ['radiusKm', input.radiusKm],
    ['withinDays', input.withinDays],
    ['skills', input.skills],
    ['page', input.page],
    ['limit', input.limit],
  ]);
}

/**
 * One HTTP call to the typed walk-in browse route. Signed-in callers use the
 * internal surface and get profile-aware ranking; anonymous callers use the
 * rate-limited public surface. This module holds no ranking logic.
 */
export async function findWalkins(
  input: FindWalkinsInput,
  identity: ConnectionIdentity | null,
): Promise<FindWalkinsResult> {
  if (demoWalkins) {
    return paginateDemoWalkins(demoWalkins, input.page, input.limit);
  }

  const query = toQueryString(input);
  if (identity) {
    return apiFetch<FindWalkinsResult>(`/api/internal/mcp/walkins${query}`);
  }

  const url = buildApiUrl(getApiBaseUrl(), '/api/public/walkins');
  url.search = query;

  // Anonymous branch: apiFetch cannot be reused here — it requires the
  // caller's token and maps 401/403/404 with signed-in wording. Request
  // building is shared with apiFetch via http/request.ts, but this branch
  // deliberately uses only the default headers (no Authorization), keeps
  // manual redirect and the 10s timeout, stays 200-only below, and mirrors
  // apiFetch's bounded-read / safe-error handling locally.
  const { signal, clear } = createTimeoutSignal(10_000);
  try {
    const response = await fetch(url, {
      headers: defaultApiHeaders(),
      redirect: 'manual',
      signal,
    });
    if (response.status !== 200) {
      logger.error('FresherFlow API request failed', { path: '/api/public/walkins', status: response.status });
      const safe = await toSafeApiError(response);
      throw new ApiHttpError(safe.message, response.status, safe.details);
    }
    try {
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) throw new Error('Unexpected content type');
      return JSON.parse(await readBoundedText(response, 5_242_880)) as FindWalkinsResult;
    } catch {
      logger.error('FresherFlow API returned an invalid or oversized JSON response', { path: '/api/public/walkins' });
      throw new ApiUnavailableError();
    }
  } catch (error) {
    if (error instanceof ApiHttpError || error instanceof ApiUnavailableError) throw error;
    logger.error('FresherFlow API unreachable or timed out', { path: '/api/public/walkins', error });
    throw new ApiUnavailableError();
  } finally {
    clear();
  }
}
