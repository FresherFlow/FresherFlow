"use client"

import { cn } from "@/ui/cn"
import { getStatusLabel } from "./listUtils"

import { StatusTextBadge, type StatusOption } from "../statuses"

export type { StatusOption } from "../statuses"
export { formatStatusText } from "../statuses"

/**
 * Opportunity status presentation. The badge shell, `StatusOption` and
 * `formatStatusText` are shared with the discovery workspace via
 * `../statuses`; the option lists and the variant map below stay local
 * because they differ per workspace (this map treats DRAFT/EXPIRED as warning
 * and falls back to muted, where discovery uses muted and REJECTED).
 *
 * Statuses are derived, not raw: `getStatusLabel` folds `deletedAt`,
 * `expiredAt`/`expiresAt` and the stored status into the operator-facing label
 * (LIVE / EXPIRED / DELETED / ARCHIVED / DRAFT / REJECTED / PENDING).
 */

/** Options for the DataGrid status facet. `''` means "no status filter". */
export const OPPORTUNITY_STATUS_OPTIONS: StatusOption[] = [
  { value: "", label: "All status" },
  { value: "LIVE", label: "Live" },
  { value: "DRAFT", label: "Draft" },
  { value: "REJECTED", label: "Rejected" },
  { value: "EXPIRED", label: "Expired" },
  { value: "ARCHIVED", label: "Archived" },
  { value: "DELETED", label: "Deleted" },
]

/** Options for the inline status cell / quick status change modal. */
export const OPPORTUNITY_QUICK_STATUS_OPTIONS: StatusOption[] = [
  { value: "PUBLISHED", label: "Published" },
  { value: "DRAFT", label: "Draft" },
  { value: "EXPIRED", label: "Expired" },
  { value: "ARCHIVED", label: "Archived" },
]

const STATUS_VARIANT: Record<string, string> = {
  LIVE: "bg-success/10 text-success dark:text-success border-success/30",
  PUBLISHED: "bg-success/10 text-success dark:text-success border-success/30",
  VERIFIED: "bg-success/10 text-success dark:text-success border-success/30",
  DRAFT: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  PENDING: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  PENDING_REVIEW: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  EXPIRED: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  REJECTED: "bg-error/10 text-error dark:text-error border-error/30",
  ARCHIVED: "bg-muted/60 text-muted-foreground border-border",
  DELETED: "bg-error/10 text-error dark:text-error border-error/30",
}

export function OpportunityStatusBadge({ status }: { status: string }) {
  const variant = STATUS_VARIANT[status] ?? "bg-muted/60 text-muted-foreground border-border/40"
  return <StatusTextBadge status={status} variant={variant} />
}

/**
 * Inline status cell for a row: a plain, non-interactive derived badge.
 *
 * Opportunities derive their operator-facing status from three fields
 * (`deletedAt`, `expiredAt`/`expiresAt`, `status`), so an in-cell select would
 * offer states that cannot round-trip. Status changes go through the row action
 * / bulk toolbar instead, which reuse the same confirmation flow.
 */
export function OpportunityStatusCell({
  opportunity,
}: {
  opportunity: Parameters<typeof getStatusLabel>[0]
}) {
  return <OpportunityStatusBadge status={getStatusLabel(opportunity)} />
}

/** Small tinted pill used for type / work-mode / experience facets. */
export function MetaPill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "bg-muted/60 border border-border/40 text-muted-foreground px-2 py-0.5 rounded text-xs whitespace-nowrap",
        className
      )}
    >
      {children}
    </span>
  )
}