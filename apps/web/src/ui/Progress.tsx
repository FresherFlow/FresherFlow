"use client"

import * as React from "react"
import {
  Progress as UiProgress,
  ProgressIndicator,
  ProgressTrack,
} from "@ui-sdk/react/progress"

import { cn } from "@/ui/cn"

type ProgressProps = Omit<React.ComponentPropsWithoutRef<"div">, "value"> & {
  value?: number | null
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value, ...props }, ref) => (
    <UiProgress
      {...(props as unknown as React.ComponentProps<typeof UiProgress>)}
      ref={ref}
      value={value ?? null}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-muted",
        className
      )}
    >
      <ProgressTrack className="h-full w-full">
        <ProgressIndicator className="h-full w-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none" />
      </ProgressTrack>
    </UiProgress>
  )
)
Progress.displayName = "Progress"

export { Progress }
