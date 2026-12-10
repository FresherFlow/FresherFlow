/**
 * Alerts service: daily digest, closing-soon, event-reminder and
 * trending alerts, run as one cycle.
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * the cycle so existing imports from './alerts.service' keep working.
 * Shared helpers (correlation ids, dispatch logging) live in
 * ./alertsShared (not re-exported here, as they were private to this
 * module before the split).
 */

export { runAlertsCycle } from './alertsCycle.service';
