import type { Response } from 'express';
import { env } from '@fresherflow/utils';
import { getCookieDomain } from '../../utils/runtimeConfig';

/**
 * Cookie options shared by the user auth routes (`routes/auth`) and the
 * admin auth routes (`routes/admin/auth`). Which cookies each surface
 * clears stays in its own route file (`clearAuthCookieVariants` vs
 * `clearAdminCookieVariants`); only the identical options and the
 * per-cookie clearing variants live here.
 */
const COOKIE_DOMAIN = getCookieDomain();

export const COOKIE_OPTIONS = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as 'lax' | 'strict' | 'none',
    path: '/',
    ...(COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {})
};

export function clearCookieVariants(res: Response, name: string, httpOnly = true) {
    const baseOptions = {
        path: '/',
        secure: env.NODE_ENV === 'production',
        sameSite: 'lax' as 'lax' | 'strict' | 'none',
        httpOnly,
    };

    res.clearCookie(name, baseOptions);

    if (COOKIE_DOMAIN) {
        const normalizedDomain = COOKIE_DOMAIN.replace(/^\./, '');
        res.clearCookie(name, { ...baseOptions, domain: COOKIE_DOMAIN });
        res.clearCookie(name, { ...baseOptions, domain: normalizedDomain });
    }
}