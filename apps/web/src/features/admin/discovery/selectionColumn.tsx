"use client"

/**
 * A leading checkbox column wired to TanStack row selection. Use as the first
 * entry in the columns array passed to DataGrid (enableSelection must be on).
 *
 * Row/table handles are the structural subset this column actually calls,
 * so the column type-checks against either TanStack generics generation
 * without depending on version-specific types.
 */
interface SelectionTableLike {
  getIsAllPageRowsSelected: () => boolean;
  toggleAllPageRowsSelected: (selected: boolean) => void;
}

interface SelectionRowLike {
  getIsSelected: () => boolean;
  toggleSelected: (selected: boolean) => void;
}

export function selectionColumn<T = unknown>() {
  return {
    id: "select",
    header: ({ table }: { table: SelectionTableLike }) => (
      <input
        type="checkbox"
        checked={table.getIsAllPageRowsSelected()}
        onChange={(e) => table.toggleAllPageRowsSelected(!!e.target.checked)}
        aria-label="Select all rows"
        className="w-4 h-4 rounded border-border/80 bg-card text-primary accent-primary focus:ring-1 focus:ring-primary focus:ring-offset-0 cursor-pointer transition-colors"
      />
    ),
    cell: ({ row }: { row: SelectionRowLike }) => (
      <input
        type="checkbox"
        checked={row.getIsSelected()}
        onChange={(e) => row.toggleSelected(!!e.target.checked)}
        aria-label="Select row"
        className="w-4 h-4 rounded border-border/80 bg-card text-primary accent-primary focus:ring-1 focus:ring-primary focus:ring-offset-0 cursor-pointer transition-colors"
      />
    ),
    enableSorting: false,
    enableResizing: false,
    enableHiding: false,
    size: 40,
    minSize: 40,
    maxSize: 40,
    // Pinned on mobile so row selection stays reachable while the grid
    // scrolls horizontally (see ui/data-grid/sticky).
    meta: { sticky: "left" as const },
  }
}
