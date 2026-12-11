"use client"

import { cn } from "@/ui/cn"

/**
 * Shared admin status-badge presentation for the discovery and opportunities
 * workspaces. Only the parts both workspaces agree on live here: the
 * `StatusOption` shape, the status-text formatting, and the badge markup.
 *
 * The option lists and variant maps deliberately stay in their workspace
 * `statuses.tsx` files: they differ per workspace (e.g. discovery treats
 * DRAFT/EXPIRED as muted while opportunities treat them as warning, and each
 * workspace has a different fallback for unmapped statuses), so colour policy
 * is local and only this shell — layout classes plus label formatting — is
 * shared. Callers pass the variant class their workspace resolved.
 */
export interface StatusOption {
  value: string
  label: string
}

export function formatStatusText(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, " ")
}

/** Badge shell shared by both admin workspaces; `variant` is the caller's colour policy. */
export function StatusTextBadge({
  status,
  variant,
}: {
  status: string
  variant: string
}) {
  return (
    <span
      className={cn(
        "px-2 py-0.5 rounded text-xs font-bold border inline-block whitespace-nowrap",
        variant
      )}
    >
      {formatStatusText(status)}
    </span>
  )
}
