"use client"

import * as React from "react"
import {
  Checkbox as UiCheckbox,
  CheckboxIndicator,
} from "@ui-sdk/react/checkbox"
import { Check } from "lucide-react"

import { cn } from "@/ui/cn"

type CheckedState = boolean | "indeterminate"

type CheckboxProps = Omit<
  React.ComponentPropsWithoutRef<"button">,
  "defaultChecked" | "value" | "name" | "form" | "onChange" | "onSelect"
> & {
  checked?: CheckedState
  defaultChecked?: CheckedState
  onCheckedChange?: (checked: CheckedState, details?: unknown) => void
}

const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(
  ({ className, ...props }, ref) => (
    <UiCheckbox
      {...(props as unknown as React.ComponentProps<typeof UiCheckbox>)}
      ref={ref}
      className={cn(
        "grid place-content-center peer h-4 w-4 shrink-0 rounded-sm border border-primary shadow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50 data-checked:bg-primary data-checked:text-primary-foreground data-indeterminate:bg-primary data-indeterminate:text-primary-foreground",
        className
      )}
    >
      <CheckboxIndicator className="grid place-content-center text-current">
        <Check className="h-4 w-4" />
      </CheckboxIndicator>
    </UiCheckbox>
  )
)
Checkbox.displayName = "Checkbox"

export { Checkbox }
