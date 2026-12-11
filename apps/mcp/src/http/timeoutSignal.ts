/**
 * AbortSignal-with-deadline boilerplate, shared by the four fetch sites
 * that timed out by hand: the authenticated API client
 * (`http/client.ts`), the public catalog transport (`cdn/client.ts`),
 * the anonymous walk-ins branch (`api/walkins.ts`) and college search
 * (`api/account.ts`). Each site keeps its own timeout value and its own
 * error mapping; this module owns only the controller, the timer and
 * the cleanup.
 *
 * The abort is deliberate manual `controller.abort()` with no reason,
 * not `AbortSignal.timeout(ms)`: the default reason is an `AbortError`,
 * which is what callers map on (`cdn/client.ts` translates it to its
 * timeout message, `api/account.ts` lets it propagate raw). A native
 * timeout signal aborts with a `TimeoutError` and would silently change
 * both behaviours.
 *
 * Call `clear()` from a `finally` block, around the fetch and any body
 * reads that run under the same signal - exactly where the hand-rolled
 * `clearTimeout` calls sat. It is idempotent, and safe after the abort
 * has already fired.
 */

export interface TimeoutSignal {
    /** Pass to `fetch`; aborted once the deadline passes without `clear()`. */
    signal: AbortSignal;
    /** Cancel the pending abort. Idempotent; a no-op after the abort fired. */
    clear: () => void;
}

/**
 * A signal that aborts itself after `timeoutMs` unless `clear()` is
 * called first. The deadline is the caller's: every migrated site
 * passes the value it passed to its own `setTimeout` before.
 */
export function createTimeoutSignal(timeoutMs: number): TimeoutSignal {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    return {
        signal: controller.signal,
        clear: () => clearTimeout(timeoutId),
    };
}
