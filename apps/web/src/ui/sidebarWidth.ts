/**
 * Expanded rail geometry + persisted width — one lightweight home for the
 * numbers, split out of `@/ui/sidebar` so `sidebarState` can read the width
 * without statically importing the whole sidebar primitive module (Sheet,
 * Tooltip, Input, Separator, Skeleton, Radix Slot). `@/ui/sidebar` imports
 * and re-exports these, so existing importers keep resolving from there.
 */

/**
 * Expanded rail geometry — one home for the numbers.
 *
 * `default` is 224px (14rem), not 192px. At 192 a sub-row label box is ~86px
 * wide (rail − padding − 25px sub indent − icon − gap) and "Browse Boards"
 * needs 97px, so it shipped truncated. `min` is the floor at which every
 * current label still fits, which is what stops a drag from reintroducing the
 * ellipsis; `max` is the mobile drawer width so the rail never outgrows it.
 */
export const SIDEBAR_WIDTH = { default: 224, min: 208, max: 288 } as const

const SIDEBAR_WIDTH_KEY = "ff:sidebarWidth"

export function clampSidebarWidth(px: number): number {
  return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, px))
}

/** Stored rail width in px, clamped to the current range. */
export function readSidebarWidth(): number | null {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    if (!raw) return null
    const value = Number(raw)
    if (!Number.isFinite(value)) return null
    return clampSidebarWidth(value)
  } catch {
    return null
  }
}

/**
 * Persist a rail width and apply it. Only applies while expanded — the
 * collapsed rail stays 3rem, and `persistSidebarOpen` restores the stored
 * width when it re-opens.
 */
export function persistSidebarWidth(px: number): number {
  const clamped = clampSidebarWidth(px)
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped))
  } catch {}
  try {
    if (document.documentElement.getAttribute("data-sidebar") !== "collapsed") {
      document.documentElement.style.setProperty("--sidebar-w", `${clamped}px`)
    }
  } catch {}
  return clamped
}
