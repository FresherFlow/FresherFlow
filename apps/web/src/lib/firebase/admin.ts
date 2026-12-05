import { env } from '@fresherflow/utils';
import {
    FIREBASE_ADMIN_PROJECT_ID,
    FIREBASE_ADMIN_CLIENT_EMAIL,
    FIREBASE_ADMIN_PRIVATE_KEY,
    HAS_FIREBASE_ADMIN_CREDENTIALS,
} from '@/lib/server/env';

/**
 * RTDB access for the two server readers (discussions inbox, job-discussion
 * SEO structured data). Deliberately NOT firebase-admin: on Cloudflare
 * Workers the Admin SDK database client never resolves cleanly
 * (long-poll/websocket through nodejs_compat), stalls every read until the
 * callers' timeouts fire, and pushes slug-page renders over the Worker's
 * memory limit (Error 1102 Worker exceeded resource limits). The RTDB REST
 * API with a service-account OAuth token does the same reads with plain
 * fetch + WebCrypto: no SDK, no ADC probe, no hanging credential fallback.
 *
 * Callers must still ask with hasAdminCredentials first (see
 * requireAdminDatabase) so a deployment without a service-account key
 * degrades to null in microseconds instead of attempting a token exchange.
 */
export const hasAdminCredentials = HAS_FIREBASE_ADMIN_CREDENTIALS;

if (!env.GCLOUD_PROJECT) env.GCLOUD_PROJECT = FIREBASE_ADMIN_PROJECT_ID || 'fresherflow-dev-staging';

export interface AdminSnapshot {
    val(): unknown;
}

export interface AdminRef {
    get(): Promise<AdminSnapshot>;
    limitToLast(limit: number): AdminRef;
}

export interface AdminDatabase {
    ref(path: string): AdminRef;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.database.readonly';

let cachedToken: { value: string; expiresAt: number } | null = null;
let tokenInFlight: Promise<string> | null = null;

function base64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem: string): BufferSource {
    const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const binary = atob(body);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0)) as BufferSource;
}

async function signServiceAccountJwt(nowSec: number): Promise<string> {
    const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
    const payload = base64Url(new TextEncoder().encode(JSON.stringify({
        iss: FIREBASE_ADMIN_CLIENT_EMAIL,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: nowSec,
        exp: nowSec + 3600,
    })));
    const key = await crypto.subtle.importKey(
        'pkcs8',
        pemToDer(FIREBASE_ADMIN_PRIVATE_KEY),
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(header + '.' + payload));
    return header + '.' + payload + '.' + base64Url(new Uint8Array(sig));
}

async function getAccessToken(): Promise<string> {
    const nowSec = Math.floor(Date.now() / 1000);
    if (cachedToken && cachedToken.expiresAt > nowSec + 60) return cachedToken.value;
    tokenInFlight ??= (async () => {
        const assertion = await signServiceAccountJwt(nowSec);
        const res = await fetch(TOKEN_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
            signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error('rtdb token exchange failed: ' + res.status);
        const data = await res.json() as { access_token: string; expires_in?: number };
        cachedToken = { value: data.access_token, expiresAt: nowSec + (data.expires_in ?? 3600) };
        return data.access_token;
    })().finally(() => { tokenInFlight = null; });
    return tokenInFlight;
}

class RestRef implements AdminRef {
    constructor(private readonly path: string, private readonly limit?: number) {}

    limitToLast(limit: number): AdminRef {
        return new RestRef(this.path, limit);
    }

    async get(): Promise<AdminSnapshot> {
        const token = await getAccessToken();
        const base = 'https://' + FIREBASE_ADMIN_PROJECT_ID + '-default-rtdb.asia-southeast1.firebasedatabase.app';
        const params = new URLSearchParams({ auth: token });
        if (this.limit) {
            params.set('orderBy', '"$key"');
            params.set('limitToLast', String(this.limit));
        }
        const res = await fetch(base + this.path + '.json?' + params, { signal: AbortSignal.timeout(10_000) });
        if (res.status === 401) {
            cachedToken = null;
            throw new Error('rtdb auth rejected');
        }
        if (!res.ok) throw new Error('rtdb read failed: ' + res.status);
        const data: unknown = await res.json();
        return { val: () => data };
    }
}

/**
 * The admin RTDB handle, or `null` when this deployment holds no credential.
 * Returning `null` — rather than a handle that hangs — is the entire point:
 * every RTDB read on the server belongs behind this, so a deployment without
 * admin credentials degrades to a fallback in microseconds. With a
 * credential the read is a plain REST fetch (see file header) whose failure
 * modes are ordinary rejected promises the callers already race/timeout.
 */
export function requireAdminDatabase(): AdminDatabase | null {
    if (!hasAdminCredentials) return null;
    return { ref: (path: string) => new RestRef(path) };
}
