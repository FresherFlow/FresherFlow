"use client"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/Select"

import { StatusTextBadge, type StatusOption } from "../statuses"

export type { StatusOption } from "../statuses"

/** Statuses valid for processed/normalized jobs. */
export const PROCESSED_STATUS_OPTIONS: StatusOption[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_REVIEW", label: "Pending Review" },
  { value: "PUBLISHED", label: "Published" },
  { value: "REJECTED", label: "Rejected" },
  { value: "EXPIRED", label: "Expired" },
]

/** Statuses valid for raw discovered jobs. */
export const DISCOVERED_STATUS_OPTIONS: StatusOption[] = [
  { value: "APPROVED", label: "Approved" },
  { value: "PENDING", label: "Pending" },
  { value: "PROCESSED", label: "Processed" },
  { value: "REJECTED", label: "Rejected" },
  { value: "EXPIRED", label: "Expired" },
]

// Discovery colour policy, kept local: opportunities/statuses.tsx maps some of
// these statuses differently (DRAFT/EXPIRED are muted here, warning there) and
// falls back to muted instead of REJECTED. Only the badge shell is shared.
const STATUS_VARIANT: Record<string, string> = {
  PUBLISHED: "bg-success/10 text-success dark:text-success border-success/30",
  APPROVED: "bg-success/10 text-success dark:text-success border-success/30",
  PROCESSED: "bg-brand-facebook/10 text-brand-facebook dark:text-brand-telegram border-brand-facebook/30",
  PROCESSING: "bg-brand-facebook/10 text-brand-facebook dark:text-brand-telegram border-brand-facebook/30",
  PENDING: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  PENDING_REVIEW: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  DRAFT: "bg-muted/60 text-muted-foreground border-border",
  EXPIRED: "bg-muted/60 text-muted-foreground border-border",
  DUPLICATE: "bg-warning/10 text-warning dark:text-warning border-warning/30",
  REJECTED: "bg-error/10 text-error dark:text-error border-error/30",
}

export function StatusBadge({ status }: { status: string }) {
  const variant = STATUS_VARIANT[status] ?? STATUS_VARIANT.REJECTED
  return <StatusTextBadge status={status} variant={variant} />
}

/**
 * An inline editable status cell: a borderless select that reads as a plain
 * badge at rest and opens on click. Composes the same Radix Select primitive
 * the rest of the admin UI uses.
 */
export function StatusCell({
  value,
  options = PROCESSED_STATUS_OPTIONS,
  onChange,
  disabled,
}: {
  value: string
  options?: StatusOption[]
  onChange: (next: string) => void
  disabled?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        className="h-auto w-full cursor-pointer"
        aria-label="Status"
      >
        <SelectValue>
          <StatusBadge status={value} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start" sideOffset={8}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <span className="flex items-center gap-2">
              <StatusBadge status={option.value} />
              <span className="text-xs">{option.label}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
