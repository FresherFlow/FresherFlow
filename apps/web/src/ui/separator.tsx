"use client"

import * as React from "react"
import { Separator as UiSeparator } from "@ui-sdk/react/separator"

import { cn } from "@/ui/cn"

type SeparatorProps = React.ComponentPropsWithoutRef<"div"> & {
  orientation?: "horizontal" | "vertical"
  decorative?: boolean
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  (
    { className, orientation = "horizontal", decorative = true, ...props },
    ref
  ) => (
    <UiSeparator
      {...(props as unknown as React.ComponentProps<typeof UiSeparator>)}
      ref={ref}
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
        className
      )}
    />
  )
)
Separator.displayName = "Separator"

export { Separator }
