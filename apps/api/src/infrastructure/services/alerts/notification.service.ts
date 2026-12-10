/**
 * Notification Service for Instant Job Alerts
 * Triggers when admin publishes new opportunity
 *
 * Each concern lives in its own sibling module; this facade re-exports
 * sendNewJobAlerts so existing imports from './notification.service'
 * keep working. Shared helpers (dispatch date bucket, dispatch logging,
 * AlertKind resolution) live in ./notificationShared (not re-exported
 * here, as they were private to this module before the split).
 */

export { sendNewJobAlerts } from './notificationDispatch.service';